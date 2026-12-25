#!/usr/bin/env node
// For people and for agents without the plugin: read, check and open a map.
//   node mind.mjs check|serve|brief|export|review <map file> [claude|codex]
import { writeFileSync } from 'node:fs'
import { basename, resolve } from 'node:path'
import { SUFFIX, projectOf, read } from './lib/engine.mjs'
import { brief } from './lib/brief.mjs'
import { review } from './lib/review.mjs'
import { status } from './lib/state.mjs'
import { open, standalone } from './lib/viewer.mjs'

const [command, input, provider] = process.argv.slice(2)
const commands = {
  check: file => console.log(status(read(file), file)),
  serve: async file => { read(file); console.log((await open(projectOf(file), file)).url) },
  brief: file => console.log(brief(read(file), basename(file, SUFFIX))),
  export: async file => { const out = file.slice(0, -SUFFIX.length) + '.html'; writeFileSync(out, await standalone(file)); console.log(out) },
  review: async file => {
    const r = await review(projectOf(file), file, { provider })
    console.log(JSON.stringify(r, null, 2))
    if (r.failures.length) process.exitCode = 1
  },
}
try {
  if (!commands[command] || !input) throw new Error('node mind.mjs check|serve|brief|export|review <map.mind.json> [claude|codex]')
  await commands[command](resolve(input))
} catch (e) { console.error(e.message); process.exitCode = 1 }
