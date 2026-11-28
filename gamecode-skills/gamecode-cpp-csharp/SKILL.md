---
name: gamecode-cpp-csharp
description: GameCode house conventions for Unreal Engine C++ and Unity C# code. Use whenever writing, reviewing or refactoring C++ or C# game code.
---

# GameCode C++ / C# conventions

## Unreal Engine C++
- Prefixes: `U` (UObject), `A` (Actor), `F` (struct/value), `E` (enum), `I` (interface), `T` (template).
- Every UObject pointer member is a `UPROPERTY()` (`TObjectPtr<>`), so the GC tracks it.
- Expose to Blueprint deliberately: `UFUNCTION(BlueprintCallable, Category="...")`. Don't expose everything.
- Prefer components and subsystems over deep inheritance. Avoid `Tick` when timers or delegates will do.
- Networking: check `HasAuthority()` before changing replicated state. Validate server RPCs.
- Logging: declare a module log category (`DECLARE_LOG_CATEGORY_EXTERN`) and use `UE_LOG(LogMyModule, ...)`.
- Add module dependencies to `<Module>.Build.cs`, never by hacking include paths.

## Unity C#
- `[SerializeField] private` instead of public fields. Use PascalCase for public API and `_camelCase` for private fields.
- Cache `GetComponent` results in `Awake`. Never call `Find*` or `GetComponent` in `Update`.
- No allocations or LINQ in per-frame code paths. Pool spawned objects.
- Respect assembly definitions. Namespaces mirror folders.
- Use `async`/`await` with `Awaitable` / `UniTask` patterns. Never use `async void` outside event handlers.

## Both
- Small, surgical changes that match surrounding style (see the karpathy-guidelines skill).
- Every change has a verification step: a test, a build, or an observable in-editor result.
