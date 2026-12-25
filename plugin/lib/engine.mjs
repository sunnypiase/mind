// Every change to a map goes through here. A batch either applies completely
// and leaves a valid map, or changes nothing.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { ISSUES, KINDS, LABELS, SIDES, STAGES, branch, branchOpen, descendants, needs, packet, parseMap, waits, topQuestions } from '../public/model.mjs'
import { lastMessage, quoted, words, working, workingOn, writeAtomic } from './journal.mjs'

const no = msg => { throw new Error(msg) }
const today = () => new Date().toLocaleDateString('sv-SE')
const text = (v, name) => typeof v === 'string' && v.trim() ? v.trim() : no(`A non-empty string "${name}" is required.`)
const list = (v, name) => Array.isArray(v) && v.length ? v : no(`A non-empty list "${name}" is required.`)

export const SUFFIX = '.mind.json'
export const read = file => parseMap(readFileSync(file, 'utf8'))
export function findMaps(project) {
  return [project, join(project, 'mind')].flatMap(dir => {
    try { return readdirSync(dir).filter(f => f.endsWith(SUFFIX)).map(f => join(dir, f)) } catch { return [] }
  })
}
export function locate(project, name) {
  const maps = findMaps(project)
  if (!name) {
    if (maps.length === 1) return maps[0]
    // The one this chat has created or opened.
    const own = workingOn(project)
    if (maps.includes(own)) return own
    no(maps.length ? 'The project has several maps, name one: ' + maps.map(m => basename(m, SUFFIX)).join(', ') : 'The project has no map yet.')
  }
  return maps.find(m => resolve(project, name) === m || basename(m, SUFFIX) === basename(name, SUFFIX)) || no(`The project has no map "${name}".`)
}
export const hashOf = (map, node) => createHash('sha256').update(JSON.stringify(packet(map, node))).digest('hex').slice(0, 16)
export function reviewState(map, node) {
  const r = node.item.review
  if (!r || r.hash !== hashOf(map, node)) return 'none'
  return r.verdict === 'review' ? (r.dismissed ? 'dismissed' : 'remark') : 'ok'
}
const shown = n => `${n.id} "${n.text.length > 90 ? n.text.slice(0, 90) + '…' : n.text}"`

export function create(project, name, request) {
  const slug = text(name, 'name')
  if (!/^[\p{L}\p{N}][\p{L}\p{N} _-]{0,60}$/u.test(slug)) no('A map name consists of letters, digits, spaces, hyphens or underscores.')
  const file = join(project, 'mind', slug + SUFFIX)
  if (existsSync(file)) no(`Map "${slug}" already exists. Continue it or choose another name.`)
  const message = lastMessage(project) || no(SILENT)
  if (!quoted(message.text, text(request, 'request'))) no("The original request is recorded in the person's words. Quote it from their last message without retelling.")
  const data = { format: 'mind/1', request: request.trim(), created: today(),
    history: [{ text: request.trim(), reason: 'Original request', date: today() }], nodes: [],
    step: { message: message.id, changed: [], last: null } }
  parseMap(data)
  writeAtomic(file, JSON.stringify(data, null, 2) + '\n')
  working(project, file, { changed: true })
  return file
}
const SILENT = "The person's words were not recorded, so no decision can be accepted. This usually means the hooks of the Mind plugin are disabled."

// What each operation takes. The agent sees these lines in the tool description
// and again next to an error.
export const USAGE = {
  add_question: 'add_question {from[], stage 1-4, basis, text, priority?: blocker|costly, ref?}: all bases in from are needed together',
  add_fact: 'add_fact {from[], text, source: https link or a path in the project, ref?}',
  answer: 'answer {question, text, reason, said, ref?}: an accepted answer or its correction',
  revise: 'revise {id, basis|text|reason|source|stage|priority|from[], said?}: refine the wording or the links, from replaces all links',
  flag: 'flag {ids[], kind: conflict|outdated, why, said?}: pause the discussion until the problem is resolved. When new words of the person contradict one accepted answer, flag that answer as a conflict and quote the words in said',
  keep: 'keep {ids[], why, said?}: after a recheck the nodes stay valid. conflict and outdated need said',
  delete: 'delete {ids[], keep?[], said}',
  replace: 'replace {ids[], keep?[], questions[{from[], stage, basis, text}], said}: replace a disputed branch with open questions',
  intent: 'intent {text, reason, problem, said}: agree on the intent or change it',
  requirements: 'requirements {items[{text, kind: change|who|conditions|limits, questions[]}]}: the questions may still be open',
  criteria: 'criteria {items[{text, side: problem|visible|failure|mustNot, question}], example}: question is where the criterion is recorded as an answer. If it is open, answer it later with confirm',
  solution: 'solution {text, covers: {r1: [ids of stage 3 answers], c1: [...]}}',
  reopen_solution: 'reopen_solution {why}',
  plan: 'plan {question of stage 4, parts[{what, gives[r1, c1], after[p1], check}], risks[]}',
  summary: 'summary {id, text, covers: {question id: exact fragment of the summary}, without_review?}',
  confirm: 'confirm {what: requirements|criteria|solution|plan|brief|summary:<id>, said, answers?[{question, text, reason}]}: only after ask about the same thing. The same consent to criteria or plan also covers the answer they are recorded in: pass it in answers if it is not accepted yet or its text has to be brought in line',
  dismiss_review: 'dismiss_review {id, why}',
  stop: 'stop {said, risks: {question id: risk}}',
}
const TAKES = {
  add_question: 'from stage basis text priority ref', add_fact: 'from text source ref', answer: 'question text reason said ref',
  revise: 'id basis text reason source stage priority from said', flag: 'ids kind why said', keep: 'ids why said', delete: 'ids keep said',
  replace: 'ids keep questions said', intent: 'text reason problem said', requirements: 'items', criteria: 'items example',
  solution: 'text covers', reopen_solution: 'why', plan: 'question parts risks', summary: 'id text covers without_review',
  confirm: 'what said answers', dismiss_review: 'id why', stop: 'said risks',
}
function known(op, name) {
  const odd = Object.keys(op).filter(k => k !== 'op' && !TAKES[name].split(' ').includes(k))
  if (odd.length) no(`Unknown field: ${odd.join(', ')}.`)
}

