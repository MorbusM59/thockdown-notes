"""Builds every Soundkeeper app icon from ONE source, the splash's launch image.

Run from the repository root:  python3 -I apps/soundscapes/scripts/generateIcons.py
Needs Pillow. Re-run whenever drawable-nodpi/launch_image.webp changes.

The source is the lettered orb on the launch field (#04070F): its centre is the
image's, its rim at ORB_RADIUS of the 1500px side. Outputs:
- mipmap-*/ic_launcher_foreground.png: the orb, 72dp across on the 108dp adaptive
  canvas (the visible circle of a round mask), transparent outside the rim.
  The adaptive background is the launch colour (@color/ic_launcher_background).
- mipmap-*/ic_launcher_monochrome.png: the orb's silhouette with the lettering cut
  out (themed icons, Android 13+). A theme tints it, so only its alpha counts.
- mipmap-*/ic_launcher.png, ic_launcher_round.png: legacy icons, the orb filling
  the square on the launch colour, and the orb alone.
- drawable-*/ic_stat_soundscape.png: the notification icon, the same silhouette
  in white (a notification icon is alpha only), 24dp.
- store/icon-512.png: Google Play's icon, the legacy square at 512px.
"""
from PIL import Image, ImageDraw, ImageFilter
import os

APP = 'apps/soundscapes'
RES = f'{APP}/android/app/src/main/res'
SRC = f'{RES}/drawable-nodpi/launch_image.webp'
ORB_RADIUS = 545
BACKGROUND = (4, 7, 15, 255)
DENSITIES = {'mdpi': 1, 'hdpi': 1.5, 'xhdpi': 2, 'xxhdpi': 3, 'xxxhdpi': 4}
SS = 4  # supersampling for the circular edges


def orb(size):
    """The orb on transparency, its rim exactly at the image's edge."""
    image = Image.open(SRC).convert('RGBA')
    c = image.width // 2
    crop = image.crop((c - ORB_RADIUS, c - ORB_RADIUS, c + ORB_RADIUS, c + ORB_RADIUS))
    big = size * SS
    mask = Image.new('L', (big, big), 0)
    ImageDraw.Draw(mask).ellipse((0, 0, big - 1, big - 1), fill=255)
    crop = crop.resize((size, size), Image.LANCZOS)
    crop.putalpha(mask.resize((size, size), Image.LANCZOS))
    return crop


def lettering_mask(side):
    """Alpha of the copper lettering: warmer than the blue night around it."""
    image = Image.open(SRC).convert('RGB')
    c = image.width // 2
    crop = image.crop((c - ORB_RADIUS, c - ORB_RADIUS, c + ORB_RADIUS, c + ORB_RADIUS))
    r, g, b = crop.split()
    warm = Image.new('L', crop.size, 0)
    px_r, px_b = r.load(), b.load()
    out = warm.load()
    for y in range(crop.height):
        for x in range(crop.width):
            if px_r[x, y] > px_b[x, y] + 8 and px_r[x, y] > 40:
                out[x, y] = 255
    return warm.filter(ImageFilter.MaxFilter(5)).resize((side, side), Image.LANCZOS)


def silhouette(side, color):
    big = side * SS
    disc = Image.new('L', (big, big), 0)
    ImageDraw.Draw(disc).ellipse((0, 0, big - 1, big - 1), fill=255)
    disc = disc.resize((side, side), Image.LANCZOS)
    letters = lettering_mask(side)
    alpha = Image.composite(Image.new('L', (side, side), 0), disc, letters)
    out = Image.new('RGBA', (side, side), color)
    out.putalpha(alpha)
    return out


def on_canvas(layer, canvas, fill=(0, 0, 0, 0)):
    out = Image.new('RGBA', (canvas, canvas), fill)
    offset = (canvas - layer.width) // 2
    out.alpha_composite(layer, (offset, offset))
    return out


def save(image, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    image.save(path, optimize=True)


for name, scale in DENSITIES.items():
    canvas = round(108 * scale)
    visible = round(72 * scale)
    save(on_canvas(orb(visible), canvas), f'{RES}/mipmap-{name}/ic_launcher_foreground.png')
    save(on_canvas(silhouette(visible, (255, 255, 255, 255)), canvas),
         f'{RES}/mipmap-{name}/ic_launcher_monochrome.png')
    legacy = round(48 * scale)
    save(on_canvas(orb(legacy), legacy, BACKGROUND), f'{RES}/mipmap-{name}/ic_launcher.png')
    save(orb(legacy), f'{RES}/mipmap-{name}/ic_launcher_round.png')
    stat = round(24 * scale)
    save(silhouette(stat, (255, 255, 255, 255)), f'{RES}/drawable-{name}/ic_stat_soundscape.png')

save(on_canvas(orb(512), 512, BACKGROUND).convert('RGB'), f'{APP}/store/icon-512.png')
