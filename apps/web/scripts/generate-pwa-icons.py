#!/usr/bin/env python3
"""Render Deck's PWA icons from the geometry of ``public/icon.svg``.

The repository does not ship an image toolchain, so this script only uses the
Python standard library (zlib + struct) and is deterministic. Outputs:

  public/icons/icon-192.png            rounded, purpose=any
  public/icons/icon-512.png            rounded, purpose=any
  public/icons/icon-maskable-192.png   full-bleed, content inside the 80% safe zone
  public/icons/icon-maskable-512.png   full-bleed, content inside the 80% safe zone
  public/icons/apple-touch-icon.png    full-bleed 180x180 for iOS

Run from apps/web:

  python3 scripts/generate-pwa-icons.py
"""

from __future__ import annotations

import math
import struct
import zlib
from pathlib import Path

BG = (0x0B, 0x10, 0x12)
ACCENT = (0x46, 0xE6, 0xB6)
INNER_FILL_ALPHA = 0.18
UNIT = 32.0
OUTER_RADIUS = 11.0
OUTER_STROKE = 0.7
INNER_STROKE = 0.6
DOT_RADIUS = 1.6
DOT_CENTER = (16.0, 17.0)


def hexagon(cx: float, cy: float, radius: float) -> list[tuple[float, float]]:
    """Pointy-top hexagon, matching the SVG path starting at (16, 5)."""
    return [
        (cx + radius * math.cos(math.radians(-90 + index * 60)), cy + radius * math.sin(math.radians(-90 + index * 60)))
        for index in range(6)
    ]


OUTER = hexagon(16.0, 16.0, OUTER_RADIUS)
INNER = [(16.0, 11.0), (21.4, 14.0), (21.4, 20.0), (16.0, 23.0), (10.6, 20.0), (10.6, 14.0)]


def inside_polygon(px: float, py: float, polygon: list[tuple[float, float]]) -> bool:
    inside = False
    previous = polygon[-1]
    for current in polygon:
        x1, y1 = current
        x2, y2 = previous
        if (y1 > py) != (y2 > py) and px < (x2 - x1) * (py - y1) / (y2 - y1) + x1:
            inside = not inside
        previous = current
    return inside


def segment_distance(px: float, py: float, ax: float, ay: float, bx: float, by: float) -> float:
    dx, dy = bx - ax, by - ay
    if dx == 0.0 and dy == 0.0:
        return math.hypot(px - ax, py - ay)
    t = ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)
    t = max(0.0, min(1.0, t))
    return math.hypot(px - (ax + t * dx), py - (ay + t * dy))


def distance_to_polygon(px: float, py: float, polygon: list[tuple[float, float]]) -> float:
    distance = math.inf
    previous = polygon[-1]
    for current in polygon:
        distance = min(distance, segment_distance(px, py, previous[0], previous[1], current[0], current[1]))
        previous = current
    return distance


def inside_rounded_square(px: float, py: float, radius: float) -> bool:
    if px < 0.0 or px > UNIT or py < 0.0 or py > UNIT:
        return False
    corner_x = radius if px < radius else UNIT - radius if px > UNIT - radius else px
    corner_y = radius if py < radius else UNIT - radius if py > UNIT - radius else py
    if corner_x == px and corner_y == py:
        return True
    return math.hypot(px - corner_x, py - corner_y) <= radius


def mix(base: tuple[int, int, int], overlay: tuple[int, int, int], alpha: float) -> tuple[float, float, float]:
    return tuple(base[i] * (1.0 - alpha) + overlay[i] * alpha for i in range(3))


def sample(u: float, v: float, rounded: bool, content_scale: float) -> tuple[float, float, float, float] | None:
    """Return non-premultiplied RGBA for one sample in 32x32 SVG units."""
    if rounded:
        background = inside_rounded_square(u, v, 8.0)
    else:
        background = 0.0 <= u <= UNIT and 0.0 <= v <= UNIT
    if not background:
        return None

    color = [float(channel) for channel in BG]

    # Content is scaled about the centre; a maskable icon keeps the mark inside
    # the central 80% safe zone while the background stays full-bleed.
    cu = 16.0 + (u - 16.0) / content_scale
    cv = 16.0 + (v - 16.0) / content_scale

    if 10.0 <= cu <= 22.0 and 10.0 <= cv <= 24.0 and inside_polygon(cu, cv, INNER):
        color = list(mix(BG, ACCENT, INNER_FILL_ALPHA))

    if 4.0 <= cu <= 28.0 and 3.0 <= cv <= 29.0 and distance_to_polygon(cu, cv, OUTER) <= OUTER_STROKE:
        color = [float(channel) for channel in ACCENT]

    if 9.5 <= cu <= 22.5 and 9.5 <= cv <= 24.5 and distance_to_polygon(cu, cv, INNER) <= INNER_STROKE:
        color = [float(channel) for channel in ACCENT]

    if math.hypot(cu - DOT_CENTER[0], cv - DOT_CENTER[1]) <= DOT_RADIUS:
        color = [float(channel) for channel in ACCENT]

    return (color[0], color[1], color[2], 1.0)


