#!/bin/sh
# Build a webOS .ipk package from the app sources in this repository.
# Usage: packaging/build-ipk.sh [version] [output-dir]
set -eu
cd "$(dirname "$0")/.."
exec python3 packaging/build_ipk.py "$@"
