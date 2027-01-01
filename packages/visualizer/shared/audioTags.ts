/**
 * Reads song metadata from the tags in its file, for the
 * music library of both apps (the desktop's electron/musicIndexCore.ts, the
 * phone's songFacts.ts), through an `AudioFileSource` (audioFileSource.ts).
 *
 * Supported metadata containers: ID3v2 (MP3, raw AAC, and an `id3 ` chunk in WAV),
 * ID3v1 (the last 128 bytes of an MP3), Vorbis comments (FLAC, Ogg Vorbis,
 * Opus), the MP4 `ilst` atom (M4A), and RIFF `LIST/INFO` (WAV). Matroska
 * (WebM) is not read: its tags sit behind EBML element walking for a format
 * almost nobody keeps music in, so a WebM song reads as having no tags.
 *
 * THE FILE IS READ PIECE BY PIECE, never whole: every container here is a
 * sequence of length-prefixed blocks, so the reader takes a header, decides,
 * and skips. Embedded cover art (often megabytes, and allowed anywhere in an
 * ID3v2 tag) is stepped over rather than read. Each read is bounded by
 * `MAX_BLOCK_BYTES`, so a corrupt length cannot make it allocate the file.
 *
 * A missing or unreadable field is the empty string; how that is SHOWN is
 * audioPlayer.ts's (`songTitleText` and friends).
 */

import { Bytes, type AudioFileSource } from './audioFileSource'

type TextFields = { title: string; artist: string; album: string }
export type EmbeddedTags = Partial<Record<'genre' | 'subgenre' | 'mood' | 'grouping', string[]>>
export type AudioTags = TextFields & { embeddedTags?: EmbeddedTags }

/**
 * What this reader knows how to read, as a number a stored song carries
 * (the phone's `CatalogSong.tagsVersion`): a song read by an older reader is
 * read again in the background. Raise it when the reader learns a tag an
 * existing library should pick up, or stops reading one it should not have
 * (1: genre, subgenre, mood and grouping; 2: ID3v1 genre byte 0 ignored;
 * 3: Ogg and Opus tags behind a large cover).
 */
export const AUDIO_TAGS_VERSION = 3

// ID3v1 numeric genres, also used in TCON and the one-based MP4 gnre field.
const genres = ('Blues|Classic Rock|Country|Dance|Disco|Funk|Grunge|Hip-Hop|Jazz|Metal|New Age|Oldies|Other|Pop|R&B|Rap|Reggae|Rock|Techno|Industrial|Alternative|Ska|Death Metal|Pranks|Soundtrack|Euro-Techno|Ambient|Trip-Hop|Vocal|Jazz+Funk|Fusion|Trance|Classical|Instrumental|Acid|House|Game|Sound Clip|Gospel|Noise|Alternative Rock|Bass|Soul|Punk|Space|Meditative|Instrumental Pop|Instrumental Rock|Ethnic|Gothic|Darkwave|Techno-Industrial|Electronic|Pop-Folk|Eurodance|Dream|Southern Rock|Comedy|Cult|Gangsta|Top 40|Christian Rap|Pop/Funk|Jungle|Native American|Cabaret|New Wave|Psychedelic|Rave|Showtunes|Trailer|Lo-Fi|Tribal|Acid Punk|Acid Jazz|Polka|Retro|Musical|Rock & Roll|Hard Rock|Folk|Folk-Rock|National Folk|Swing|Fast Fusion|Bebop|Latin|Revival|Celtic|Bluegrass|Avantgarde|Gothic Rock|Progressive Rock|Psychedelic Rock|Symphonic Rock|Slow Rock|Big Band|Chorus|Easy Listening|Acoustic|Humour|Speech|Chanson|Opera|Chamber Music|Sonata|Symphony|Booty Bass|Primus|Porn Groove|Satire|Slow Jam|Club|Tango|Samba|Folklore|Ballad|Power Ballad|Rhythmic Soul|Freestyle|Duet|Punk Rock|Drum Solo|A Cappella|Euro-House|Dance Hall|Goa|Drum & Bass|Club-House|Hardcore|Terror|Indie|BritPop|Negerpunk|Polsk Punk|Beat|Christian Gangsta Rap|Heavy Metal|Black Metal|Crossover|Contemporary Christian|Christian Rock|Merengue|Salsa|Thrash Metal|Anime|JPop|Synthpop').split('|')

