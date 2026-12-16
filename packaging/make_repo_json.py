#!/usr/bin/env python3
"""Emit repo.json, the Homebrew Channel custom-repository catalog for this app.

Users add the raw repo.json URL in Homebrew Channel: Settings -> Add repository.
Usage: packaging/make_repo_json.py > repo.json
"""
import json
import os
import sys


def main():
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    with open(os.path.join(root, "appinfo.json")) as f:
        appinfo = json.load(f)
    base = "https://raw.githubusercontent.com/imclanker/frigate-webos/main"
    repo = {
        "packages": [
            {
                "id": appinfo["id"],
                "title": appinfo["title"],
                "shortDescription": appinfo["appDescription"],
                "iconUri": base + "/assets/icon130.png",
                "manifestUrl": base + "/release/" + appinfo["id"] + ".manifest.json",
            }
        ]
    }
    json.dump(repo, sys.stdout, indent=2)
    sys.stdout.write("\n")


if __name__ == "__main__":
    main()
