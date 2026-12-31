// verify: reads-repository
/**
 * Every method the page declares on a native plugin's interface exists on
 * the Android side as a `@PluginMethod` of the plugin registered under that
 * name. Capacitor resolves a call by name at run time, so a method renamed on
 * one side only compiles on both and fails only on the phone, as "not
 * implemented on android" (the Playback log's reads did, after a rename of the
 * native log class also renamed its plugin methods).
 */
import { readdirSync, readFileSync } from 'fs'
import { join } from 'path'
import { describe, expect, it } from 'vitest'

const SRC = __dirname
const JAVA = join(__dirname, '../android/app/src/main/java/com/thockdown/soundscapes')
/** Capacitor's own, on every plugin. */
const BUILT_IN = new Set(['addListener', 'removeAllListeners'])

function javaMethods(): Map<string, Set<string>> {
  const plugins = new Map<string, Set<string>>()
  for (const file of readdirSync(JAVA).filter((name) => name.endsWith('.java'))) {
    const text = readFileSync(join(JAVA, file), 'utf8')
    const name = /@CapacitorPlugin\(\s*name\s*=\s*"([^"]+)"/.exec(text)?.[1]
    if (!name) continue
    const methods = plugins.get(name) ?? new Set<string>()
    for (const match of text.matchAll(/@PluginMethod[^\n]*\n\s*public\s+void\s+(\w+)\s*\(/g)) methods.add(match[1])
    plugins.set(name, methods)
  }
  return plugins
}

function declared(): Array<{ file: string; plugin: string; methods: string[] }> {
  const found: Array<{ file: string; plugin: string; methods: string[] }> = []
  for (const file of readdirSync(SRC).filter((name) => /\.tsx?$/.test(name) && !name.includes('.test.'))) {
    const text = readFileSync(join(SRC, file), 'utf8')
    for (const match of text.matchAll(/registerPlugin<(\w+)>\('(\w+)'\)/g)) {
      const body = new RegExp(`interface ${match[1]}\\b[^{]*\\{([\\s\\S]*?)\\n\\}`).exec(text)?.[1]
      if (body === undefined) continue
      const methods = [...body.matchAll(/^\s{2}(\w+)\s*\(/gm)].map((entry) => entry[1]).filter((name) => !BUILT_IN.has(name))
      found.push({ file, plugin: match[2], methods: [...new Set(methods)] })
    }
  }
  return found
}

describe('native plugins', () => {
  const java = javaMethods()
  const pages = declared()

  it('finds the plugins on both sides', () => {
    expect(pages.length).toBeGreaterThanOrEqual(5)
    for (const page of pages) expect(java.has(page.plugin), `${page.file}: no Java plugin "${page.plugin}"`).toBe(true)
  })

  it('declares no method the Android plugin lacks', () => {
    const missing = pages.flatMap((page) => page.methods
      .filter((method) => !java.get(page.plugin)?.has(method))
      .map((method) => `${page.file}: ${page.plugin}.${method}`))
    expect(missing).toEqual([])
  })

  /**
   * `JSONObject.put` drops a key given Java's null, so a value the page
   * declares as `| null` would arrive as `undefined` and pass every
   * `=== null` check: the native side has to put `JSONObject.NULL` itself.
   */
  it('sends an explicit null for every value the page declares nullable', () => {
    const sent = (file: string, type: RegExp) => [...readFileSync(join(SRC, file), 'utf8').matchAll(type)]
      .flatMap((match) => [...match[1].matchAll(/(\w+): [^;}\n]*\| null/g)].map((entry) => entry[1]))
    const nullable: Array<[string, string[]]> = [
      ['MusicPlugin.java', sent('nativeMusic.ts', /addListener\(event: '\w+', listener: \(data: \{([^}]*)\}/g)],
      ['BackgroundAudioPlugin.java', sent('backgroundAudioHost.ts', /interface SessionState \{([\s\S]*?)\n\}/g)],
    ]
    for (const [file, keys] of nullable) {
      expect(keys.length, file).toBeGreaterThan(0)
      const java = readFileSync(join(JAVA, file), 'utf8')
      for (const key of keys) {
        const puts = [...java.matchAll(new RegExp(`\\.put\\("${key}",(.*)`, 'g'))].map((match) => match[1])
        expect(puts.length, `${file}: ${key}`).toBeGreaterThan(0)
        for (const put of puts) expect(put, `${file}: ${key}`).toContain('JSONObject.NULL')
      }
    }
  })
})
