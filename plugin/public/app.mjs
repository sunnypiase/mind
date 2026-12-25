import { ISSUES, LABELS, STAGES, ancestors, branch, branchOpen, contextText, order, parseMap, phase, queue, waits } from './model.mjs'
import { camera, join, layout } from './layout.mjs'

const $ = id => document.getElementById(id)
const surface = $('surface'), plane = $('plane')
const icons = {
  tree: 'M6 12h6M12 12Q12 5 18 5M12 12Q12 19 18 19M6 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0M22 5a2 2 0 1 1-4 0 2 2 0 0 1 4 0M22 19a2 2 0 1 1-4 0 2 2 0 0 1 4 0',
  list: 'M8 5h13M8 12h13M8 19h13M3 5h.3M3 12h.3M3 19h.3',
  search: 'M17.5 10.5a7 7 0 1 1-14 0 7 7 0 1 1 14 0M16 16l5 5',
  question: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 4.5 2.6Q12 12.5 12 14M12 17.5h.01',
  help: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 4.5 2.6Q12 12.5 12 14M12 17.5h.01',
  intent: 'M5 21V4m0 1q3-3 7-1t7-1v10q-3 3-7 1t-7 1',
  answer: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M7 12l3.5 3.5L17 9',
  fact: 'M14 2H5v20h14V7l-5-5v5h5M9 12h6M9 16h6',
  minus: 'M5 12h14', plus: 'M5 12h14M12 5v14', close: 'M6 6l12 12M6 18 18 6',
  fit: 'M3 9V4h5M16 4h5v5M3 15v5h5M16 20h5v-5',
  locate: 'M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0M12 1v5M12 18v5M1 12h5M18 12h5M14 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  foldAll: 'm6 4 6 6 6-6M6 20l6-6 6 6', unfoldAll: 'm6 9 6-6 6 6M6 15l6 6 6-6',
  collapse: 'm14 6-6 6 6 6', link: 'M8 5H5Q3 5 3 7v12q0 2 2 2h12q2 0 2-2v-3M10 14 21 3M13 3h8v8',
  copy: 'M9 9h12v12H9zM15 5V3H3v12h2', download: 'M12 3v12m-5-5 5 5 5-5M4 20h16',
}
function icon(name) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  for (const [k, v] of [['viewBox', '0 0 24 24'], ['class', 'icon'], ['aria-hidden', 'true']]) el.setAttribute(k, v)
  const path = document.createElementNS(el.namespaceURI, 'path')
  path.setAttribute('d', icons[name])
  el.append(path)
  return el
}
function elem(tag, cls = '', text) {
  const el = document.createElement(tag)
  el.className = cls
  if (text) el.textContent = text
  return el
}
document.querySelectorAll('[data-icon]').forEach(el => el.prepend(icon(el.dataset.icon)))

const questionsOf = ['How and why did the task arise?', 'What do we want to achieve, and why?', 'How can we reach the goal?', 'How do we carry out the chosen solution?']
const parts = { intent: 'Wording of the intent', requirements: 'List of requirements', criteria: 'Acceptance criteria', solution: 'The whole solution', plan: 'Implementation plan', brief: 'Final brief', stop: 'Stopping the discussion early' }
const embedded = $('embedded')
const narrow = matchMedia('(max-width: 900px)')
const cam = camera(surface, plane)
const collapsed = new Set()
let map, info, raw, cards = new Map(), selected, focused, filter, mode = narrow.matches ? 'list' : 'graph'

// The file has one intention. The page shows its two wordings: the raw request
// opens the research, the agreed text opens everything that follows.
function present() {
  const request = { id: 'request', type: 'intent', caption: 'Original request', text: map.data.request, stage: 0, item: {}, from: [] }
  const goal = map.data.intent && { id: 'intent', type: 'intent', caption: 'Intent · agreed', text: map.data.intent.text, stage: 1, item: map.root.item, from: [request] }
  cards = new Map([['request', request], ...(goal ? [['intent', goal]] : [])])
  for (const n of order(map.nodes)) {
    if (n === map.root) continue
    cards.set(n.id, { id: n.id, type: n.type, text: n.text, stage: n.stage, item: n.item, node: n,
      from: n.parents.map(p => p === map.root ? (n.stage > 0 && goal ? goal : request) : cards.get(p.id)) })
  }
}
const currentId = () => {
  const target = map.data.current?.target.replace(/^summary:/, '')
  return target === 'intent' ? (cards.has('intent') ? 'intent' : 'request') : cards.has(target) ? target : undefined
}
const nextCard = () => cards.get(currentId() ?? queue(map)[0]?.id)

