// The parts around the engine: tools, hooks, reader, page.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { EventEmitter, once } from 'node:events'
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { discussion } from './helpers.mjs'
import { operations, reviewState } from '../plugin/lib/engine.mjs'
import { quoted } from '../plugin/lib/journal.mjs'
import { adapters, askReader, review, validate } from '../plugin/lib/review.mjs'
import { open, standalone } from '../plugin/lib/viewer.mjs'
import { packet } from '../plugin/public/model.mjs'

const root = fileURLToPath(new URL('../plugin/', import.meta.url))
const env = project => ({ ...process.env, CLAUDE_PROJECT_DIR: project })
function hook(t, event, input) {
  const r = spawnSync(process.execPath, [join(root, 'hook.mjs'), event], { env: env(t.project), encoding: 'utf8',
    input: JSON.stringify({ session_id: 'session', cwd: t.project, hook_event_name: 'X', ...input }) })
  assert.equal(r.status, 0)
  return r.stdout ? JSON.parse(r.stdout) : undefined
}

test('q59: the agent sees the current map with every message', () => {
  const t = discussion(), q = t.question('intent', 1, 'How did the task arise?')
  const text = hook(t, 'prompt', { prompt: 'let us go on' }).hookSpecificOutput.additionalContext
  assert.match(text, new RegExp(q + '.*How did the task arise'))
  assert.equal(hook(t, 'prompt', { prompt: 'another session', session_id: 'other' }), undefined)
})

test('q58: a new chat learns which maps the project has', () => {
  const t = discussion()
  assert.match(hook(t, 'start', { session_id: 'new' }).hookSpecificOutput.additionalContext, /reports/)
})

test('q31: words picked from a list count as the human speaking, system notes do not', () => {
  const t = discussion(), q = t.question('intent', 1)
  t.ask(q)
  hook(t, 'prompt', { prompt: '<task-notification>yes, the first option suits me</task-notification>' })
  const op = { op: 'answer', question: q, text: 'T', reason: 'R', said: 'the first option suits me completely' }
  assert.throws(() => t.do(op), /not in the person's last message/)
  hook(t, 'picked', { tool_response: { answers: { 'Which one?': 'The first option suits me completely' } } })
  t.do(op)
})

test('q31: typographic quotes, accents and case do not break an exact quote', () => {
  assert.ok(quoted('Well, I don’t want a new “café” app', "i don't want a new \"cafe\" app"))
  assert.ok(!quoted('I want an app', 'I want a new app'))
  assert.ok(!quoted('It was yesterday', 'yes') && !quoted('I know', 'no') && quoted('Know what? No!', 'no'))
})

test('q31: chats in one project do not take each other for the person', () => {
  const t = discussion(), q = t.question('intent', 1), op = { op: 'answer', question: q, text: 'T', reason: 'R', said: 'the reports are for everyone' }
  hook(t, 'prompt', { prompt: 'the reports are for everyone' })
  hook(t, 'prompt', { prompt: 'something else entirely', session_id: 'other' })
  assert.throws(() => t.do(op), /not in the person's last message/)
  assert.equal(hook(t, 'tool', {}), undefined)
  t.do(op)
})

test('q59: a map is changed only through the engine', () => {
  const t = discussion()
  assert.equal(hook(t, 'write', { tool_input: { file_path: t.file } }).hookSpecificOutput.permissionDecision, 'deny')
})

test('q54: project files wait for the human until the whole description is confirmed', () => {
  const t = discussion(), code = { tool_input: { file_path: join(t.project, 'app.js') } }
  assert.equal(hook(t, 'write', code).hookSpecificOutput.permissionDecision, 'ask')
  assert.equal(hook(t, 'write', { tool_input: { file_path: '/elsewhere/x.js' } }), undefined)
  t.plan()
  for (const q of t.map.questions.filter(q => q.item.from[0] === 'intent')) t.summarize(q.id)
  t.agree('brief', { op: 'confirm', what: 'brief' })
  assert.equal(hook(t, 'write', code), undefined)
})

test('q47: a step cannot end between a change and the next question', () => {
  const t = discussion(), q = t.question('intent', 1)
  assert.equal(hook(t, 'stop', {}).decision, 'block')
  assert.equal(hook(t, 'stop', { stop_hook_active: true }), undefined)
  t.ask(q)
  assert.equal(hook(t, 'stop', {}), undefined)
  // A correction after ask keeps the same question, so it is not put twice.
  t.question('intent', 1)
  assert.equal(hook(t, 'stop', {}), undefined)
  t.do({ op: 'revise', id: q, text: 'Something else?' })
  assert.equal(hook(t, 'stop', {}).decision, 'block')
})

test('a broken map or input never breaks the session', () => {
  const t = discussion()
  writeFileSync(t.file, '{')
  assert.match(hook(t, 'prompt', { prompt: 'x' }).hookSpecificOutput.additionalContext, /cannot be read/)
  const r = spawnSync(process.execPath, [join(root, 'hook.mjs'), 'nothing'], { input: '{}', encoding: 'utf8' })
  assert.equal(r.status, 0)
})

function reader(reply, calls = []) {
  return (name, args, options) => {
    assert.deepEqual(readdirSync(options.cwd), [])
    const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough() })
    let input = ''
    child.stdin.on('data', c => input += c).on('end', () => {
      calls.push({ name, args, input, cwd: options.cwd, env: options.env })
      child.stdout.write(reply(JSON.parse(input.slice(input.lastIndexOf('\n') + 1))))
      child.emit('close', 0)
    })
    return child
  }
}
const ok = () => '{"verdict":"ok","quote":"","issue":""}'

