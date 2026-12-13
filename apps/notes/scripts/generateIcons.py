"""Builds the Notes desktop app icons from ONE source, the gold icon master.

Run from the repository root:  python3 -I apps/notes/scripts/generateIcons.py
Needs Pillow. Re-run whenever assets/Notes-Gold.png changes.

The source is the gold mark (the keycap T over its impact wedge) on
transparency, 1200px square. It is only scaled, never redrawn or recentred, so
the T and its spacing stay those of the master. Outputs:
- assets/icon.png: 512px, the window icon on Linux and electron-builder's
  source for the macOS .icns.
- assets/icon.ico: the Windows icon, every size Windows asks for.
"""
from PIL import Image

ASSETS = 'apps/notes/assets'
MASTER = Image.open(f'{ASSETS}/Notes-Gold.png').convert('RGBA')

MASTER.resize((512, 512), Image.LANCZOS).save(f'{ASSETS}/icon.png', optimize=True)
MASTER.save(f'{ASSETS}/icon.ico', sizes=[(s, s) for s in (16, 24, 32, 48, 64, 128, 256)])