cam.onmove = (current, zoom) => {
  const far = zoom < .2
  surface.classList.toggle('far', far)
  $('stages').querySelectorAll('button').forEach((b, i) => b.setAttribute('aria-current', String(!far && i === current)))
}
STAGES.forEach((title, i) => {
  const b = elem('button', '', `${i + 1}. ${title}`)
  b.dataset.stage = i
  b.onclick = () => cam.frame(i)
  $('stages').append(b)
})

function zoneTitle(_, stage) {
  const el = elem('div', 'zone-title')
  el.dataset.stage = stage
  const own = map.questions.filter(q => q.stage === stage), open = own.filter(q => !q.answer).length
  el.append(elem('strong', '', `${stage + 1}. ${['Research', 'Intent', 'Solution', 'Implementation'][stage]}`), elem('span', '', questionsOf[stage]),
    elem('span', '', `Questions: ${own.length}` + (open ? ` · open: ${open}` : '')))
  return el
}
function label(c) {
  const tag = elem('span', 'label', c.caption || LABELS[c.type])
  tag.prepend(icon(c.type))
  return tag
}
// Every question that works out the intent ends with a summary of its branch.
const direct = c => c.type === 'question' && c.from.some(p => p.type === 'intent')
function marks(c) {
  const step = map.data.step, box = elem('span', 'marks')
  const add = (cls, text) => box.append(elem('span', 'mark ' + cls, text))
  if (c.id === currentId()) add('now', 'Discussing now')
  if (c.item.issue) add('bad', ISSUES[c.item.issue.kind])
  if (info.reviews[c.id] === 'remark') add('bad', 'Review remark')
  if (step?.last === c.id) add('last', 'Latest change')
  else if (step?.changed.includes(c.id)) add('new', 'Changed')
  if (c.item.confirmed) add('good', 'Confirmed by the person')
  else if (c.item.summary) add('wait', 'Summary waits for confirmation')
  else if (direct(c) && !branchOpen(c.node).length) add('wait', 'Branch closed, no summary yet')
  const wait = c.type === 'question' && !c.node.answer && waits(map, c.node)
  if (wait) add('', wait[0].toUpperCase() + wait.slice(1))
  return box.children.length ? box : ''
}
function content(box, c) {
  if (c.type === 'question') box.append(elem('span', 'basis', c.item.basis), elem('strong', 'prompt', c.text))
  else box.append(c.text)
  if (c.item.reason) {
    const reason = elem('span', 'decision-reason')
    reason.append(elem('strong', '', 'Why'), c.item.reason)
    box.append(reason)
  }
  if (c.item.summary) {
    const s = elem('span', 'summary')
    s.append(elem('strong', '', 'Branch summary'), c.item.summary.text)
    box.append(s)
  }
}

function showCard(c, depth) {
  const step = map.data.step, id = c.id
  const el = elem('div', ['branch', c.type, id === currentId() && 'current', step?.changed.includes(id) && 'changed', step?.last === id && 'last',
    c.item.issue && 'troubled', c.type === 'question' && !c.node.answer && waits(map, c.node) && 'waiting'].filter(Boolean).join(' '))
  el.style.setProperty('--depth', depth)
  el.dataset.stage = c.stage
  el.dataset.id = id
  const card = elem('button', 'card'), folded = collapsed.has(id), tag = label(c)
  if (c.item.source) { const m = icon('link'); m.classList.add('meta'); tag.append(m) }
  card.append(tag)
  content(card, c)
  card.append(marks(c))
  card.onclick = () => select(c)
  card.onfocus = e => { if (mode === 'graph' && e.target.matches(':focus-visible')) cam.reveal(el) }
  el.append(card)
  plane.append(el)
  c.el = el
  const below = c.node ? c.node.children.length : [...cards.values()].some(x => x.from.includes(c) && x.type !== 'intent')
  if (below) {
    const toggle = elem('button', 'toggle')
    toggle.title = folded ? 'Expand the branch' : 'Collapse the branch'
    toggle.setAttribute('aria-label', toggle.title + ' · ' + c.text)
    toggle.setAttribute('aria-expanded', String(!folded))
    toggle.append(folded ? String(c.node ? branch(c.node).length - 1 : '…') : icon('collapse'))
    toggle.onclick = () => {
      const before = el.getBoundingClientRect()
      folded ? collapsed.delete(id) : collapsed.add(id)
      draw()
      const after = cards.get(id).el.getBoundingClientRect()
      if (mode === 'list') surface.scrollTop += after.y - before.y
      else if (!cam.auto) cam.move(before.x - after.x, before.y - after.y)
      cards.get(id).el.querySelector('.toggle').focus({ preventScroll: true })
    }
    el.append(toggle)
  }
}

