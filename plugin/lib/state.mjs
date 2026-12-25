// The short state that an agent sees before every reply.
import { basename } from 'node:path'
import { ISSUES, STAGES, branchOpen, phase, queue, topQuestions, waits, describe, order } from '../public/model.mjs'
import { SUFFIX, reviewState, unfinished } from './engine.mjs'

const line = n => `${n.id} [stage ${n.stage + 1}] ${n.text}`

// The queue holds questions. Between them whole parts have to be recorded and confirmed.
function upcoming(map) {
  const d = map.data, early = map.open.some(q => q.stage <= 1)
  if (!map.questions.length) return 'the first research question, stage 1, from ["intent"].'
  if (map.issues.length) return
  const closed = topQuestions(map).find(q => !branchOpen(q).length && !(q.item.summary && q.item.confirmed))
  if (closed) return `the branch of ${closed.id} is closed: check it against the whole map, ${closed.item.summary ? '' : 'record its summary, '}show the summary and confirm it (ask summary:${closed.id}).`
  if (!d.intent && early) return
  if (!d.intent) return 'retell the situation and propose the intent (ask intent).'
  if (!d.requirements?.confirmed) return 'the requirements: record the list and confirm it (ask requirements). Questions of how each is met belong to stage 3 and may stay open.'
  if (early && !d.criteria) return
  if (!d.criteria?.confirmed) return 'the acceptance criteria: discuss them in a stage 2 question, record them and confirm once for all (ask criteria, then confirm with answers).'
  if (map.open.some(q => q.stage === 2)) return
  if (!d.solution?.confirmed) return 'the whole solution: record what covers each requirement and criterion and confirm it (ask solution).'
  if (map.open.some(q => q.id !== d.plan?.question)) return
  if (!d.plan?.confirmed) return 'the implementation plan: discuss it in a stage 4 question, record it and confirm once for all (ask plan, then confirm with answers).'
}

export function status(map, file) {
  const d = map.data, out = []
  out.push(`Map "${basename(file, SUFFIX)}". Stage ${phase(map) + 1} of 4: ${STAGES[phase(map)]}. Questions: ${map.questions.length}, open: ${map.open.length}.`)
  out.push(d.intent ? `Intent (agreed ${d.intent.agreed}): ${d.intent.text}` : `Original request (root node, id "intent"), the intent is not agreed yet: ${d.request}`)
  if (d.current) out.push(`The person was asked about: ${[d.current.target, ...(d.current.also || [])].join(', ')}${map.byId.get(d.current.target) ? ' "' + map.byId.get(d.current.target).text + '"' : ''}. Why this one: ${d.current.why}`)
  if (map.issues.length) {
    out.push('THE DISCUSSION IS PAUSED. Resolve first:')
    out.push(...map.issues.map(n => `- ${n.id} ${ISSUES[n.item.issue.kind]}: ${n.item.issue.why} "${n.text}"`))
  } else if (map.open.length) {
    out.push('Open questions by priority:')
    out.push(...queue(map).slice(0, 8).map(q => `- ${line(q)}${waits(map, q) ? ` (${waits(map, q)})` : ''}`))
  }
  if (d.intent && !d.requirements) out.push('The requirements have not been drawn from the intent yet.')
  const ready = map.issues.length ? [] : topQuestions(map).filter(q => !branchOpen(q).length && (!q.item.summary || !q.item.confirmed))
  if (ready.length) out.push('Closed branches waiting for a summary or its confirmation: ' + ready.map(q => q.id + (q.item.summary ? ' (confirm)' : '')).join(', '))
  const next = d.stopped ? undefined : upcoming(map)
  if (next) out.push('Next: ' + next)
  const remarks = map.nodes.filter(n => reviewState(map, n) === 'remark')
  if (remarks.length) {
    out.push('Remarks of the independent review:')
    out.push(...remarks.map(n => `- ${n.id}, "${n.item.review.quote}": ${n.item.review.issue}`))
  }
  const unseen = map.nodes.filter(n => reviewState(map, n) === 'none').length
  if (unseen) out.push(`Cards the independent review has not read yet: ${unseen}.`)
  const left = unfinished(map)
  out.push(d.brief?.confirmed ? 'The brief is confirmed, the discussion is finished.' : left.length ? 'Left before the final brief: ' + left.join('; ') + '.' : 'Everything is ready for the person to confirm the final brief.')
  return out.join('\n')
}

export function whole(map, file) {
  const d = map.data
  const extra = [['requirements', 'Requirements'], ['criteria', 'Criteria'], ['solution', 'Solution'], ['plan', 'Plan']]
    .filter(([k]) => d[k]).map(([k, name]) => `${name}: ${JSON.stringify(d[k])}`)
  return [status(map, file), ...(d.problem ? ['Problem: ' + d.problem] : []), ...extra, '---', ...order(map.nodes).map(n => describe(map, n))].join('\n\n')
}
