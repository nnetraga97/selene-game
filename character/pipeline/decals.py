"""Jacket patch artwork drawn with PIL; sampled during texture baking."""
import numpy as np
from PIL import Image, ImageDraw, ImageFont

BOLD = "/usr/share/fonts/opentype/inter/InterDisplay-Bold.otf"
SERIF = "/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf"


def font(path, size):
    try:
        return ImageFont.truetype(path, size)
    except Exception:
        return ImageFont.load_default()


def back_panel(W=900, Hh=1260):
    im = Image.new("RGBA", (W, Hh), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    # CRX banner (slanted, teal with red border and red slab letters)
    banner = [(70, 70), (830, 30), (850, 250), (110, 300)]
    d.polygon(banner, fill=(196, 60, 52, 255))
    inner = [(92, 92), (812, 54), (828, 230), (126, 276)]
    d.polygon(inner, fill=(74, 160, 178, 255))
    txt = Image.new("RGBA", (760, 240), (0, 0, 0, 0))
    td = ImageDraw.Draw(txt)
    td.text((380, 120), "CRX", font=font(SERIF, 200), fill=(214, 58, 52, 255), anchor="mm", stroke_width=6, stroke_fill=(120, 24, 40, 255), spacing=30)
    txt = txt.rotate(3.2, resample=Image.BICUBIC, expand=False)
    im.alpha_composite(txt, (80, 45))
    d = ImageDraw.Draw(im)
    # round side patches + small red header text
    for cx in (150, 760):
        d.ellipse((cx - 62, 345 - 62, cx + 62, 345 + 62), fill=(176, 170, 176, 255), outline=(60, 40, 60, 255), width=6)
        d.ellipse((cx - 40, 345 - 40, cx + 40, 345 + 40), outline=(90, 70, 100, 255), width=5)
        d.ellipse((cx - 14, 345 - 14, cx + 14, 345 + 14), fill=(90, 70, 100, 255))
    d.text((455, 330), "NEON RIOT", font=font(BOLD, 44), fill=(222, 70, 60, 255), anchor="mm")
    d.rectangle((300, 366, 610, 374), fill=(222, 70, 60, 255))
    # skull panel
    d.rectangle((215, 410, 705, 1215), fill=(24, 14, 22, 255))
    d.rectangle((215, 410, 705, 1215), outline=(70, 40, 50, 255), width=6)
    G, GD, K = (186, 196, 70, 255), (128, 150, 52, 255), (24, 14, 22, 255)
    cx, cy = 460, 640
    d.ellipse((cx - 150, cy - 190, cx + 150, cy + 110), fill=G)                 # cranium
    d.polygon([(cx - 110, cy + 40), (cx + 110, cy + 40), (cx + 86, cy + 230), (cx - 86, cy + 230)], fill=G)  # jaw block
    d.pieslice((cx - 150, cy - 190, cx + 150, cy + 110), 300, 60, fill=GD)       # shade side
    d.ellipse((cx - 100, cy - 60, cx - 22, cy + 40), fill=K)                     # sockets
    d.ellipse((cx + 22, cy - 60, cx + 100, cy + 40), fill=K)
    d.ellipse((cx - 72, cy - 22, cx - 52, cy - 2), fill=(240, 240, 220, 255))
    d.ellipse((cx + 52, cy - 22, cx + 72, cy - 2), fill=(240, 240, 220, 255))
    d.polygon([(cx, cy + 40), (cx - 24, cy + 100), (cx + 24, cy + 100)], fill=K)  # nose
    d.rectangle((cx - 84, cy + 130, cx + 84, cy + 200), fill=K)                  # mouth
    for i in range(7):
        x0 = cx - 80 + i * 23
        d.rectangle((x0, cy + 134, x0 + 18, cy + 164), fill=G)
        d.rectangle((x0, cy + 168, x0 + 18, cy + 196), fill=GD)
    for i in range(5):                                                           # cracks
        d.line((cx - 120 + i * 55, cy - 180 + (i % 2) * 20, cx - 100 + i * 50, cy - 110), fill=GD, width=5)
    for sx in (-1, 1):                                                           # corner glyphs
        d.ellipse((cx + sx * 190 - 14, 900, cx + sx * 190 + 14, 928), fill=(176, 170, 176, 255))
        d.line((cx + sx * 190, 935, cx + sx * 190, 975), fill=(176, 170, 176, 255), width=5)
    # red X
    d.line((330, 960, 600, 1075), fill=(224, 72, 70, 255), width=26)
    d.line((600, 960, 330, 1075), fill=(224, 72, 70, 255), width=26)
    # knot emblem + tiny text bars
    for k in range(3):
        d.rectangle((425 + k * 8, 1085 + k * 8, 495 - k * 8, 1150 - k * 8), outline=(200, 196, 190, 255), width=4)
    d.text((460, 1182), "MMXXVI", font=font(BOLD, 30), fill=(186, 196, 70, 255), anchor="mm")
    return np.asarray(im, dtype=np.float32) / 255.0


def sleeve_strip(W=360, Hh=840):
    """Left sleeve, shoulder at top, elbow at bottom."""
    im = Image.new("RGBA", (W, Hh), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    # flag patch
    x0, y0, w, h = 60, 40, 250, 150
    d.rectangle((x0, y0, x0 + w, y0 + h), fill=(240, 236, 228, 255))
    for i in range(0, 7, 2):
        d.rectangle((x0, y0 + i * h / 7, x0 + w, y0 + (i + 1) * h / 7), fill=(226, 92, 120, 255))
    d.rectangle((x0, y0, x0 + 105, y0 + 82), fill=(70, 120, 196, 255))
    for i in range(4):
        for j in range(3):
            d.ellipse((x0 + 14 + i * 24, y0 + 12 + j * 24, x0 + 22 + i * 24, y0 + 20 + j * 24), fill=(240, 236, 228, 255))
    d.rectangle((x0, y0, x0 + w, y0 + h), outline=(30, 20, 30, 255), width=5)
    # round emblem
    cx, cy = 150, 310
    d.ellipse((cx - 82, cy - 82, cx + 82, cy + 82), fill=(26, 18, 40, 255), outline=(176, 170, 176, 255), width=6)
    d.polygon([(cx, cy - 52), (cx - 46, cy + 34), (cx + 46, cy + 34)], outline=(214, 208, 190, 255), width=5)
    d.ellipse((cx - 9, cy - 4, cx + 9, cy + 14), fill=(224, 72, 70, 255))
    # red tab
    d.rounded_rectangle((70, 420, 240, 462), 8, fill=(196, 52, 60, 255))
    d.text((155, 441), "UNIT 05", font=font(BOLD, 26), fill=(250, 230, 220, 255), anchor="mm")
    # chevrons
    for i in range(3):
        y = 520 + i * 34
        d.line((250, y + 20, 280, y, 310, y + 20), fill=(196, 214, 58, 255), width=10, joint="curve")
    # gold bar + small round patch
    d.rounded_rectangle((60, 520, 96, 640), 8, fill=(226, 170, 40, 255), outline=(30, 20, 30, 255), width=4)
    d.rounded_rectangle((180, 610, 300, 700), 14, fill=(150, 160, 190, 255), outline=(30, 20, 30, 255), width=5)
    d.ellipse((205, 625, 275, 685), fill=(226, 92, 80, 255))
    # name tape
    tape = Image.new("RGBA", (300, 70), (0, 0, 0, 0))
    td = ImageDraw.Draw(tape)
    td.rounded_rectangle((0, 0, 299, 69), 6, fill=(244, 240, 232, 255), outline=(30, 20, 30, 255), width=5)
    td.text((150, 35), "SHERKHAN", font=font(BOLD, 40), fill=(30, 20, 30, 255), anchor="mm")
    tape = tape.rotate(-14, resample=Image.BICUBIC, expand=True)
    im.alpha_composite(tape, (30, 715))
    return np.asarray(im, dtype=np.float32) / 255.0


def sample(img, u, v):
    """u,v in 0..1 (v up). Returns rgba (N,4); alpha 0 outside."""
    h, w = img.shape[:2]
    x = np.clip((u * w).astype(int), 0, w - 1)
    y = np.clip(((1 - v) * h).astype(int), 0, h - 1)
    out = img[y, x].copy()
    out[(u < 0) | (u > 1) | (v < 0) | (v > 1), 3] = 0
    return out


def composite(base, rgba):
    a = rgba[:, 3:4]
    return base * (1 - a) + rgba[:, :3] * a
