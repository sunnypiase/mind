#!/usr/bin/env node
// The tools an agent works with. JSON-RPC over stdio, no dependencies.
import { createInterface } from 'node:readline'
import { basename, relative } from 'node:path'
import { ask, create, edit, impact, locate, findMaps, read, SUFFIX } from './lib/engine.mjs'
import { brief } from './lib/brief.mjs'
import { review } from './lib/review.mjs'
import { status, whole } from './lib/state.mjs'
import { open } from './lib/viewer.mjs'
import { writeAtomic, working } from './lib/journal.mjs'
import { contextText } from './public/model.mjs'

const project = process.env.CLAUDE_PROJECT_DIR || process.cwd()
const provider = () => process.env.MIND_READER || 'claude'
const pages = new Map()
async function page(file) {
  if (!pages.has(file)) pages.set(file, await open(project, file))
  return pages.get(file).url
}
const str = description => ({ type: 'string', description })
const map = str('Map name. May be left out when the project has only one map.')

const tools = {
  new_map: {
    description: "Create the map of a new task. request is the person's original request word for word, not retold.",
    input: { name: str('Short map name, it becomes the file name'), request: str("The person's request in their own words") }, required: ['name', 'request'],
    async run(a) {
      const file = create(project, a.name, a.request)
      return `Map created: ${relative(project, file)}\nLink for the person: ${await page(file)}\n\n${status(read(file), file)}`
    },
  },
  read: {
    description: 'Read a map. Without node: the whole map. With node: the local context of a card, that is everything it may rely on, and what deleting it would affect.',
    input: { map, node: str('node id') },
    run(a) {
      const file = locate(project, a.map), m = read(file)
      working(project, file)
      if (!a.node) return whole(m, file)
      const n = m.byId.get(a.node)
      if (!n) throw new Error(`There is no node "${a.node}" on the map.`)
      if (n.type === 'intent') return whole(m, file)
      const { lost, shared, below } = impact(m, [n]), names = list => list.map(x => x.id).join(', ') || 'none'
      return `${contextText(m, n)}\n\n--- If ${n.id} is deleted\nDisappear with it: ${names(lost)}\nLose one of their bases: ${names(shared)}\nTo recheck further down: ${names(below)}`
    },
  },
  edit: {
    description: `Make one or several changes to the map. A batch is applied as a whole or not at all. said is an exact quote from the person's last message, no decision is accepted without it. A new node can get a ref and be referred to by it later in the same batch. Operations:
add_question {from[], stage 1-4, basis, text, priority?: blocker|costly, ref?}: all bases in from are needed together
add_fact {from[], text, source: https link or a path in the project, ref?}
answer {question, text, reason, said}: an accepted answer or its correction
revise {id, basis|text|reason|source|stage|priority|from, said?}: refine the wording or the links
flag {ids[], kind: conflict|outdated, why}: pause the discussion until the problem is resolved
keep {ids[], why, said?}: after a recheck the nodes stay valid. conflict and outdated need said
delete {ids[], keep?[], said}; replace {ids[], keep?[], questions[], said}: replace a disputed branch with open questions
intent {text, reason, problem, said}: agree on the intent or change it
requirements {items[{text, kind: change|who|conditions|limits, questions[]}]}
criteria {items[{text, side: problem|visible|failure|mustNot, question}], example}
solution {text, covers: {r1: [answer ids], c1: [...]}}; reopen_solution {why}
plan {question, parts[{what, gives[r1, c1], after[p1], check}], risks[]}
summary {id, text, covers: {question id: exact fragment of the summary}, without_review?}
confirm {what: requirements|criteria|solution|plan|brief|summary:<id>, said}
dismiss_review {id, why}; stop {said, risks: {question id: risk}}`,
    input: { map, ops: { type: 'array', minItems: 1, items: { type: 'object', properties: { op: { type: 'string' } }, required: ['op'], additionalProperties: true } } }, required: ['ops'],
    run(a) {
      const file = locate(project, a.map), { map: m, notes } = edit(project, file, a.ops)
      return notes.join('\n') + '\n\n' + status(m, file)
    },
  },
  ask: {
    description: 'Mark what you are about to ask the person. Call it at the end of every step, right before the question in the chat. The map highlights that place.',
    input: { map, target: str('id of a question or of a node with an issue, summary:<id>, intent, requirements, criteria, solution, plan, brief, stop'), why: str('Why exactly this now. Tell the person the same'),
      said: str("The person's words, if they chose the direction") }, required: ['target', 'why'],
    run(a) {
      const file = locate(project, a.map), m = ask(project, file, a)
      const n = m.byId.get(a.target)
      return `Ask the person one question and stop.` + (n?.type === 'question' ? `\nBasis: ${n.item.basis}\nQuestion: ${n.text}` : '')
    },
  },
  review: {
    description: 'Independent review of cards. Each card is read by a separate process with an empty context that sees only the card and its predecessors. By default all unread and changed cards are reviewed.',
    input: { map, ids: { type: 'array', items: { type: 'string' } }, provider: { type: 'string', enum: ['claude', 'codex'] } },
    async run(a) {
      const file = locate(project, a.map)
      const r = await review(project, file, { ids: a.ids, provider: a.provider || provider() })
      return [`Cards reviewed: ${r.checked}. Left: ${r.left}.`,
        ...r.remarks.map(x => `${x.id}, "${x.quote}": ${x.issue}`),
        ...(r.remarks.length ? ['Check every remark against the predecessors of the card (read with node). If it holds, fix the card, and it will be reviewed again together with its descendants. If not, use dismiss_review and explain why in the chat.'] : []),
        ...(r.failures.length ? ['The reader failed: ' + r.failures.join('; ')] : [])].join('\n')
    },
  },
  show: {
    description: 'Link to the map page for the person. The page updates itself and works while this session is open.',
    input: { map },
    async run(a) {
      const file = locate(project, a.map)
      working(project, file)
      return page(file)
    },
  },
  brief: {
    description: 'Build the final brief for the implementer and save it next to the map.',
    input: { map },
    run(a) {
      const file = locate(project, a.map), text = brief(read(file), basename(file, SUFFIX))
      const target = file.slice(0, -SUFFIX.length) + '.brief.md'
      writeAtomic(target, text)
      return `Saved: ${relative(project, target)}\n\n${text}`
    },
  },
  list: {
    description: 'Which maps the project has.', input: {},
    run: () => findMaps(project).map(f => {
      try { return status(read(f), f).split('\n').slice(0, 2).join('\n') } catch (e) { return `${relative(project, f)}: ${e.message}` }
    }).join('\n\n') || 'The project has no maps yet.',
  },
}