function tagKind(key: string): keyof EmbeddedTags | undefined {
  switch (key.toUpperCase().replace(/[\s_-]/g, '')) {
    case 'TCON': case 'TCO': case 'IGNR': case '©GEN': case 'GENRE': case 'GNRE': return 'genre'
    case 'SUBGENRE': case 'STYLE': return 'subgenre'
    case 'TMOO': case 'MOOD': return 'mood'
    case 'TIT1': case 'TT1': case '©GRP': case 'GRP1': case 'GROUPING': case 'CONTENTGROUP': return 'grouping'
  }
}

function collect(tags: AudioTags, key: string, text: string) {
  const kind = tagKind(key)
  if (!kind) return
  if (kind === 'genre') text = text.replace(/\((\d{1,3})\)/g, ';$1;')
  for (const raw of text.replaceAll('\0', ';').split(';')) {
    let value = raw.replace(/\s+/g, ' ').trim()
    if (kind === 'genre' && /^\d{1,3}$/.test(value)) value = genres[Number(value)] ?? ''
    if (!value) continue
    const values = ((tags.embeddedTags ??= {})[kind] ??= [])
    if (!values.some(item => item.toLowerCase() === value.toLowerCase())) values.push(value)
  }
}

const EMPTY: AudioTags = { title: '', artist: '', album: '' }
/** The largest single block read into memory. Text tags are tiny; this only stops a corrupt length. */
const MAX_BLOCK_BYTES = 1 << 20

/** The tags in `source`. Never rejects: an unreadable file has no tags. */
export async function readAudioTags(source: AudioFileSource): Promise<AudioTags> {
  try {
    return clean(await readAny(new TagFile(source)))
  } catch {
    return { ...EMPTY }
  }
}

class TagFile {
  constructor(private readonly source: AudioFileSource) {}
  get size(): number {
    return this.source.size
  }
  /** Up to `length` bytes at `offset` (fewer at the end of the file), at most MAX_BLOCK_BYTES. */
  async read(offset: number, length: number): Promise<Bytes> {
    return new Bytes(await this.source.read(offset, Math.max(0, Math.min(length, MAX_BLOCK_BYTES))))
  }
}

async function readAny(file: TagFile): Promise<AudioTags> {
  const head = await file.read(0, 12)
  const magic4 = head.latin1(0, 4)
  if (head.latin1(0, 3) === 'ID3') {
    // The ID3v1 tag at the file's end only fills what the v2 tag lacks: read only then, a read saved for nearly every song.
    const v2 = await readId3v2(file, 0)
    // ID3v1 is read only for the text it lacks: its one genre byte is too unreliable to be worth a read of its own.
    return v2.title && v2.artist && v2.album ? v2 : merge(v2, await readId3v1(file))
  }
  if (magic4 === 'fLaC') return readFlac(file)
  if (magic4 === 'OggS') return readOgg(file)
  if (magic4 === 'RIFF' && head.latin1(8, 12) === 'WAVE') return readRiff(file)
  if (head.latin1(4, 8) === 'ftyp') return readMp4(file)
  return readId3v1(file)
}

/** `a`'s fields, with `b`'s filling the ones `a` lacks. */
function merge(a: AudioTags, b: AudioTags): AudioTags {
  const embeddedTags = { ...b.embeddedTags, ...a.embeddedTags }
  return { ...(Object.keys(embeddedTags).length ? { embeddedTags } : {}), title: a.title || b.title, artist: a.artist || b.artist, album: a.album || b.album }
}

