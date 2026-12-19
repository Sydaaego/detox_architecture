#!/usr/bin/env bash
# Run as root on the chosen host after image verification. Never replaces existing services.
set -euo pipefail
umask 077
test "$(id -u)" = 0
image=hiling-review:4bb786a331df
test "$(docker image inspect --format '{{.Config.User}}' "$image")" = node
base="$(mktemp -d /run/hiling-review.XXXXXXXX)"
mkdir -m 700 "$base/bridge"
chown 1000:1000 "$base/bridge"
id=$(docker run --name "${base##*/}" -d --init --network none --read-only \
  --user 1000:1000 --security-opt no-new-privileges --cap-drop ALL \
  --memory 850m --cpus 1.5 --pids-limit 180 \
  --tmpfs /tmp:rw,exec,nosuid,nodev,size=350m,mode=1777 \
  --tmpfs /app/test-results:rw,noexec,nosuid,nodev,size=12m,uid=1000,gid=1000 \
  --mount "type=bind,src=$base/bridge,dst=/bridge" "$image")
for i in {1..60}; do
  if test -S "$base/bridge/review.sock" && test -s "$base/bridge/operator.html"; then
    origin=http://127.0.0.1:45831
    code() { curl --noproxy '*' -sS --max-time 5 --unix-socket "$base/bridge/review.sock" -o /dev/null -w '%{http_code}' "$origin$1"; }
    test "$(code /api/ready)" = 200
    test "$(code /channel)" = 403
    test "$(code /api/v1/plan)" = 401
    test "$(code /beta)" = 200
    echo "$base"
    exit 0
  fi
  test "$(docker inspect --format '{{.State.Running}}' "$id")" = true || break
  sleep 1
done
echo "Review failed to start, inspect container ${base##*/}" >&2
exit 1
