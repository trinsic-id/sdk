#!/usr/bin/env bash

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

sdk_package=("$SCRIPT_DIR"/sdk/publish/trinsic-api-*.tgz)
if [[ ${#sdk_package[@]} -ne 1 || ! -f "${sdk_package[0]}" ]]; then
  echo "Build the checkout SDK first: run ./api-typescript/build-sdk.sh from the repository root" >&2
  exit 1
fi

echo "Building api-typescript sample project against the checkout SDK..."
(
  cd "$SCRIPT_DIR/samples/server"
  npm ci
  npm install --no-save "${sdk_package[0]}"
  npm run build
)