function clean(tags: AudioTags): AudioTags {
  // eslint-disable-next-line no-control-regex
  const tidy = (text: string) => text.replace(/[\u0000-\u001f]+/g, ' ').trim()
  return { ...tags, title: tidy(tags.title), artist: tidy(tags.artist), album: tidy(tags.album) }
}

// ---------------------------------------------------------------- ID3

const ID3V2_FRAMES: Record<string, keyof TextFields> = {
  TIT2: 'title', TPE1: 'artist', TALB: 'album', // v2.3 and v2.4
  TT2: 'title', TP1: 'artist', TAL: 'album', // v2.2
}

function syncsafe(bytes: Bytes, at: number): number {
  return ((bytes.at(at) & 0x7f) << 21) | ((bytes.at(at + 1) & 0x7f) << 14) | ((bytes.at(at + 2) & 0x7f) << 7) | (bytes.at(at + 3) & 0x7f)
}

/** The ID3v2 tag whose header starts at `start`. */
async function readId3v2(file: TagFile, start: number): Promise<AudioTags> {
  const header = await file.read(start, 10)
  if (header.length < 10 || header.latin1(0, 3) !== 'ID3') return { ...EMPTY }
  const version = header.at(3)
  const flags = header.at(5)
  const end = start + 10 + syncsafe(header, 6)
  // An unsynchronised whole tag (v2.2/2.3) would need every frame un-escaped; rare enough to skip.
  if (version < 4 && flags & 0x80) return { ...EMPTY }
  let at = start + 10
  if (flags & 0x40 && version >= 3) {
    const ext = await file.read(at, 4)
    at += version === 4 ? syncsafe(ext, 0) : ext.u32be(0) + 4
  }
  const idLength = version === 2 ? 3 : 4
  const headerLength = version === 2 ? 6 : 10
  const tags: AudioTags = { ...EMPTY }
  while (at + headerLength <= end) {
    const frame = await file.read(at, headerLength)
    if (frame.length < headerLength || frame.at(0) === 0) break
    const id = frame.latin1(0, idLength)
    const size = version === 2 ? frame.u24be(3) : version === 4 ? syncsafe(frame, 4) : frame.u32be(4)
    const field = ID3V2_FRAMES[id]
    // v2.4 frames may be compressed, encrypted or unsynchronised per frame; such text is skipped.
    const unreadable = version === 4 && (frame.at(9) & 0x0f) !== 0
    if (!unreadable && size > 1 && (field || tagKind(id) || id === 'TXXX' || id === 'TXX')) {
      const text = decodeId3Text(await file.read(at + headerLength, size))
      if (field) tags[field] ||= text.split('\u0000')[0]
      else if (id === 'TXXX' || id === 'TXX') {
        const [key, ...values] = text.split('\u0000')
        collect(tags, key, values.join(';').replace(/^\uFEFF/, ''))
      } else collect(tags, id, text)
    }
    at += headerLength + size
  }
  return tags
}

/** An ID3v2 text frame's body: an encoding byte, then the text (several values NUL-separated). */
function decodeId3Text(body: Bytes): string {
  const encoding = body.at(0)
  let decoded: string
  if (encoding === 1) decoded = decodeUtf16WithBom(body.sub(1))
  else if (encoding === 2) decoded = body.utf16(false, 1)
  else if (encoding === 3) decoded = body.utf8(1)
  else decoded = body.latin1(1)
  return decoded
}

/** UTF-16 after an optional byte-order mark (big-endian without one). */
function decodeUtf16WithBom(bytes: Bytes): string {
  if (bytes.at(0) === 0xff && bytes.at(1) === 0xfe) return bytes.utf16(true, 2)
  if (bytes.at(0) === 0xfe && bytes.at(1) === 0xff) return bytes.utf16(false, 2)
  return bytes.utf16(false)
}

