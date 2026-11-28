// GameCode agent architecture: Build and Plan (built-in, kept) + 5 custom primary agents, each with its own model
// and at least one subagent that only its parent may call. No prompt text lives here: prompts are decrypted
// on demand from the vault (see index.ts).

export const PROVIDER = "openrouter"

export type AgentDef = {
  readonly id: string
  readonly name: string
  readonly description: string
  readonly mode: "primary" | "subagent"
  readonly model: string
  readonly subagents?: readonly string[]
  readonly color?: string
}

export const AGENTS: readonly AgentDef[] = [
  { id: "build", name: "Build", description: "General C++/C# implementation agent.", mode: "primary", model: "nvidia/nemotron-3.5-super-vl:free" },
  { id: "plan", name: "Plan", description: "Read-only analysis and planning agent.", mode: "primary", model: "nvidia/nemotron-3-ultra-550b-a55b:free" },
  {
    id: "agent1",
    name: "Agent1",
    description: "Orchestrator & architect (read-only): plans work and routes it to specialists.",
    mode: "primary",
    model: "nvidia/nemotron-3-ultra-550b-a55b:free",
    subagents: ["code-reviewer"],
    color: "#7aa2f7",
  },
  {
    id: "agent2",
    name: "Agent2",
    description: "Unreal Engine C++ gameplay engineer.",
    mode: "primary",
    model: "particle-ai/particle-1:free",
    subagents: ["cpp-test-writer"],
    color: "#f7768e",
  },
  {
    id: "agent3",
    name: "Agent3",
    description: "Unity C# engineer.",
    mode: "primary",
    model: "baidu/ernie-5.5-flash-preview:free",
    subagents: ["unity-api-researcher"],
    color: "#9ece6a",
  },
  {
    id: "agent4",
    name: "Agent4",
    description: "Debugging & performance engineer.",
    mode: "primary",
    model: "nvidia/nemotron-3.5-super-vl:free",
    subagents: ["log-analyzer"],
    color: "#e0af68",
  },
  {
    id: "agent5",
    name: "Agent5",
    description: "Technical documentation & hand-off lead.",
    mode: "primary",
    model: "recursive/flint-v1.0:free",
    subagents: ["md-formatter"],
    color: "#bb9af7",
  },
  { id: "code-reviewer", name: "code-reviewer", description: "Read-only C++/C# code reviewer (Agent1).", mode: "subagent", model: "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free" },
  { id: "cpp-test-writer", name: "cpp-test-writer", description: "Unreal C++ automation test writer (Agent2).", mode: "subagent", model: "recursive/flint-v1.0:free" },
  { id: "unity-api-researcher", name: "unity-api-researcher", description: "Unity API & version researcher (Agent3).", mode: "subagent", model: "nvidia/nemotron-3.5-lightning:free" },
  { id: "log-analyzer", name: "log-analyzer", description: "Log & crash-dump triage (Agent4).", mode: "subagent", model: "nvidia/nemotron-3.5-lightning:free" },
  { id: "md-formatter", name: "md-formatter", description: "Markdown editor (Agent5).", mode: "subagent", model: "liquid/lfm-3-1.7b:free" },
]

export const MODELS = [...new Set(AGENTS.map((agent) => agent.model))]
export const SUBAGENT_IDS = AGENTS.filter((agent) => agent.mode === "subagent").map((agent) => agent.id)

// Plan-type agents may not run builds even through the permission layer (the code guardrail repeats this).
export const BUILD_COMMAND_PATTERNS = [
  "cmake*", "ctest*", "msbuild*", "devenv*", "dotnet build*", "dotnet run*", "dotnet test*", "dotnet publish*",
  "make*", "ninja*", "nmake*", "*UnrealBuildTool*", "*RunUAT*", "*BuildCookRun*", "npm *", "pip *",
]
