// verify: reads-repository
/**
 * The interface fonts, NORMALISED: one @font-face per file of every UI font
 * (uiTypography.ts's UI_FONT_OPTIONS), under its own family name
 * (`Thockdown UI <name>`), with `size-adjust`, `ascent-override`,
 * `descent-override` and `line-gap-override` computed from the font file's
 * own metric tables.
 *
 * Why: `font-size` is a nominal em, and the twelve fonts are very different
 * sizes inside it -- cap height from 0.42em to 0.75em, natural line height
 * from 1.00em to 1.54em. The chrome's heights were tuned against Geo, so a
 * taller font overflowed every container sized from text, more so as the UI
 * scale grew. Normalised, every font has GEO'S CAP HEIGHT (so a size looks
 * like the same size in every font) and GEO'S LINE BOX (so a container that
 * holds Geo holds every font at every scale). It also takes the operating
 * system out of the line box: Chromium reads hhea on Linux/Android and the
 * Windows metrics on Windows, and an override is used everywhere.
 *
 * The descriptors are percentages of the font size before `size-adjust`,
 * which then scales outlines and metrics together; so a font scaled by s
 * declares Geo's ascent and descent divided by s, and lands on Geo's.
 *
 * The families are separate from the plain ones (`'Geo'`, `'Sour Gummy'`,
 * ...) on purpose: the editor and the visualizer offer some of the same
 * fonts and keep them unnormalised, under their own size controls.
 *
 * `node packages/look/uiFontFaces.mjs --write` regenerates uiFontFaces.css;
 * uiFontFaces.contract.test.ts fails while the committed file differs.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { brotliDecompressSync } from 'node:zlib'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))

/** The font every other is matched to: the interface's default. */
export const REFERENCE_FONT = 'Geo'

/** Every UI font, by the label UI_FONT_OPTIONS shows, with its files. */
export const UI_FONT_FILES = {
  'IBM Plex Sans': [['IBMPlexSans-Regular', 400], ['IBMPlexSans-Bold', 700]],
  'Alata': [['Alata-Regular', 400]],
  'Geo': [['Geo-Regular', 400]],
  'Carter One': [['CarterOne-Regular', 400]],
  'Ceviche One': [['CevicheOne-Regular', 400]],
  'Unica One': [['UnicaOne-Regular', 400]],
  'Sniglet': [['Sniglet-Regular', 400]],
  'Kelly Slab': [['KellySlab-Regular', 400]],
  'Nova Mono': [['NovaMono-Regular', 400]],
  'VT323': [['VT323-Regular', 400]],
  'Boogaloo': [['Boogaloo-Regular', 400]],
  'Sour Gummy': [['SourGummy-Regular', 400], ['SourGummy-Medium', 500], ['SourGummy-Bold', 700]],
}

/**
 * The height of each file's capital H, in ems, measured from its outline
 * (fontTools' BoundsPen over the 'H' glyph). Not read from OS/2's
 * sCapHeight, which is wrong in three of these fonts (Ceviche One declares
 * 0.425 for an H of 0.594, Boogaloo 0.469 for 0.740, Sour Gummy 0.700 for
 * 0.648) and would have scaled them by up to 1.6 times. Decoding an outline
 * out of WOFF2's transformed glyf table is the one step this module does not
 * do, so the figures are data; re-measure them when a font file changes.
 */
export const CAP_HEIGHT_EM = {
  'IBMPlexSans-Regular': 0.6980,
  'IBMPlexSans-Bold': 0.6980,
  'Alata-Regular': 0.7350,
  'Geo-Regular': 0.5596,
  'CarterOne-Regular': 0.7524,
  'CevicheOne-Regular': 0.5940,
  'UnicaOne-Regular': 0.6500,
  'Sniglet-Regular': 0.7060,
  'KellySlab-Regular': 0.7500,
  'NovaMono-Regular': 0.7378,
  'VT323-Regular': 0.5600,
  'Boogaloo-Regular': 0.7400,
  'SourGummy-Regular': 0.6480,
  'SourGummy-Medium': 0.6480,
  'SourGummy-Bold': 0.6471,
}

