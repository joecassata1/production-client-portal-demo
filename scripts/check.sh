#!/usr/bin/env bash
# The repo's pass/fail gate: lint, types, tests, Worker build.
set -euo pipefail
cd "$(dirname "$0")/.."
npx eslint app lib test services scripts vitest.config.mts
npx tsc --noEmit -p .
npm test
npm run portal:build