// A shared card stands under its first unfolded parent. Links to the others are
// drawn separately, so folding one branch never hides what another one uses.
function arrange() {
  const visible = new Map()
  const joined = []
  for (const c of cards.values()) {
    const open = c.from.filter(p => visible.has(p) && !collapsed.has(p.id))
    const goal = c.type === 'intent'
    if (!goal && !open.length) continue
    const view = { n: c, children: [] }
    visible.set(c, view)
    const host = goal ? c.from[0] : open[0]
    if (host) visible.get(host).children.push(view)
    if (!goal) for (const p of open.slice(1)) joined.push([p, c])
  }
  return { tree: visible.get(cards.get('request')), joined }
}

function draw() {
  document.body.dataset.mode = mode
  $('document').hidden = mode !== 'document'
  surface.classList.toggle('list', mode === 'list')
  for (const [id, m] of [['graph', 'graph'], ['outline', 'list'], ['summary', 'document']]) $(id).setAttribute('aria-pressed', String(mode === m))
  if (!map) return
  if (mode === 'document') paper()
  plane.replaceChildren()
  for (const c of cards.values()) c.el = undefined
  const { tree, joined } = arrange()
  ;(function show(view, depth) {
    showCard(view.n, depth)
    view.el = view.n.el
    view.children.forEach(child => show(child, depth + 1))
  })(tree, 0)
  if (mode === 'list') plane.style.transform = ''
  else if (mode === 'graph') {
    plane.prepend(...STAGES.map(zoneTitle))
    cam.update(layout(plane, tree))
    join(plane, joined)
  }
  const { open, questions, issues } = map, total = questions.length
  $('count').textContent = total ? (open.length ? `${open.length} of ${total} open` : 'All questions closed') : 'No questions yet'
  $('queue').style.setProperty('--done', (total ? 100 * (total - open.length) / total : 0) + '%')
  $('queue').disabled = !open.length
  $('next').hidden = !nextCard()
  const changed = map.data.step?.changed.length || 0
  $('changes').hidden = !changed
  $('changes').textContent = `Changed: ${changed}`
  $('fold').title = collapsed.size ? 'Expand everything' : 'Collapse branches to summaries'
  $('fold').setAttribute('aria-label', $('fold').title)
  $('fold').replaceChildren(icon(collapsed.size ? 'unfoldAll' : 'foldAll'))
  now(issues)
  trace()
}

function now(issues) {
  const target = map.data.current?.target, card = nextCard()
  const [title, text] = $('now').children
  $('now').classList.toggle('paused', issues.length > 0)
  $('now').hidden = false
  if (issues.length) {
    title.textContent = 'The discussion is paused'
    text.textContent = `First we resolve: ${ISSUES[(cards.get(currentId())?.item.issue ? card : cards.get(queue(map)[0].id)).item.issue.kind].toLowerCase()} · ${card.text}`
  } else if (target?.startsWith('summary:')) [title.textContent, text.textContent] = ['Confirming a summary', card?.text]
  else if (parts[target]) [title.textContent, text.textContent] = ['Discussing now', parts[target]]
  else if (currentId()) [title.textContent, text.textContent] = ['Discussing now', card.text]
  else if (map.data.brief?.confirmed) [title.textContent, text.textContent] = ['The discussion is finished', 'The person confirmed the whole brief']
  else if (card) [title.textContent, text.textContent] = ['Next question', card.text]
  else [title.textContent, text.textContent] = [`Stage ${phase(map) + 1} of 4`, STAGES[phase(map)]]
}
$('now').onclick = () => {
  const target = map.data.current?.target
  if (parts[target] && target !== 'intent' && !map.issues.length) return change('document')
  if (nextCard()) locate(nextCard())
}

