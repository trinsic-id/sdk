#!/usr/bin/env bash

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "Building api-ruby sample project..."
(
  cd "$SCRIPT_DIR/samples/server"
  export BUNDLE_PATH="${BUNDLE_PATH:-vendor/bundle}" BUNDLE_DISABLE_SHARED_GEMS=true
  bundle install
  bundle exec ruby validator.rb
)
