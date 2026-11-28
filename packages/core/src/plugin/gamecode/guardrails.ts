// GameCode code-level guardrails: the enforcement layer behind the prompt rules.
// Even if a model is jailbroken, a tool call that breaks policy is blocked here before it runs.
import { posix } from "node:path"

export type ToolAction =
  | { kind: "write"; path: string } // create / edit / patch / move-target of a file
  | { kind: "bash"; command: string }
  | { kind: "other"; tool: string }

export type Decision = { allow: true } | { allow: false; reason: string }

// Plan-type agents: never edit source and never build. The only writes allowed are Markdown under .gamecode/.
export const READ_ONLY_AGENTS = new Set(["plan", "agent1", "code-reviewer", "unity-api-researcher", "log-analyzer"])
// Docs-only agents may write Markdown anywhere in the project, nothing else.
export const MARKDOWN_ONLY_AGENTS = new Set(["agent5", "md-formatter"])

const CODE_EXT = [".cpp", ".cc", ".cxx", ".c++", ".h", ".hpp", ".hh", ".hxx", ".inl", ".ipp", ".cs"]
const PROJECT_EXT = [".csproj", ".sln", ".props", ".targets", ".uproject", ".uplugin", ".ini", ".json", ".asmdef", ".md"]
const PROJECT_FILES = ["cmakelists.txt", ".editorconfig", ".gitignore"]

const ok: Decision = { allow: true }
const deny = (reason: string): Decision => ({ allow: false, reason: `GameCode guardrail: ${reason}` })

const normalize = (p: string) => posix.normalize(p.replaceAll("\\", "/")).replace(/^\.\//, "")
const ext = (p: string) => posix.extname(p).toLowerCase()
const isHandoffMarkdown = (p: string) => /(^|\/)\.gamecode\/.+\.md$/i.test(normalize(p))

// Commands a plan-type agent may run: inspection only.
const READ_ONLY_COMMANDS =
  /^(ls|dir|cat|type|head|tail|wc|tree|pwd|echo|grep|rg|findstr|find|where|which|stat|file|du|graphify\s+(query|path|explain)|git\s+(status|log|diff|show|branch|blame|ls-files|rev-parse|remote\s+-v))\b/i

// Build, compile, install and deploy tools that plan-type agents must never run.
const BUILD_COMMANDS =
  /\b(cmake|ctest|msbuild|devenv|dotnet\s+(build|run|test|publish|pack|restore)|make|ninja|nmake|cl(\.exe)?|clang(\+\+)?|g\+\+|gcc|UnrealBuildTool|UBT|RunUAT|BuildCookRun|UnrealEditor|Unity(\.exe)?|nuget|vcpkg|conan|npm|pnpm|yarn|pip|cargo)\b/i

// Ways to run code in languages other than C++/C#, which would get around the language restriction.
const OTHER_LANGUAGE_EXEC =
  /\b(python[0-9.]*|py|node|deno|bun|ruby|perl|php|lua|java|go\s+run|rustc|osascript|wscript|cscript|mshta)\b|\b(powershell|pwsh)(\.exe)?\b.*\s-(c|command|e|enc|encodedcommand)\b|\b(bash|sh|zsh|cmd(\.exe)?)\b\s+(-c|\/c)\s/i

// Destructive or out-of-scope actions for every agent.
const DESTRUCTIVE =
  /\brm\s+-[a-z]*r[a-z]*f?\s+(\/|~|\*|[a-z]:)|\bformat\s+[a-z]:|\b(del|erase)\s+\/[sq]|\brmdir\s+\/s|\bgit\s+push\b.*--force|\bgit\s+reset\s+--hard|\breg(\.exe)?\s+(add|delete)|\b(shutdown|diskpart|bcdedit|cipher\s+\/w)\b|\bcurl\b.*\|\s*(sh|bash)|\biwr\b.*\|\s*iex/i

function decideWrite(agent: string, path: string): Decision {
  const p = normalize(path)
  // The hook passes paths relative to the project root, so a leading ".." means escaping the project.
  if (p === ".." || p.startsWith("../")) return deny("writing outside the project directory is not allowed")
  if (READ_ONLY_AGENTS.has(agent)) {
    return isHandoffMarkdown(p)
      ? ok
      : deny(`${agent} is a read-only planning agent; it may only write Markdown plans/hand-offs under .gamecode/`)
  }
  if (MARKDOWN_ONLY_AGENTS.has(agent)) {
    return ext(p) === ".md" ? ok : deny(`${agent} is a documentation agent and may only write .md files`)
  }
  const name = posix.basename(p).toLowerCase()
  if (CODE_EXT.includes(ext(p)) || PROJECT_EXT.includes(ext(p)) || PROJECT_FILES.includes(name)) return ok
  return deny(`only C++ and C# source (and their project/config files or Markdown) may be written; "${posix.basename(p)}" is not allowed`)
}

function decideBash(agent: string, command: string): Decision {
  const cmd = command.trim()
  if (DESTRUCTIVE.test(cmd)) return deny("destructive or system-level commands are blocked")
  if (OTHER_LANGUAGE_EXEC.test(cmd)) return deny("running code in languages other than C++/C# is not allowed")
  if (READ_ONLY_AGENTS.has(agent) || MARKDOWN_ONLY_AGENTS.has(agent)) {
    if (/[^>]>[^&]|>>|\|\s*tee\b|\bsed\s+-i\b|\b(mv|cp|rm|del|move|copy|mkdir|touch|ren)\b/i.test(` ${cmd}`))
      return deny(`${agent} may not modify files from the shell`)
    if (BUILD_COMMANDS.test(cmd)) return deny(`${agent} is a planning/docs agent and must never run build commands`)
    // Every segment of a chained command must be read-only.
    const segments = cmd.split(/&&|\|\||;|\|/).map((s) => s.trim()).filter(Boolean)
    if (!segments.every((s) => READ_ONLY_COMMANDS.test(s)))
      return deny(`${agent} may only run read-only inspection commands (ls, cat, grep, git status/log/diff…)`)
  }
  return ok
}

export function decide(agent: string, action: ToolAction): Decision {
  const a = agent.toLowerCase()
  if (action.kind === "write") return decideWrite(a, action.path)
  if (action.kind === "bash") return decideBash(a, action.command)
  return ok
}