// All paths from the intention to the chosen card.
function known(c) {
  if (!c.node) return c.id === 'intent' ? [...cards.values()].filter(x => x.stage === 0) : []
  const list = ancestors(map, c.node).filter(n => n !== map.root).map(n => cards.get(n.id))
  const roots = [cards.get('request')]
  if (cards.has('intent') && [c, ...list].some(x => x.from.includes(cards.get('intent')))) roots.push(cards.get('intent'))
  const place = x => x.id === 'request' ? 0 : x.id === 'intent' ? 2 : x.stage === 0 ? 1 : 3
  return [...cards.values()].filter(x => roots.includes(x) || list.includes(x)).sort((a, b) => place(a) - place(b))
}
function trace() {
  const on = selected && new Set([...known(selected), selected].map(c => c.id))
  surface.classList.toggle('tracing', !!on)
  for (const el of plane.querySelectorAll('.branch')) {
    el.classList.toggle('on', !!on?.has(el.dataset.id))
    el.firstChild.setAttribute('aria-pressed', String(selected?.id === el.dataset.id))
  }
  for (const p of plane.querySelectorAll('#edges path[data-from]')) p.classList.toggle('on', !!on?.has(p.dataset.from) && on.has(p.dataset.to))
}

function locate(c) {
  if (!c) return
  if (mode === 'document') mode = narrow.matches ? 'list' : 'graph'
  // Unfold every path to the card.
  const seen = new Set()
  ;(function up(x) { for (const p of x.from) if (!seen.has(p)) { seen.add(p); collapsed.delete(p.id); up(p) } })(c)
  focused = c
  draw()
  if (mode === 'list') c.el.scrollIntoView({ block: 'center' })
  else cam.center(c.el)
  c.el.firstChild.focus({ preventScroll: true })
}
// The panel takes room, so the card is centered once more after it opens.
function go(c) {
  if (!c) return
  locate(c)
  select(c)
  if (mode === 'graph') cam.center(c.el)
}
function change(to) {
  if (mode === to) return
  mode = to
  surface.scrollTop = 0
  if (to === 'document') shut()
  cam.auto = true
  draw()
  if (to !== 'document' && focused?.el) locate(focused)
}
$('graph').onclick = () => change('graph')
$('outline').onclick = () => change('list')
$('summary').onclick = () => change('document')
narrow.addEventListener('change', () => { if (mode !== 'document') change(narrow.matches ? 'list' : 'graph') })
matchMedia('(max-height: 820px)').addEventListener('change', () => { if (mode === 'graph') draw() })
$('next').onclick = () => { go(nextCard()) }
$('queue').onclick = () => find('open')
$('changes').onclick = () => find('changed')
$('fold').onclick = () => {
  if (!map) return
  if (collapsed.size) collapsed.clear()
  else for (const c of cards.values()) if (c.type === 'question' && c.from.some(p => p.type === 'intent') && c.node.children.length) collapsed.add(c.id)
  cam.auto = true
  draw()
}

