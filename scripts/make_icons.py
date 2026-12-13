#!/usr/bin/env python3
"""生成游戏图标 (纯标准库, 无需 PIL): 深色底 + 棺材剪影 + 把手。"""
import zlib, struct, math, os

def png_write(path, w, h, pixels):
    def chunk(typ, data):
        c = typ + data
        return struct.pack(">I", len(data)) + c + struct.pack(">I", zlib.crc32(c) & 0xffffffff)
    raw = b""
    for y in range(h):
        raw += b"\x00" + bytes(pixels[y])
    png = (b"\x89PNG\r\n\x1a\n"
           + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
           + chunk(b"IDAT", zlib.compress(raw, 9))
           + chunk(b"IEND", b""))
    with open(path, "wb") as f:
        f.write(png)

def make_icon(size):
    # 棺材六边形 (俯视): 肩宽在上方 1/3 处
    W = H = size
    cx, cy = W / 2, H / 2
    s = size / 100.0
    #  coffin outline points (x, y) in 100x100 space
    pts = [(50, 8), (68, 26), (62, 92), (38, 92), (32, 26)]
    def inside(px, py):
        # point in polygon
        n = len(pts); c = False
        for i in range(n):
            x1, y1 = pts[i]; x2, y2 = pts[(i + 1) % n]
            if (y1 > py) != (y2 > py) and px < (x2 - x1) * (py - y1) / (y2 - y1) + x1:
                c = not c
        return c
    rows = []
    for y in range(H):
        row = bytearray()
        for x in range(W):
            # 背景: 深灰渐变 + 轻微噪点
            t = y / H
            bg = (int(16 + 10 * t), int(15 + 9 * t), int(18 + 11 * t))
            # 暗角
            dx, dy = (x - cx) / cx, (y - cy) / cy
            vig = 1 - 0.35 * min(1, dx * dx + dy * dy)
            px, py = x / s, y / s
            col = bg
            if inside(px, py):
                # 棺材木色 (带纵向渐变)
                tt = (py - 8) / 84.0
                wood = (int(122 - 30 * tt), int(88 - 24 * tt), int(52 - 14 * tt))
                # 边缘描边
                edge = any(not inside(px + ox, py + oy) for ox, oy in ((2.5, 0), (-2.5, 0), (0, 2.5), (0, -2.5)))
                if edge:
                    wood = (40, 28, 16)
                # 中线木纹
                if abs(px - 50) < 1.2:
                    wood = (int(wood[0] * 0.8), int(wood[1] * 0.8), int(wood[2] * 0.8))
                # 铁箍
                if 30 < py < 34 or 66 < py < 70:
                    wood = (58, 58, 64)
                col = wood
            row += bytes(max(0, min(255, int(c * vig))) for c in col)
        rows.append(row)
    return rows

os.makedirs(os.path.join(os.path.dirname(__file__), "..", "icons"), exist_ok=True)
base = os.path.join(os.path.dirname(__file__), "..", "icons")
for sz, name in ((192, "icon-192.png"), (512, "icon-512.png")):
    png_write(os.path.join(base, name), sz, sz, make_icon(sz))
    print("wrote", name)
# apple-touch-icon 用 192
png_write(os.path.join(base, "apple-touch-icon.png"), 192, 192, make_icon(192))
print("wrote apple-touch-icon.png")