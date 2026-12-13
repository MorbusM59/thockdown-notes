"""Builds every Soundkeeper app icon from ONE source, the gold icon master.

Run from the repository root:  python3 -I apps/soundscapes/scripts/generateIcons.py
Needs Pillow. Re-run whenever assets/Soundkeeper-Gold.png changes.

The source is the gold mark (the keycap T inside the ring with three orbs) on
transparency, 1200px square, its ring's rim at the image's edge. It is only ever
scaled, never redrawn, so the T stays pixel-identical in proportion to the Notes
icon's. The splash (launch_image, launch_sphere) and the media artwork are not
made here. Outputs:
- mipmap-*/ic_launcher_foreground.png: the mark, 72dp across on the 108dp
  adaptive canvas (the visible circle of a round mask), transparent elsewhere.
  The adaptive background is the launch colour (@color/ic_launcher_background).
- mipmap-*/ic_launcher_monochrome.png: the mark's alpha in white (themed icons,
  Android 13+). A theme tints it, so only its alpha counts.
- mipmap-*/ic_launcher.png, ic_launcher_round.png: legacy icons, the mark on the
  launch colour, as a square and as a disc.
- drawable-*/ic_stat_soundscape.png: the notification icon, the mark's alpha in
  white (a notification icon is alpha only), 24dp.
- store/icon-512.png: Google Play's icon, the legacy square at 512px.
"""
from PIL import Image, ImageDraw
import os

APP = 'apps/soundscapes'
RES = f'{APP}/android/app/src/main/res'
SRC = f'{APP}/assets/Soundkeeper-Gold.png'
BACKGROUND = (4, 7, 15, 255)
DENSITIES = {'mdpi': 1, 'hdpi': 1.5, 'xhdpi': 2, 'xxhdpi': 3, 'xxxhdpi': 4}
SS = 4  # supersampling for the disc behind the round legacy icon

MASTER = Image.open(SRC).convert('RGBA')


def mark(size):
    """The gold mark on transparency, its rim exactly at the image's edge."""
    return MASTER.resize((size, size), Image.LANCZOS)


def silhouette(size):
    """The mark's alpha in white."""
    out = Image.new('RGBA', (size, size), (255, 255, 255, 255))
    out.putalpha(mark(size).getchannel('A'))
    return out


def disc(size, color):
    big = size * SS
    alpha = Image.new('L', (big, big), 0)
    ImageDraw.Draw(alpha).ellipse((0, 0, big - 1, big - 1), fill=255)
    out = Image.new('RGBA', (size, size), color)
    out.putalpha(alpha.resize((size, size), Image.LANCZOS))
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
    save(on_canvas(mark(visible), canvas), f'{RES}/mipmap-{name}/ic_launcher_foreground.png')
    save(on_canvas(silhouette(visible), canvas), f'{RES}/mipmap-{name}/ic_launcher_monochrome.png')
    legacy = round(48 * scale)
    save(on_canvas(mark(legacy), legacy, BACKGROUND), f'{RES}/mipmap-{name}/ic_launcher.png')
    round_icon = disc(legacy, BACKGROUND)
    round_icon.alpha_composite(mark(legacy))
    save(round_icon, f'{RES}/mipmap-{name}/ic_launcher_round.png')
    stat = round(24 * scale)
    save(silhouette(stat), f'{RES}/drawable-{name}/ic_stat_soundscape.png')

save(on_canvas(mark(512), 512, BACKGROUND).convert('RGB'), f'{APP}/store/icon-512.png')
