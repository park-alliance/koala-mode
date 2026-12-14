from pathlib import Path

from PIL import Image, ImageDraw

ACCENT = (30, 58, 100)  # #1e3a64 (winter navy)
CAP_RED = (200, 54, 75)  # #c8364b (cranberry)
WHITE = (255, 255, 255)
KOALA_GREY = (158, 157, 170)
INNER_EAR = (224, 222, 233)
DARK = (58, 55, 70)


def make_icon(size):
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    corner = round(size * 0.22)
    draw.rounded_rectangle([0, 0, size - 1, size - 1], radius=corner, fill=ACCENT)

    # A few snowflakes in the top-left corner (winter theme)
    for fx, fy, fr in ((0.12, 0.14, 0.018), (0.22, 0.07, 0.012), (0.07, 0.30, 0.012), (0.88, 0.88, 0.014), (0.78, 0.94, 0.010)):
        draw.ellipse([(fx - fr) * size, (fy - fr) * size, (fx + fr) * size, (fy + fr) * size], fill=(235, 242, 240))

    cx, cy = size / 2, size * 0.57

    # Big round side ears - the defining koala trait
    ear_r = size * 0.24
    ear_dx = size * 0.32
    ear_dy = size * 0.04
    inner_r = ear_r * 0.5
    for sign in (-1, 1):
        ex, ey = cx + sign * ear_dx, cy - ear_dy
        draw.ellipse([ex - ear_r, ey - ear_r, ex + ear_r, ey + ear_r], fill=(235, 235, 240))
        draw.ellipse([ex - inner_r, ey - inner_r, ex + inner_r, ey + inner_r], fill=INNER_EAR)

    # Wide round head, overlapping the ears' inner edges
    head_rx = size * 0.28
    head_ry = size * 0.25
    draw.ellipse([cx - head_rx, cy - head_ry, cx + head_rx, cy + head_ry], fill=(235, 235, 240))

    # Eyes
    eye_r = size * 0.02
    eye_dx = size * 0.09
    eye_dy = size * 0.03
    for sign in (-1, 1):
        ex, ey = cx + sign * eye_dx, cy - eye_dy
        draw.ellipse([ex - eye_r, ey - eye_r, ex + eye_r, ey + eye_r], fill=DARK)

    # Big koala nose
    nose_w = size * 0.15
    nose_h = size * 0.10
    ny = cy + size * 0.09
    draw.rounded_rectangle(
        [cx - nose_w / 2, ny - nose_h / 2, cx + nose_w / 2, ny + nose_h / 2],
        radius=nose_h / 2,
        fill=DARK,
    )

    # Santa cap (winter theme): red cap drooping to the right over the top
    # of the head, white fur brim across the forehead, white pompom.
    u = size / 64  # same 64-unit layout as the in-app SVG mascot
    hx, hy = cx - 32 * u, cy - 40 * u  # SVG origin mapped onto this head
    def pt(x, y):
        return (hx + x * u, hy + y * u)
    cap = [pt(18, 28)]
    # rough bezier sampling of the cap's curved top edge
    def bez(p0, p1, p2, p3, n=24):
        out = []
        for i in range(1, n + 1):
            t = i / n
            x = (1-t)**3*p0[0] + 3*(1-t)**2*t*p1[0] + 3*(1-t)*t*t*p2[0] + t**3*p3[0]
            y = (1-t)**3*p0[1] + 3*(1-t)**2*t*p1[1] + 3*(1-t)*t*t*p2[1] + t**3*p3[1]
            out.append(pt(x, y))
        return out
    cap += bez((18, 28), (19, 15), (30, 7), (42, 9))
    cap += bez((42, 9), (50, 10.5), (55, 16), (56, 23))
    cap += [pt(46, 28)]
    draw.polygon(cap, fill=CAP_RED)
    x0, y0 = pt(15.5, 25)
    x1, y1 = pt(48.5, 32)
    draw.rounded_rectangle([x0, y0, x1, y1], radius=3.5 * u, fill=WHITE, outline=(205, 212, 218), width=max(1, round(0.7 * u)))
    px, py = pt(56, 24)
    r = 4 * u
    draw.ellipse([px - r, py - r, px + r, py + r], fill=WHITE, outline=(205, 212, 218), width=max(1, round(0.7 * u)))

    return img


for size in (192, 512):
    icon = make_icon(size)
    # Writes next to index.html (repo root), wherever the repo is checked out.
    icon.save(Path(__file__).resolve().parent.parent / f"icon-{size}.png")

print("done")