function sourceLink(source) {
  const web = /^https?:\/\//i.test(source)
  const a = elem(web || !embedded ? 'a' : 'span', 'source', source)
  a.prepend(icon('link'))
  if (a.tagName === 'A') {
    a.href = web ? source : '/source?ref=' + encodeURIComponent(source)
    a.target = '_blank'
    a.rel = 'noopener noreferrer'
  }
  return a
}
function select(c) {
  // An update of the map keeps the place where the person is reading.
  const place = selected?.id === c.id ? $('panel').scrollTop : 0
  selected = c
  $('panel').hidden = false
  document.body.classList.add('panel')
  $('kind').textContent = c.caption || LABELS[c.type]
  const box = $('body'), add = (title, text) => { if (text) box.append(elem('h3', '', title), elem('p', '', text)) }
  box.replaceChildren()
  if (c.item.issue) box.append(elem('p', 'alert', ISSUES[c.item.issue.kind] + '. ' + c.item.issue.why))
  if (info.reviews[c.id] === 'remark') box.append(elem('p', 'alert', `Independent review remark on "${c.item.review.quote}". ${c.item.review.issue}`))
  if (c.type === 'question') add('Why the question arose', c.item.basis)
  box.append(elem('h2', '', c.text))
  const answer = c.node?.answer
  if (answer) { add('Accepted answer', answer.text); add('Why', answer.item.reason) }
  add('Why', c.item.reason)
  if (c.item.said || answer?.item.said) add("The person's words", `"${c.item.said || answer.item.said}"`)
  if (c.item.source) box.append(elem('h3', '', 'Source'), sourceLink(c.item.source))
  if (c.item.summary) add(c.item.confirmed ? `Branch summary, confirmed ${c.item.confirmed}` : 'Branch summary, waiting for confirmation', c.item.summary.text)
  else if (direct(c)) {
    const left = branchOpen(c.node).length
    add('Branch summary', left ? `Not written yet. It appears when all questions of this branch are closed, open now: ${left}.` : 'Not written yet. All questions of this branch are closed, so ask Claude in the chat to sum it up.')
  }
  if (c.type === 'intent') {
    add('Problem', map.data.problem)
    box.append(elem('h3', '', 'How the intent changed'))
    for (const h of map.data.history) {
      const row = elem('p', 'origin')
      row.append(elem('small', '', `${h.date} · ${h.reason}`), h.text)
      box.append(row)
    }
  }
  const origins = known(c).toReversed()
  if (origins.length) {
    const copy = elem('button', 'primary')
    copy.append(icon('copy'), 'Copy with its bases')
    copy.style.marginTop = '20px'
    copy.onclick = async () => {
      const text = c.node ? contextText(map, c.node) : [...origins.toReversed(), c].map(x => x.node ? contextLine(x) : `${x.caption} — ${x.text}`).join('\n\n')
      try {
        await navigator.clipboard.writeText(text)
        copy.replaceChildren(icon('answer'), 'Copied')
      } catch {
        const area = elem('textarea')
        area.value = text
        area.style.cssText = 'width:100%;height:160px;margin-top:10px'
        copy.after(area)
        area.select()
        copy.textContent = 'Text selected. Press Ctrl+C'
      }
    }
    box.append(copy, elem('h3', '', 'What it follows from'))
    for (const o of origins) {
      const b = elem('button', 'origin' + (c.from.includes(o) ? ' direct' : ''))
      b.dataset.stage = o.stage
      b.append(elem('small', '', (o.caption || LABELS[o.type]) + (c.from.includes(o) ? ' · direct basis' : '')), o.text)
      b.onclick = () => { go(o) }
      box.append(b)
    }
  }
  $('panel').scrollTop = place
  trace()
}
const contextLine = x => `[${x.id}] ${LABELS[x.type]}: ${x.text}` + (x.item.reason ? `\nReason: ${x.item.reason}` : '')
function shut() {
  selected = undefined
  $('panel').hidden = true
  document.body.classList.remove('panel')
  trace()
}
$('shut').onclick = shut

