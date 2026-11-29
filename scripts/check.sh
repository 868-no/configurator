#!/usr/bin/env bash
# Everything CI checks, with Docker as the only requirement:
# types, ESLint, Stylelint, knip, unit tests, the build, a dependency audit,
# the workflow (actionlint) and the end-to-end tests.
#   scripts/check.sh          all of it
#   scripts/check.sh quick    without the end-to-end tests
set -euo pipefail
repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$repo"
ACTIONLINT=rhysd/actionlint:1.7.12@sha256:b1934ee5f1c509618f2508e6eb47ee0d3520686341fec936f3b79331f9315667

[ node_modules/.package-lock.json -nt package-lock.json ] || NODE_NETWORK=host scripts/node.sh npm ci --no-audit --no-fund
NODE_NETWORK=host scripts/node.sh npm audit
scripts/node.sh npm run check
docker run --rm -v "$repo":/repo -w /repo "$ACTIONLINT" -color
[ "${1:-}" = quick ] || scripts/e2e.sh
echo "All checks passed."
