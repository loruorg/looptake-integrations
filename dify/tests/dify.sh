#!/bin/sh
# Starts a small Dify Community Edition, installs the plugin in it and runs workflows with its tools
# against a real Looptake. It makes one image and one draft clip. Needs Docker and Python 3.10 or later. Dify
# opens on port 25000.
# Usage: dify.sh DIFY_CLI DIFY_VERSION PLUGIN_DAEMON_VERSION, with LOOPTAKE_API_KEY, LOOPTAKE_API_URL as a
# container reaches it, and the model IDs LOOPTAKE_IMAGE_MODEL and LOOPTAKE_VIDEO_MODEL.
# With KEEP=FILE the containers stay until FILE exists.
set -eu
cli=$(realpath "$1") version=$2 daemon=$3
cd "$(dirname "$0")"
work=$(mktemp -d)
net=looptake-dify
clean() {
  docker ps -aq --filter "network=$net" | xargs docker rm -f -v >/dev/null 2>&1 || true
  docker volume rm -f "$net" >/dev/null 2>&1 || true
  docker network rm "$net" >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap clean EXIT
clean
mkdir -p "$work"
"$cli" plugin package .. -o "$work/looptake.difypkg"

docker network create "$net" >/dev/null
run() { name=$1; shift; docker run -d --network "$net" --network-alias "$name" --name "$net-$name" --add-host host.docker.internal:host-gateway "$@" >/dev/null; }
run db --tmpfs /var/lib/postgresql/data -e POSTGRES_PASSWORD=test -e POSTGRES_DB=dify postgres:16-alpine
run redis redis:8-alpine redis-server --requirepass test
until docker exec "$net-db" pg_isready -q -h 127.0.0.1; do sleep 1; done
docker exec "$net-db" createdb -U postgres dify_plugin

common="-e DB_TYPE=postgresql -e DB_HOST=db -e DB_PORT=5432 -e DB_USERNAME=postgres -e DB_PASSWORD=test
  -e REDIS_HOST=redis -e REDIS_PORT=6379 -e REDIS_PASSWORD=test"
api="$common -e DB_DATABASE=dify -e SECRET_KEY=test -e CELERY_BROKER_URL=redis://:test@redis:6379/1
  -e PLUGIN_DAEMON_URL=http://plugins:5002 -e PLUGIN_DAEMON_KEY=server-key -e INNER_API_KEY_FOR_PLUGIN=inner-key
  -e CHECK_UPDATE_URL= -e MARKETPLACE_ENABLED=false -e PLUGIN_DAEMON_TIMEOUT=600
  -e CONSOLE_WEB_URL=http://localhost:25000 -e CONSOLE_API_URL=http://localhost:25000 -e APP_WEB_URL=http://localhost:25000
  -e FILES_URL=http://localhost:25000 -e INTERNAL_FILES_URL=http://api:5001
  -e STORAGE_TYPE=opendal -e OPENDAL_SCHEME=fs -e OPENDAL_FS_ROOT=/storage -v $net:/storage"
# The API saves the key of the credentials there, and the worker reads it.
docker run --rm -u 0 --entrypoint chmod -v "$net:/storage" "langgenius/dify-api:$version" 777 /storage
run api $api -e MODE=api -e MIGRATION_ENABLED=true "langgenius/dify-api:$version"
run plugins $common -e DB_DATABASE=dify_plugin -e SERVER_PORT=5002 -e SERVER_KEY=server-key \
  -e DIFY_INNER_API_URL=http://api:5001 -e DIFY_INNER_API_KEY=inner-key -e FORCE_VERIFYING_SIGNATURE=false \
  -e PLUGIN_REMOTE_INSTALLING_ENABLED=false -e PLUGIN_STORAGE_TYPE=local -e PLUGIN_STORAGE_LOCAL_ROOT=/app/storage \
  -e PLUGIN_WORKING_PATH=/app/storage/cwd "langgenius/dify-plugin-daemon:$daemon-local"
for _ in $(seq 150); do docker exec "$net-api" curl -sf -m 2 http://localhost:5001/health >/dev/null && break; sleep 2; done
run worker $api -e MODE=worker -e MIGRATION_ENABLED=false "langgenius/dify-api:$version"
run web -e CONSOLE_API_URL= -e APP_API_URL= "langgenius/dify-web:$version"
cat >"$work/nginx.conf" <<'CONF'
server {
  listen 80;
  client_max_body_size 100m;
  proxy_http_version 1.1;
  proxy_set_header Connection "";
  proxy_set_header Host $http_host;
  proxy_buffering off;
  proxy_read_timeout 1200s;
  location ~ ^/(console/api|api|v1|files)/ { proxy_pass http://api:5001; }
  location / { proxy_pass http://web:3000; }
}
CONF
run nginx -p 127.0.0.1:25000:80 -v "$work/nginx.conf:/etc/nginx/conf.d/default.conf:ro" nginx:alpine
until curl -sf -m 2 http://localhost:25000/console/api/system-features >/dev/null; do sleep 1; done

python3 dify.py http://localhost:25000 "$work/looptake.difypkg" || {
  for name in api worker plugins; do echo "== $name"; docker logs --tail 40 "$net-$name" 2>&1; done
  [ -n "${KEEP:-}" ] || exit 1
}
[ -z "${KEEP:-}" ] || until [ -e "$KEEP" ]; do sleep 2; done
