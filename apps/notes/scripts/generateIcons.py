"""Builds the Notes desktop app icons from ONE source, the gold icon master.

Run from the repository root:  python3 -I apps/notes/scripts/generateIcons.py
Needs Pillow. Re-run whenever assets/Notes-Gold.png changes.

The source is the gold mark (the keycap T over its impact wedge) on
transparency, 1200px square. Trim the transparent margins for desktop exports and
centre the mark in the smallest square that preserves its proportions. Outputs:
- assets/icon.png: 512px, the window icon on Linux and electron-builder's
  source for the macOS .icns.
- assets/icon.ico: the Windows icon, every size Windows asks for.
"""
from PIL import Image

ASSETS = 'apps/notes/assets'
MASTER = Image.open(f'{ASSETS}/Notes-Gold.png').convert('RGBA')

bounds = MASTER.getchannel('A').getbbox()
if bounds is None:
    raise ValueError('Notes icon master is fully transparent')
mark = MASTER.crop(bounds)
side = max(mark.size)
icon = Image.new('RGBA', (side, side))
icon.paste(mark, ((side - mark.width) // 2, (side - mark.height) // 2))

icon.resize((512, 512), Image.LANCZOS).save(f'{ASSETS}/icon.png', optimize=True)
icon.save(f'{ASSETS}/icon.ico', sizes=[(s, s) for s in (16, 24, 32, 48, 64, 128, 256)])
