#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
pin=bc9c84b33321985b94bbaec29bdab6544c9f7ae3
repo=https://github.com/traceroot-ai/personal-agent-bench.git
upstream=benchmark/upstream
runtime=benchmark/runtime

blocked() { echo "Benchmark blocked: $*" >&2; exit 1; }
docker info >/dev/null || blocked 'docker info failed. Install Docker and start the daemon on a dedicated worker.'
docker compose version >/dev/null || blocked 'Docker Compose is required.'
for bin in git make uv; do
  command -v "$bin" >/dev/null || blocked "$bin is required."
done
[[ -x node_modules/.bin/esbuild ]] || blocked 'Run npm ci first.'

if [[ ! -e "$upstream" ]]; then
  git clone --no-checkout "$repo" "$upstream"
  git -C "$upstream" checkout --detach "$pin"
fi
[[ -d "$upstream/.git" && "$(git -C "$upstream" remote get-url origin)" == "$repo" &&
   "$(git -C "$upstream" rev-parse HEAD)" == "$pin" &&
   -z "$(git -C "$upstream" status --porcelain)" ]] ||
  blocked "Expected a clean $repo checkout at $pin. Not overwriting $upstream."

uv tool install --python 3.12 harbor==0.27.0
export PATH="$(uv tool dir --bin):$PATH"
[[ "$(harbor --version)" == 0.27.0 ]] || blocked 'Expected Harbor 0.27.0.'
mkdir -p "$runtime"
image=$(docker image inspect bayline-world:1.0 --format '{{.Id}}' 2>/dev/null || true)
if [[ -z "$image" || ! -f "$runtime/image-id" || ! -f "$runtime/upstream-pin" ||
      "$(<"$runtime/image-id")" != "$image" || "$(<"$runtime/upstream-pin")" != "$pin" ]]; then
  make -C "$upstream" image WORLD_IMAGE=bayline-world:1.0
  docker image inspect bayline-world:1.0 --format '{{.Id}}' > "$runtime/image-id"
  printf '%s\n' "$pin" > "$runtime/upstream-pin"
fi
container=$(docker create node:24.20.0-bookworm-slim)
trap 'docker rm "$container" >/dev/null' EXIT
docker cp "$container:/usr/local/bin/node" "$runtime/node"
node_modules/.bin/esbuild benchmark/adapter/bridge.ts --bundle --platform=node \
  --target=node24 --format=cjs --outfile="$runtime/bridge.bundle"