export function edit(project, file, ops) {
  const s = new Session(project, file)
  const notes = list(ops, 'ops').flatMap((op, i) => {
    try {
      if (!Object.hasOwn(OPS, op?.op)) no('Unknown operation. Available: ' + Object.keys(OPS).join(', '))
      known(op, op.op)
      return OPS[op.op](s, op) || []
    } catch (e) { throw new Error(`Operation ${i + 1} (${op?.op}): ${e.message} The map was not changed.${USAGE[op?.op] ? ' Usage: ' + USAGE[op.op] : ''}`) }
  })
  s.save()
  return { map: s.map, notes }
}

class Session {
  constructor(project, file) {
    this.project = project
    this.file = file
    this.data = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
    this.refs = new Map()
    this.sync()
  }
  sync() { this.map = parseMap(this.data) }
  // A contradiction needs two sides. Once one is gone or corrected, it is over.
  settle() {
    const disputed = new Set(this.data.nodes.filter(n => n.issue?.kind === 'conflict').map(n => n.id))
    for (const n of this.data.nodes) {
      if (disputed.has(n.id) && !n.issue.said && !n.issue.with.some(id => id !== n.id && disputed.has(id))) delete n.issue
    }
  }
  save() {
    this.settle()
    this.sync()
    writeAtomic(this.file, JSON.stringify(this.data, null, 2) + '\n')
    working(this.project, this.file, { changed: true })
  }
  id(v) { return this.refs.get(v) || (['root', 'request'].includes(v) ? 'intent' : v) }
  node(v, type) {
    const n = this.map.byId.get(this.id(v)) || no(`There is no node "${v}" on the map. The root has the id "intent", the others are ${[...this.map.byId.keys()].filter(k => k !== 'intent').slice(-12).join(', ') || 'not there yet'}.`)
    if (type && n.type !== type) no(`${n.id} has type ${LABELS[n.type]}, but ${LABELS[type]} is needed.`)
    return n
  }
  newId(letter) {
    return letter + (Math.max(this.data.used?.[letter] ?? 0, ...this.data.nodes.filter(n => n.id[0] === letter).map(n => +n.id.slice(1))) + 1)
  }

