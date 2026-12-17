#!/usr/bin/env bash
set -euo pipefail

if ! command -v npx >/dev/null 2>&1; then
  echo "Error: npx is required but not found on PATH." >&2
  exit 1
fi

has_session_flag="false"
for arg in "$@"; do
  case "$arg" in
    --session|--session=*)
      has_session_flag="true"
      break
      ;;
  esac
done

# Use an installed CLI or the matching user cache before contacting npm.
cmd=(npx --yes --package @playwright/cli@0.1.25 playwright-cli)
if command -v playwright-cli >/dev/null 2>&1; then
  cmd=(playwright-cli)
else
  for package in "${npm_config_cache:-$HOME/.npm}"/_npx/*/node_modules/@playwright/cli; do
    [[ -f "$package/playwright-cli.js" && -f "$package/package.json" ]] || continue
    if node -e 'const p=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));process.exit(p.name==="@playwright/cli" && p.version==="0.1.25" ? 0 : 1)' "$package/package.json"; then
      cmd=(node "$package/playwright-cli.js")
      break
    fi
  done
fi
if [[ "${has_session_flag}" != "true" && -n "${PLAYWRIGHT_CLI_SESSION:-}" ]]; then
  cmd+=(--session "${PLAYWRIGHT_CLI_SESSION}")
fi
cmd+=("$@")

exec "${cmd[@]}"