/** The ID3v1 tag in the last 128 bytes, if there is one. */
async function readId3v1(file: TagFile): Promise<AudioTags> {
  if (file.size < 128) return { ...EMPTY }
  const tag = await file.read(file.size - 128, 128)
  if (tag.latin1(0, 3) !== 'TAG') return { ...EMPTY }
  const field = (from: number) => tag.latin1(from, from + 30).split('\u0000')[0]
  const tags: AudioTags = { title: field(3), artist: field(33), album: field(63) }
  // The genre byte: 255 is "none", and 0 (Blues) is what a writer that zero-fills the tag leaves
  // unset, so it says nothing: a library of untagged MP3s would otherwise all list as Blues.
  const genre = tag.at(127)
  if (genre !== 0) collect(tags, 'genre', String(genre))
  return tags
}

// ---------------------------------------------------------------- Vorbis comments

const VORBIS_FIELDS: Record<string, keyof TextFields> = { TITLE: 'title', ARTIST: 'artist', ALBUM: 'album' }

/** Entries longer than this are stepped over: cover art (`METADATA_BLOCK_PICTURE`) and lyrics, never a name. */
const MAX_COMMENT_BYTES = 1 << 16
/** How much of a comment block is read at a time, so its many short entries do not cost a read each. */
const COMMENT_WINDOW_BYTES = 4096
/** More entries than any tagger writes; a corrupt count stops here. */
const MAX_COMMENTS = 4096

/** Up to `length` bytes at `offset` of a block: fewer at its end, none past it. */
type ReadBlock = (offset: number, length: number) => Promise<Bytes>

/** A Vorbis comment block (vendor string, then `KEY=value` entries, all little-endian length-prefixed). */
async function readVorbisComments(readBlock: ReadBlock): Promise<AudioTags> {
  let windowAt = 0
  let window = new Bytes(new Uint8Array(0))
  const read: ReadBlock = async (offset, length) => {
    if (offset < windowAt || offset + length > windowAt + window.length) {
      window = await readBlock(offset, Math.max(length, COMMENT_WINDOW_BYTES))
      windowAt = offset
    }
    return window.sub(offset - windowAt, offset - windowAt + length)
  }
  const tags: AudioTags = { ...EMPTY }
  const vendorLength = await read(0, 4)
  if (vendorLength.length < 4) return tags
  let at = 4 + vendorLength.u32le(0)
  const countField = await read(at, 4)
  if (countField.length < 4) return tags
  const count = Math.min(countField.u32le(0), MAX_COMMENTS)
  at += 4
  for (let i = 0; i < count; i += 1) {
    const lengthField = await read(at, 4)
    if (lengthField.length < 4) break
    const length = lengthField.u32le(0)
    const entryAt = at + 4
    at = entryAt + length
    if (length > MAX_COMMENT_BYTES) continue
    const body = await read(entryAt, length)
    if (body.length < length) break
    const entry = body.utf8()
    const equals = entry.indexOf('=')
    const field = equals > 0 ? VORBIS_FIELDS[entry.slice(0, equals).toUpperCase()] : undefined
    if (field && !tags[field]) tags[field] = entry.slice(equals + 1)
    else if (equals > 0) collect(tags, entry.slice(0, equals), entry.slice(equals + 1))
  }
  return tags
}

async function readFlac(file: TagFile): Promise<AudioTags> {
  let at = 4
  for (;;) {
    const header = await file.read(at, 4)
    if (header.length < 4) return { ...EMPTY }
    const last = (header.at(0) & 0x80) !== 0
    const type = header.at(0) & 0x7f
    const length = header.u24be(1)
    if (type === 4) {
      const blockAt = at + 4
      return readVorbisComments((offset, wanted) => file.read(blockAt + offset, Math.min(wanted, length - offset)))
    }
    if (last) return { ...EMPTY }
    at += 4 + length
  }
}

/** A corrupt chain of pages stops here; a comment header of 16 MB in 4 KB pages still fits. */
const MAX_OGG_PAGES = 4096