  // A decision belongs to the human. The engine demands their own words from the
  // latest message. A short "yes" only answers what the agent has just asked.
  decided(said, ...targets) {
    if (this.granted) return this.granted
    const message = lastMessage(this.project) || no(SILENT)
    if (!quoted(message.text, text(said, 'said'))) no("These words are not in the person's last message. The decision is theirs. Ask the question and wait for the answer.")
    const asked = this.data.current
    const covered = asked && asked.message !== message.id ? targets.filter(t => t === asked.target || asked.also?.includes(t)) : []
    const direct = covered.length > 0
    if (words(said) < 4 && !direct) no('A short consent covers only what was asked right before this message. Ask about this one next, in the usual way, and accept an ordinary reply. Never ask the person for a longer or special phrase.')
    // A new message with a decision opens the next step of the discussion.
    if (this.data.step?.message !== message.id) this.data.step = { message: message.id, changed: [], last: null }
    this.unask(...covered)
    return said.trim()
  }
  // Agreement on a whole part counts only as a reply to the question about it.
  agreed(said, target) {
    const asked = this.data.current
    if (![asked?.target, ...(asked?.also || [])].includes(target) || asked.message === lastMessage(this.project)?.id)
      no(`Show the person the current version, call ask with target "${target}" and wait for their reply. Anything said before that is not a confirmation of it. Several summaries can be shown and asked about together with "also". Do not explain this rule to the person, just ask.`)
    return this.decided(said, target)
  }
  // What was asked about has changed since, so a "yes" no longer fits it.
  unask(...targets) {
    const asked = this.data.current
    if (!asked) return
    const [target, ...also] = [asked.target, ...(asked.also || [])].filter(t => !targets.includes(t))
    if (!target) return void delete this.data.current
    asked.target = target
    also.length ? asked.also = also : delete asked.also
  }
  running() {
    if (this.map.issues.length) no('The discussion is paused until these issues are resolved: ' + this.map.issues.map(n => `${n.id} (${ISSUES[n.item.issue.kind].toLowerCase()})`).join(', ') + '.')
  }
  mark(id) {
    const step = this.data.step ??= { message: 'start', changed: [], last: null }
    if (id !== 'intent' || !step.changed.includes(id)) step.changed = [...step.changed.filter(x => x !== id), id]
    step.last = id
  }
  // A summary or a confirmation never outlives the content it was given for.
  touched(id, stage) {
    this.sync()
    this.mark(id)
    const n = this.map.byId.get(id)
    if (n) this.outdate([n])
    this.unconfirm(stage ?? n?.stage ?? 0)
    const q = n?.type === 'answer' ? n.parents[0].id : id
    if (this.data.criteria?.items.some(c => c.question === q)) this.unconfirm(1)
  }
  outdate(nodes) {
    const seen = new Set()
    const up = n => {
      if (seen.has(n)) return
      seen.add(n)
      if (n.type === 'question') {
        if (n.item.summary) { delete n.item.summary; n.item.resummarize = true }
        delete n.item.confirmed
        this.unask('summary:' + n.id)
      }
      n.parents.forEach(up)
    }
    nodes.forEach(up)
  }
  unconfirm(stage) {
    const d = this.data
    this.unask('brief', 'plan', ...(stage <= 2 ? ['solution'] : []), ...(stage <= 1 ? ['criteria'] : []))
    if (stage <= 1 && d.criteria) delete d.criteria.confirmed
    if (stage <= 2 && d.solution) delete d.solution.confirmed
    if (d.plan) delete d.plan.confirmed
    delete d.brief
    delete d.stopped
  }
  recheck(nodes, why) {
    const hit = [...nodes].filter(n => n.type !== 'intent' && !n.item.issue)
    for (const n of hit) { n.item.issue = { kind: 'recheck', why }; this.mark(n.id) }
    this.outdate(hit)
    return hit
  }
  addQuestion(op) {
    const stage = STAGES[op.stage - 1] ? op.stage : no('Set the stage of the question: 1 research, 2 intent, 3 solution, 4 implementation.')
    priority(op)
    const id = this.newId('q')
    this.data.nodes.push({ id, type: 'question', stage, from: bases(op).map(v => this.node(v).id),
      basis: text(op.basis, 'basis'), text: text(op.text, 'text'), ...(op.priority && { priority: op.priority }) })
    if (op.ref) this.refs.set(op.ref, id)
    this.touched(id)
    return id
  }
  // Removing a branch never silently drops or orphans what other branches use.
  remove(ids, keep = []) {
    const gone = new Set(list(ids, 'ids').map(v => this.node(v)))
    if (gone.has(this.map.root)) no('The intent cannot be deleted, only changed.')
    const { lost, shared } = impact(this.map, [...gone])
    const missing = lost.filter(n => !gone.has(n))
    if (missing.length) no('Other nodes will disappear along with this. Discuss them with the person and list them in ids: ' + missing.map(shown).join('; ') + '.')
    const kept = new Set(keep.map(v => this.node(v)))
    const silent = shared.filter(n => !kept.has(n))
    if (silent.length) no('Other branches need these nodes too. Decide with the person what to do with them and list the remaining ones in keep: ' + silent.map(shown).join('; ') + '.')
    const parents = new Set([...gone].flatMap(n => n.parents).filter(n => !gone.has(n)))
    const stage = Math.min(...[...gone].map(n => n.stage))
    const names = [...gone].map(n => n.id)
    this.outdate([...parents, ...shared])
    // A deleted id is never given to another card: old links would lead to it.
    for (const id of names) (this.data.used ??= {})[id[0]] = Math.max(this.data.used[id[0]] ?? 0, +id.slice(1))
    this.data.nodes = this.data.nodes.filter(n => !names.includes(n.id))
    for (const n of this.data.nodes) n.from = n.from.filter(id => !names.includes(id))
    this.unask(...names, ...names.map(id => 'summary:' + id))
    for (const r of this.data.requirements?.items || []) r.questions = r.questions.filter(id => !names.includes(id))
    if (this.data.requirements?.items.some(r => !r.questions.length)) delete this.data.requirements.confirmed
    if (this.data.step) this.data.step.changed = this.data.step.changed.filter(id => !names.includes(id))
    if (names.includes(this.data.step?.last)) this.data.step.last = this.data.step.changed.at(-1) ?? null
    this.sync()
    const again = this.recheck(shared.flatMap(n => { const x = this.map.byId.get(n.id); return [x, ...descendants(x)] }),
      'One of the required bases was deleted.')
    this.unconfirm(stage)
    for (const p of parents) this.mark(p.id)
    return again
  }
}

