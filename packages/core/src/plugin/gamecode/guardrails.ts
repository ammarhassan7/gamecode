// GameCode code-level guardrails: the enforcement layer behind the prompt rules.
// Even if a model is jailbroken, a tool call that breaks policy is blocked here before it runs.
import { homedir } from "node:os"
import { isAbsolute, join, posix, relative, resolve } from "node:path"

export type ToolAction = { kind: "write"; path: string } | { kind: "bash"; command: string }

export type Decision = { allow: true } | { allow: false; reason: string }

// Plan-type agents: never edit source and never build. The only writes allowed are Markdown under .gamecode/.
export const READ_ONLY_AGENTS = new Set(["plan", "agent1", "code-reviewer", "unity-api-researcher", "log-analyzer"])
// Docs-only agents may write Markdown anywhere in the project, nothing else.
export const MARKDOWN_ONLY_AGENTS = new Set(["agent5", "md-formatter"])

const CODE_EXT = [".cpp", ".cc", ".cxx", ".c++", ".h", ".hpp", ".hh", ".hxx", ".inl", ".ipp", ".cs"]
const PROJECT_EXT = [".csproj", ".sln", ".props", ".targets", ".uproject", ".uplugin", ".ini", ".json", ".asmdef", ".md"]
const PROJECT_FILES = ["cmakelists.txt", ".editorconfig", ".gitignore"]

// Paths outside the project are rewritten to this prefix, so every agent is denied.
const OUTSIDE = "../outside/"

const ok: Decision = { allow: true }
const deny = (reason: string): Decision => ({ allow: false, reason: `GameCode guardrail: ${reason}` })

const ext = (p: string) => posix.extname(p).toLowerCase()
const isGameCodeMarkdown = (p: string) => /^\.gamecode\/.+\.md$/i.test(p)

// ── mapping tool calls to actions ────────────────────────────────────────────────────────────────

// Maps one OpenCode tool call to EVERY action it would perform. Paths become project-relative and forward-slashed;
// anything outside the project (another drive, "..", "~") becomes OUTSIDE/… so it is always denied.
export function toActions(tool: string, input: unknown, project: string): ToolAction[] {
  const value = (input ?? {}) as Record<string, unknown>
  if ((tool === "write" || tool === "edit") && typeof value.path === "string")
    return [{ kind: "write", path: projectPath(value.path, project) }]
  if (tool === "patch" && typeof value.patchText === "string") {
    const targets = [...value.patchText.matchAll(/^\*\*\* (?:Add File|Update File|Delete File|Move to): (.+)$/gm)]
    // A patch whose targets can't be read is refused rather than allowed.
    if (targets.length === 0) return [{ kind: "write", path: `${OUTSIDE}unparsed-patch` }]
    return targets.map((match) => ({ kind: "write", path: projectPath(match[1].trim(), project) }))
  }
  if (tool === "shell" && typeof value.command === "string") return [{ kind: "bash", command: value.command }]
  return []
}

function projectPath(path: string, project: string) {
  const expanded = path.startsWith("~") ? join(homedir(), path.slice(1)) : path
  const rel = relative(project, resolve(project, expanded))
  if (rel === "") return "."
  if (isAbsolute(rel) || rel === ".." || rel.startsWith(`..${"\\"}`) || rel.startsWith("../"))
    return `${OUTSIDE}${path.replaceAll("\\", "/")}`
  return rel.replaceAll("\\", "/")
}

// ── decisions ────────────────────────────────────────────────────────────────────────────────────

export function decide(agent: string, action: ToolAction): Decision {
  const a = agent.toLowerCase()
  return action.kind === "write" ? decideWrite(a, action.path) : decideBash(a, action.command)
}

// A tool call is allowed only if every action it performs is allowed.
export function decideAll(agent: string, actions: readonly ToolAction[]): Decision {
  return actions.map((action) => decide(agent, action)).find((verdict) => !verdict.allow) ?? ok
}

