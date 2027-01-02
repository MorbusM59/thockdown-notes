/**
 * Everything the Android app carries that is made from this repository's
 * TypeScript: the page (dist/) and the generated assets. `npm run build` runs
 * it after the type check, and `android/dev.ps1 -From` without one, so what a
 * build consists of is listed here only. The steps write different files and
 * read none of each other's, so they run at the same time.
 *
 * Run from apps/soundscapes, through an npm script (which puts vite on PATH).
 */
import { spawn } from 'node:child_process'

const STEPS = [
  'vite build',
  'vite build --config vite.renderer.config.ts',
  'vite build --config vite.music-renderer.config.ts',
  'vite-node scripts/writeFactoryLibrary.ts',
  'vite-node scripts/writeWidgetTheme.ts',
]

const run = (command) => new Promise((resolve) => {
  // A shell, because on Windows npm's commands are .cmd files.
  const child = spawn(command, { shell: true })
  let output = ''
  child.stdout.on('data', (data) => { output += data })
  child.stderr.on('data', (data) => { output += data })
  child.on('close', (code) => resolve({ command, code, output }))
})

const failed = (await Promise.all(STEPS.map(run))).filter(({ code }) => code !== 0)
for (const { command, output } of failed) console.error(`bundle: ${command} failed\n${output}`)
process.exit(failed.length ? 1 : 0)