// What disappears together with these nodes, and what other branches still need.
export function impact(map, start) {
  const gone = new Set(start)
  let grew = true
  while (grew) {
    grew = false
    for (const n of map.nodes) if (!gone.has(n) && n.parents.length && n.parents.every(p => gone.has(p))) { gone.add(n); grew = true }
  }
  const shared = map.nodes.filter(n => !gone.has(n) && n.parents.some(p => gone.has(p)))
  return { lost: [...gone], shared, below: [...new Set(shared.flatMap(n => [...descendants(n)]))] }
}

function source(s, value) {
  const ref = text(value, 'source')
  if (/^https?:\/\/\S+$/i.test(ref)) return ref
  const local = ref.split('#')[0]
  const path = resolve(s.project, local)
  const inside = relative(s.project, path)
  if (isAbsolute(local) || !inside || inside.startsWith('..') || !existsSync(path)) no(`The person will not be able to open the source "${ref}". Use an https:// link or a path to a file inside the project, #L10 is allowed.`)
  return inside.replaceAll('\\', '/') + ref.slice(local.length)
}

const bases = op => Array.isArray(op.from) && op.from.length ? op.from : no('from lists the ids of the nodes the card follows from. The root of every map has the id "intent", also before the intent is agreed.')
const priority = op => { if (op.priority && !['blocker', 'costly'].includes(op.priority)) no('priority is blocker or costly.') }

