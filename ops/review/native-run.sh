#!/bin/bash
set -euo pipefail
umask 077
export PATH="$STATE_DIRECTORY/runtime/bin:/usr/bin:/bin"
export HOME=$STATE_DIRECTORY/home
export NEXT_TELEMETRY_DISABLED=1 PRISMA_HIDE_UPDATE_MESSAGE=true
cd "$STATE_DIRECTORY/web"
exec node tests/beta-browser.mjs --preview
