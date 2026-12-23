import { describe, expect, it } from 'vitest'
import { readAheadSource, type AudioFileSource } from './audioFileSource'
import { readAudioTags } from './audioTags'

/** The file's bytes as a source, read ahead by a few bytes only, so ranges are fetched and cut many times over. */
const source = (bytes: Uint8Array): AudioFileSource =>
  readAheadSource(bytes.length, async (offset, length) => bytes.slice(offset, offset + length), 64)

/** A source whose every read fails, as a file the provider will not open. */
const unreadable: AudioFileSource = { size: 1000, read: () => Promise.reject(new Error('gone')) }

const NONE = { title: '', artist: '', album: '' }

/**
 * Each container built by hand to its specification. The reader was also
 * checked against files ffmpeg wrote in every supported format (MP3 with
 * ID3v2.3 and 2.4, FLAC, Ogg Vorbis, Opus, M4A, WAV), which is not repeated
 * here because CI has no ffmpeg.
 */
describe('readAudioTags', () => {
  const id3Frame = (id: string, text: string, encoding = 3) => {
    const body = Buffer.concat([Buffer.from([encoding]), encoding === 1 ? Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]) : Buffer.from(text, encoding === 3 ? 'utf8' : 'latin1')])
    const header = Buffer.alloc(10)
    header.write(id, 0, 'latin1')
    header.writeUInt32BE(body.length, 4)
    return Buffer.concat([header, body])
  }
  const id3v2 = (frames: Buffer[]) => {
    const body = Buffer.concat(frames)
    const header = Buffer.from([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 0])
    const n = body.length
    header.set([(n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f], 6)
    return Buffer.concat([header, body, Buffer.alloc(64)])
  }
  const id3v1 = (title: string, artist: string, album: string, genre = 255 /* unspecified */) => {
    const tag = Buffer.alloc(128)
    tag.write('TAG', 0, 'latin1')
    tag[127] = genre
    tag.write(title, 3, 'latin1')
    tag.write(artist, 33, 'latin1')
    tag.write(album, 63, 'latin1')
    return tag
  }
  const vorbisComments = (entries: string[]) => {
    const vendor = Buffer.from('vendor', 'utf8')
    const parts = [u32le(vendor.length), vendor, u32le(entries.length)]
    for (const entry of entries) {
      const text = Buffer.from(entry, 'utf8')
      parts.push(u32le(text.length), text)
    }
    return Buffer.concat(parts)
  }
  const u32le = (value: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(value); return b }
  const atom = (type: string, ...children: Buffer[]) => {
    const body = Buffer.concat(children)
    const header = Buffer.alloc(8)
    header.writeUInt32BE(8 + body.length)
    header.write(type, 4, 'latin1')
    return Buffer.concat([header, body])
  }

  it('reads ID3v2 frames, stepping over ones it does not want', async () => {
    const big = id3Frame('APIC', 'x'.repeat(5000))
    const bytes = id3v2([id3Frame('TPE1', 'Ärtist'), big, id3Frame('TIT2', 'Title', 1), id3Frame('TALB', 'Album', 0)])
    expect(await readAudioTags(source(bytes))).toEqual({ title: 'Title', artist: 'Ärtist', album: 'Album' })
  })

  it('reads descriptive frames after core metadata and preserves separate tag kinds', async () => {
    const file = id3v2([
      id3Frame('TIT2', 'Title'), id3Frame('TALB', 'Album'), id3Frame('TPE1', 'Artist'),
      id3Frame('TCON', '(17);rock;Jazz'), id3Frame('TXXX', 'SUBGENRE\0Post-rock'),
      id3Frame('TMOO', 'Calm\0Quiet'), id3Frame('TIT1', 'Evening'),
    ])
    expect((await readAudioTags(source(file))).embeddedTags).toEqual({
      genre: ['Rock', 'Jazz'], subgenre: ['Post-rock'], mood: ['Calm', 'Quiet'], grouping: ['Evening'],
    })
  })

  it('keeps repeated FLAC tags and ignores free text comments', async () => {
    const comments = vorbisComments(['GENRE=Rock', 'genre=Pop', 'MOOD=Happy', 'COMMENT=Other'])
    const block = Buffer.alloc(4)
    block[0] = 0x84
    block.writeUIntBE(comments.length, 1, 3)
    const file = Buffer.concat([Buffer.from('fLaC'), block, comments])
    expect((await readAudioTags(source(file))).embeddedTags).toEqual({ genre: ['Rock', 'Pop'], mood: ['Happy'] })
  })

  it('reads M4A genre and grouping', async () => {
    const field = (name: string, value: string) => atom(name, atom('data', Buffer.alloc(8), Buffer.from(value)))
    const list = atom('ilst', field('©gen', 'Jazz'), field('©grp', 'Piano'))
    const file = Buffer.concat([atom('ftyp', Buffer.alloc(8)), atom('moov', atom('udta', atom('meta', Buffer.alloc(4), list)))])
    expect((await readAudioTags(source(file))).embeddedTags).toEqual({ genre: ['Jazz'], grouping: ['Piano'] })
  })

  it('fills fields ID3v2 lacks from ID3v1', async () => {
    const bytes = Buffer.concat([id3v2([id3Frame('TIT2', 'Title')]), id3v1('Old', 'Old Artist', '')])
    expect(await readAudioTags(source(bytes))).toEqual({ title: 'Title', artist: 'Old Artist', album: '' })
  })

  it('reads an ID3v1 genre byte, but not 0, which a zero-filled tag leaves behind', async () => {
    const mp3 = (genre: number) => Buffer.concat([Buffer.alloc(256), id3v1('T', 'A', 'B', genre)])
    expect((await readAudioTags(source(mp3(17)))).embeddedTags).toEqual({ genre: ['Rock'] })
    expect((await readAudioTags(source(mp3(0)))).embeddedTags).toBeUndefined()
    expect((await readAudioTags(source(mp3(255)))).embeddedTags).toBeUndefined()
  })

  it('reads ID3v1 only for text ID3v2 lacks, not for its genre', async () => {
    const full = id3v2([id3Frame('TIT2', 'Title'), id3Frame('TPE1', 'Artist'), id3Frame('TALB', 'Album')])
    expect(await readAudioTags(source(Buffer.concat([full, id3v1('Old', 'Old', 'Old', 17)])))).toEqual({ title: 'Title', artist: 'Artist', album: 'Album' })
  })

  it('reads FLAC and Ogg Vorbis comments', async () => {
    const comments = vorbisComments(['ARTIST=Artist', 'title=Title', 'ALBUM=Album'])
    const block = Buffer.alloc(4)
    block[0] = 0x80 | 4
    block.writeUIntBE(comments.length, 1, 3)
    expect(await readAudioTags(source(Buffer.concat([Buffer.from('fLaC', 'latin1'), block, comments])))).toEqual({ title: 'Title', artist: 'Artist', album: 'Album' })

    const page = (packets: Buffer[]) => {
      const lacing: number[] = []
      for (const packet of packets) {
        let left = packet.length
        while (left >= 255) { lacing.push(255); left -= 255 }
        lacing.push(left)
      }
      const header = Buffer.alloc(27)
      header.write('OggS', 0, 'latin1')
      header[26] = lacing.length
      return Buffer.concat([header, Buffer.from(lacing), ...packets])
    }
    const identification = Buffer.concat([Buffer.from([1]), Buffer.from('vorbis', 'latin1'), Buffer.alloc(23)])
    const comment = Buffer.concat([Buffer.from([3]), Buffer.from('vorbis', 'latin1'), vorbisComments(['TITLE=' + 'T'.repeat(300)])])
    expect((await readAudioTags(source(page([identification, comment])))).title).toBe('T'.repeat(300))
  })

  /** An Ogg stream of two packets, the second cut into pages of `pagePayload` bytes at most. */
  const oggOf = (first: Buffer, second: Buffer, pagePayload: number) => {
    const page = (lacing: number[], body: Buffer) => {
      const header = Buffer.alloc(27)
      header.write('OggS', 0, 'latin1')
      header[26] = lacing.length
      return Buffer.concat([header, Buffer.from(lacing), body])
    }
    const pages = [page([first.length], first)]
    const perPage = Math.floor(pagePayload / 255)
    for (let at = 0; at <= second.length;) {
      const lacing: number[] = []
      let length = 0
      while (lacing.length < perPage && at + length <= second.length) {
        const segment = Math.min(255, second.length - at - length)
        lacing.push(segment)
        length += segment
        if (segment < 255) break
      }
      pages.push(page(lacing, second.subarray(at, at + length)))
      at += length
      if (lacing[lacing.length - 1] < 255) break
    }
    return Buffer.concat(pages)
  }

  it('reads an Opus file whose cover art runs over hundreds of pages, names before and after it', async () => {
    const cover = 'METADATA_BLOCK_PICTURE=' + 'A'.repeat(2_000_000)
    const packet = Buffer.concat([Buffer.from('OpusTags', 'latin1'), vorbisComments(['TITLE=Title', cover, 'ARTIST=Artist', 'ALBUM=Album'])])
    for (const pagePayload of [4096, 65025]) {
      let fetched = 0
      const bytes = oggOf(Buffer.from('OpusHead', 'latin1'), packet, pagePayload)
      const counted = readAheadSource(bytes.length, async (offset, length) => { fetched += length; return bytes.subarray(offset, offset + length) }, 64)
      expect(await readAudioTags(counted)).toEqual({ title: 'Title', artist: 'Artist', album: 'Album' })
      // The cover is stepped over, not read.
      expect(fetched).toBeLessThan(200_000)
    }
  })

  it('stops at a comment cut off by the end of the file, keeping the ones before it', async () => {
    const packet = Buffer.concat([Buffer.from('OpusTags', 'latin1'), vorbisComments(['TITLE=Title', 'ARTIST=' + 'A'.repeat(1000)])])
    const bytes = oggOf(Buffer.from('OpusHead', 'latin1'), packet, 65025)
    expect(await readAudioTags(source(bytes.subarray(0, bytes.length - 500)))).toEqual({ title: 'Title', artist: '', album: '' })
  })

  it('does not search the audio of a WAV recording that was cut off', async () => {
    const riff = Buffer.concat([Buffer.from('RIFF', 'latin1'), u32le(0), Buffer.from('WAVE', 'latin1'), Buffer.from('data', 'latin1'), u32le(0), Buffer.alloc(100_000)])
    let reads = 0
    const counted: AudioFileSource = { size: riff.length, read: async (offset, length) => { reads += 1; return riff.subarray(offset, offset + length) } }
    expect(await readAudioTags(counted)).toEqual(NONE)
    expect(reads).toBeLessThan(10)
  })

  it('reads an M4A ilst', async () => {
    const item = (type: string, text: string) => atom(type, atom('data', Buffer.from([0, 0, 0, 1, 0, 0, 0, 0]), Buffer.from(text, 'utf8')))
    const meta = atom('meta', Buffer.alloc(4), atom('hdlr', Buffer.alloc(24)), atom('ilst', item('©nam', 'Title'), item('©ART', 'Artist'), item('©alb', 'Album')))
    const bytes = Buffer.concat([atom('ftyp', Buffer.from('M4A ', 'latin1')), atom('mdat', Buffer.alloc(3000)), atom('moov', atom('mvhd', Buffer.alloc(100)), atom('udta', meta))])
    expect(await readAudioTags(source(bytes))).toEqual({ title: 'Title', artist: 'Artist', album: 'Album' })
  })

  it('reads a WAV LIST/INFO chunk', async () => {
    const field = (id: string, text: string) => { const body = Buffer.from(text + '\u0000', 'utf8'); const h = Buffer.alloc(8); h.write(id, 0, 'latin1'); h.writeUInt32LE(body.length, 4); return Buffer.concat([h, body, Buffer.alloc(body.length % 2)]) }
    const info = Buffer.concat([Buffer.from('INFO', 'latin1'), field('INAM', 'Title'), field('IART', 'Artist')])
    const list = Buffer.concat([Buffer.from('LIST', 'latin1'), u32le(info.length), info])
    const riff = Buffer.concat([Buffer.from('RIFF', 'latin1'), u32le(4 + list.length), Buffer.from('WAVE', 'latin1')])
    expect(await readAudioTags(source(Buffer.concat([riff, list])))).toEqual({ title: 'Title', artist: 'Artist', album: '' })
  })

  it('reads empty fields for a file with no tags, or one that cannot be read', async () => {
    expect(await readAudioTags(source(Buffer.alloc(500)))).toEqual(NONE)
    expect(await readAudioTags(unreadable)).toEqual(NONE)
  })
})