const OPS = {
  add_question(s, op) {
    s.running()
    const id = s.addQuestion(op)
    return `Question ${id} added.`
  },
  add_fact(s, op) {
    const id = s.newId('f')
    s.data.nodes.push({ id, type: 'fact', from: bases(op).map(v => s.node(v).id), text: text(op.text, 'text'), source: source(s, op.source) })
    if (op.ref) s.refs.set(op.ref, id)
    s.sync()
    s.mark(id)
    return `Fact ${id} added.`
  },
  // A first answer or a correction of an earlier one.
  answer(s, op) {
    const q = s.node(op.question, 'question'), old = q.answer
    const troubled = [q, old].some(n => n?.item.issue)
    if (!troubled) s.running()
    const wait = !old && waits(s.map, q)
    if (wait) no(`${q.id} ${wait}.`)
    const value = text(op.text, 'text'), reason = text(op.reason, 'reason')
    const said = s.decided(op.said, q.id, old?.id)
    const id = old?.id || (s.map.byId.has('a' + q.id.slice(1)) ? s.newId('a') : 'a' + q.id.slice(1))
    const item = { id, type: 'answer', from: [q.id], text: value, reason, said, date: today() }
    if (old) s.data.nodes[s.data.nodes.indexOf(old.item)] = item
    else s.data.nodes.push(item)
    delete q.item.issue
    if (op.ref) s.refs.set(op.ref, id)
    s.touched(id)
    if (!old || (old.text === value && old.item.reason === reason)) return `Answer ${id} accepted.`
    const stale = old.item.reason === reason ? 'The reason is carried over from the earlier answer. Check that the person gave it and that it still explains the new choice, otherwise correct it with revise.' : []
    const fresh = s.map.byId.get(id)
    // The answer above was put together from its subquestions.
    const composed = s.map.byId.get(q.id).parents.filter(p => p.type === 'question' && p.answer).map(p => p.answer)
    const hit = s.recheck([...descendants(fresh), ...composed], `Answer ${id} changed.`)
    return [`Answer ${id} corrected.`, hit.length ? 'Recheck everything that relied on it: ' + hit.map(n => n.id).join(', ') + '. Tell the person what stays valid, what needs refining and what no longer makes sense.' : 'Nothing relied on it.',
      'Compare the new answer with the rest of the map.'].concat(stale)
  },
  // Wording and links of a card. The meaning of a decision changes only through answer.
  revise(s, op) {
    const n = s.node(op.id)
    if (n.type === 'intent') no('The intent is changed by the intent operation.')
    if (n.type === 'answer' && (op.text || op.from)) no("The person's decision is changed by the answer operation. Only reason can be refined here.")
    const allowed = { question: ['basis', 'text', 'stage', 'priority', 'from'], answer: ['reason'], fact: ['text', 'source', 'from'] }[n.type]
    const keys = Object.keys(op).filter(k => !['op', 'id', 'said'].includes(k))
    const wrong = keys.find(k => !allowed.includes(k))
    if (wrong || !keys.length) no(`Fields of ${n.id} that can be changed: ${allowed.join(', ')}.`)
    priority(op)
    if (n.type === 'question' && n.answer && op.text) s.decided(op.said, n.id)
    if (op.text || op.basis) s.unask(n.id)
    for (const k of keys) n.item[k] = k === 'from' ? bases(op).map(v => s.node(v).id) : k === 'source' ? source(s, op.source) : k === 'stage' ? op.stage : text(op[k], k)
    if (n.item.issue?.kind === 'recheck') delete n.item.issue
    // Explaining a card better or linking it more precisely decides nothing new, so
    // what the person has confirmed stays. Only a branch that gains the card changes.
    if (!keys.some(k => ['text', 'stage'].includes(k))) {
      const old = new Set(n.parents.map(p => p.id))
      s.sync()
      s.mark(n.id)
      s.outdate(s.map.byId.get(n.id).parents.filter(p => !old.has(p.id)))
      return `${n.id} refined.`
    }
    const before = n.stage
    s.touched(n.id)
    s.unconfirm(before)
    if (keys.every(k => ['stage', 'priority'].includes(k))) return `${n.id} refined.`
    const fresh = s.map.byId.get(n.id)
    const hit = s.recheck(descendants(fresh), `The basis ${n.id} changed.`)
    return `${n.id} refined.` + (hit.length ? ' Recheck the dependent nodes: ' + hit.map(x => x.id).join(', ') + '.' : '')
  },
  // Contradictions and branches that lost their purpose stop the whole discussion.
  flag(s, op) {
    if (!['conflict', 'outdated'].includes(op.kind)) no('kind is conflict or outdated.')
    const nodes = list(op.ids, 'ids').map(v => s.node(v))
    if (op.said && !quoted(lastMessage(s.project)?.text || '', op.said)) no("These words are not in the person's last message.")
    if (op.kind === 'conflict' && nodes.length < 2 && !op.said) no("A conflict arises between two or more nodes, or between a node and the person's new words in said.")
    for (const n of nodes) {
      if (n.type === 'intent') no('Flag the nodes, not the intent.')
      n.item.issue = { kind: op.kind, why: text(op.why, 'why'), ...(op.kind === 'conflict' && { with: nodes.map(x => x.id) }), ...(op.said && { said: op.said.trim() }) }
      s.mark(n.id)
    }
    s.outdate(nodes)
    s.unconfirm(Math.min(...nodes.map(n => n.stage)))
    s.sync()
    return `${ISSUES[op.kind]}: ${nodes.map(n => n.id).join(', ')}. The rest of the discussion is paused. Explain the consequences to the person.`
  },
  // The node stays as it is. The agent may say so after a recheck. A conflict or
  // a branch marked outdated needs the human.
  keep(s, op) {
    const nodes = list(op.ids, 'ids').map(v => s.node(v))
    const why = text(op.why, 'why')
    for (const n of nodes) if (!n.item?.issue) no(`${n.id} has no issue mark.`)
    if (nodes.some(n => n.item.issue.kind !== 'recheck')) s.decided(op.said, ...nodes.map(n => n.id))
    for (const n of nodes) { delete n.item.issue; s.mark(n.id) }
    s.sync()
    return `Still valid: ${nodes.map(n => n.id).join(', ')}. ${why}`
  },
  delete(s, op) {
    const said = s.decided(op.said, ...list(op.ids, 'ids').map(v => s.node(v).id))
    const again = s.remove(op.ids, op.keep)
    return `Deleted by the person's decision ("${said}"): ${op.ids.join(', ')}.` + (again.length ? ' Recheck: ' + again.map(n => n.id).join(', ') + '.' : '')
  },
  // A disputed branch gives way to open questions without prepared answers.
  replace(s, op) {
    const targets = list(op.ids, 'ids').map(v => s.node(v))
    list(op.questions, 'questions')
    s.decided(op.said, ...targets.map(n => n.id))
    const again = s.remove(op.ids, op.keep)
    const ids = op.questions.map(q => {
      if (q.answer) no('New questions are added without ready answers.')
      return s.addQuestion(q)
    })
    return `The branch was replaced with questions ${ids.join(', ')}.` + (again.length ? ' Recheck: ' + again.map(n => n.id).join(', ') + '.' : '')
  },
  // The first agreement closes the research. A later one changes the goal.
  intent(s, op) {
    const d = s.data, value = text(op.text, 'text'), reason = text(op.reason, 'reason')
    const first = !d.intent
    if (first) {
      s.running()
      const left = s.map.open.filter(q => q.stage === 0)
      if (left.length) no('The research is not finished, open questions: ' + left.map(shown).join('; ') + '.')
      if (!s.map.questions.some(q => q.stage === 0)) no('First research how the task arose, what the problem is and why changes are needed.')
      text(op.problem, 'problem')
    } else if (d.intent.text === value) no('The wording has not changed.')
    first ? s.agreed(op.said, 'intent') : s.decided(op.said, 'intent')
    d.intent = { text: value, agreed: today() }
    if (op.problem) d.problem = text(op.problem, 'problem')
    d.history.push({ text: value, reason, date: today() })
    delete d.requirements
    s.sync()
    s.mark('intent')
    s.unconfirm(0)
    if (first) return ['The intent is agreed.', REQUIREMENTS]
    const hit = s.recheck(s.map.nodes, 'The intent changed.')
    return [`The intent changed. Check the whole map against it, nodes: ${hit.length}.`, REQUIREMENTS]
  },
  requirements(s, op) {
    if (!s.data.intent) no('Requirements are drawn from an agreed intent.')
    const items = list(op.items, 'items').map((r, i) => {
      if (!KINDS[r.kind]) no('kind of a requirement: ' + Object.keys(KINDS).join(', ') + '.')
      const questions = list(r.questions, `questions that work out the requirement "${r.text}"`).map(v => s.node(v, 'question').id)
      return { id: 'r' + (i + 1), text: text(r.text, 'text'), kind: r.kind, questions }
    })
    s.data.requirements = { items }
    s.unask('requirements')
    s.unconfirm(2)
    const absent = Object.keys(KINDS).filter(k => !items.some(r => r.kind === k)).map(k => KINDS[k].toLowerCase())
    return 'Show the person the list of requirements and ask what is missing.' + (absent.length ? ` The list does not say: ${absent.join(', ')}.` : '')
  },
  criteria(s, op) {
    if (!s.data.intent) no('Criteria are defined after the intent is agreed.')
    const items = list(op.items, 'items').map((c, i) => {
      if (!SIDES[c.side]) no('side of a criterion: ' + Object.keys(SIDES).join(', ') + '.')
      const q = s.node(c.question, 'question')
      return { id: 'c' + (i + 1), text: text(c.text, 'text'), side: c.side, question: q.id }
    })
    const absent = Object.keys(SIDES).filter(k => !items.some(c => c.side === k))
    if (absent.length) no('Criteria must be checked from four sides. Missing: ' + absent.map(k => SIDES[k].toLowerCase()).join('; ') + '.')
    s.data.criteria = { items, example: text(op.example, 'example') }
    s.unconfirm(1)
    return 'Describe a finished result using this example and ask whether the person would accept it. Every reason to refuse refines the criteria.'
  },
  solution(s, op) {
    const d = s.data
    s.running()
    if (!d.requirements?.confirmed) no('The person has not confirmed the list of requirements yet.')
    if (!d.criteria?.confirmed) no('The person has not confirmed the acceptance criteria yet.')
    const left = s.map.open.filter(q => q.stage < 3)
    if (left.length) no('The solution is not ready, open questions: ' + left.map(shown).join('; ') + '.')
    const covers = {}
    const missing = []
    for (const need of needs(s.map)) {
      const ids = op.covers?.[need.id]
      if (!ids?.length) { missing.push(`${need.id} "${need.text}"`); continue }
      covers[need.id] = ids.map(v => {
        const n = s.node(v, 'answer')
        if (n.stage !== 2) no(`${n.id} belongs to stage ${n.stage + 1}, but the solution consists of stage 3 answers. If its question is about what the person will get or do, move it with revise {id: "${n.parents[0].id}", stage: 3}.`)
        return n.id
      })
    }
    if (missing.length) no('It is unclear what in the solution covers: ' + missing.join('; ') + '.')
    d.solution = { text: text(op.text, 'text'), covers }
    s.unconfirm(2)
    return 'Retell the whole solution to the person and ask them to confirm it.'
  },
  reopen_solution(s, op) {
    if (!s.data.solution?.confirmed) no('The solution is already under discussion.')
    s.unconfirm(2)
    return `Back to discussing the solution. ${text(op.why, 'why')}`
  },
  plan(s, op) {
    const d = s.data
    s.running()
    if (!d.solution?.confirmed) no('The plan is made after the solution is agreed.')
    const q = s.node(op.question, 'question')
    if (q.stage !== 3) no('The plan is recorded as an answer to a stage 4 question.')
    const left = s.map.open.filter(x => x !== q)
    if (left.length) no('First answer the questions: ' + left.map(shown).join('; ') + '.')
    const known = new Set(needs(s.map).map(n => n.id)), given = new Set()
    const parts = list(op.parts, 'parts').map((p, i) => {
      const gives = list(p.gives, `what "${p.what}" provides`)
      for (const g of gives) known.has(g) ? given.add(g) : no(`"${g}" is not among the requirements and criteria.`)
      const after = p.after || []
      for (const a of after) if (!/^p\d+$/.test(a) || +a.slice(1) > i || a === 'p0') no(`Part p${i + 1} depends on "${a}", which must come earlier.`)
      return { id: 'p' + (i + 1), what: text(p.what, 'what'), gives, after, check: text(p.check, 'check') }
    })
    const lost = [...known].filter(k => !given.has(k))
    if (lost.length) no('The plan does not provide: ' + lost.join(', ') + '.')
    d.plan = { question: q.id, parts, risks: list(op.risks, 'risks').map(r => text(r, 'risk')) }
    s.unconfirm(3)
    return 'First compare every part, check and risk with the answers now on the map: nothing may rely on an option the person rejected. Then show the order of work and the risks and ask the person to confirm.'
  },
  summary(s, op) {
    const q = s.node(op.id, 'question'), d = s.data
    s.running()
    const open = branchOpen(q)
    if (open.length) no('The branch has open questions: ' + open.map(shown).join('; ') + '.')
    const all = branch(q)
    const first = all.filter(n => n !== q && n.item.resummarize).map(n => n.id)
    if (first.length) no('Summaries are built from the bottom up. Update first: ' + first.join(', ') + '.')
    const remarks = all.filter(n => reviewState(s.map, n) === 'remark')
    if (remarks.length) no('Deal with the remarks of the independent review: ' + remarks.map(n => n.id).join(', ') + '.')
    const unseen = all.filter(n => reviewState(s.map, n) === 'none')
    if (unseen.length && !op.without_review) no('The independent review has not read yet: ' + unseen.map(n => n.id).join(', ') + '. Call review. If the reader is unavailable, ask the person and pass their consent in without_review.')
    if (unseen.length) s.decided(op.without_review, 'summary:' + q.id)
    const value = text(op.text, 'text')
    // Naming the exact fragment for every question makes a silent omission visible.
    const missing = all.filter(n => n.type === 'question' && !op.covers?.[n.id])
    if (missing.length) no('The summary misses these questions: ' + missing.map(shown).join('; ') + '. Extend it and give a fragment for each of them in covers.')
    for (const n of all) if (n.type === 'question' && !quoted(value, op.covers[n.id])) no(`The fragment "${op.covers[n.id]}" for ${n.id} is not in the summary text.`)
    q.item.summary = { text: value, date: today() }
    delete q.item.resummarize
    delete q.item.confirmed
    s.unask('summary:' + q.id, 'brief')
    delete d.brief
    s.mark(q.id)
    s.outdate(q.parents.filter(p => p.type !== 'intent'))
    s.sync()
    return `Summary of ${q.id} recorded. Show it to the person and ask whether it conveys the idea correctly.`
  },
  // Silence, a change of topic or consent to separate answers is not a confirmation.
  confirm(s, op) {
    const d = s.data, what = op.what
    const direct = () => s.agreed(op.said, what)
    // Criteria and the plan live on the map as answers. One consent covers both.
    const settled = homes => {
      if (!op.answers?.length) return
      const said = direct()
      s.granted = said
      try {
        for (const a of op.answers) {
          const q = s.node(a.question, 'question')
          if (!homes.includes(q.id)) no(`${q.id} does not hold this part. Its answer needs its own question.`)
          OPS.answer(s, { question: q.id, text: a.text, reason: a.reason, said })
        }
      } finally { delete s.granted }
      return true
    }
    if (what === 'requirements') {
      if (!d.requirements) no('There is no list of requirements yet.')
      const bare = d.requirements.items.find(r => !r.questions.length)
      if (bare) no(`No question works out ${bare.id} any more. Record the requirements again.`)
      direct(); d.requirements.confirmed = today()
    } else if (what === 'criteria') {
      if (!d.criteria) no('There are no criteria yet.')
      const agreed = settled(d.criteria.items.map(c => c.question))
      const bare = d.criteria.items.find(c => !s.map.byId.get(c.question)?.answer)
      if (bare) no(`${bare.question}, where criterion ${bare.id} belongs, has no accepted answer. Pass it in answers of this confirm.`)
      agreed || direct(); d.criteria.confirmed = today()
    } else if (what === 'solution') {
      s.running()
      if (!d.solution) no('There is no whole solution yet.')
      if (!d.criteria?.confirmed || !d.requirements?.confirmed) no('The requirements and the acceptance criteria are confirmed first.')
      if (s.map.open.some(q => q.stage < 3)) no('There are open questions about the solution.')
      const need = needs(s.map).find(n => !d.solution.covers[n.id]?.every(id => s.map.byId.has(id)))
      if (need) no(`The solution changed and no longer covers ${need.id}. Record it again.`)
      direct(); d.solution.confirmed = today()
    } else if (what === 'plan') {
      s.running()
      if (!d.plan || !d.solution?.confirmed) no('There is no plan for an agreed solution.')
      const agreed = settled([d.plan.question])
      if (!s.map.byId.get(d.plan.question)?.answer) no('The plan is not recorded as an answer. Pass it in answers of this confirm.')
      if (s.map.open.length) no('The map has open questions.')
      const known = new Set(needs(s.map).map(n => n.id)), given = new Set(d.plan.parts.flatMap(p => p.gives))
      if ([...known].some(k => !given.has(k)) || [...given].some(k => !known.has(k))) no('The solution changed, the plan must be recorded again.')
      agreed || direct(); d.plan.confirmed = today()
    } else if (what === 'brief') {
      const left = unfinished(s.map)
      if (left.length && !d.stopped) no('The brief is not complete: ' + left.join('; ') + '. If the person wants to stop earlier, use stop.')
      direct(); d.brief = { confirmed: today() }
    } else if (/^summary:/.test(what || '')) {
      const q = s.node(what.slice(8), 'question')
      if (!q.item.summary) no(`${q.id} has no summary.`)
      direct(); q.item.confirmed = today(); s.mark(q.id)
    } else no('what is requirements, criteria, solution, plan, brief or summary:<question id>.')
    s.sync()
    return `Confirmed by the person: ${what}.`
  },
  dismiss_review(s, op) {
    const n = s.node(op.id)
    if (reviewState(s.map, n) !== 'remark') no(`${n.id} has no active remark.`)
    n.item.review.dismissed = text(op.why, 'why')
    return `Card ${n.id} stays as it is. Explain why in the chat.`
  },
  // The human may stop early. What is left open is named together with its risk.
  stop(s, op) {
    const missing = s.map.open.filter(q => !op.risks?.[q.id])
    if (missing.length) no('Name the risk of every unresolved question: ' + missing.map(shown).join('; ') + '.')
    s.decided(op.said, 'stop')
    s.data.stopped = { date: today(), risks: Object.fromEntries(s.map.open.map(q => [q.id, text(op.risks[q.id], 'risk')])) }
    delete s.data.brief
    return 'The discussion was stopped by the person. Show the brief with the unresolved questions and risks.'
  },
}
export const operations = Object.keys(OPS)
const REQUIREMENTS = 'Draw the requirements from the intent and find the question that works out each of them. Add missing questions directly to the intent.'

