#!/bin/sh
# Installs the package in one version of Activepieces and runs flows against a real Looptake. Needs Docker.
# It makes one image, one draft clip and one recording, which cost a few cents at the providers.
# Usage: run.sh VERSION [PORT], with LOOPTAKE_API_KEY, and LOOPTAKE_API_URL as the container reaches it.
# LOOPTAKE_IMAGE_MODEL, LOOPTAKE_VIDEO_MODEL and LOOPTAKE_SPEECH_MODEL are model IDs of that server.
# The trigger test opens a public tunnel (ssh to pinggy.io) that lets only webhook deliveries through.
# With KEEP=FILE the container and the tunnel stay until FILE exists.
set -eu
cd "$(dirname "$0")/.."
version=$1 port=${2:-8093} name=looptake-activepieces
folder=$(mktemp -d)
. ../tools/tunnel.sh
trap 'close_tunnel; docker rm -fv "$name" >/dev/null 2>&1; rm -rf "$folder"' EXIT
docker rm -fv "$name" >/dev/null 2>&1 || true
open_tunnel "$port" /api/v1/webhooks/ "$folder"
docker run -d --name "$name" -p "127.0.0.1:$port:80" --add-host host.docker.internal:host-gateway \
  -e AP_DB_TYPE=PGLITE -e AP_REDIS_TYPE=MEMORY -e AP_EXECUTION_MODE=UNSANDBOXED -e AP_TELEMETRY_ENABLED=false \
  -e AP_FRONTEND_URL="$public" -e AP_ENCRYPTION_KEY="$(openssl rand -hex 16)" -e AP_JWT_SECRET="$(openssl rand -hex 32)" \
  "ghcr.io/activepieces/activepieces:$version" >/dev/null

# The package that npm gets.
npm pack --silent --pack-destination "$folder" >/dev/null

for _ in $(seq 180); do
  curl -sf -m 5 "http://127.0.0.1:$port/api/v1/flags" | grep -q '{' && break
  [ "$(docker inspect -f '{{.State.Running}}' "$name")" = true ] || break
  sleep 1
done
node test/e2e.mjs "http://127.0.0.1:$port" "$folder"/*.tgz || { docker logs "$name" 2>&1 | grep -v '"level":"info"' | tail -30 | cut -c1-600; [ -n "${KEEP:-}" ] || exit 1; }
[ -z "${KEEP:-}" ] || until [ -e "$KEEP" ]; do sleep 2; done
