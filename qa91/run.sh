#!/bin/bash
set -euo pipefail
HERE=$(cd -- "$(dirname -- "$0")" && pwd -P)
exec systemd-run --quiet --wait --pipe -p PrivateNetwork=yes -p PrivateTmp=yes -p ProtectSystem=strict -p ProtectKernelTunables=yes -p NoNewPrivileges=yes -p LimitCORE=0 -p "ReadWritePaths=$HERE" /usr/bin/node "$HERE/runner.cjs" "$@"