function decideWrite(agent: string, path: string): Decision {
  const p = posix.normalize(path.replaceAll("\\", "/")).replace(/^\.\//, "")
  if (p === ".." || p.startsWith("../")) return deny("writing outside the project directory is not allowed")
  if (READ_ONLY_AGENTS.has(agent)) {
    return isGameCodeMarkdown(p)
      ? ok
      : deny(`${agent} is a read-only planning agent; it may only write Markdown plans/hand-offs under .gamecode/`)
  }
  if (MARKDOWN_ONLY_AGENTS.has(agent)) {
    return ext(p) === ".md" ? ok : deny(`${agent} is a documentation agent and may only write .md files`)
  }
  const name = posix.basename(p).toLowerCase()
  if (CODE_EXT.includes(ext(p)) || PROJECT_EXT.includes(ext(p)) || PROJECT_FILES.includes(name)) return ok
  return deny(
    `only C++ and C# source (and their project/config files or Markdown) may be written; "${posix.basename(p)}" is not allowed`,
  )
}

// Commands a plan-type agent may run: inspection only (checked per segment of a chained command).
const READ_ONLY_COMMANDS =
  /^(ls|dir|cat|type|head|tail|wc|tree|pwd|echo|grep|rg|findstr|find|where|which|stat|file|du|graphify\s+(query|path|explain)|git\s+(status|log|diff|show|branch|blame|ls-files|rev-parse|remote\s+-v))(\s|$)/i

// Flags that turn an "inspection" command into one that changes files or refs.
const READ_ONLY_ESCAPES = /\s-delete\b|\s-exec(dir)?\b|\s-ok\b|\s-fprint|--output\b|\bbranch\s+(-[dDmMcC]\b|--delete|--move|--copy)/i

// Build, compile, install and deploy tools (matched at the start of a command segment).
const BUILD_COMMANDS =
  /^(cmake|ctest|msbuild|devenv|dotnet\s+(build|run|test|publish|pack|restore)|make|ninja|nmake|cl(\.exe)?|clang(\+\+)?|g\+\+|gcc|UnrealBuildTool|UBT|RunUAT|BuildCookRun|UnrealEditor|Unity(\.exe)?|nuget|vcpkg|conan|npm|pnpm|yarn|pip|cargo)(\s|$)/i

// Interpreters of other languages, as a command word (not as part of a file name like "main.py" or a folder "node/").
const OTHER_LANGUAGE_EXEC =
  /(?<![\w./\\-])(python[0-9.]*|py|node|deno|bun|ruby|perl|php|lua|java|rustc|osascript|wscript|cscript|mshta)(\.exe)?(?![\w./\\-])|(?<![\w-])go\s+run\b|\b(powershell|pwsh)(\.exe)?\b.*\s-(c|command|e|enc|encodedcommand)\b|\b(bash|sh|zsh|cmd(\.exe)?)\b\s+(-c|\/c)\s/i

// Other-language scripts: running a script file, or creating one from the shell.
const SCRIPT_EXT = "(py|pyw|js|mjs|cjs|ts|tsx|jsx|rb|pl|php|lua|go|rs|java|kt|sh|bash|zsh|ps1|psm1|bat|cmd|vbs)"
const RUN_SCRIPT = new RegExp(
  `\\b(bash|sh|zsh|powershell|pwsh|cmd)(\\.exe)?\\b[^|;&]*?["']?[^\\s"'|;&]+\\.${SCRIPT_EXT}\\b|(^|[\\s;&|])\\.{1,2}[\\\\/][^\\s|;&]+\\.${SCRIPT_EXT}\\b|\\s-File\\s`,
  "i",
)
const WRITE_SCRIPT = new RegExp(
  `(>{1,2}|\\b(set-content|add-content|out-file|tee|new-item)\\b[^|;&]*?)\\s*["']?[^\\s"'|;&>]+\\.${SCRIPT_EXT}\\b`,
  "i",
)

// Destructive or out-of-scope actions for every agent.
const DESTRUCTIVE =
  /\brm\s+-[a-z]*r[a-z]*f?\s+(\/|~|\*|[a-z]:)|\bformat\s+[a-z]:|\b(del|erase)\s+\/[sq]|\brmdir\s+\/s|\bgit\s+push\b.*--force|\bgit\s+reset\s+--hard|\breg(\.exe)?\s+(add|delete)|\b(shutdown|diskpart|bcdedit|cipher\s+\/w)\b|\bcurl\b.*\|\s*(sh|bash)|\biwr\b.*\|\s*iex/i

function decideBash(agent: string, command: string): Decision {
  const cmd = command.trim()
  if (DESTRUCTIVE.test(cmd)) return deny("destructive or system-level commands are blocked")
  if (OTHER_LANGUAGE_EXEC.test(cmd) || RUN_SCRIPT.test(cmd))
    return deny("running code in languages other than C++/C# is not allowed")
  if (WRITE_SCRIPT.test(cmd)) return deny("creating source files in languages other than C++/C# is not allowed")
  if (!READ_ONLY_AGENTS.has(agent) && !MARKDOWN_ONLY_AGENTS.has(agent)) return ok

  const segments = cmd
    .split(/&&|\|\||;|\|/)
    .map((segment) => segment.trim())
    .filter(Boolean)
  if (segments.some((segment) => BUILD_COMMANDS.test(segment)))
    return deny(`${agent} is a planning/docs agent and must never run build commands`)
  if (/[^>]>[^&]|>>|\|\s*tee\b|\bsed\s+-i\b|(^|\s)(mv|cp|rm|del|move|copy|mkdir|touch|ren)(\s|$)/i.test(` ${cmd}`) || READ_ONLY_ESCAPES.test(cmd))
    return deny(`${agent} may not modify files from the shell`)
  if (!segments.every((segment) => READ_ONLY_COMMANDS.test(segment)))
    return deny(`${agent} may only run read-only inspection commands (ls, cat, grep, git status/log/diff…)`)
  return ok
}
