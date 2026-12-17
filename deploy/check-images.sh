#!/usr/bin/env bash
# CI-only disposable containers. Nothing published.
set -euo pipefail
suffix=$(openssl rand -hex 6)
network=hiling-$suffix
db=pg-$suffix
app=app-$suffix
password=$(openssl rand -hex 24)
export DATABASE_URL="postgresql://postgres:$password@$db:5432/postgres"
docker network create "$network"
cleanup() {
  docker rm -fv "$app" "$db" >/dev/null 2>&1 || true
  docker network rm "$network" >/dev/null
}
trap cleanup EXIT
docker run -d --name "$db" --network "$network" -e POSTGRES_PASSWORD="$password" postgres:18
for i in {1..60}; do
  if docker exec "$db" pg_isready -h 127.0.0.1 -U postgres; then break; fi
  sleep 1
done
docker run --rm --network "$network" -e DATABASE_URL hiling-migrate:ci
docker run -d --name "$app" --network "$network" --read-only --tmpfs /tmp --tmpfs /app/.next/cache:uid=1000,gid=1000 --cap-drop ALL --security-opt no-new-privileges -e DATABASE_URL -e HILING_BUILD=ci hiling-web:ci
test "$(docker exec "$app" id -u)" -ne 0
for i in {1..30}; do
  if test "$(docker inspect -f '{{.State.Health.Status}}' "$app")" = healthy; then break; fi
  sleep 1
done
test "$(docker inspect -f '{{.State.Health.Status}}' "$app")" = healthy
docker stop -t 10 "$db"
docker exec "$app" node -e "Promise.all(['/api/health','/api/ready'].map(p=>fetch('http://127.0.0.1:3000'+p).then(r=>r.status))).then(s=>require('node:assert/strict').deepEqual(s,[200,503]))"
docker start "$db"
for i in {1..30}; do
  if docker exec "$db" pg_isready -h 127.0.0.1 -U postgres; then break; fi
  sleep 1
done
docker exec "$app" node -e "fetch('http://127.0.0.1:3000/api/ready').then(r=>require('node:assert/strict').equal(r.status,200))"
docker exec "$db" psql -U postgres -v ON_ERROR_STOP=1 -c 'INSERT INTO "Outbox" ("id","topic","entityId","revision") VALUES (gen_random_uuid(), $$verify$$, gen_random_uuid(), 1)'
docker exec "$db" createdb -U postgres restored
docker exec "$db" pg_dump -U postgres -Fc postgres | docker exec -i "$db" pg_restore -U postgres -d restored --exit-on-error
test "$(docker exec "$db" psql -U postgres -d restored -Atc 'SELECT count(*) FROM "Outbox" WHERE topic=$$verify$$')" = 1
echo 'Verified non-root, database outage, recovery and restore'
