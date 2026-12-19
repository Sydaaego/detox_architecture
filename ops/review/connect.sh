#!/usr/bin/env bash
# Open or reconnect to the isolated, synthetic owner review. Never replace a live session.
set -euo pipefail
umask 077
host=${1:?Pass the known SSH alias of the review host}
[[ "$host" =~ ^[a-zA-Z0-9][a-zA-Z0-9.@_-]+$ ]] || exit 2
cd "$(dirname "$0")/../.."
name=hiling-review-4bb786a331df
directory=web/test-results/vps
mkdir -p "$directory"
git check-ignore -q "$directory/open.html"
temp=$(mktemp -d /private/tmp/hiling-session.XXXXXXXX)
control=$temp/socket
cleanup() {
  ssh -S "$control" -O exit "$host" >/dev/null 2>&1 || true
  if test -f "$temp/owned" && test -f "$directory/open.html" && cmp -s "$directory/open.html" "$temp/owned"; then
    unlink "$directory/open.html"
  fi
  if test -f "$temp/owned"; then unlink "$temp/owned"; fi
  rmdir "$temp" || true
}
trap cleanup EXIT
ssh -o StrictHostKeyChecking=yes -o ForwardAgent=no -o ExitOnForwardFailure=yes \
  -o ServerAliveInterval=20 -o ServerAliveCountMax=3 -o ControlPersist=no -fMN \
  -S "$control" -L "127.0.0.1:45831:/run/$name/review.sock" "$host"
ssh -S "$control" -o BatchMode=yes "$host" 'set -eu
name=hiling-review-4bb786a331df
if ! systemctl is-active --quiet "$name"; then bash "/opt/$name/native-service.sh" run >&2; fi
for i in {1..60}; do
  if test -S "/run/$name/review.sock" && test -s "/run/$name/operator.html"; then cat "/run/$name/operator.html"; exit 0; fi
  sleep 1
done
exit 1' > "$temp/owned"
grep -Eq 'href="http://127.0.0.1:45831/operator#[0-9a-f]{64}"' "$temp/owned"
curl --noproxy '*' -fsS --max-time 25 http://127.0.0.1:45831/api/health |grep -q '4bb786a331df-preview'
curl --noproxy '*' -fsS --max-time 25 http://127.0.0.1:45831/api/ready |grep -q '"ready"'
install -m 600 "$temp/owned" "$directory/open.html"
echo "Откройте $directory/open.html в браузере. Для отключения туннеля нажмите Ctrl+C."
while ssh -S "$control" -O check "$host" >/dev/null 2>&1; do
  sleep 30
  curl --noproxy '*' -fsS --max-time 25 http://127.0.0.1:45831/api/health >/dev/null || break
done
