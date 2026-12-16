#!/usr/bin/env python3
"""Generate the webOS app icons (80x80 and 130x130) as PNGs without external deps."""
import os
import struct
import zlib

BG = (22, 33, 62)        # #16213e
ACCENT = (79, 195, 247)  # #4fc3f7
WHITE = (232, 238, 247)


def write_png(path, size, pixels):
    raw = b""
    for y in range(size):
        raw += b"\x00" + bytes(pixels[y])
    def chunk(tag, data):
        c = struct.pack(">I", len(data)) + tag + data
        return c + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
    png = b"\x89PNG\r\n\x1a\n"
    png += chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0))
    png += chunk(b"IDAT", zlib.compress(raw, 9))
    png += chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(png)


def make_icon(size):
    px = [bytearray() for _ in range(size)]
    cx = cy = (size - 1) / 2.0
    radius = size * 0.46

    def in_rounded_rect(x, y, x0, y0, w, h, r):
        if x < x0 or y < y0 or x >= x0 + w or y >= y0 + h:
            return False
        for ccx, ccy in ((x0 + r, y0 + r), (x0 + w - r, y0 + r), (x0 + r, y0 + h - r), (x0 + w - r, y0 + h - r)):
            if (x - ccx) ** 2 + (y - ccy) ** 2 > r * r and (
                (ccx == x0 + r and x < ccx) or (ccx == x0 + w - r and x > ccx) or
                (ccy == y0 + r and y < ccy) or (ccy == y0 + h - r and y > ccy)):
                return False
        return True

    body = (size * 0.20, size * 0.36, size * 0.60, size * 0.30)  # camera body
    lens_r = size * 0.085
    dot_r = size * 0.016
    flash = (size * 0.24, size * 0.28, size * 0.12, size * 0.07)

    for y in range(size):
        row = px[y]
        for x in range(size):
            color = BG
            if (x - cx) ** 2 + (y - cy) ** 2 <= radius * radius:
                if in_rounded_rect(x, y, *body, size * 0.03):
                    color = WHITE
                elif (x - cx) ** 2 + (y - cy) ** 2 <= (lens_r + size * 0.012) ** 2:
                    color = ACCENT if (x - cx) ** 2 + (y - cy) ** 2 > lens_r * lens_r else BG
                elif (x - (cx + size * 0.20)) ** 2 + (y - (size * 0.315)) ** 2 <= dot_r ** 2:
                    color = (239, 83, 80)
                elif in_rounded_rect(x, y, *flash, size * 0.01):
                    color = ACCENT
            row.extend(color)
    return px


def main():
    out = os.path.join(os.path.dirname(__file__), "..", "assets")
    os.makedirs(out, exist_ok=True)
    for size in (80, 130):
        path = os.path.join(out, "icon%d.png" % size)
        write_png(path, size, make_icon(size))
        print("wrote", path)


if __name__ == "__main__":
    main()
