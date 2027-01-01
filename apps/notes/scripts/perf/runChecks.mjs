#!/usr/bin/env node
// Runs every browser check in this directory (`verify*.mjs`) and lists the
// ones that failed. CI does not run them, and a check nobody runs stops
// working at the first renamed button without anyone knowing: several had.
//
//   node apps/notes/scripts/perf/runChecks.mjs [part of a name ...] [--lanes=2]
//
// About eight minutes for all of them, two at a time. Each starts its own dev server on the
// port it names, so checks naming the same port never run at once. A failed
// check's output is printed at the end.
import { spawn } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const CHECK_TIMEOUT_MS = 6 * 60_000

const args = process.argv.slice(2)
const lanes = Math.max(1, Number(args.find((arg) => arg.startsWith('--lanes='))?.split('=')[1] ?? 2))
const parts = args.filter((arg) => !arg.startsWith('--')).map((arg) => arg.toLowerCase())

const waiting = readdirSync(here)
  .filter((file) => /^verify.*\.mjs$/.test(file))
  .filter((file) => parts.length === 0 || parts.some((part) => file.toLowerCase().includes(part)))
  .map((file) => ({ file, port: /port\b[^\n\d]{1,30}(\d{4})/i.exec(readFileSync(path.join(here, file), 'utf8'))?.[1] ?? file }))

if (waiting.length === 0) {
  console.error('no check of that name')
  process.exit(2)
}

const busyPorts = new Set()
const failed = []

function run({ file }) {
  return new Promise((resolve) => {
    const startedAt = Date.now()
    let output = ''
    // A process group of its own: a check that hangs is ended with its server and browser.
    const child = spawn(process.execPath, [path.join(here, file)], { detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'] })
    const timer = setTimeout(() => {
      output += `\nended after ${CHECK_TIMEOUT_MS / 1000}s without finishing`
      try { process.kill(process.platform === 'win32' ? child.pid : -child.pid, 'SIGKILL') } catch { /* it has just finished */ }
    }, CHECK_TIMEOUT_MS)
    child.stdout.on('data', (chunk) => { output += chunk })
    child.stderr.on('data', (chunk) => { output += chunk })
    child.on('close', (code) => {
      clearTimeout(timer)
      if (code !== 0) failed.push({ file, output })
      console.log(`${code === 0 ? 'ok    ' : 'FAILED'}  ${file}  ${Math.round((Date.now() - startedAt) / 1000)}s`)
      resolve()
    })
  })
}

async function lane() {
  while (waiting.length > 0) {
    const index = waiting.findIndex((check) => !busyPorts.has(check.port))
    // Every one left wants a port that is in use: the lane using it goes on with them.
    if (index < 0) return
    const [check] = waiting.splice(index, 1)
    busyPorts.add(check.port)
    await run(check)
    busyPorts.delete(check.port)
  }
}

await Promise.all(Array.from({ length: lanes }, lane))
// The lines of what passed are left out: the one that failed can stand anywhere among them.
for (const { file, output } of failed) {
  const lines = output.trimEnd().split('\n').filter((line) => !/^\s*(PASS|ok)\b/.test(line))
  console.log(`\n=== ${file}\n${lines.slice(-40).join('\n')}`)
}
console.log(failed.length === 0 ? '\nall checks passed' : `\n${failed.length} failed: ${failed.map(({ file }) => file).join(', ')}`)
process.exit(failed.length === 0 ? 0 : 1)
