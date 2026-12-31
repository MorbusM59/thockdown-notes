// The phone app's Notes tab in a browser, over files of its own, with fingers:
// what verifyPhoneNotes.mjs and verifyPhoneBook.mjs are written on.
import { chromium, devices } from 'playwright'
import { PHONE_APP_ROOT, startDevServer } from './perfHarness.mjs'

/** Runs in the page before the app: a folder of notes, one long enough for the windowed pane. */
function installFiles() {
  const words = 'lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor'
  const long = ['# The long note', '', '[To the middle]($#middle)', '', `| ${Array.from({ length: 14 }, (_, i) => `Column ${i}`).join(' | ')} |`, `|${' --- |'.repeat(14)}`, `| ${Array.from({ length: 14 }, (_, i) => `value ${i}`).join(' | ')} |`, '']
  for (let i = 1; i <= 400; i += 1) {
    if (i === 200) long.push('## Halfway [here](#middle)', '')
    long.push(`Paragraph ${i}: ${words}, ${words}.`, '')
  }
  const texts = {
    'long.md': long.join('\n'),
    'book.md': ['# The book', '', 'By nobody.', '', ...Array.from({ length: 6 }, (_, c) => [`## Chapter ${c + 1}`, '', ...Array.from({ length: 30 }, (_, i) => [`Chapter ${c + 1}, paragraph ${i + 1}: ${words}.`, '', ...(i === 14 ? [`### Section ${c + 1}`, ''] : [])]).flat()]).flat()].join('\n'),
    'short.md': '# Short\n\nA short note with **bold** text.\n\n- [ ] open\n- [x] done\n\n```js\nconst wide = "a line of code that is a good deal wider than the page of a phone is, so it pans";\n```\n\n![A plan](images/Plan.svg)\n\n![Gone](images/gone.png)\n\n[The middle of the long note](long.md#middle) and [a lost note](lost.md)\n',
    'sub/plan.txt': 'A plan in a subfolder.',
  }
  // What was written stays over a reload, as files and the app's storage do.
  const kept = JSON.parse(localStorage.getItem('__phone') ?? 'null') ?? { texts, drafts: {}, own: {} }
  const save = () => localStorage.setItem('__phone', JSON.stringify(kept))
  const bytesOf = (text) => new TextEncoder().encode(text)
  const textOf = (bytes) => new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes)
  const holds = (source, document) => (document !== null ? kept.texts[document] : kept.own[source] ?? kept.texts['Single.md'] ?? 'A single file.')
  /** A name of that kind nothing has, as Android's storage gives one: capitals make no difference. */
  const free = (folder, name) => {
    const taken = (id) => Object.keys(kept.texts).some((held) => held.toLowerCase() === id.toLowerCase())
    let id = folder + name
    for (let number = 1; taken(id); number += 1) id = folder + name.replace(/(\.[^.]*)$/, ` (${number})$1`)
    return id
  }
  window.__texts = kept.texts
  window.__phone = kept
  window.__savePhone = save
  window.__files = {
    pickFolder: async () => ({ uri: 'content://tree/notes', name: 'My notes' }),
    pickFiles: async () => [{ uri: 'content://file/song', name: 'song.mp3' }, { uri: 'content://file/single', name: 'Single.md' }],
    keep: async (uris) => ({ held: ['content://tree/notes', 'content://file/single', ...uris], leftOut: 0, limit: 512 }),
    release: async (uri) => { (window.__released ??= []).push(uri) },
    pictureSrc: (_source, document) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80" id="${document}"><rect width="120" height="80" fill="teal"/></svg>`)}`,
    list: async (_uri, folders) => (folders.length === 0 ? [null] : folders).map((folder) => folder === null
      ? { folders: [{ id: 'sub', name: 'sub' }, { id: 'hidden', name: '.trash' }, { id: 'images', name: 'images' }], files: [{ id: 'pic', name: 'picture.png' }, ...Object.keys(kept.texts).filter((id) => !id.includes('/') && id !== 'Single.md').map((id) => ({ id, name: id }))] }
      : folder === 'images' ? { folders: [], files: [{ id: 'plan', name: 'plan.svg' }] } : { folders: [], files: Object.keys(kept.texts).filter((id) => id.startsWith(`${folder}/`)).map((id) => ({ id, name: id.slice(folder.length + 1) })) }),
    read: async (source, document) => {
      if (window.__gone === document) throw new Error('no such file')
      return { bytes: bytesOf(holds(source, document)), version: holds(source, document) }
    },
    write: async (source, document, bytes, version, { key, record }) => {
      if (window.__failWrites || window.__gone === document) throw new Error('refused')
      const found = holds(source, document)
      if (found !== version) return { found: { bytes: bytesOf(found), version: found } }
      if (document === null && kept.own[source] !== undefined) kept.own[source] = textOf(bytes)
      else kept.texts[document ?? 'Single.md'] = textOf(bytes)
      if (kept.drafts[key]) kept.drafts[key].record = record
      window.__writes = (window.__writes ?? 0) + 1
      save()
      return { version: textOf(bytes) }
    },
    create: async (_source, folder, name, bytes) => {
      const id = free(folder === null ? '' : `${folder}/`, name)
      kept.texts[id] = textOf(bytes)
      save()
      return { id, name: id.slice(id.lastIndexOf('/') + 1) }
    },
    rename: async (_source, document, name) => {
      if (window.__failRenames) throw new Error('refused')
      const folder = document.slice(0, document.lastIndexOf('/') + 1)
      const id = free(folder, name)
      kept.texts[id] = kept.texts[document]
      delete kept.texts[document]
      save()
      return { id, name: id.slice(folder.length) }
    },
    createOwn: async (name, bytes) => {
      const uri = `file:///own/${encodeURIComponent(name)}`
      kept.own[uri] = textOf(bytes)
      save()
      return { uri, name }
    },
    keepDraft: async (key, record, base) => {
      kept.drafts[key] = { record, base: base === null ? kept.drafts[key].base : textOf(base) }
      save()
    },
    drafts: async () => Object.entries(kept.drafts).map(([key, { record, base }]) => ({ key, record, base: bytesOf(base) })),
    dropDraft: async (key) => {
      delete kept.drafts[key]
      save()
    },
  }
}