// The brief is Markdown that Mind itself writes: headings, lists, bold, links.
function paper() {
  const out = []
  let list
  const inline = (el, text) => {
    for (const piece of text.split(/(\*\*[^*]+\*\*|\[\w+\]\([^)]*#\w+\)|_\([^)]*\)_)/)) {
      const jump = /^\[(\w+)\]\([^)]*#\w+\)$/.exec(piece)
      if (jump && cards.has(jump[1])) {
        const b = elem('button', 'jump', jump[1] === 'intent' ? 'on the map' : jump[1])
        b.title = cards.get(jump[1]).text
        b.onclick = () => { const c = cards.get(jump[1]); go(c) }
        el.append(b)
      } else if (piece.startsWith('**')) el.append(elem('strong', '', piece.slice(2, -2)))
      else if (piece.startsWith('_(')) el.append(elem('em', '', piece.slice(1, -1)))
      else el.append(piece)
    }
    return el
  }
  for (const line of info.brief.split('\n')) {
    const [, hashes, bullet, rest] = /^(#{1,3} )?(\s*- |\d+\. )?(.*)$/.exec(line)
    if (!bullet) list = undefined
    if (!rest) continue
    if (bullet) {
      if (!list) out.push(list = elem('ul'))
      const li = inline(elem('li'), rest)
      if (/^\d/.test(bullet)) li.prepend(bullet)
      if (/^\s/.test(bullet)) li.style.marginLeft = '22px'
      list.append(li)
    } else out.push(inline(elem(hashes ? 'h' + hashes.trim().length : 'p'), rest))
  }
  $('document').replaceChildren(...out)
}

function results() {
  if (!map) return
  const term = $('query').value.trim().toLowerCase(), step = map.data.step
  const pool = filter === 'open' ? queue(map).map(q => cards.get(q.id)) : filter === 'changed' ? step.changed.toReversed().map(id => cards.get(id)).filter(Boolean) : [...cards.values()]
  const found = pool.filter(c => [c.id, c.text, c.item.basis, c.item.reason, c.item.source, c.item.summary?.text].some(t => t?.toLowerCase().includes(term)))
  $('results').replaceChildren(...found.map(c => {
    const b = elem('button', c.type)
    b.append(label(c))
    content(b, c)
    b.append(marks(c))
    b.onclick = () => { $('finder').close(); go(c) }
    return b
  }))
  if (!found.length) $('results').append(elem('p', '', 'Nothing found'))
}
function find(what) {
  if (!map) return
  filter = what
  $('query').value = ''
  $('query').placeholder = what === 'open' ? 'Open questions in order' : what === 'changed' ? 'Changes since the last decision' : 'Find a question, answer or fact…'
  results()
  $('finder').showModal()
  $('query').focus()
}
$('query').oninput = results
$('query').onkeydown = e => {
  if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); $('results').querySelector('button')?.click() }
  if (e.key === 'ArrowDown') $('results').querySelector('button')?.focus()
}
$('search').onclick = () => find()
$('help').onclick = () => $('guide').showModal()
document.querySelectorAll('dialog').forEach(d => {
  d.querySelector('[data-close]').onclick = () => d.close()
  d.onclick = e => { if (e.target === d) d.close() }
})
document.addEventListener('keydown', e => {
  if (document.querySelector('dialog[open]')) return
  if ((e.ctrlKey || e.metaKey) && e.code === 'KeyK') { e.preventDefault(); find() }
  if (e.key === 'Escape' && selected) shut()
  if (mode === 'graph' && !e.ctrlKey && !e.metaKey && e.key === '0') cam.fit()
})

function load(text) {
  const next = JSON.parse(text), parsed = parseMap(next.data), first = !map
  info = next
  map = parsed
  present()
  for (const id of collapsed) if (!cards.has(id)) collapsed.delete(id)
  focused = focused && cards.get(focused.id)
  const kept = selected && cards.get(selected.id)
  $('filename').textContent = info.name
  document.title = info.name + ' · Mind'
  draw()
  if (selected) kept ? select(kept) : shut()
  if ($('finder').open) results()
  if (!first) return
  const wanted = cards.get(location.hash.slice(1))
  if (wanted) { go(wanted) }
  // A large map opens at the question under discussion, a small one as a whole.
  else if (mode === 'graph' && cam.zoom < .3 && currentId()) locate(cards.get(currentId()))
}
async function refresh() {
  try {
    const response = await fetch('/map.json', { cache: 'no-store' })
    const text = await response.text()
    if (!response.ok) throw new Error(text)
    if (text !== raw) { load(text); raw = text }
    $('error').hidden = true
    $('sync').className = 'live'
    $('sync').title = 'The map updates itself'
  } catch (error) {
    const lost = /Failed to fetch|NetworkError|Load failed/.test(error.message)
    $('error').hidden = false
    $('error').textContent = (lost ? 'The Claude Code session is closed. Ask Claude to open the map again' : error.message) + (map ? '. The last version is shown.' : '')
    $('sync').className = 'bad'
  }
  setTimeout(refresh, document.hidden ? 4000 : 1000)
}
window.addEventListener('hashchange', () => { const c = cards.get(location.hash.slice(1)); if (c) { go(c) } })
if (embedded) {
  $('export').hidden = true
  load(embedded.textContent)
} else refresh()
