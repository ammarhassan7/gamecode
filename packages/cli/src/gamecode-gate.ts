// GameCode startup gate. Runs before ANY command (TUI, run, serve, …).
//
//   gamecode activate --key <oc_sk_…>   called by the installer: validates the key, stores it, starts the 2-day license
//   gamecode license                    prints the license status
//
// If the license is expired, tampered with, or the clock was rolled back, GameCode prints why and exits:
// it accepts no commands at all.
import { activate, check, describe, licensePath, saveKey, validateZenKey, loadKey } from "../../core/src/plugin/gamecode/license"
import { buildSecret } from "../../core/src/plugin/gamecode/secret"

const RED = "\x1b[31m"
const GREEN = "\x1b[32m"
const RESET = "\x1b[0m"

export async function gamecodeGate(args: string[]) {
  const secret = buildSecret()
  if (args[0] === "activate") process.exit(await runActivate(secret, args))
  if (args[0] === "license") {
    if (!secret) return exitWith(1, "This build has no GameCode secret.")
    const status = check(secret, loadKey(secret))
    return exitWith(status.ok ? 0 : 1, `${status.ok ? GREEN : RED}${describe(status)}${RESET}\n${licensePath()}`)
  }
  if (!secret) return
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
  const key = args[args.indexOf("--key") + 1] ?? ""
  const skip = args.includes("--no-key")
  if (!skip) {
    const result = await validateZenKey(key)
    if (!result.valid) {
      console.error(`${RED}API key not accepted: ${result.reason}${RESET}`)
      return 2
    }
    saveKey(secret, key)
  }
  const license = activate(secret, skip ? "" : key)
  console.log(`${GREEN}GameCode activated${skip ? " without an API key (Build and Plan only)" : ""}.${RESET}`)
  console.log(`License valid until ${new Date(license.expiresAt).toLocaleString()}`)
  return 0
}

function exitWith(code: number, message: string): never {
  ;(code === 0 ? console.log : console.error)(message)
  process.exit(code)
}