/**
 * Runs `verify` with the app open, prints what it checks and ends the process
 * with the outcome. `--shots=<directory>` keeps its pictures.
 */
export async function runPhoneNotesCheck(port, verify) {
  const shots = process.argv.find((arg) => arg.startsWith('--shots='))?.slice('--shots='.length)
  const failures = []
  const check = (label, ok, detail = '') => {
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok || detail === '' ? '' : `  (${detail})`}`)
    if (!ok) failures.push(label)
  }
  const server = await startDevServer(port, PHONE_APP_ROOT)
  let browser
  try {
    browser = await chromium.launch()
    const context = await browser.newContext({ ...devices['Pixel 7'] })
    const page = await context.newPage()
    page.on('pageerror', (error) => check(`no error on the page: ${error.message}`, false))
    page.setDefaultTimeout(10_000)
    await page.addInitScript(installFiles)
    // In place of Android's files, installed where the app installs those.
    await page.route('**/src/nativeNotes.ts*', (route) => route.fulfill({
      contentType: 'text/javascript',
      body: "import { installNoteFiles } from '/src/noteFiles.ts'\nexport const installNativeNotes = () => installNoteFiles(window.__files)",
    }))
    const cdp = await context.newCDPSession(page)
    const settle = (ms = 500) => page.waitForTimeout(ms)
    const shot = async (name) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }) }
    /** A button by the start of its name, the tabs and their sections aside. */
    const button = (label) => page.locator(`button:not([role=tab], [role=radio])[aria-label^="${label}"]`).first()
    /** A primary tab, or a section of the one shown. */
    const tab = (name) => page.locator(`[role=tab][aria-label="${name}"], .sidebar-section-row [role=radio][aria-label="${name}"]`)
    const isOn = async (name) => await tab(name).getAttribute('aria-checked') === 'true'
    /** Notes, in the Editor or the Reader. */
    const toMode = async (name) => {
      if (await tab('Notes').getAttribute('aria-selected') !== 'true') await tab('Notes').tap()
      await tab(name).tap()
    }
    const start = async () => {
      await page.goto(`http://localhost:${port}/`)
      await page.locator('[role=tab][aria-label="Notes"]').waitFor()
    }
    const drag = async (from, to, { steps = 8, stepMs = 12, restMs = 0 } = {}) => {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] })
      for (let i = 1; i <= steps; i += 1) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps }] })
        await page.waitForTimeout(stepMs)
      }
      if (restMs) await page.waitForTimeout(restMs)
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    }
    const scroller = page.locator('.mobile-reader .markdown-preview')
    /** The paragraph at the top of the page, and where on the screen it is. */
    const topText = () => scroller.evaluate((pane) => {
      const top = pane.getBoundingClientRect().top + 40
      for (const element of pane.querySelectorAll('p, h1, h2')) {
        const rect = element.getBoundingClientRect()
        if (rect.bottom > top) return { text: element.textContent.slice(0, 18), y: Math.round(rect.top) }
      }
      return { text: '', y: 0 }
    })
    const same = (a, b) => a.text === b.text && Math.abs(a.y - b.y) <= 2
    const both = (a, b) => `${JSON.stringify(a)} then ${JSON.stringify(b)}`
    /** Opens a note, which Notes does in the Editor, and goes to the Reader, which the Library opens at once. */
    const openFromList = async (title) => {
      await page.locator('.options-music-song-title', { hasText: title }).last().tap()
      if (await tab('Notes').getAttribute('aria-selected') === 'true') {
        await page.locator('.mobile-reader .cm-content').waitFor()
        await tab('Reader').tap()
      }
      await scroller.waitFor()
      await settle(900)
    }

    const hold = async (label) => {
      const box = await button(label).boundingBox()
      const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
      await drag(at, at, { steps: 1, restMs: 600 })
      await settle(700)
    }
    const setSize = (sizePx) => page.evaluate(async (size) => (await import('/src/noteStore.ts')).setReaderFont({ sizePx: size }), sizePx)
    /** Opens the Notes tab and adds the folder of notes. */
    const addFolder = async () => {
      await start()
      await tab('Notes').tap()
      await settle()
      await shot('1-empty')
      await button('Add a folder').tap()
      await settle(800)
    }
    await verify({ page, check, settle, shot, button, tab, isOn, toMode, start, drag, hold, scroller, topText, same, both, openFromList, setSize, addFolder })
  } catch (error) {
    check(`the check ran to its end: ${error.message}`, false)
  } finally {
    await browser?.close()
    await server.stop()
  }
  process.exit(failures.length === 0 ? 0 : 1)
}
