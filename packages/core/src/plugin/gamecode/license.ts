// GameCode license: time-limited, HMAC-signed, clock-rollback aware.
//
// `activate` runs once (from the installer) after the Zen key passes validation. It writes
// %APPDATA%/GameCode/license.json = {installedAt, expiresAt, lastSeen, keyHash} + HMAC signature.
// `check` runs at every start and before every tool call. It fails if the file is missing or
// tampered with, the license has expired, or the clock was rolled back.
import { createHash, createHmac, timingSafeEqual } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { homedir, hostname, userInfo } from "node:os"
import { join } from "node:path"
import { decryptRecord, encryptVault, type Vault } from "./crypto"

export const LICENSE_DAYS = 2
const ROLLBACK_TOLERANCE_MS = 5 * 60 * 1000

type LicenseBody = { v: 1; installedAt: number; expiresAt: number; lastSeen: number; keyHash: string }
type LicenseFile = LicenseBody & { sig: string }
export type LicenseStatus =
  | { ok: true; expiresAt: number; remainingMs: number }
  | { ok: false; reason: "missing" | "tampered" | "expired" | "clock-rollback" | "wrong-key"; expiresAt?: number }

export const licenseDir = () => join(process.env.APPDATA ?? join(homedir(), ".config"), "GameCode")
export const licensePath = () => join(licenseDir(), "license.json")

export const keyHash = (zenKey: string) => createHash("sha256").update(zenKey.trim()).digest("hex").slice(0, 32)

const sign = (secret: string, body: LicenseBody) =>
  createHmac("sha256", secret)
    .update(JSON.stringify([body.v, body.installedAt, body.expiresAt, body.lastSeen, body.keyHash]))
    .digest("hex")

const write = (secret: string, body: LicenseBody) => {
  mkdirSync(licenseDir(), { recursive: true })
  writeFileSync(licensePath(), JSON.stringify({ ...body, sig: sign(secret, body) } satisfies LicenseFile, null, 2))
}

// A Zen key is valid if it has the oc_sk_ shape and the Zen API does not answer 401.
// (Zen accepts anonymous requests, so an empty key must be rejected by the format check.)
export async function validateZenKey(zenKey: string): Promise<{ valid: boolean; reason?: string }> {
  const key = zenKey.trim()
  if (!/^oc_sk_[A-Za-z0-9_]{20,}$/.test(key)) return { valid: false, reason: "invalid key format" }
  const res = await fetch("https://opencode.ai/zen/v1/models", { headers: { Authorization: `Bearer ${key}` } }).catch(
    () => undefined,
  )
  if (!res) return { valid: false, reason: "could not reach OpenCode Zen (check your internet connection)" }
  if (res.status === 401 || res.status === 403) return { valid: false, reason: "key rejected by OpenCode Zen" }
  return { valid: true }
}

// The demo flag can only SHORTEN the license (so expiry can be shown live). It can never extend it.
export function activate(secret: string, zenKey: string, now = Date.now()) {
  const demoMinutes = Number(process.env.GAMECODE_LICENSE_MINUTES)
  const fullMs = LICENSE_DAYS * 24 * 60 * 60 * 1000
  const durationMs = demoMinutes > 0 ? Math.min(demoMinutes * 60 * 1000, fullMs) : fullMs
  const body: LicenseBody = { v: 1, installedAt: now, expiresAt: now + durationMs, lastSeen: now, keyHash: keyHash(zenKey) }
  write(secret, body)
  return body
}

export function check(secret: string, zenKey: string | undefined, now = Date.now()): LicenseStatus {
  if (!existsSync(licensePath())) return { ok: false, reason: "missing" }
  const parsed = (() => {
    try {
      return JSON.parse(readFileSync(licensePath(), "utf8")) as LicenseFile
    } catch {
      return undefined
    }
  })()
  if (!parsed || typeof parsed.sig !== "string") return { ok: false, reason: "tampered" }
  const { sig, ...body } = parsed
  const expected = Buffer.from(sign(secret, body), "hex")
  const actual = Buffer.from(sig, "hex")
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return { ok: false, reason: "tampered" }
  if (zenKey !== undefined && keyHash(zenKey) !== body.keyHash) return { ok: false, reason: "wrong-key" }
  if (now + ROLLBACK_TOLERANCE_MS < body.lastSeen) return { ok: false, reason: "clock-rollback", expiresAt: body.expiresAt }
  if (now >= body.expiresAt) return { ok: false, reason: "expired", expiresAt: body.expiresAt }
  if (now > body.lastSeen) write(secret, { ...body, lastSeen: now })
  return { ok: true, expiresAt: body.expiresAt, remainingMs: body.expiresAt - now }
}

export const describe = (s: LicenseStatus) =>
  s.ok
    ? `GameCode license valid until ${new Date(s.expiresAt).toLocaleString()}`
    : {
        missing: "GameCode is not activated. Please reinstall GameCode and enter your API key.",
        tampered: "GameCode license file is invalid or has been modified.",
        expired: `GameCode license expired on ${s.expiresAt ? new Date(s.expiresAt).toLocaleString() : "?"}. All agents and tools are disabled.`,
        "clock-rollback": "System clock appears to have been turned back. GameCode license is locked.",
        "wrong-key": "The configured API key does not match this GameCode license.",
      }[s.reason]

// The Zen key is kept on disk encrypted with a machine-bound key (build secret + host + user), so copying
// %APPDATA%/GameCode to another PC does not carry a usable key. Windows DPAPI would be stronger. See GUIDE.md.
const keyPath = () => join(licenseDir(), "key.enc")
const machineBinding = () => `${hostname()}|${userInfo().username}`

export function saveKey(secret: string, zenKey: string) {
  mkdirSync(licenseDir(), { recursive: true })
  writeFileSync(keyPath(), JSON.stringify(encryptVault(secret, machineBinding(), { zen: zenKey.trim() })))
}

export function loadKey(secret: string): string | undefined {
  if (!existsSync(keyPath())) return undefined
  try {
    const buf = decryptRecord(JSON.parse(readFileSync(keyPath(), "utf8")) as Vault, secret, machineBinding(), "zen")
    const key = buf.toString("utf8")
    buf.fill(0)
    return key
  } catch {
    return undefined
  }
}

// One activation per install: `activate` refuses to run again while this marker exists, so an expired license can't
// be renewed by re-running it. The uninstaller removes the marker (see GUIDE "Limitations").
export const activationMarker = () =>
  join(process.env.LOCALAPPDATA ?? join(homedir(), ".local", "share"), "GameCode", "activated")

export const isActivated = () => existsSync(activationMarker())

export function markActivated(now = Date.now()) {
  mkdirSync(join(activationMarker(), ".."), { recursive: true })
  writeFileSync(activationMarker(), new Date(now).toISOString())
}

// Shortens a valid license to expire in `minutes` (used to demonstrate expiry). It can never extend a license.
export function shorten(secret: string, zenKey: string | undefined, minutes: number, now = Date.now()) {
  const status = check(secret, zenKey, now)
  if (!status.ok) return status
  const body = JSON.parse(readFileSync(licensePath(), "utf8")) as LicenseFile
  write(secret, {
    v: 1,
    installedAt: body.installedAt,
    expiresAt: Math.min(body.expiresAt, now + Math.max(0, minutes) * 60 * 1000),
    lastSeen: body.lastSeen,
    keyHash: body.keyHash,
  })
  return check(secret, zenKey, now)
}
