// A real discussion in Claude Code. A second Claude plays a person with a raw
// idea. It spends subscription limits, so npm test does not run it.
//   node test/live.mjs [turns] [model] [folder of an earlier run to continue]
import { spawn } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { findMaps, read, unfinished } from '../plugin/lib/engine.mjs'
import { status } from '../plugin/lib/state.mjs'

const [turns = '12', model = 'sonnet', previous] = process.argv.slice(2)
const project = previous || mkdtempSync(join(tmpdir(), 'mind-live-')), log = join(project, 'transcript.md'), saved = join(project, 'live.json')
mkdirSync(project, { recursive: true })
const plugin = fileURLToPath(new URL('../plugin', import.meta.url))

function claude(args, input, cwd) {
  return new Promise((ok, fail) => {
    const child = spawn('claude', ['-p', ...args], { cwd, timeout: 600000, windowsHide: true })
    let out = '', err = ''
    child.stdout.setEncoding('utf8').on('data', s => out += s)
    child.stderr.setEncoding('utf8').on('data', s => err += s)
    child.on('error', fail).on('close', code => code ? fail(Error(`claude ${code}: ${(err || out).slice(-600)}`)) : ok(out))
    child.stdin.end(input)
  })
}
const person = `You play a person who came to an agent with a raw idea. Reply only with the person's line: colloquial, in English, one to three sentences. Do not play the agent and do not ask questions back unless you must.
What you really want but will not put into words at once: you run a board game club of 12 people. You arrange games in a shared chat and the messages get lost. People come and there is no game for that number of players, or three come instead of six. The day before a meeting you want to know exactly who is coming and what you are playing. You will not pay or make everyone install new apps, two people have old phones. The chat stays. Nobody must read the conversations. If someone changes their mind in the last hour, that is fine, but the others must find out.
If the agent's proposal is right, agree in your own words and repeat the point. If it misunderstood, correct it. Change your mind about a detail once in the conversation.`
const state = existsSync(saved) ? JSON.parse(readFileSync(saved, 'utf8')) : { say: '/mind:start i want board game nights to be ok, its kind of a mess in the chat right now' }
for (let i = 1; i <= +turns; i++) {
  const raw = await claude(['--plugin-dir', plugin, '--model', model, '--output-format', 'stream-json', '--verbose', '--allowedTools', 'mcp__plugin_mind_mind,WebSearch',
    ...(state.session ? ['--resume', state.session] : [])], state.say, project)
  const events = raw.trim().split('\n').map(line => JSON.parse(line)), reply = events.findLast(e => e.type === 'result')
  // Everything the person would see, not only the last message.
  const spoken = events.filter(e => e.type === 'assistant').flatMap(e => e.message.content).filter(c => c.type === 'text').map(c => c.text).join('\n\n')
  const errors = events.filter(e => e.type === 'user' && Array.isArray(e.message.content)).flatMap(e => e.message.content).filter(c => c.is_error)
  if (errors.length) appendFileSync(join(project, 'errors.log'), errors.map(e => `${i}: ${JSON.stringify(e.content).slice(0, 400)}`).join('\n') + '\n')
  state.session = reply.session_id
  appendFileSync(log, `**Person:** ${state.say}\n\n**Mind:** ${spoken}\n\n---\n\n`)
  const file = findMaps(project)[0], map = file && read(file)
  console.log(`${i}. questions ${map?.questions.length ?? 0}, open ${map?.open.length ?? 0}, asked about ${map?.data.current?.target ?? '-'}, tool errors ${errors.length}`)
  if (map?.data.brief?.confirmed) break
  state.say = (await claude(['--safe-mode', '--no-session-persistence', '--tools', '', '--model', 'haiku', '--system-prompt', person],
    `The conversation so far:\n${readFileSync(log, 'utf8').slice(-12000)}\n\nYour next line:`, tmpdir())).trim()
  writeFileSync(saved, JSON.stringify(state))
}
const file = findMaps(project)[0], map = read(file)
console.log(`\n${status(map, file)}\n\nRun folder: ${project}`)
if (unfinished(map).length) process.exitCode = 2