async function handle({ method, params }) {
  if (method === 'initialize') return { protocolVersion: params?.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'mind', version: '1.0.0' } }
  if (method === 'ping') return {}
  if (method === 'tools/list') return { tools: Object.entries(tools).map(([name, t]) => ({ name, description: t.description,
    inputSchema: { type: 'object', properties: t.input, ...(t.required && { required: t.required }) } })) }
  if (method === 'tools/call') {
    try {
      if (!Object.hasOwn(tools, params.name)) throw new Error('Unknown tool')
      return { content: [{ type: 'text', text: await tools[params.name].run(params.arguments || {}) }] }
    } catch (e) { return { isError: true, content: [{ type: 'text', text: e.message }] } }
  }
  throw Object.assign(new Error('Method not found'), { code: -32601 })
}
const send = msg => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...msg }) + '\n')
createInterface({ input: process.stdin }).on('line', async line => {
  if (!line.trim()) return
  let msg
  try { msg = JSON.parse(line) } catch { return send({ id: null, error: { code: -32700, message: 'Parse error' } }) }
  if (msg.id === undefined) return
  try { send({ id: msg.id, result: await handle(msg) }) }
  catch (e) { send({ id: msg.id, error: { code: e.code || -32603, message: e.message } }) }
}).on('close', () => process.exit(0))
