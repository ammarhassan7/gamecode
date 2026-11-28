// GameCode prompt vault: AES-256-GCM, one encrypted record per agent.
//
// Key = scrypt(BUILD_SECRET || SHA-256(zenApiKey), salt).
// The prompts are therefore unreadable without BOTH the secret compiled into the
// binary AND the correct Zen API key, so key gating is enforced cryptographically.
// Each record binds its agent id as AAD, so records cannot be swapped between agents.
import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"

export type VaultRecord = { iv: string; tag: string; ct: string }
export type Vault = { v: 1; alg: "aes-256-gcm"; kdf: "scrypt"; salt: string; records: Record<string, VaultRecord> }

const SCRYPT = { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }

export function deriveKey(buildSecret: string, zenApiKey: string, salt: Buffer) {
  const keyHash = createHash("sha256").update(zenApiKey.trim()).digest()
  return scryptSync(Buffer.concat([Buffer.from(buildSecret, "utf8"), keyHash]), salt, 32, SCRYPT)
}

export function encryptVault(buildSecret: string, zenApiKey: string, prompts: Record<string, string>): Vault {
  const salt = randomBytes(16)
  const key = deriveKey(buildSecret, zenApiKey, salt)
  const records = Object.fromEntries(
    Object.entries(prompts).map(([agent, text]) => {
      const iv = randomBytes(12)
      const cipher = createCipheriv("aes-256-gcm", key, iv)
      cipher.setAAD(Buffer.from(agent, "utf8"))
      const ct = Buffer.concat([cipher.update(text, "utf8"), cipher.final()])
      return [agent, { iv: iv.toString("base64"), tag: cipher.getAuthTag().toString("base64"), ct: ct.toString("base64") }]
    }),
  )
  key.fill(0)
  return { v: 1, alg: "aes-256-gcm", kdf: "scrypt", salt: salt.toString("base64"), records }
}

// Returns a Buffer so the caller can wipe it (buffer.fill(0)) when the agent is deactivated.
// Throws if the key is wrong or the record was tampered with (GCM authentication failure).
export function decryptRecord(vault: Vault, buildSecret: string, zenApiKey: string, agent: string): Buffer {
  const record = vault.records[agent]
  if (!record) throw new Error(`no encrypted prompt for agent "${agent}"`)
  const key = deriveKey(buildSecret, zenApiKey, Buffer.from(vault.salt, "base64"))
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(record.iv, "base64"))
    decipher.setAAD(Buffer.from(agent, "utf8"))
    decipher.setAuthTag(Buffer.from(record.tag, "base64"))
    return Buffer.concat([decipher.update(Buffer.from(record.ct, "base64")), decipher.final()])
  } finally {
    key.fill(0)
  }
}

// Finds prompts.enc: next to gamecode.exe when installed, or the development copy in the repo.
export function readVault(): Vault | undefined {
  const file = [
    process.env.GAMECODE_VAULT,
    join(dirname(process.execPath), "prompts.enc"),
    join(dirname(process.execPath), "..", "prompts.enc"),
    join(process.cwd(), "gamecode-dist", "prompts.enc"),
    join(import.meta.dir, "..", "..", "..", "..", "..", "gamecode-dist", "prompts.enc"),
  ].find((p): p is string => !!p && existsSync(p))
  return file ? (JSON.parse(readFileSync(file, "utf8")) as Vault) : undefined
}

// True if this key is the workspace key GameCode was built for, i.e. it can open the vault.
export function unlocksVault(vault: Vault, buildSecret: string, zenApiKey: string) {
  try {
    decryptRecord(vault, buildSecret, zenApiKey, "__openrouter").fill(0)
    return true
  } catch {
    return false
  }
}