export const uiFontFamilyName = (label) => `Thockdown UI ${label}`

// WOFF2's table-tag indices (the spec's "known tags"), as far as loca.
const KNOWN_TAGS = ['cmap', 'head', 'hhea', 'hmtx', 'maxp', 'name', 'OS/2', 'post', 'cvt ', 'fpgm', 'glyf', 'loca']

function readBase128(bytes, at) {
  let value = 0
  for (let i = 0; i < 5; i += 1) {
    const byte = bytes[at.offset++]
    value = (value * 128) + (byte & 0x7f)
    if ((byte & 0x80) === 0) return value
  }
  throw new Error('bad UIntBase128')
}

/** The tables of a WOFF2 file, decompressed. */
function readWoff2Tables(path) {
  const bytes = readFileSync(path)
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (view.getUint32(0) !== 0x774f4632) throw new Error(`${path} is not WOFF2`)
  const tableCount = view.getUint16(12)
  const compressedLength = view.getUint32(20)
  const at = { offset: 48 }
  const entries = []
  for (let i = 0; i < tableCount; i += 1) {
    const flags = bytes[at.offset++]
    let tag = KNOWN_TAGS[flags & 0x3f]
    if ((flags & 0x3f) === 0x3f) {
      tag = String.fromCharCode(...bytes.subarray(at.offset, at.offset + 4))
      at.offset += 4
    }
    const transformVersion = (flags >> 6) & 3
    const length = readBase128(bytes, at)
    const transformed = (tag === 'glyf' || tag === 'loca') ? transformVersion === 0 : transformVersion !== 0
    entries.push({ tag, length: transformed ? readBase128(bytes, at) : length })
  }
  const data = brotliDecompressSync(bytes.subarray(at.offset, at.offset + compressedLength))
  const tables = {}
  let offset = 0
  for (const { tag, length } of entries) {
    tables[tag] = new DataView(data.buffer, data.byteOffset + offset, length)
    offset += length
  }
  return tables
}

/** A font file's vertical metrics, in ems. */
export function readFontMetrics(file) {
  const t = readWoff2Tables(join(HERE, 'fonts', `${file}.woff2`))
  const unitsPerEm = t.head.getUint16(18)
  const capHeight = CAP_HEIGHT_EM[file]
  if (capHeight === undefined) throw new Error(`${file} has no measured cap height (CAP_HEIGHT_EM)`)
  return {
    capHeight,
    ascent: t.hhea.getInt16(4) / unitsPerEm,
    descent: -t.hhea.getInt16(6) / unitsPerEm,
  }
}

const percent = (value) => `${(value * 100).toFixed(2)}%`

export function buildUiFontFacesCss() {
  const reference = readFontMetrics(UI_FONT_FILES[REFERENCE_FONT][0][0])
  const faces = []
  for (const [label, files] of Object.entries(UI_FONT_FILES)) {
    for (const [file, weight] of files) {
      const metrics = readFontMetrics(file)
      const scale = reference.capHeight / metrics.capHeight
      faces.push(`@font-face {
  font-family: '${uiFontFamilyName(label)}';
  src: url('./fonts/${file}.woff2') format('woff2');
  font-weight: ${weight};
  font-style: normal;
  size-adjust: ${percent(scale)};
  ascent-override: ${percent(reference.ascent / scale)};
  descent-override: ${percent(reference.descent / scale)};
  line-gap-override: 0%;
}`)
    }
  }
  return `/* GENERATED by uiFontFaces.mjs (node packages/look/uiFontFaces.mjs --write);
   do not edit. Every UI font normalised to ${REFERENCE_FONT}'s cap height and line box. */

${faces.join('\n\n')}
`
}

export const UI_FONT_FACES_CSS_PATH = join(HERE, 'uiFontFaces.css')

if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv.includes('--write')) {
  writeFileSync(UI_FONT_FACES_CSS_PATH, buildUiFontFacesCss())
}
