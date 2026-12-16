#!/usr/bin/env python3
"""Build a webOS .ipk with byte-level control over the archive layout.

webOS's pkgverifier is strict, so the package must match the layout produced
by the official packager exactly:
  - ar archive with space-padded member names (no trailing '/'), no symbol table
  - members in order: debian-binary ("2.0\\n"), control.tar.gz, data.tar.gz
  - POSIX ustar tarballs (magic "ustar\\x0000"), entries WITHOUT a "./" prefix
  - control file carries webOS-Package-Format-Version: 2

Usage: packaging/build_ipk.py [version] [output-dir]
"""
import gzip
import io
import json
import os
import stat
import sys
import tarfile
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APP_FILES = ["appinfo.json", "index.html", "repo.json", "css", "js", "assets"]


def ar_header(name, size):
    # BSD-style ar header: name space-padded (no '/'), zero mtime/uid/gid.
    return (
        name.ljust(16).encode()
        + b"0".ljust(12)          # mtime
        + b"0".ljust(6)           # uid
        + b"0".ljust(6)           # gid
        + b"100644".ljust(8)      # mode
        + str(size).encode().ljust(10)
        + b"`\n"
    )


def ar_archive(members):
    out = io.BytesIO()
    out.write(b"!<arch>\n")
    for name, body in members:
        out.write(ar_header(name, len(body)))
        out.write(body)
        if len(body) % 2:
            out.write(b"\n")
    return out.getvalue()


def ustar_tar_gz(entries):
    """entries: list of (arcname, fs_path or None for dir, mode). POSIX ustar, no ./ prefix."""
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w", format=tarfile.USTAR_FORMAT) as tf:
        for arcname, fs_path, mode in entries:
            ti = tarfile.TarInfo(arcname)
            ti.mtime = int(time.time())
            ti.uid = ti.gid = 0
            ti.uname = ti.gname = ""
            ti.mode = mode
            if fs_path is None:
                ti.type = tarfile.DIRTYPE
                tf.addfile(ti)
            else:
                ti.type = tarfile.REGTYPE
                ti.size = os.path.getsize(fs_path)
                with open(fs_path, "rb") as f:
                    tf.addfile(ti, f)
    raw = buf.getvalue()
    return gzip.compress(raw, compresslevel=9, mtime=0)


def collect_entries(base, rel=""):
    if os.path.isfile(base):
        return [(rel, base, 0o644)]
    entries = [(rel, None, 0o777)]
    for name in sorted(os.listdir(base)):
        child_rel = os.path.join(rel, name) if rel else name
        entries.extend(collect_entries(os.path.join(base, name), child_rel))
    return entries


def main():
    version = sys.argv[1] if len(sys.argv) > 1 else json.load(open(os.path.join(ROOT, "appinfo.json")))["version"]
    outdir = sys.argv[2] if len(sys.argv) > 2 else os.path.join(ROOT, "dist")
    appinfo = json.load(open(os.path.join(ROOT, "appinfo.json")))
    app_id = appinfo["id"]

    os.makedirs(outdir, exist_ok=True)

    control = (
        f"Package: {app_id}\n"
        f"Version: {version}\n"
        "Section: misc\n"
        "Priority: optional\n"
        "Architecture: all\n"
        "Maintainer: imclanker <nobody@example.com>\n"
        f"Description: {appinfo['appDescription']}\n"
        "webOS-Package-Format-Version: 2\n"
        "webOS-Packager-Version: 1.0.0\n"
    )
    control_tgz = ustar_tar_gz([("control", None, 0o666)])
    # write control via a temp dir so it goes through the same file path logic
    import tempfile
    with tempfile.TemporaryDirectory() as td:
        with open(os.path.join(td, "control"), "w") as f:
            f.write(control)
        control_tgz = ustar_tar_gz([("control", os.path.join(td, "control"), 0o666)])

    prefix = f"usr/palm/applications/{app_id}"
    data_entries = []
    # directory entries for the full prefix chain, like the official packager emits
    parts = prefix.split("/")
    for i in range(1, len(parts) + 1):
        data_entries.append(("/".join(parts[:i]), None, 0o777))
    for item in APP_FILES:
        src = os.path.join(ROOT, item)
        if not os.path.exists(src):
            continue
        data_entries.extend(collect_entries(src, os.path.join(prefix, item)))
    data_tgz = ustar_tar_gz(data_entries)

    ipk = ar_archive([
        ("debian-binary", b"2.0\n"),
        ("control.tar.gz", control_tgz),
        ("data.tar.gz", data_tgz),
    ])

    ipk_path = os.path.join(outdir, f"{app_id}_{version}_all.ipk")
    with open(ipk_path, "wb") as f:
        f.write(ipk)
    print(f"Built {ipk_path} ({len(ipk)} bytes)")


if __name__ == "__main__":
    main()
