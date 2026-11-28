GameCode 1.0
============

A locked-down AI coding assistant for C++ and C# game development (Unreal Engine and Unity).

Start:      open a terminal in your project folder and type   gamecode
Agents:     press Tab to switch agents (Build, Plan, Agent1-Agent5)
License:    gamecode license    (valid for 2 days from installation)

Agents
  Build    general C++/C# implementation
  Plan     read-only analysis and planning
  Agent1   orchestrator / architect (read-only)    subagent: code-reviewer
  Agent2   Unreal Engine C++ engineer               subagent: cpp-test-writer
  Agent3   Unity C# engineer                        subagent: unity-api-researcher
  Agent4   debugging and performance                subagent: log-analyzer
  Agent5   documentation and hand-offs              subagent: md-formatter

Hand-off notes between agents are written to  .gamecode\handoff\  in your project.
Plans from planning agents are written to      .gamecode\plans\

Uninstall:  Settings > Apps > GameCode > Uninstall
Skill credits: see skills\CREDITS.md
