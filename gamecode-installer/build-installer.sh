#!/usr/bin/env bash
# Builds GameCode-Setup.exe (Inno Setup 6). Run from Git Bash after:
#   1) bun gamecode-tools/encrypt-prompts.ts
#   2) cd packages/cli && bun run build -- --single --skip-install --skip-web-ui
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
repo="$here/.."
python_installer="python-3.12.10-amd64.exe"
mkdir -p "$here/redist"
[ -f "$here/redist/$python_installer" ] || curl -fL --retry 5 -o "$here/redist/$python_installer" \
  "https://www.python.org/ftp/python/3.12.10/$python_installer"
rm -rf "$here/payload" && mkdir -p "$here/payload"
cp "$repo/packages/cli/dist/cli-windows-x64/bin/gamecode.exe" "$here/payload/"
cp "$repo/gamecode-dist/prompts.enc" "$here/payload/"
cp -r "$repo/gamecode-skills" "$here/payload/skills"
cp "$here/README.txt" "$here/payload/README.txt"
MSYS2_ARG_CONV_EXCL="*" "$LOCALAPPDATA/Programs/Inno Setup 6/ISCC.exe" /Q "$(cygpath -w "$here/gamecode.iss")"
ls -la "$here/Output"
