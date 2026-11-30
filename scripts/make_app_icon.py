"""make_app_icon.py - the overlays' app icon: one Hangul letter on the blue rounded square of 망호 스캐너's icon
(user 2026-11-30: 망 · 숙 · 모 - the same shape for every app). Measured from mangho-scanner/assets/icon.png:

    square   #2F78C4 (47, 120, 196), edges at 0.5 and 255.5 of 256 (half-covered edge pixels), corner radius 56
    letter   white, Malgun Gothic Bold (C:/Windows/Fonts/malgunbd.ttf) at 143 px of 256, its ink centred on (131.5, 135)

Drawn at 4x and scaled down (Lanczos): icon.png 256, tray@2x.png 32, tray.png 16, icon.ico 16-256 (what the
release build gives the exe). --check draws 망 and compares it with the scanner's icon.

    python scripts/make_app_icon.py 모 assets            # -> assets/icon.png, tray.png, tray@2x.png, icon.ico
    python scripts/make_app_icon.py --check ../mangho-scanner/assets/icon.png
    python scripts/make_app_icon.py --sheet out.png 망 숙 모   # the letters side by side at 256 / 32 / 16
"""
import os
import sys

from PIL import Image, ImageDraw, ImageFont

BLUE = (47, 120, 196, 255)
FONT = "C:/Windows/Fonts/malgunbd.ttf"
SCALE = 4                      # drawn at 4x 256
INSET, RADIUS, SIZE, CENTER = 0.5, 56, 143, (131.5, 135)


def big(ch):
    """The icon at 1024 px."""
    n = 256 * SCALE
    im = Image.new("RGBA", (n, n), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle([INSET * SCALE, INSET * SCALE, (256 - INSET) * SCALE - 1, (256 - INSET) * SCALE - 1], radius=RADIUS * SCALE, fill=BLUE)
    if not ch:
        return im                                     # the square alone (small16 puts its own letter on it)
    font = ImageFont.truetype(FONT, SIZE * SCALE)
    probe = Image.new("L", (n, n))
    ImageDraw.Draw(probe).text((0, 0), ch, font=font, fill=255)
    x0, y0, x1, y1 = probe.getbbox()                 # the letter's ink, drawn at (0, 0)
    cx, cy = CENTER[0] * SCALE, CENTER[1] * SCALE
    d.text((cx - (x0 + x1) / 2, cy - (y0 + y1) / 2), ch, font=font, fill=(255, 255, 255, 255))
    return im


# 16 px: a scaled-down letter blurs (숙 most), so the letter is drawn by hand there - one white pixel per X on the
# scaled-down square, as the scanner's own tray.png does (its 망 was hand-made too)
HAND16 = {
    "숙": [
        ".......X........",
        "......X.X.......",
        ".....X...X......",
        "....X.....X.....",
        "...XXXXXXXXX....",
        ".......X........",
        "....XXXXXXX.....",
        "..........X.....",
        "..........X.....",
        "..........X.....",
    ],
    "모": [
        "....XXXXXXX.....",
        "....X.....X.....",
        "....X.....X.....",
        "....X.....X.....",
        "....XXXXXXX.....",
        ".......X........",
        ".......X........",
        "..XXXXXXXXXXX...",
    ],
}


def small16(ch):
    rows = HAND16.get(ch)
    if not rows:
        return None
    blank = big("").resize((16, 16), Image.LANCZOS)
    px = blank.load()
    top = (16 - len(rows)) // 2 + (len(rows) % 2 == 0)      # centred, a row lower when it cannot be exact
    for y, row in enumerate(rows):
        for x, c in enumerate(row):
            if c == "X":
                px[x, top + y] = (255, 255, 255, 255)
    return blank


def sizes(ch):
    b = big(ch)
    out = {s: b.resize((s, s), Image.LANCZOS) for s in (256, 32, 16)}
    hand = small16(ch)
    if hand is not None:
        out[16] = hand
    return out


def write(ch, out):
    os.makedirs(out, exist_ok=True)
    s = sizes(ch)
    s[256].save(os.path.join(out, "icon.png"))
    s[32].save(os.path.join(out, "tray@2x.png"))
    s[16].save(os.path.join(out, "tray.png"))
    s[256].save(os.path.join(out, "icon.ico"), sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
    print("%s -> %s (icon.png 256, tray@2x.png 32, tray.png 16, icon.ico)" % (ch, out))


def check(ref):
    a = sizes("망")[256].convert("RGBA")
    b = Image.open(ref).convert("RGBA")
    pa, pb = a.load(), b.load()
    diff = sum(1 for y in range(256) for x in range(256) if max(abs(pa[x, y][i] - pb[x, y][i]) for i in range(4)) > 64)
    print("망 vs %s: %d of 65536 px differ by more than 64 (%.2f%%)" % (ref, diff, 100.0 * diff / 65536))
    return diff


def sheet(out, letters):
    """The letters side by side at 256 / 32 / 16 (the small ones also at 4x, pixelated, to judge them)."""
    pad = 16
    cell = 256 + 2 * pad
    im = Image.new("RGBA", (cell * len(letters), cell * 2 + 40), (40, 44, 52, 255))
    real = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'mangho-scanner', 'assets')
    for k, ch in enumerate(letters):
        s = sizes(ch)
        if ch == '망' and os.path.exists(os.path.join(real, 'tray.png')):     # the scanner's own files, as they are
            s = {256: Image.open(os.path.join(real, 'icon.png')).convert('RGBA'), 32: Image.open(os.path.join(real, 'tray@2x.png')).convert('RGBA'),
                 16: Image.open(os.path.join(real, 'tray.png')).convert('RGBA')}
        x = k * cell + pad
        im.alpha_composite(s[256], (x, pad))
        im.alpha_composite(s[32], (x, cell + pad))
        im.alpha_composite(s[16], (x + 48, cell + pad + 8))
        im.alpha_composite(s[32].resize((128, 128), Image.NEAREST), (x + 72, cell + pad))
        im.alpha_composite(s[16].resize((64, 64), Image.NEAREST), (x + 72 + 136, cell + pad))
    im.save(out)
    print("sheet -> %s" % out)


if __name__ == "__main__":
    args = sys.argv[1:]
    if args[:1] == ["--check"]:
        sys.exit(0 if check(args[1]) < 1311 else 1)       # under 2 % (anti-aliasing of the ring and the edges)
    elif args[:1] == ["--sheet"]:
        sheet(args[1], args[2:])
    else:
        write(args[0], args[1] if len(args) > 1 else "assets")
