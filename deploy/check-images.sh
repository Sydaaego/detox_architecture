#!/usr/bin/env bash
# Test only disposable containers on a network with no published ports.
set -euo pipefail
suffix=$(openssl rand -hex 6)
network=hiling-$suffix
db=pg-$suffix
restore=restore-$suffix
app=app-$suffix
ownerPass=$(openssl rand -hex 24)
webPass=$(openssl rand -hex 24)
export POSTGRES_PASSWORD=$(openssl rand -hex 24)
docker network create --internal "$network"
cleanup() {
  docker rm -fv "$app" "$db" "$restore" >/dev/null 2>&1 || true
  docker network rm "$network" >/dev/null
}
trap cleanup EXIT
wait_pg() {
  for i in {1..60}; do
    if docker exec "$1" pg_isready -q -h 127.0.0.1 -U postgres; then return; fi
    sleep 1
  done
  echo 'Postgres not ready' >&2
  exit 1
}
assert_status() {
  docker exec "$app" node -e "Promise.all(['/api/health','/api/ready'].map(p=>fetch('http://127.0.0.1:3000'+p).then(r=>r.status))).then(s=>require('node:assert/strict').deepEqual(s,[200,$1]))"
  echo "health 200 ready $1"
}
for instance in "$db" "$restore"; do
  docker run -d --name "$instance" --network "$network" -e POSTGRES_PASSWORD postgres:18
  wait_pg "$instance"
  docker exec -i "$instance" psql -U postgres -v ON_ERROR_STOP=1 <<SQL
CREATE ROLE hiling_owner LOGIN PASSWORD '$ownerPass' NOSUPERUSER;
CREATE ROLE hiling_web LOGIN PASSWORD '$webPass' NOSUPERUSER;
CREATE DATABASE hiling OWNER hiling_owner;
SQL
done
export DATABASE_URL="postgresql://hiling_owner:$ownerPass@$db:5432/hiling"
docker run --rm --network "$network" -e DATABASE_URL hiling-migrate:ci
admin_sql() {
  docker exec -i "$db" psql -d hiling -U postgres -v ON_ERROR_STOP=1 "$@"
}
admin_sql < "$(dirname "$0")/grants.sql"
export DATABASE_URL="postgresql://hiling_web:$webPass@$db:5432/hiling"
docker run -d --name "$app" --network "$network" --read-only --tmpfs /tmp --tmpfs /app/.next/cache:uid=1000,gid=1000 --cap-drop ALL --security-opt no-new-privileges -e DATABASE_URL -e HILING_BUILD=ci hiling-web:ci
test "$(docker exec "$app" id -u)" -ne 0
wait_app() {
  for i in {1..40}; do
    if test "$(docker inspect -f '{{.State.Health.Status}}' "$app")" = healthy; then return; fi
    sleep 1
  done
  echo 'Runtime failed health check' >&2
  exit 1
}
wait_app
assert_status 200
admin_sql -c 'REVOKE INSERT ON "Outbox" FROM hiling_web'
assert_status 503
admin_sql -c 'GRANT INSERT ON "Outbox" TO hiling_web'
assert_status 200
test "$(admin_sql -Atc 'SELECT count(*) FROM "Outbox"')" = 0
admin_sql <<'SQL'
SET ROLE hiling_web;
INSERT INTO "Outbox" ("id","topic","entityId","revision") VALUES (gen_random_uuid(), $$verify$$, gen_random_uuid(), 1);
SQL
docker stop -t 10 "$db"
assert_status 503
docker start "$db"
wait_pg "$db"
assert_status 200
docker restart "$app"
wait_app
assert_status 200
docker exec "$db" pg_dump -U postgres -Fc hiling | docker exec -i "$restore" pg_restore -U postgres -d hiling --exit-on-error
test "$(docker exec "$restore" psql -U hiling_web -d hiling -Atc 'SELECT count(*) FROM "Outbox" WHERE topic=$$verify$$')" = 1
test "$(docker exec "$restore" psql -U hiling_web -d hiling -Atc "SELECT has_schema_privilege('public','CREATE') OR has_table_privilege('public.\"_prisma_migrations\"','UPDATE')")" = f
echo 'Verified separate roles, non-root, database outage, restart and restore into a second PostgreSQL 18 cluster'