/**
 * The comment header of an Ogg stream: the second packet of the first
 * logical stream (Vorbis `\x03vorbis`, Opus `OpusTags`). It continues over
 * as many pages as it needs (cover art is written into it), so it is not
 * reassembled: `OggPacket` maps an offset in the packet to the pages it lies
 * on, reading page headers only as far as asked, and the cover is stepped over.
 */
async function readOgg(file: TagFile): Promise<AudioTags> {
  const packet = new OggPacket(file, 1)
  const magic = await packet.read(0, 8)
  const start = magic.at(0) === 3 && magic.latin1(1, 7) === 'vorbis' ? 7 : magic.latin1(0, 8) === 'OpusTags' ? 8 : 0
  return start > 0 ? readVorbisComments((offset, length) => packet.read(start + offset, length)) : { ...EMPTY }
}

/** Packet `wanted` (0 the first) of an Ogg file's first pages, read by its own offsets. */
class OggPacket {
  /** Where the packet's bytes lie in the file, one run per page, in order. */
  private readonly runs: Array<{ from: number; at: number; length: number }> = []
  private mapped = 0
  private pageAt = 0
  private pages = 0
  private packetIndex = 0
  private complete = false

  constructor(private readonly file: TagFile, private readonly wanted: number) {}

  async read(offset: number, length: number): Promise<Bytes> {
    while (!this.complete && this.mapped < offset + length) await this.mapNextPage()
    const parts: Uint8Array[] = []
    let total = 0
    for (const run of this.runs) {
      const from = Math.max(offset, run.from)
      const to = Math.min(offset + length, run.from + run.length)
      if (from >= to) continue
      const part = (await this.file.read(run.at + from - run.from, to - from)).data
      parts.push(part)
      total += part.length
    }
    return concat(parts, total)
  }

  private async mapNextPage(): Promise<void> {
    const header = await this.file.read(this.pageAt, 27)
    if (this.pages >= MAX_OGG_PAGES || header.length < 27 || header.latin1(0, 4) !== 'OggS') {
      this.complete = true
      return
    }
    this.pages += 1
    const segmentCount = header.at(26)
    const lacing = await this.file.read(this.pageAt + 27, segmentCount)
    let at = this.pageAt + 27 + segmentCount
    let runAt = -1
    for (let i = 0; i < lacing.length && !this.complete; i += 1) {
      const segment = lacing.at(i)
      if (this.packetIndex === this.wanted && runAt < 0) runAt = at
      at += segment
      // A segment shorter than 255 bytes ends its packet.
      if (segment < 255) {
        this.complete = this.packetIndex === this.wanted
        this.packetIndex += 1
      }
    }
    if (runAt >= 0) {
      this.runs.push({ from: this.mapped, at: runAt, length: at - runAt })
      this.mapped += at - runAt
    }
    this.pageAt = at
  }
}

function concat(parts: Uint8Array[], total: number): Bytes {
  if (parts.length === 1) return new Bytes(parts[0])
  const joined = new Uint8Array(total)
  let at = 0
  for (const part of parts) {
    joined.set(part, at)
    at += part.length
  }
  return new Bytes(joined)
}

// ---------------------------------------------------------------- MP4

const MP4_FIELDS: Record<string, keyof TextFields> = { '©nam': 'title', '©ART': 'artist', '©alb': 'album' }

type Atom = { type: string; bodyAt: number; end: number }

/** The atom starting at `at`, inside a parent ending at `to`, or null where none fits. */
async function atomAt(file: TagFile, at: number, to: number): Promise<Atom | null> {
  if (at + 8 > to) return null
  const header = await file.read(at, 16)
  if (header.length < 8) return null
  let size = header.u32be(0)
  let headerLength = 8
  if (size === 1 && header.length >= 16) {
    size = header.u64be(8)
    headerLength = 16
  } else if (size === 0) size = to - at
  if (size < headerLength) return null
  return { type: header.latin1(4, 8), bodyAt: at + headerLength, end: Math.min(to, at + size) }
}