test('q18: Claude and Codex get the same card in a clean process', async () => {
  const t = discussion(), q = t.question('intent', 1), data = packet(t.map, t.node(q)), calls = []
  process.env.CLAUDE_CODE_SESSION_ID = 'leak'
  for (const p of Object.keys(adapters)) await askReader(p, data, reader(ok, calls))
  delete process.env.CLAUDE_CODE_SESSION_ID
  assert.deepEqual(calls.map(c => c.name), ['claude', 'codex'])
  assert.equal(calls[0].input, calls[1].input)
  assert.notEqual(calls[0].cwd, calls[1].cwd)
  assert.ok(calls.every(c => !c.env.CLAUDE_CODE_SESSION_ID))
  assert.throws(() => validate('{"verdict":"review","quote":"foreign","issue":"x"}', data.target))
})

test('q18 q19: every card is read once, a remark stays until it is resolved', async () => {
  const t = discussion(), a = t.accept(t.question('intent', 1)), calls = []
  const launch = reader(d => d.target.id === a ? '{"verdict":"review","quote":"Answer","issue":"Does not answer"}' : ok(), calls)
  const r = await review(t.project, t.file, { launch })
  assert.equal(r.checked, 3)
  assert.deepEqual(r.remarks.map(x => x.id), [a])
  assert.equal(reviewState(t.map, t.node(a)), 'remark')
  await review(t.project, t.file, { launch })
  assert.equal(calls.length, 3)
})

test('q58 q59: the page is read-only, local and shows the same file', async t => {
  const d = discussion(), q = d.question('intent', 1)
  const { server, url } = await open(d.project, d.file)
  t.after(() => server.close())
  const again = await open(d.project, d.file)
  t.after(() => again.server.close())
  assert.notEqual(again.url, url)
  for (const path of ['', 'app.mjs', 'layout.mjs', 'model.mjs', 'style.css', 'mind.svg']) assert.equal((await fetch(url + path)).status, 200, path)
  assert.ok((await (await fetch(url + 'map.json')).json()).data.nodes.some(n => n.id === q))
  assert.equal((await fetch(url + 'map.json', { method: 'POST' })).status, 405)
  assert.equal((await fetch(url + 'server.mjs')).status, 404)
  writeFileSync(join(d.project, 'rôles.ts'), 'rôles'); writeFileSync(join(d.project, 'secret.txt'), 'x')
  mkdirSync(join(d.project, '.git')); writeFileSync(join(d.project, '.git/config'), 'x')
  d.do({ op: 'add_fact', from: [q], text: 'Roles exist', source: 'rôles.ts#L1' }, { op: 'add_fact', from: [q], text: 'Key', source: '.git/config' })
  const source = ref => fetch(url + 'source?ref=' + encodeURIComponent(ref))
  assert.equal(await (await source('rôles.ts#L1')).text(), 'rôles')
  assert.equal((await source('secret.txt')).status, 404)
  assert.equal((await source('.git/config')).status, 404)
  writeFileSync(d.file, '{"format":"mind/1"}')
  assert.equal((await fetch(url + 'map.json')).status, 422)
})

test('q58: the whole map can be handed over as one file', async () => {
  const t = discussion('idea </script><b>x'), html = await standalone(t.file)
  assert.ok(!/src="\/|href="\/(style|mind)/.test(html))
  assert.ok(!html.includes('idea </script>'))
})

test('the tools work over the protocol, and the rules name only real operations', async t => {
  const d = discussion()
  const child = spawn(process.execPath, [join(root, 'server.mjs')], { env: env(d.project) })
  t.after(() => child.kill())
  const lines = createInterface({ input: child.stdout })
  let id = 0
  async function rpc(method, params) {
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }) + '\n')
    return JSON.parse((await once(lines, 'line'))[0])
  }
  assert.equal((await rpc('initialize', { protocolVersion: '2025-06-18' })).result.serverInfo.name, 'mind')
  const { tools } = (await rpc('tools/list')).result
  const edit = tools.find(x => x.name === 'edit').description
  for (const op of operations) assert.ok(new RegExp(`(^|\\s)${op} \\{`, 'm').test(edit), op)
  const call = async (name, args = {}) => (await rpc('tools/call', { name, arguments: args })).result
  const made = await call('edit', { ops: [{ op: 'add_question', from: ['intent'], stage: 1, basis: 'b', text: 'What?' }] })
  assert.ok(!made.isError && made.content[0].text.includes('q1'))
  assert.ok((await call('edit', { ops: [{ op: 'answer', question: 'q1', text: 'x', reason: 'y', said: 'z' }] })).isError)
  const link = (await call('show')).content[0].text
  assert.equal((await fetch(link)).status, 200)
  for (const [name, args] of [['read'], ['read', { node: 'q1' }], ['list'], ['brief'], ['ask', { target: 'q1', why: 'first' }]]) assert.ok(!(await call(name, args)).isError, name)
  const rules = readFileSync(join(root, 'skills/start/SKILL.md'), 'utf8')
  for (const tool of tools) assert.ok(rules.includes('mcp__plugin_mind_mind__' + tool.name), tool.name)
})
