import { beforeEach, describe, expect, it, vi } from 'vitest'

const bus = vi.hoisted(() => ({ haltOutput: vi.fn(), resumeOutput: vi.fn(async () => {}), setOutputSink: vi.fn(async () => {}) }))
const player = vi.hoisted(() => ({ halt: vi.fn(), unhalt: vi.fn() }))
const heard = vi.hoisted(() => ({ music: false }))
vi.mock('@thockdown/soundscape/audioOutputBus', () => bus)
vi.mock('@thockdown/visualizer/sound/MusicPlayerService', () => ({ musicPlayerService: player }))
vi.mock('@thockdown/visualizer/sound/nowPlaying', () => ({ readNowPlaying: () => ({ musicPlaying: heard.music }) }))
vi.mock('@thockdown/soundscape/soundscapeTap', () => ({ soundscapeHeardGain: () => 0 }))

const device = (deviceId: string, groupId: string, label: string) => ({ deviceId, groupId, label, kind: 'audiooutput' }) as MediaDeviceInfo
let listed: MediaDeviceInfo[] = []
let onChange: () => void = () => {}
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('the desktop audio connection (phone rules on media devices)', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    heard.music = false
    listed = [device('default', 'g1', 'Default - Speakers (Realtek)'), device('spk', 'g1', 'Speakers (Realtek)'), device('bt', 'g2', 'WH-1000XM4 (Bluetooth)')]
    vi.stubGlobal('navigator', { mediaDevices: { enumerateDevices: async () => listed, addEventListener: (_: string, listener: () => void) => { onChange = listener } } })
  })

  it('names, draws and picks the outputs, and halts when the output heard disappears while heard', async () => {
    const { installDesktopAudioConnection, setRememberedOutput, outputKindOf } = await import('./desktopAudioConnection')
    const { readAudioConnection, resumeAudioConnection } = await import('@thockdown/visualizer/sound/audioConnection')
    const remembered: string[] = []
    installDesktopAudioConnection((id) => remembered.push(id))
    await settle()
    expect(readAudioConnection().outputs.map((output) => [output.name, output.kind, output.active])).toEqual([
      ['Speakers (Realtek)', 'speaker', true], ['WH-1000XM4 (Bluetooth)', 'bluetooth', false],
    ])
    // A pick sends the sound there and is remembered.
    resumeAudioConnection(readAudioConnection().outputs[1]!.id)
    expect(remembered).toEqual(['bt'])
    setRememberedOutput('bt')
    expect(bus.setOutputSink).toHaveBeenLastCalledWith('bt')
    expect(readAudioConnection().outputs[1]!.active).toBe(true)
    // The headphones go while music plays: everything halts, nothing else changes.
    heard.music = true
    listed = listed.filter((entry) => entry.deviceId !== 'bt')
    onChange()
    await settle()
    expect(readAudioConnection().connected).toBe(false)
    expect(bus.haltOutput).toHaveBeenCalledTimes(1)
    expect(player.halt).toHaveBeenCalledTimes(1)
    // The transport's tap resumes on the output available.
    resumeAudioConnection()
    expect(readAudioConnection().connected).toBe(true)
    expect(bus.resumeOutput).toHaveBeenCalledTimes(1)
    expect(player.unhalt).toHaveBeenCalledTimes(1)
    expect(bus.setOutputSink).toHaveBeenLastCalledWith('')
    expect(outputKindOf('HDMI Output (NVIDIA High Definition Audio)')).toBe('hdmi')
  })

  it('follows the output without halting when nothing is heard', async () => {
    const { installDesktopAudioConnection, setRememberedOutput } = await import('./desktopAudioConnection')
    const { readAudioConnection } = await import('@thockdown/visualizer/sound/audioConnection')
    installDesktopAudioConnection(() => {})
    await settle()
    setRememberedOutput('bt')
    listed = listed.filter((entry) => entry.deviceId !== 'bt')
    onChange()
    await settle()
    expect(readAudioConnection().connected).toBe(true)
    expect(bus.haltOutput).not.toHaveBeenCalled()
    expect(readAudioConnection().outputs.find((output) => output.active)?.name).toBe('Speakers (Realtek)')
  })
})
