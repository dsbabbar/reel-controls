"""Generate the toolbar icons (icons/icon{16,32,48,128}.png).

Run from the repo root:  python3 scripts/make_icons.py
Needs Pillow.
"""
from PIL import Image, ImageDraw

SIZES = [16, 32, 48, 128]
S = 512  # draw large, then downsample for smooth edges


def gradient(size):
    # Diagonal Instagram-ish gradient: yellow -> pink -> purple.
    stops = [(0.0, (249, 206, 52)), (0.5, (238, 42, 123)), (1.0, (98, 40, 215))]
    img = Image.new("RGB", (size, size))
    px = img.load()
    for y in range(size):
        for x in range(size):
            t = (x + (size - y)) / (2 * size)
            t = 1 - t
            for (a, ca), (b, cb) in zip(stops, stops[1:]):
                if a <= t <= b:
                    f = (t - a) / (b - a)
                    px[x, y] = tuple(round(ca[i] + (cb[i] - ca[i]) * f) for i in range(3))
                    break
    return img


def draw():
    base = gradient(S).convert("RGBA")
    mask = Image.new("L", (S, S), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, S - 1, S - 1], radius=S * 0.22, fill=255)
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    img.paste(base, (0, 0), mask)

    d = ImageDraw.Draw(img)
    white = (255, 255, 255, 255)
    # Play triangle
    cx, cy = S * 0.5, S * 0.40
    r = S * 0.17
    d.polygon([(cx - r * 0.8, cy - r), (cx - r * 0.8, cy + r), (cx + r * 1.05, cy)], fill=white)
    # Seek bar
    y = S * 0.74
    h = S * 0.055
    x0, x1 = S * 0.16, S * 0.84
    d.rounded_rectangle([x0, y - h / 2, x1, y + h / 2], radius=h / 2, fill=(255, 255, 255, 110))
    xp = x0 + (x1 - x0) * 0.55
    d.rounded_rectangle([x0, y - h / 2, xp, y + h / 2], radius=h / 2, fill=white)
    k = S * 0.075
    d.ellipse([xp - k, y - k, xp + k, y + k], fill=white)
    return img


def main():
    big = draw()
    for size in SIZES:
        big.resize((size, size), Image.LANCZOS).save(f"icons/icon{size}.png")
    print("wrote", ", ".join(f"icon{s}.png" for s in SIZES))


if __name__ == "__main__":
    main()
