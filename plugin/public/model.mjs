// The map model. The engine, the hooks and the page all read a map through this
// file, so they can never disagree about what a link or a path means.
export const STAGES = ['Research', 'Shaping the intent', 'Finding the solution', 'Working out the implementation']
export const LABELS = { intent: 'Intent', question: 'Question', answer: 'Answer', fact: 'Fact' }
export const ISSUES = { recheck: 'Needs a recheck', conflict: 'Conflict', outdated: 'No longer relevant' }
export const SIDES = {
  problem: 'Whether the original problem is solved',
  visible: 'What the person will be able to see or do',
  failure: 'What happens in unusual or failing cases',
  mustNot: 'What the result must not do',
}
export const KINDS = { change: 'What must change', who: 'For whom', conditions: 'Under what conditions', limits: 'With what limits' }

// Nine links are allowed. Everything else is rejected.
export const LINKS = { intent: ['question', 'fact'], question: ['question', 'answer', 'fact'], answer: ['question', 'fact'], fact: ['question', 'fact'] }

const FIELDS = {
  question: { need: ['basis', 'text'], may: ['stage', 'priority', 'summary', 'confirmed', 'resummarize'] },
  answer: { need: ['text', 'reason'], may: ['said', 'date'] },
  fact: { need: ['text', 'source'], may: [] },
}
const TOP = ['format', 'request', 'created', 'problem', 'intent', 'history', 'nodes', 'requirements', 'criteria',
  'solution', 'plan', 'stopped', 'brief', 'current', 'step', 'intentReview', 'used']

const filled = v => typeof v === 'string' && v.trim() !== ''

export function parseMap(json) {
  const data = typeof json === 'string' ? JSON.parse(json.replace(/^\uFEFF/, '')) : json
  const fail = (where, msg) => { throw new Error(`${where}: ${msg}`) }
  if (!data || typeof data !== 'object' || Array.isArray(data)) fail('map', 'an object is required')
  if (data.format !== 'mind/1') fail('format', 'expected "mind/1"')
  for (const key of Object.keys(data)) if (!TOP.includes(key)) fail(key, 'unknown field')
  if (!filled(data.request)) fail('request', "the person's original request is required")
  if (data.intent && (!filled(data.intent.text) || !filled(data.intent.agreed))) fail('intent', 'the wording and the date of agreement are required')
  if (!Array.isArray(data.history) || !data.history.length) fail('history', 'the history of the intent is required')
  for (const h of data.history) if (![h.text, h.reason, h.date].every(filled)) fail('history', 'every entry needs a wording, a reason and a date')
  if (data.history.at(-1).text !== (data.intent?.text ?? data.request)) fail('history', 'the last entry differs from the current intent')
  if (!Array.isArray(data.nodes)) fail('nodes', 'an array is required')

  const root = { id: 'intent', type: 'intent', text: data.intent?.text ?? data.request, item: { ...(data.intentReview && { review: data.intentReview }) }, parents: [], children: [], stage: 0 }
  const byId = new Map([['intent', root]])
  for (const item of data.nodes) {
    const where = item?.id || 'node without id'
    const shape = FIELDS[item?.type] || fail(where, 'a node is a question, an answer or a fact. A map has only one intent')
    if (!/^[qaf]\d+$/.test(item.id || '') || item.id[0] !== item.type[0]) fail(where, 'invalid id')
    if (byId.has(item.id)) fail(where, 'duplicate id')
    for (const key of shape.need) if (!filled(item[key])) fail(where, `a non-empty string "${key}" is required`)
    for (const key of Object.keys(item)) {
      if (!['id', 'type', 'from', 'issue', 'review', ...shape.need, ...shape.may].includes(key)) fail(where, `field "${key}" is not allowed`)
    }
    if (item.type === 'question' && ![1, 2, 3, 4].includes(item.stage)) fail(where, 'the stage of a question is a number from 1 to 4')
    if (item.issue && (!ISSUES[item.issue.kind] || !filled(item.issue.why))) fail(where, 'invalid issue mark')
    if (item.issue?.kind === 'conflict' && !Array.isArray(item.issue.with)) fail(where, 'a conflict must name both sides')
    if (!Array.isArray(item.from) || !item.from.length) fail(where, 'a node must follow from at least one node')
    if (new Set(item.from).size !== item.from.length) fail(where, 'the same basis is listed twice')
    byId.set(item.id, { id: item.id, type: item.type, text: item.text, item, parents: [], children: [] })
  }
  const nodes = [...byId.values()]
  for (const n of nodes.slice(1)) {
    for (const id of n.item.from) {
      const p = byId.get(id) || fail(n.id, `basis "${id}" does not exist`)
      if (!LINKS[p.type].includes(n.type)) fail(n.id, `link "${LABELS[p.type]} → ${LABELS[n.type]}" is not allowed`)
      n.parents.push(p)
      p.children.push(n)
    }
    if (n.type === 'answer' && n.parents.length !== 1) fail(n.id, 'an answer belongs to exactly one question')
  }
  for (const n of nodes) {
    const answers = n.children.filter(c => c.type === 'answer')
    if (answers.length > 1) fail(n.id, 'a question can have only one accepted answer')
    if (n.type === 'question') n.answer = answers[0]
  }
  // Depth-first colouring finds a cycle. Without cycles every node reaches the root.
  const colour = new Map()
  ;(function visit(n) {
    if (colour.get(n) === 1) fail(n.id, 'the links form a cycle')
    if (colour.has(n)) return
    colour.set(n, 1)
    n.children.forEach(visit)
    colour.set(n, 2)
  })(root)
  for (const n of nodes) if (!colour.has(n)) {
    // A detached node always sits on or under a cycle: every node has a parent.
    fail(n.id, 'the node cannot be reached from the intent, the links form a cycle')
  }
  for (const n of order(nodes)) {
    if (n === root) continue
    n.stage = n.type === 'question' ? n.item.stage - 1 : n.parents[0].stage
  }
  const questions = nodes.filter(n => n.type === 'question')
  return { data, root, nodes, byId, questions, open: questions.filter(q => !q.answer), issues: nodes.filter(n => n.item.issue) }
}

