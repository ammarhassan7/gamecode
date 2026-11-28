import { expect, test, beforeEach } from "bun:test"
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { activate, check, isActivated, licensePath, markActivated, shorten, validateZenKey } from "../../src/plugin/gamecode/license"

const SECRET = "test-secret"
const KEY = "oc_sk_test_abcdefghijklmnopqrstuvwxyz"
const DAY = 24 * 60 * 60 * 1000

beforeEach(() => {
  process.env.APPDATA = mkdtempSync(join(tmpdir(), "gc-lic-"))
  process.env.LOCALAPPDATA = mkdtempSync(join(tmpdir(), "gc-loc-"))
  delete process.env.GAMECODE_LICENSE_MINUTES
})

test("missing license is rejected", () => expect(check(SECRET, KEY)).toEqual({ ok: false, reason: "missing" }))

test("fresh license is valid for 2 days, then expires", () => {
  const t0 = Date.now()
  activate(SECRET, KEY, t0)
  expect(check(SECRET, KEY, t0 + DAY).ok).toBe(true)
  expect(check(SECRET, KEY, t0 + 2 * DAY + 1)).toMatchObject({ ok: false, reason: "expired" })
})

test("editing expiresAt breaks the signature", () => {
  activate(SECRET, KEY)
  const lic = JSON.parse(readFileSync(licensePath(), "utf8"))
  writeFileSync(licensePath(), JSON.stringify({ ...lic, expiresAt: lic.expiresAt + 365 * DAY }))
  expect(check(SECRET, KEY)).toMatchObject({ ok: false, reason: "tampered" })
})

test("clock rollback is detected", () => {
  const t0 = Date.now()
  activate(SECRET, KEY, t0)
  expect(check(SECRET, KEY, t0 + DAY).ok).toBe(true) // lastSeen moves forward
  expect(check(SECRET, KEY, t0 + 1000)).toMatchObject({ ok: false, reason: "clock-rollback" })
})

test("a different key does not match the license", () => {
  activate(SECRET, KEY)
  expect(check(SECRET, "oc_sk_other_abcdefghijklmnopqrstuvwxyz")).toMatchObject({ ok: false, reason: "wrong-key" })
})

test("demo flag shortens but never extends the license", () => {
  const t0 = Date.now()
  process.env.GAMECODE_LICENSE_MINUTES = "2"
  expect(activate(SECRET, KEY, t0).expiresAt).toBe(t0 + 2 * 60 * 1000)
  process.env.GAMECODE_LICENSE_MINUTES = String(60 * 24 * 365)
  expect(activate(SECRET, KEY, t0).expiresAt).toBe(t0 + 2 * DAY)
})

test("key format check rejects empty and malformed keys without a network call", async () => {
  expect((await validateZenKey("")).valid).toBe(false)
  expect((await validateZenKey("sk-or-v1-abc")).valid).toBe(false)
})

test("shorten can only bring the expiry closer, never extend it", () => {
  const t0 = Date.now()
  activate(SECRET, KEY, t0)
  expect(shorten(SECRET, KEY, 1, t0)).toMatchObject({ ok: true, expiresAt: t0 + 60 * 1000 })
  expect(shorten(SECRET, KEY, 60 * 24 * 365, t0)).toMatchObject({ ok: true, expiresAt: t0 + 60 * 1000 })
  expect(check(SECRET, KEY, t0 + 61 * 1000)).toMatchObject({ ok: false, reason: "expired" })
})

test("activation marker records a one-time activation", () => {
  expect(isActivated()).toBe(false)
  markActivated()
  expect(isActivated()).toBe(true)
})
