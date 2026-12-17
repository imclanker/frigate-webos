#!/usr/bin/env python3
"""Emit the Homebrew Channel manifest JSON for the built .ipk.

Usage: packaging/make_manifest.py <ipk-path> > <id>.manifest.json
The ipkUrl is relative so it always resolves next to this manifest in the
GitHub release's latest/download directory.
"""
import hashlib
import json
import os
import sys


def main():
    ipk_path = sys.argv[1]
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    with open(os.path.join(root, "appinfo.json")) as f:
        appinfo = json.load(f)
    with open(ipk_path, "rb") as f:
        digest = hashlib.sha256(f.read()).hexdigest()
    manifest = {
        "id": appinfo["id"],
        "version": appinfo["version"],
        "type": appinfo["type"],
        "title": appinfo["title"],
        "appDescription": appinfo["appDescription"],
        "iconUri": "https://raw.githubusercontent.com/imclanker/frigate-webos/main/assets/icon130.png",
        "sourceUrl": "https://github.com/imclanker/frigate-webos",
        "rootRequired": False,
        "ipkUrl": os.path.basename(ipk_path),
        "ipkHash": {"sha256": digest},
        "ipkSize": os.path.getsize(ipk_path),
    }
    json.dump(manifest, sys.stdout, indent=2)
    sys.stdout.write("\n")


if __name__ == "__main__":
    main()
