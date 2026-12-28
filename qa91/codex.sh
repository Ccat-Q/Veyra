#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
exec systemd-run --quiet --pipe --wait -p PrivateNetwork=yes -p PrivateTmp=yes \
  -p ProtectSystem=strict -p ProtectHome=tmpfs -p DynamicUser=yes -p NoNewPrivileges=yes \
  -p "BindReadOnlyPaths=$PWD/engine.cjs:/run/veyra-check/engine.cjs $PWD/bridge.cjs:/run/veyra-check/bridge.cjs $PWD/telemetry.cjs:/run/veyra-check/telemetry.cjs $PWD/qa91/codex.cjs:/run/veyra-check/qa91/codex.cjs" \
  --setenv=VEYRA_CODEX_FIXTURE=1 /usr/bin/node /run/veyra-check/qa91/codex.cjs "$@"
