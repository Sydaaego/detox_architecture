#!/bin/bash
set -euo pipefail
umask 077
export PATH="$HOME/runtime/bin:/usr/bin:/bin"
export NEXT_TELEMETRY_DISABLED=1 PRISMA_HIDE_UPDATE_MESSAGE=true
export NODE_OPTIONS=--max-old-space-size=480
cd "$HOME/release"
tar -xf /opt/hiling-pilot/app.tar
cd web
npm ci --no-fund --no-audit --fetch-retries=2
npm run build
cp -R public .next/standalone/
cp -R .next/static .next/standalone/.next/
test -s .next/standalone/server.js
if ! test -d "$HOME/state"; then
  HILING_STATE="$HOME/state" node scripts/pilot.mjs init
fi
echo 'Hiling build complete'