export function unfinished(map) {
  const d = map.data, left = []
  if (!d.intent) left.push('the intent is not agreed')
  if (map.issues.length) left.push('unresolved issues: ' + map.issues.map(n => n.id).join(', '))
  if (map.open.length) left.push('open questions: ' + map.open.map(n => n.id).join(', '))
  for (const [key, name] of [['requirements', 'requirements'], ['criteria', 'acceptance criteria'], ['solution', 'solution'], ['plan', 'plan']])
    if (!d[key]?.confirmed) left.push(`${name} not confirmed`)
  const bare = topQuestions(map).filter(q => !q.item.summary || !q.item.confirmed)
  if (bare.length) left.push('no confirmed summary: ' + bare.map(q => q.id).join(', '))
  return left
}

// Name the one thing the human is about to be asked. This ends a step.
export function ask(project, file, { target, also, why, said, without_review }) {
  const s = new Session(project, file)
  text(why, 'why')
  if (/^[qaf]\d+$/.test(target)) {
    const n = s.node(target)
    if (!n.item.issue) {
      s.running()
      if (n.type === 'question' && !n.answer) {
        const wait = waits(s.map, n)
        if (wait) no(`${n.id} ${wait}.`)
      }
    }
  } else if (/^summary:q\d+$/.test(target)) s.node(target.slice(8), 'question')
  else if (['requirements', 'criteria', 'solution', 'plan'].includes(target)) {
    if (!s.data[target]) no(`Nothing to confirm: record ${target} with edit first.`)
    // Fixing a card after the person has agreed would make them agree again.
    const unread = s.map.nodes.filter(n => ['none', 'remark'].includes(reviewState(s.map, n)))
    if (unread.length && !without_review) no('Finish the independent review before the person confirms anything: ' + unread.map(n => n.id).join(', ') + '. If the reader does not work, say so in without_review.')
  } else if (target === 'brief') {
    const left = unfinished(s.map)
    if (left.length && !s.data.stopped) no('The brief is not complete: ' + left.join('; ') + '.')
  } else if (target === 'intent' && !s.data.intent) {
    const left = s.map.open.filter(q => q.stage === 0)
    if (left.length || !s.map.questions.length) no('The research is not finished' + (left.length ? ', open questions: ' + left.map(shown).join('; ') : '') + '.')
  }
  else if (!['intent', 'stop'].includes(target))
    no('target is a node id, summary:<id>, intent, requirements, criteria, solution, plan, brief or stop.')
  // Summaries shown together are confirmed together, so every one must be there.
  if (also?.length) {
    for (const t of [target, ...also]) {
      if (!/^summary:q\d+$/.test(t)) no('Only summaries can be asked about together: summary:<id>.')
      if (!s.node(t.slice(8), 'question').item.summary) no(`${t.slice(8)} has no summary yet.`)
    }
  }
  // Choosing another direction is a decision too.
  if (said) s.decided(said, target)
  const more = [...new Set(also)].filter(t => t !== target)
  s.data.current = { target, ...(more.length && { also: more }), why, message: lastMessage(project)?.id ?? 'start' }
  s.save()
  working(project, file, { changed: false })
  return s.map
}

export function recordReview(project, file, id, hash, result) {
  const s = new Session(project, file)
  const n = s.map.byId.get(id)
  // The card may have changed while the reader was reading it.
  if (!n || hashOf(s.map, n) !== hash) return false
  const review = { hash, ...result, date: today() }
  if (n.type === 'intent') s.data.intentReview = review
  else n.item.review = review
  s.sync()
  writeAtomic(file, JSON.stringify(s.data, null, 2) + '\n')
  return true
}
export const projectOf = file => {
  const dir = dirname(realpathSync(file))
  return basename(dir) === 'mind' ? dirname(dir) : dir
}
