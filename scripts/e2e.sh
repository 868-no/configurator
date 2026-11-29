#!/usr/bin/env bash
# End-to-end tests in the Playwright image that matches @playwright/test, so
# the host needs only Docker. Builds the site first; extra arguments go to
# `playwright test` (for example: scripts/e2e.sh --project desktop).
set -euo pipefail
repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
version="$(sed -n 's/.*"@playwright\/test": "\(.*\)".*/\1/p' "$repo/package.json")"
"$repo/scripts/node.sh" npm run build
exec docker run --rm --ipc=host \
  -u "$(id -u):$(id -g)" -e HOME=/tmp/home -e CI="${CI:-}" \
  -v "$repo":/src -w /src \
  "mcr.microsoft.com/playwright:v$version-noble" npx playwright test "$@"
