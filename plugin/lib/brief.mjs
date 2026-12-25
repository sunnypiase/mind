// One document for the person who will build the result. Every item points at its
// place on the map.
import { KINDS, SIDES, branch, complete, needs, order, topQuestions } from '../public/model.mjs'
import { unfinished } from './engine.mjs'

export function brief(map, name) {
  const d = map.data, out = []
  const ref = (...ids) => ids.map(id => `[${id}](${encodeURIComponent(name)}.map.html#${id})`).join(' ')
  const full = complete(map)
  const add = (...lines) => out.push(...lines, '')
  add(`# ${d.intent?.text || d.request}`)
  if (d.brief?.confirmed) add(`Confirmed by the person on ${d.brief.confirmed}.`)
  else if (d.stopped) add(`The person stopped the discussion on ${d.stopped.date}. Some branches below are unfinished.`)
  else add(full ? 'The brief is complete and waits for the person to confirm it.' : 'Draft. ' + unfinished(map).map(s => s[0].toUpperCase() + s.slice(1)).join('. ') + '.')

  add('## Problem', '', `${d.problem || 'Not stated yet.'} ${ref(...topQuestions(map).filter(q => q.stage === 0).map(q => q.id))}`)
  add('## Intent', '', d.intent ? `${d.intent.text} ${ref('intent')}` : `Not agreed yet. Original request: "${d.request}" ${ref('intent')}`)
  if (d.requirements) add(...d.requirements.items.map(r => `- **${r.id}** ${KINDS[r.kind]}: ${r.text} ${ref(...r.questions)}`))
  add('## Acceptance criteria')
  if (d.criteria) {
    add(...d.criteria.items.map(c => `- **${c.id}** ${SIDES[c.side]}: ${c.text} ${ref(c.question)}`))
    add(`Example of a finished result: ${d.criteria.example}`)
  } else add('Not defined yet.')

  add('## Solution', '', d.solution?.text || 'Not agreed as a whole yet.')
  for (const n of d.solution ? needs(map) : []) {
    const ids = (d.solution.covers[n.id] || []).filter(id => map.byId.has(id))
    if (ids.length) out.push(`- **${n.id}** is covered by ${ref(...ids)}`)
  }
  out.push('')
  // Branches share decisions. Each reason is given once, in the first branch that holds it.
  const told = new Set()
  for (const q of topQuestions(map)) {
    add(`### ${q.text} ${ref(q.id)}`)
    const nodes = order(branch(q))
    if (q.item.summary) add(q.item.summary.text + (q.item.confirmed ? '' : ' _(not confirmed yet)_'))
    const all = nodes.filter(n => n.type === 'answer'), answers = all.filter(a => !told.has(a)), before = all.filter(a => told.has(a))
    answers.forEach(a => told.add(a))
    if (answers.length) {
      add(q.item.summary ? 'Why:' : 'Accepted answers:')
      add(...answers.map(a => `- ${q.item.summary ? '' : a.text + ' '}${a.item.reason} ${ref(a.id)}`))
    }
    if (before.length) add(`Explained above: ${ref(...before.map(a => a.id))}`)
    const open = nodes.filter(n => n.type === 'question' && !n.answer)
    if (open.length) {
      add('Unresolved questions:')
      add(...open.map(n => `- ${n.text}${d.stopped?.risks[n.id] ? ` Risk: ${d.stopped.risks[n.id]}` : ''} ${ref(n.id)}`))
    }
  }
  add('## Implementation plan')
  if (d.plan) {
    for (const p of d.plan.parts) add(`${p.id.slice(1)}. **${p.what}** ${ref(d.plan.question)}`, `   - Provides: ${p.gives.join(', ')}`,
      `   - Depends on: ${p.after.map(a => a.slice(1)).join(', ') || 'nothing'}`, `   - Check: ${p.check}`)
    add('Risks:', '', ...d.plan.risks.map(r => `- ${r}`))
  } else add('Not written yet.')
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n'
}
