// The build secret is injected at compile time by packages/cli/script/build.ts (`define`), XOR-masked and hex-encoded
// so it isn't a readable string in the binary. That is obfuscation, not protection: see GUIDE.md "Limitations".
// Development runs read it from the environment. Without it, GameCode behaves like stock OpenCode (Build and Plan only).
declare const GAMECODE_BUILD_SECRET: string

const MASK = "GameCode©Vault"

const unmask = (hex: string) =>
  Buffer.from(Buffer.from(hex, "hex").map((byte, i) => byte ^ MASK.charCodeAt(i % MASK.length))).toString("utf8")

export const buildSecret = (): string | undefined =>
  (typeof GAMECODE_BUILD_SECRET === "string" && GAMECODE_BUILD_SECRET ? unmask(GAMECODE_BUILD_SECRET) : undefined) ||
  process.env.GAMECODE_BUILD_SECRET ||
  undefined
