// Build step: gamecode-prompts/*.md  ->  prompts.enc (encrypted vault)
// Usage: bun gamecode-tools/encrypt-prompts.ts <out-file>
// Needs GAMECODE_BUILD_SECRET and ZEN_API_KEY in the environment (or .secrets/keys.env).
import { readdirSync, readFileSync, writeFileSync } from "node:fs"
import { join, basename } from "node:path"
import { encryptVault, decryptRecord } from "../packages/core/src/plugin/gamecode/crypto"

const root = join(import.meta.dir, "..")
const promptDir = join(root, "gamecode-prompts")
const out = process.argv[2] ?? join(root, "gamecode-dist", "prompts.enc")

const secret = process.env.GAMECODE_BUILD_SECRET
const zenKey = process.env.ZEN_API_KEY
const openRouterKey = process.env.OPENROUTER_API_KEY
if (!secret || !zenKey || !openRouterKey)
  throw new Error("GAMECODE_BUILD_SECRET, ZEN_API_KEY and OPENROUTER_API_KEY must be set")

const guardrails = readFileSync(join(promptDir, "_guardrails.md"), "utf8")
const prompts = {
  ...Object.fromEntries(
    readdirSync(promptDir)
      .filter((f) => f.endsWith(".md") && !f.startsWith("_"))
      .map((f) => [basename(f, ".md"), `${guardrails}\n\n${readFileSync(join(promptDir, f), "utf8")}`]),
  ),
  // Provider secret: also locked behind the Zen key, so a user without a valid key gets no model access through GameCode.
  __openrouter: openRouterKey,
}

const vault = encryptVault(secret, zenKey, prompts)
writeFileSync(out, JSON.stringify(vault))

// Self-check: every record decrypts with the right key, and fails with a wrong one.
for (const agent of Object.keys(prompts)) {
  const buf = decryptRecord(vault, secret, zenKey, agent)
  if (buf.toString("utf8") !== prompts[agent]) throw new Error(`round-trip failed for ${agent}`)
  buf.fill(0)
}
let wrongKeyRejected = false
try {
  decryptRecord(vault, secret, "oc_sk_wrong", Object.keys(prompts)[0])
} catch {
  wrongKeyRejected = true
}
if (!wrongKeyRejected) throw new Error("vault decrypted with a wrong key!")

console.log(`encrypted ${Object.keys(prompts).length} prompts -> ${out}`)
console.log(`agents: ${Object.keys(prompts).join(", ")}`)
console.log("self-check: round-trip OK, wrong key rejected")
