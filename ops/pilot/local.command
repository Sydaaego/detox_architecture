#!/bin/bash
set -euo pipefail
umask 077
cd "$(dirname "$0")/../../web"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
export HILING_STATE="$HOME/Library/Application Support/HilingPilot"
if ! test -s "$HILING_STATE/seed"; then
  echo 'Нет ключа пилота. Восстановите прежнее хранилище из копии.'
  exit 1
fi
if curl --noproxy '*' -fsS --max-time 2 http://127.0.0.1:45832/api/ready >/dev/null 2>&1; then
  echo 'Порт пилота уже занят. Проверьте запущенную копию.'
  exit 1
fi
echo 'После Ready откройте http://127.0.0.1:45832/beta или личное приглашение. Оставьте это окно открытым.'
if test -f "$HOME/.hiling-polza"; then export HILING_POLZA_FILE="$HOME/.hiling-polza"; fi
exec node scripts/pilot.mjs serve
