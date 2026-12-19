#!/bin/bash
set -euo pipefail
umask 077
export PATH="$HOME/runtime/bin:/usr/bin:/bin"
export HILING_STATE="$HOME/state" HILING_ORIGIN=https://129.101.114.225
cd "$HOME/release/web"
exec node scripts/pilot.mjs "$@"