def render(size: int, rounded: bool, content_scale: float, samples: int) -> bytes:
    step = UNIT / size
    rows = bytearray()
    for y in range(size):
        for x in range(size):
            red = green = blue = coverage = 0.0
            for sy in range(samples):
                for sx in range(samples):
                    u = (x + (sx + 0.5) / samples) * step
                    v = (y + (sy + 0.5) / samples) * step
                    pixel = sample(u, v, rounded, content_scale)
                    if pixel is None:
                        continue
                    red += pixel[0]
                    green += pixel[1]
                    blue += pixel[2]
                    coverage += 1.0
            total = samples * samples
            alpha = coverage / total
            if alpha <= 0.0:
                rows.extend((0, 0, 0, 0))
            else:
                rows.extend((
                    round(red / coverage),
                    round(green / coverage),
                    round(blue / coverage),
                    round(alpha * 255.0),
                ))
    return bytes(rows)


def resample(rgba: bytes, source: int, target: int) -> bytes:
    """Area-average RGBA pixels (premultiplied) when shrinking."""
    if source == target:
        return rgba
    scale = source / target
    rows = bytearray()
    for y in range(target):
        y0, y1 = int(y * scale), int((y + 1) * scale)
        for x in range(target):
            x0, x1 = int(x * scale), int((x + 1) * scale)
            red = green = blue = alpha = 0.0
            count = 0
            for sy in range(y0, y1):
                offset = sy * source * 4
                for sx in range(x0, x1):
                    index = offset + sx * 4
                    a = rgba[index + 3] / 255.0
                    red += rgba[index] * a
                    green += rgba[index + 1] * a
                    blue += rgba[index + 2] * a
                    alpha += a
                    count += 1
            if alpha <= 0.0:
                rows.extend((0, 0, 0, 0))
            else:
                rows.extend((
                    round(red / alpha),
                    round(green / alpha),
                    round(blue / alpha),
                    round(alpha / count * 255.0),
                ))
    return bytes(rows)


def chunk(tag: bytes, payload: bytes) -> bytes:
    return (
        struct.pack(">I", len(payload))
        + tag
        + payload
        + struct.pack(">I", zlib.crc32(tag + payload) & 0xFFFFFFFF)
    )


def write_png(path: Path, size: int, rgba: bytes) -> None:
    header = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    payload = b"".join(
        b"\x00" + rgba[y * size * 4:(y + 1) * size * 4]
        for y in range(size)
    )
    path.write_bytes(
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", header)
        + chunk(b"IDAT", zlib.compress(payload, 9))
        + chunk(b"IEND", b"")
    )


def main() -> None:
    output = Path(__file__).resolve().parent.parent / "public" / "icons"
    output.mkdir(parents=True, exist_ok=True)

    # Render masters once, then area-average to the requested sizes.
    rounded_512 = render(512, rounded=True, content_scale=1.0, samples=3)
    maskable_512 = render(512, rounded=False, content_scale=0.8, samples=3)

    write_png(output / "icon-512.png", 512, rounded_512)
    write_png(output / "icon-192.png", 192, resample(rounded_512, 512, 192))
    write_png(output / "icon-maskable-512.png", 512, maskable_512)
    write_png(output / "icon-maskable-192.png", 192, resample(maskable_512, 512, 192))
    # iOS applies its own mask; keep a small margin so the mark is not clipped.
    apple = render(360, rounded=False, content_scale=0.86, samples=3)
    write_png(output / "apple-touch-icon.png", 180, resample(apple, 360, 180))

    for png in sorted(output.glob("*.png")):
        print(f"[deck] wrote {png.relative_to(output.parent.parent)} ({png.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
