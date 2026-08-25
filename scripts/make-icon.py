"""Gera o ícone do app (mascote em pixel art) em 1024x1024.

Reproduz a mesma arte do MascotPixel.tsx num fundo arredondado com brilho teal,
para ser usado pelo `tauri icon` (que deriva todos os tamanhos + .ico/.icns)."""

from PIL import Image, ImageDraw, ImageFilter

SIZE = 1024

# Mesma grade do mascote (16x14). Cada caractere é um pixel.
ROWS = [
    "                ",
    "       aa       ",
    "       dd       ",
    "  oooooooooooo  ",
    "  oTTTTTTTTTTo  ",
    "  oThhhhhhhhTo  ",
    "  oTeeTTTTeeTo  ",
    "  oTeeTTTTeeTo  ",
    "  oTTTTTTTTTTo  ",
    "  oTcTmmmmTcTo  ",
    "  oTTmmmmmmTTo  ",
    "  oTTTTTTTTTTo  ",
    "  oooooooooooo  ",
    "   oo    oo    ",
]

COLORS = {
    "o": (15, 118, 110),
    "T": (45, 212, 191),
    "h": (94, 234, 212),
    "a": (15, 118, 110),
    "d": (153, 246, 228),
    "e": (4, 39, 34),
    "m": (4, 39, 34),
    "c": (251, 113, 133),
}

GRID_W, GRID_H = 16, 14


def lerp(a, b, t):
    return int(round(a + (b - a) * t))


img = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
draw = ImageDraw.Draw(img)

# 1) Fundo com gradiente vertical (teal escuro -> quase preto).
top = (16, 61, 56)
bottom = (6, 16, 15)
for y in range(SIZE):
    t = y / (SIZE - 1)
    draw.line(
        [(0, y), (SIZE, y)],
        fill=(lerp(top[0], bottom[0], t), lerp(top[1], bottom[1], t), lerp(top[2], bottom[2], t), 255),
    )

# 2) Brilho teal radial atrás do mascote.
glow = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
gdraw = ImageDraw.Draw(glow)
cx, cy, r = SIZE // 2, int(SIZE * 0.46), int(SIZE * 0.34)
gdraw.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(45, 212, 191, 120))
glow = glow.filter(ImageFilter.GaussianBlur(130))
img = Image.alpha_composite(img, glow)
draw = ImageDraw.Draw(img)

# 3) Mascote centralizado.
cell = 48
mw, mh = GRID_W * cell, GRID_H * cell
ox, oy = (SIZE - mw) // 2, (SIZE - mh) // 2

# Sombra leve do mascote.
shadow = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
sdraw = ImageDraw.Draw(shadow)
for y, row in enumerate(ROWS):
    for x, ch in enumerate(row):
        if ch in COLORS:
            px, py = ox + x * cell, oy + y * cell + 14
            sdraw.rectangle([px, py, px + cell, py + cell], fill=(0, 0, 0, 110))
shadow = shadow.filter(ImageFilter.GaussianBlur(10))
img = Image.alpha_composite(img, shadow)
draw = ImageDraw.Draw(img)

for y, row in enumerate(ROWS):
    for x, ch in enumerate(row):
        col = COLORS.get(ch)
        if col:
            px, py = ox + x * cell, oy + y * cell
            draw.rectangle([px, py, px + cell - 1, py + cell - 1], fill=col + (255,))

# 4) Cantos arredondados (máscara estilo ícone de app).
mask = Image.new("L", (SIZE, SIZE), 0)
ImageDraw.Draw(mask).rounded_rectangle([0, 0, SIZE - 1, SIZE - 1], radius=180, fill=255)
img.putalpha(mask)

out = "src-tauri/icon-source.png"
img.save(out)
print("ok:", out)