// Parents always come before children, otherwise the order of the file is kept.
export function order(nodes) {
  const inside = new Set(nodes), done = new Set(), out = []
  function visit(n) {
    if (done.has(n) || !inside.has(n)) return
    done.add(n)
    n.parents.forEach(visit)
    out.push(n)
  }
  nodes.forEach(visit)
  return out
}

function walk(start, next) {
  const seen = new Set()
  const stack = [...next(start)]
  while (stack.length) {
    const n = stack.pop()
    if (seen.has(n)) continue
    seen.add(n)
    stack.push(...next(n))
  }
  return seen
}
export const descendants = n => walk(n, x => x.children)

// All predecessors on all paths. The agreed intention grew out of the research,
// so everything that hangs from it also has the research behind it.
export function ancestors(map, node) {
  const found = walk(node, x => x.parents)
  if (map.data.intent && node.stage > 0) {
    const onPath = [node, ...found]
    if (onPath.some(n => n.stage > 0 && n.parents.includes(map.root))) {
      for (const n of map.nodes) if (n.stage === 0) found.add(n)
    }
  }
  found.delete(node)
  return order(map.nodes.filter(n => found.has(n)))
}

const formulations = map => map.data.intent
  ? `Original request: ${map.data.request}\n[intent] Intent, agreed ${map.data.intent.agreed}: ${map.data.intent.text}`
  : `[intent] Original request, the intent is not agreed yet: ${map.data.request}`

export function describe(map, n) {
  if (n.type === 'intent') return formulations(map)
  const link = `[${n.id}] ${LABELS[n.type]} · follows from ${n.parents.map(p => p.id).join(' and ')}`
  if (n.type === 'question') return `${link}\nBasis: ${n.item.basis}\nQuestion: ${n.text}` + (n.item.summary ? `\nBranch summary: ${n.item.summary.text}` : '')
  if (n.type === 'answer') return `${link}\nAnswer: ${n.text}\nReason: ${n.item.reason}`
  return `${link}\nFact: ${n.text}\nSource: ${n.item.source}`
}

// Every path to the node with its links. A shared node appears once.
export function contextText(map, node) {
  const own = node.answer ? [node, node.answer] : [node]
  return [...ancestors(map, node), ...own].map(n => describe(map, n)).join('\n\n')
}

// Exactly what an independent reader may see: the card and its predecessors.
export function packet(map, node) {
  const plain = n => n.type === 'intent'
    ? { type: 'intent', request: map.data.request, ...(map.data.intent && { text: map.data.intent.text }) }
    : { id: n.id, type: n.type, from: n.item.from, text: n.text, ...(n.item.basis && { basis: n.item.basis }),
      ...(n.item.reason && { reason: n.item.reason }), ...(n.item.source && { source: n.item.source }) }
  return { ancestors: ancestors(map, node).map(plain), target: plain(node) }
}

export const branch = q => [q, ...descendants(q)]
export const branchOpen = q => branch(q).filter(n => n.type === 'question' && !n.answer)
export const topQuestions = map => map.questions.filter(q => q.parents.includes(map.root))

// The stage under discussion and what still holds the next one back.
export function phase(map) {
  if (!map.data.intent) return 0
  if (!map.data.criteria?.confirmed) return 1
  return map.data.solution?.confirmed ? 3 : 2
}
export function waits(map, q) {
  if (q.stage > 0 && !map.data.intent) return 'waits for an agreed intent'
  if (q.stage === 3 && !map.data.solution?.confirmed) return 'waits for an agreed solution'
}

// Contradictions come first, then the earliest stage, blockers, costly mistakes
// and the branch where the discussion already is.
export function queue(map) {
  if (map.issues.length) return map.issues.toSorted((a, b) => rank(a) - rank(b))
  const last = map.byId.get(map.data.step?.last)
  const near = last ? new Set([last, ...walk(last, x => x.parents), ...descendants(last)]) : new Set()
  near.delete(map.root)
  // A question with open subquestions is answered by a synthesis, so it waits for them.
  const parts = q => q.children.some(c => c.type === 'question' && !c.answer) ? 1 : 0
  const weight = { blocker: 0, costly: 1 }
  const touching = q => near.has(q) || q.parents.some(p => near.has(p)) ? 0 : 1
  const key = q => [waits(map, q) ? 1 : 0, q.stage, parts(q), weight[q.item.priority] ?? 2, touching(q)]
  return map.open.map((q, i) => [q, [...key(q), i]]).sort(([, a], [, b]) => {
    const at = a.findIndex((v, i) => v !== b[i])
    return at < 0 ? 0 : a[at] - b[at]
  }).map(([q]) => q)
}
const rank = n => ({ conflict: 0, outdated: 1, recheck: 2 })[n.item.issue.kind]

export function needs(map) {
  return [...(map.data.requirements?.items || []), ...(map.data.criteria?.items || [])]
}
export function complete(map) {
  const d = map.data
  return !map.issues.length && !map.open.length && !!d.solution?.confirmed && !!d.plan?.confirmed &&
    topQuestions(map).every(q => q.item.summary && q.item.confirmed)
}