/** The atoms between `from` and `to`. */
async function atoms(file: TagFile, from: number, to: number): Promise<Atom[]> {
  const found: Atom[] = []
  for (let atom = await atomAt(file, from, to); atom; atom = await atomAt(file, atom.end, to)) found.push(atom)
  return found
}

/** `parent`'s first child of `type`, walked one header at a time so nothing after it is read. */
async function child(file: TagFile, parent: { bodyAt: number; end: number }, type: string): Promise<Atom | null> {
  for (let atom = await atomAt(file, parent.bodyAt, parent.end); atom; atom = await atomAt(file, atom.end, parent.end)) {
    if (atom.type === type) return atom
  }
  return null
}

async function readMp4(file: TagFile): Promise<AudioTags> {
  const root = { bodyAt: 0, end: file.size }
  const moov = await child(file, root, 'moov')
  const udta = moov && await child(file, moov, 'udta')
  const meta = udta && await child(file, udta, 'meta')
  // `meta` is a full atom: four bytes of version and flags precede its children.
  const ilst = meta && await child(file, { bodyAt: meta.bodyAt + 4, end: meta.end }, 'ilst')
  const tags: AudioTags = { ...EMPTY }
  if (!ilst) return tags
  for (const item of await atoms(file, ilst.bodyAt, ilst.end)) {
    const field = MP4_FIELDS[item.type]
    let key = item.type
    if (key === '----') {
      const name = await child(file, item, 'name')
      if (name) key = (await file.read(name.bodyAt + 4, name.end - name.bodyAt - 4)).utf8()
    }
    if (!field && !tagKind(key)) continue
    const data = await child(file, item, 'data')
    // `data`: a type word (1 = UTF-8), a locale word, then the value.
    if (!data || data.end < data.bodyAt + 8) continue
    const bytes = await file.read(data.bodyAt + 8, data.end - data.bodyAt - 8)
    if (field) tags[field] ||= bytes.utf8()
    else collect(tags, key, key === 'gnre' ? String(bytes.at(0) * 256 + bytes.at(1) - 1) : bytes.utf8())
  }
  return tags
}

// ---------------------------------------------------------------- RIFF (WAV)

const RIFF_INFO_FIELDS: Record<string, keyof TextFields> = { INAM: 'title', IART: 'artist', IPRD: 'album' }

async function readRiff(file: TagFile): Promise<AudioTags> {
  let info: AudioTags = { ...EMPTY }
  let id3: AudioTags = { ...EMPTY }
  let at = 12
  while (at + 8 <= file.size) {
    const header = await file.read(at, 12)
    if (header.length < 8) break
    const id = header.latin1(0, 4)
    const size = header.u32le(4)
    if (id === 'LIST' && header.latin1(8, 12) === 'INFO') info = await readRiffInfo(file, at + 12, at + 8 + size)
    else if (id === 'id3 ' || id === 'ID3 ') id3 = await readId3v2(file, at + 8)
    // A recording cut off before its header was completed: the audio runs to the end of the file.
    else if (id === 'data' && size === 0) break
    at += 8 + size + (size % 2)
  }
  return merge(id3, info)
}

async function readRiffInfo(file: TagFile, from: number, to: number): Promise<AudioTags> {
  const tags: AudioTags = { ...EMPTY }
  let at = from
  while (at + 8 <= to) {
    const header = await file.read(at, 8)
    if (header.length < 8) break
    const size = header.u32le(4)
    const field = RIFF_INFO_FIELDS[header.latin1(0, 4)]
    if (header.latin1(0, 4) === 'IGNR') collect(tags, 'IGNR', (await file.read(at + 8, size)).utf8())
    if (field && !tags[field]) tags[field] = (await file.read(at + 8, size)).utf8().split('\u0000')[0]
    at += 8 + size + (size % 2)
  }
  return tags
}
