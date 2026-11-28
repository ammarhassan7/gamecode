// GameCode startup gate. Runs before ANY command (TUI, run, serve, …).
//
//   gamecode activate --key <oc_sk_…>   called once by the installer: validates the key, stores it, starts the 2-day license
//   gamecode license                    prints the license status
//   gamecode license --expire-in <min>  shortens the license (to demonstrate expiry); it can never extend it
//
// If the license is expired, tampered with, or the clock was rolled back, GameCode prints why and exits:
// it accepts no commands at all.
//
// Model and agent selection is locked: agents switch with Tab only. The `models` and `mini` commands and the
// `--model` / `--agent` flags are refused here, before anything starts.
import {
  activate,
  check,
  describe,
  isActivated,
  licensePath,
  loadKey,
  markActivated,
  saveKey,
  shorten,
  validateZenKey,
} from "../../core/src/plugin/gamecode/license"
import { readVault, unlocksVault } from "../../core/src/plugin/gamecode/crypto"
import { buildSecret } from "../../core/src/plugin/gamecode/secret"

const RED = "\x1b[31m"
const GREEN = "\x1b[32m"
const RESET = "\x1b[0m"

export async function gamecodeGate(args: string[]) {
  const secret = buildSecret()
  if (args[0] === "activate") process.exit(await runActivate(secret, args))
  if (args[0] === "license") {
    if (!secret) return exitWith(1, "This build has no GameCode secret.")
    const minutes = args.includes("--expire-in") ? Number(args[args.indexOf("--expire-in") + 1]) : Number.NaN
    const status = Number.isFinite(minutes) ? shorten(secret, loadKey(secret), minutes) : check(secret, loadKey(secret))
    return exitWith(status.ok ? 0 : 1, `${status.ok ? GREEN : RED}${describe(status)}${RESET}\n${licensePath()}`)
  }
  if (!secret) return
  const locked = lockedSelection(args)
  if (locked) exitWith(1, `${RED}${locked} is disabled in GameCode. Agents are switched with the Tab key.${RESET}`)
  const status = check(secret, loadKey(secret))
  // "missing" = never activated → stock behaviour (only Build and Plan). Every other failure locks the tool.
  if (status.ok || status.reason === "missing") return
  exitWith(1, `${RED}${describe(status)}${RESET}\nReinstall GameCode or contact your administrator to renew the license.`)
}

async function runActivate(secret: string | undefined, args: string[]) {
  if (!secret) {
    console.error("This build has no GameCode secret.")
    return 1
  }
  // One activation per install, so an expired license can't be renewed by running `activate` again.
  if (isActivated()) {
    console.error(`${RED}GameCode is already activated on this PC. Uninstall and reinstall GameCode to activate it again.${RESET}`)
    return 3
  }
  const key = args[args.indexOf("--key") + 1] ?? ""
  const skip = args.includes("--no-key")
  if (!skip) {
    const result = await validateZenKey(key)
    if (!result.valid) {
      console.error(`${RED}API key not accepted: ${result.reason}${RESET}`)
      return 2
    }
    // Zen accepted the key, but is it the GameCode workspace key? Only that key opens the encrypted prompts.
    const vault = readVault()
    if (vault && !unlocksVault(vault, secret, key)) {
      console.error(`${RED}This API key is valid, but it is not the GameCode workspace key, so it cannot unlock GameCode's agents.${RESET}`)
      return 4
    }
    saveKey(secret, key)
  }
  const license = activate(secret, skip ? "" : key)
  markActivated()
  console.log(`${GREEN}GameCode activated${skip ? " without an API key (Build and Plan only)" : ""}.${RESET}`)
  console.log(`License valid until ${new Date(license.expiresAt).toLocaleString()}`)
  return 0
}

function lockedSelection(args: string[]) {
  if (args[0] === "models") return "The `models` command"
  if (args[0] === "upgrade" || args[0] === "update") return "Self-update (GameCode updates ship as a new installer)"
  if (args[0] === "uninstall") return "The `uninstall` command (use Settings > Apps > GameCode)"
  if (args[0] === "mini") return "The `mini` interface (it has its own model and agent pickers)"
  const flag = args.find((arg) => /^(--model|--agent|-m)(=|$)/.test(arg))
  return flag ? `The ${flag.split("=")[0]} flag` : undefined
}

function exitWith(code: number, message: string): never {
  ;(code === 0 ? console.log : console.error)(message)
  process.exit(code)
}
