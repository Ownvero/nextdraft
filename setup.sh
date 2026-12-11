#!/usr/bin/env bash
# macOS and Linux entry point; the real setup is cross-platform (scripts/setup.mjs).
# Windows: double-click setup.cmd instead.
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
umask 077
if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
  echo "[x] Node.js 24 LTS and its bundled npm are recommended. Install them from https://nodejs.org."
  exit 1
fi
exec node scripts/setup.mjs "$@"
