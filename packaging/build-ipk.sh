#!/bin/sh
# Build a webOS .ipk package from the app sources in this repository.
# Usage: packaging/build-ipk.sh [version]   (default version: from appinfo.json)
set -eu

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ID=$(python3 -c "import json;print(json.load(open('$ROOT/appinfo.json'))['id'])")
VERSION=$(python3 -c "import json;print(json.load(open('$ROOT/appinfo.json'))['version'])" 2>/dev/null || echo 1.0.0)
if [ "${1:-}" != "" ]; then VERSION="$1"; fi
OUT="${2:-$ROOT/dist}"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

mkdir -p "$OUT" "$WORK/data/usr/palm/applications/$ID" "$WORK/control"

# data payload: the app lives under /media/cryptofs/apps/usr/palm/applications/<id>
cp -R "$ROOT/appinfo.json" "$ROOT/index.html" "$ROOT/css" "$ROOT/js" "$ROOT/assets" \
  "$WORK/data/usr/palm/applications/$ID/"

cat > "$WORK/control/control" <<EOF
Package: $ID
Version: $VERSION
Section: misc
Priority: optional
Architecture: all
Maintainer: imclanker
Description: Frigate NVR client for LG webOS TVs: live views, events and recordings.
EOF

IPK="$OUT/${ID}_${VERSION}_all.ipk"
(cd "$WORK/data" && tar czf "$WORK/data.tar.gz" .)
(cd "$WORK/control" && tar czf "$WORK/control.tar.gz" .)
echo 2.0 > "$WORK/debian-binary"
ar rcs "$IPK" "$WORK/debian-binary" "$WORK/control.tar.gz" "$WORK/data.tar.gz"

echo "Built $IPK"
sha256sum "$IPK"
