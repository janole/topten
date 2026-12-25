#!/usr/bin/env bash
# Runs the Compose setup behind a real Traefik on this machine: the contract tests through it, the
# rate limit, the container's hardening, and a restore from a backup. Leaves nothing behind.
set -euo pipefail
cd "$(dirname "$0")/.."

port=3958
network=topten-check
project=topten-check
backups=$(mktemp -d)
chmod 777 "$backups"
env_file=$(mktemp)
cat > "$env_file" <<EOF
TOPTEN_SECRET=$(openssl rand -hex 32)
TOPTEN_HOST=127.0.0.1
TOPTEN_ORIGINS=https://game.example
TOPTEN_BACKUP_DIR=$backups
TRAEFIK_NETWORK=$network
TRAEFIK_CERTRESOLVER=none
EOF
compose() { docker compose --project-name "$project" --env-file "$env_file" "$@"; }
clean_up() {
    compose down --volumes --timeout 5 >/dev/null 2>&1 || true
    docker rm --force topten-check-traefik >/dev/null 2>&1 || true
    docker network rm "$network" >/dev/null 2>&1 || true
    rm -rf "$backups" "$env_file" || true
}
trap clean_up EXIT
fail() { echo "FAILED: $*" >&2; exit 1; }
# Traefik serves its own self-signed certificate here.
status() { curl --insecure --silent --output /dev/null --write-out '%{http_code}' "$@"; }
until_ok() {
    for _ in $(seq 60); do
        if [ "$(status "https://127.0.0.1:$port/health")" = 200 ]; then return; fi
        sleep 1
    done
    docker logs topten-check-traefik 2>&1 | tail -20 >&2
    compose logs >&2
    fail "the service never became reachable through Traefik"
}
count() { compose exec -T topten node src/admin.ts list test 2 | tail -1; }

docker network create "$network" >/dev/null
docker run --detach --name topten-check-traefik --network "$network" --publish "127.0.0.1:$port:443" \
    --volume /var/run/docker.sock:/var/run/docker.sock:ro traefik:v3.6 \
    --providers.docker=true --providers.docker.exposedbydefault=false \
    --providers.docker.constraints="Label(\`com.docker.compose.project\`,\`$project\`)" \
    --entrypoints.websecure.address=:443 --accesslog=true >/dev/null
compose up --detach --build --quiet-pull
until_ok
echo "ok: reachable through Traefik"

NODE_TLS_REJECT_UNAUTHORIZED=0 TOPTEN_URL="https://127.0.0.1:$port" TOPTEN_TEST_ORIGIN=https://game.example \
    node --disable-warning=Warning --test test/contract.test.ts
echo "ok: contract tests"

limited=0
for _ in $(seq 40); do
    if [ "$(status --request POST --data '{}' "https://127.0.0.1:$port/v1/runs")" = 429 ]; then limited=$((limited + 1)); fi
done
[ "$limited" -gt 0 ] || fail "40 posts in a row were never limited"
echo "ok: $limited of 40 quick posts got a 429"
# An unrouted request does show up, so the log itself works.
status "https://localhost:$port/logged" >/dev/null
docker logs topten-check-traefik 2>&1 | grep -q '"GET /logged' || fail "Traefik's access log isn't on, so this checks nothing"
if docker logs topten-check-traefik 2>&1 | grep -q '/v1/'; then fail "Traefik logged a request"; fi
echo "ok: no access log"

[ "$(compose exec -T topten id -u)" = 1000 ] || fail "not running as user 1000"
if compose exec -T topten touch /app/x 2>/dev/null; then fail "the root filesystem is writable"; fi
echo "ok: non-root on a read-only filesystem"

# The backup from the start is empty. Take a fresh one, lose everything, and bring it back.
backup=/backups/$(basename "$(ls "$backups"/topten-*.sqlite)")
compose exec -T topten rm "$backup"
compose restart topten >/dev/null 2>&1
until_ok
before=$(count)
case "$before" in "0 runs"*|*" 0 with a recording") fail "the scores and recordings didn't survive a restart: $before";; esac
compose down --volumes --timeout 5 >/dev/null 2>&1
compose run --rm --no-deps -T topten node src/admin.ts restore "$backup"
compose up --detach >/dev/null 2>&1
until_ok
[ "$(count)" = "$before" ] || fail "$before before, $(count) after the restore"
echo "ok: $before survived a restart and a restore into a fresh volume"
