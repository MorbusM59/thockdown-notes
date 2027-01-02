#!/usr/bin/env node
// How long the way back from a list to the phone's last note takes, in the
// Reader and the Editor: from the tap's click to the last frame in which what is on
// screen still changed. On a processor slowed down four times; a browser's
// figures, to compare with each other and not with a phone's.
//
//   node apps/notes/scripts/perf/measurePhoneNoteReturn.mjs
import { runPhoneNotesCheck } from './phoneNotesHarness.mjs'

await runPhoneNotesCheck(5431, async ({ page, noteButton, check, settle, button, addNotes, openFromList, toMode, tab }) => {
  await addNotes()
  // A book of two megabytes beside the short note.
  await page.evaluate(async () => {
    const { notesDatabase } = await import('/src/notesDatabase.ts')
    const words = 'lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor '.repeat(5)
    await notesDatabase.create([['# Huge', ...Array.from({ length: 5200 }, (_, i) => `Paragraph ${i}: ${words}`)].join('\n\n')])
  })
  await tab('By date').tap()
  await settle()
  const cdp = await page.context().newCDPSession(page)
  for (const title of ['Short', 'Huge']) {
    await openFromList(title)
    await settle(title === 'Huge' ? 4000 : 500)
    for (const mode of ['Reader', 'Editor']) {
      await toMode(mode)
      await settle(2500)
      const pane = mode === 'Reader' ? '.mobile-reader .markdown-preview' : '.mobile-reader .cm-scroller'
      await page.locator(pane).evaluate((scroller) => { scroller.scrollTop = scroller.scrollHeight * 0.4 })
      await settle(1500)
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
      const runs = []
      for (let run = 0; run < 5; run += 1) {
        await button('Back to the list').tap()
        await settle(1500)
        await page.evaluate((selector) => {
          window.__return = new Promise((resolve) => {
            document.querySelector('.mobile-note-mode').addEventListener('click', () => {
              const from = performance.now()
              let last = ''
              let changed = 0
              let frames = 0
              let changedFrame = 0
              const look = () => {
                const now = performance.now() - from
                frames += 1
                const scroller = document.querySelector(selector)
                const box = scroller?.getBoundingClientRect()
                const line = scroller && [...scroller.querySelectorAll('p, .cm-line')].find((one) => one.getBoundingClientRect().bottom > box.top + 40)
                const isSeen = line?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) ?? false
                const seen = isSeen ? `${line.textContent.slice(0, 20)} ${Math.round(line.getBoundingClientRect().top)}` : ''
                if (seen !== last) { last = seen; changed = now; changedFrame = frames }
                if (now < 3000) requestAnimationFrame(look)
                else resolve({ ms: Math.round(changed), frame: changedFrame, seen: last })
              }
              requestAnimationFrame(look)
            }, { once: true })
          })
        }, pane)
        await noteButton.tap()
        runs.push(await page.evaluate(() => window.__return))
      }
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })
      const middle = [...runs].sort((a, b) => a.ms - b.ms)[2]
      console.log(`${title}, ${mode}: ${middle.ms} ms, frame ${middle.frame}  (${runs.map(({ ms }) => ms).join(' ')})  ${middle.seen}`)
      check('the same place every time', middle.seen !== '' && new Set(runs.map(({ seen }) => seen)).size === 1, runs.map(({ seen }) => seen).join(' / '))
    }
    await button('Back to the list').tap()
    await settle()
  }
})
