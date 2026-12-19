#!/bin/bash
set -euo pipefail
umask 077
cd "$STATE_DIRECTORY"
mkdir -p runtime web deploy home
export HOME=$STATE_DIRECTORY/home
export PATH="$STATE_DIRECTORY/runtime/bin:/usr/bin:/bin"
export NEXT_TELEMETRY_DISABLED=1 NODE_OPTIONS=--max-old-space-size=480
export PRISMA_HIDE_UPDATE_MESSAGE=true
name=node-v24.21.0-linux-x64.tar.xz
if ! test -x runtime/bin/node; then
  curl -fsS --proto '=https' --retry 2 --max-time 120 "https://nodejs.org/dist/v24.21.0/$name" -o "$name"
  echo "fd8e59d5a511510f6a298afb548f18c7d2b1be404d8b4a27d94fbe49f56cb2d6  $name" | sha256sum -c -
  tar -xJf "$name" -C runtime --strip-components=1
fi
node -v
cd web
tar -xf /opt/hiling-review-4bb786a331df/review.tar
install -m 600 review.grants.sql ../deploy/grants.sql
sed -i "s|/bridge/|/run/hiling-review-4bb786a331df/|g" tests/beta-browser.mjs
npm ci --no-fund --no-audit --fetch-retries=1
npm run build
mkdir -p .next/standalone/public .next/standalone/.next/static
cp -R public/. .next/standalone/public/
cp -R .next/static/. .next/standalone/.next/static/
test -s .next/standalone/server.js
echo 'Build ready'
