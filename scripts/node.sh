#!/usr/bin/env bash
# Run Node tooling inside a pinned image so the host needs only Docker.
#   scripts/node.sh npm install
#   NODE_PORTS=5173:5173 scripts/node.sh npm run dev
set -euo pipefail
repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
image="${NODE_IMAGE:-node:22.21.1-bookworm}"
tty_flag=()
[ -t 1 ] && tty_flag=(-t)
cache=868configurator-node-cache
# A fresh named volume is root-owned: hand it to the calling user first.
docker run --rm -v "$cache":/cache "$image" sh -c "chown $(id -u):$(id -g) /cache"
exec docker run --rm -i "${tty_flag[@]}" \
  -u "$(id -u):$(id -g)" \
  -e HOME=/tmp/home -e npm_config_cache=/cache/npm \
  -v "$cache":/cache \
  -v "$repo":/src -w /src \
  --network "${NODE_NETWORK:-bridge}" \
  ${NODE_PORTS:+-p "$NODE_PORTS"} \
  "$image" "$@"
