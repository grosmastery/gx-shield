"""Генерує іконки GX Shield (щит із неоновою рамкою) без сторонніх бібліотек."""
import math
import struct
import zlib
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "extension" / "icons"
BG = (15, 13, 20)
RED = (250, 30, 78)
WHITE = (255, 255, 255)


TOP, BOTTOM, HALF, CORNER = -0.74, 0.86, 0.76, 0.24
BORDER = 0.15
RING = [(BORDER * math.cos(a), BORDER * math.sin(a)) for a in
        (i * math.pi / 8 for i in range(16))]


def inside(x, y):
    """Щит: заокруглені верхні кути, боки плавно сходяться до м'якого заокругленого низу."""
    if y < TOP or y > BOTTOM:
        return False
    ax = abs(x)
    # верхні заокруглені кути
    if y < TOP + CORNER and ax > HALF - CORNER:
        return (ax - (HALF - CORNER)) ** 2 + (y - (TOP + CORNER)) ** 2 <= CORNER ** 2
    split = -0.05
    if y <= split:
        return ax <= HALF
    # плавний перехід: дотична на стику горизонтальна, низ заокруглений
    t = (y - split) / (BOTTOM - split)
    half = HALF * (1 - t ** 2.2) ** 0.62
    return ax <= half


def pixel(size, px, py):
    ss = 4  # суперсемплінг для згладжування
    acc = [0.0, 0.0, 0.0, 0.0]
    for sx in range(ss):
        for sy in range(ss):
            x = ((px + (sx + 0.5) / ss) / size) * 2 - 1
            y = ((py + (sy + 0.5) / ss) / size) * 2 - 1
            # фон — заокруглений квадрат
            r = 0.38
            qx, qy = max(abs(x) - (1 - r), 0), max(abs(y) - (1 - r), 0)
            if qx * qx + qy * qy > r * r:
                continue
            col = BG
            if inside(x, y):
                col = RED
                # внутрішня частина — точки, віддалені від краю більше ніж на BORDER
                if all(inside(x + dx, y + dy) for dx, dy in RING):
                    col = BG
                    # «заборонна» смуга всередині щита (з заокругленими кінцями)
                    bx, by = max(abs(x) - 0.27, 0), y + 0.02
                    if bx * bx + by * by < 0.105 ** 2:
                        col = WHITE
            acc[0] += col[0]
            acc[1] += col[1]
            acc[2] += col[2]
            acc[3] += 255
    n = ss * ss
    a = acc[3] / n
    if a == 0:
        return (0, 0, 0, 0)
    k = 255 / acc[3]
    return (int(acc[0] * k), int(acc[1] * k), int(acc[2] * k), int(a))


def png(size):
    raw = b""
    for py in range(size):
        raw += b"\x00" + b"".join(bytes(pixel(size, px, py)) for px in range(size))

    def chunk(tag, data):
        c = struct.pack(">I", len(data)) + tag + data
        return c + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))


OUT.mkdir(parents=True, exist_ok=True)
for s in (16, 32, 48, 128):
    (OUT / f"icon{s}.png").write_bytes(png(s))
    print("icon", s)
