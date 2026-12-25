// One test per decision on the Mind map. The number in a title is the question on
// mind/mind.mind.json. docs/decisions.md lists where the rest is checked.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { discussion } from './helpers.mjs'
import { ancestors, contextText, packet, parseMap, phase, queue, waits, LINKS } from '../plugin/public/model.mjs'
import { create, hashOf, impact, locate, read, recordReview, reviewState, unfinished } from '../plugin/lib/engine.mjs'
import { status } from '../plugin/lib/state.mjs'
import { brief } from '../plugin/lib/brief.mjs'
import { heard } from '../plugin/lib/journal.mjs'

const throws = (fn, re) => assert.throws(fn, e => re.test(e.message) || assert.fail(e.message))

test('q4 q5 q45: a stage waits for the agreement before it', () => {
  const t = discussion()
  const s = t.question('intent', 3), r = t.question('intent', 4), first = t.question('intent', 1)
  assert.equal(queue(t.map)[0].id, first)
  throws(() => t.ask(s), /waits for an agreed intent/)
  throws(() => t.accept(s), /waits for an agreed intent/)
  t.accept(first)
  t.agree('intent', { op: 'intent', text: 'Goal', reason: 'Understood', problem: 'Problem' })
  assert.equal(phase(t.map), 1)
  throws(() => t.accept(r), /waits for an agreed solution/)
  t.accept(s)
})

test('q6: a solution answers for every requirement and criterion and can be reopened', () => {
  const t = discussion(), { c, q, a } = t.solution()
  assert.equal(phase(t.map), 3)
  t.do({ op: 'reopen_solution', why: 'Cannot be provided' })
  assert.equal(phase(t.map), 2)
  throws(() => t.do({ op: 'solution', text: 'R', covers: { r1: [a] } }), /unclear what in the solution covers: c1/)
  const extra = t.question(a, 3)
  throws(() => t.do({ op: 'solution', text: 'R', covers: {} }), new RegExp('open questions: ' + extra))
  assert.ok(c && q)
})

test('q7: a plan is ordered, checkable, names risks and covers the whole solution', () => {
  const t = discussion(), { a } = t.solution()
  const p = t.question(a, 4); t.accept(p)
  const part = { what: 'Part', gives: ['r1', 'c1', 'c2', 'c3', 'c4'], check: 'It is visible' }
  const plan = (parts, risks = ['Risk']) => () => t.do({ op: 'plan', question: p, parts, risks })
  throws(plan([{ ...part, gives: ['r1'] }]), /does not provide: c1, c2, c3, c4/)
  throws(plan([{ ...part, after: ['p2'] }, part]), /must come earlier/)
  throws(plan([{ ...part, check: '' }]), /check/)
  throws(plan([part], []), /risks/)
  plan([part])()
})

test('q8 q57: research ends in one intention, both wordings stay visible', () => {
  const t = discussion('aga aga, uhm bubub')
  const op = { op: 'intent', text: 'A clear goal', reason: 'Understood', problem: 'Problem', said: 'yes, that is my whole idea' }
  t.say(op.said)
  throws(() => t.do(op), /First research/)
  throws(() => t.ask('intent'), /research is not finished/)
  const q = t.question('intent', 1)
  t.say(op.said)
  throws(() => t.do(op), /research is not finished/)
  t.accept(q)
  t.say(op.said)
  throws(() => t.do(op), /call ask with target "intent"/)
  t.ask('intent'); t.say(op.said)
  t.do(op)
  assert.equal(t.map.data.request, 'aga aga, uhm bubub')
  assert.equal(t.map.root.text, 'A clear goal')
  assert.equal(t.map.nodes.filter(n => n.type === 'intent').length, 1)
})

test('q13 q14 q23 q24: four kinds of nodes and exactly nine links', () => {
  assert.equal(Object.values(LINKS).flat().length, 9)
  const base = { format: 'mind/1', request: 'G', history: [{ text: 'G', reason: 'r', date: 'd' }] }
  const q = (id, from, x) => ({ id, type: 'question', stage: 1, from, basis: 'b', text: 't', ...x })
  const a = (id, from) => ({ id, type: 'answer', from, text: 't', reason: 'r' })
  const f = (id, from) => ({ id, type: 'fact', from, text: 't', source: 's' })
  const load = (...nodes) => () => parseMap({ ...base, nodes })
  load(q('q1', ['intent']), a('a1', ['q1']), f('f1', ['a1']), f('f2', ['f1']), q('q2', ['f2', 'a1']), f('f3', ['intent']), q('q3', ['q1']), f('f4', ['q3']))()
  for (const [bad, re] of [
    [[a('a1', ['intent'])], /Intent → Answer/],
    [[q('q1', ['intent']), a('a1', ['q1']), a('a2', ['a1'])], /Answer → Answer/],
    [[f('f1', ['intent']), a('a1', ['f1'])], /Fact → Answer/],
    [[q('q1', ['intent']), a('a1', ['q1']), a('a2', ['q1'])], /only one accepted answer/],
    [[q('q1', ['intent']), q('q2', ['q1', 'q3']), q('q3', ['q2'])], /cycle/],
    [[q('q1', ['q2']), q('q2', ['q1'])], /cycle/],
    [[q('q1', [])], /at least one node/],
    [[q('q1', ['a9'])], /does not exist/],
    [[{ id: 'i2', type: 'intent' }], /only one intent/],
  ]) throws(load(...bad), re)
})

test('q15 q20 q25: basis, rationale and a source that opens are required', () => {
  const t = discussion()
  throws(() => t.do({ op: 'add_question', from: ['intent'], stage: 1, text: 'What?' }), /basis/)
  const q = t.question('intent', 1)
  t.say('let it be exactly so')
  throws(() => t.do({ op: 'answer', question: q, text: 'So', said: 'let it be exactly so' }), /reason/)
  const fact = source => () => t.do({ op: 'add_fact', from: [q], text: 'F', source })
  for (const bad of [undefined, 'saw it somewhere', '../secret.txt', '/etc/passwd', 'missing.md']) throws(fact(bad), /source/)
  writeFileSync(join(t.project, 'rôles.ts'), 'x')
  fact('rôles.ts#L1')()
  fact('https://example.com/doc')()
})

test('q17 q18: a reader gets all predecessors on all paths and nothing else', () => {
  const t = discussion()
  const q1 = t.question('intent', 1, 'First?'), a1 = t.accept(q1)
  const q2 = t.question('intent', 1, 'Second?'), a2 = t.accept(q2)
  const side = t.question('intent', 1, 'Neighbour?')
  const q3 = t.question([a1, a2], 1, 'Shared?'); t.accept(q3)
  const { ancestors: known, target } = packet(t.map, t.node(q3))
  assert.deepEqual(known.map(n => n.id || n.type), ['intent', q1, a1, q2, a2])
  assert.deepEqual(target.from, [a1, a2])
  assert.ok(!JSON.stringify({ known, target }).includes('Neighbour'))
  assert.ok(!JSON.stringify({ known, target }).includes(t.node(q3).answer.text))
  assert.ok(side)
})

test('q19: a fixed card and everything below it is read again, a wrong remark is dismissed', () => {
  const t = discussion()
  const q1 = t.question('intent', 1), a1 = t.accept(q1), q2 = t.question(a1, 1), other = t.question('intent', 1)
  t.reviewed()
  t.do({ op: 'revise', id: q1, basis: 'A refined basis.' })
  assert.deepEqual([q1, a1, q2, other].map(id => reviewState(t.map, t.node(id))), ['none', 'none', 'none', 'ok'])
  recordReview(t.project, t.file, other, hashOf(t.map, t.node(other)), { by: 'codex', verdict: 'review', quote: 'What', issue: 'Unclear' })
  assert.equal(reviewState(t.map, t.node(other)), 'remark')
  t.do({ op: 'dismiss_review', id: other, why: 'Clear from the intent' })
  assert.equal(reviewState(t.map, t.node(other)), 'dismissed')
})

test('q21 q22: a shared question keeps all parents, a copy has every path and no repeats', () => {
  const t = discussion()
  const q1 = t.question('intent', 1), a1 = t.accept(q1)
  const l = t.accept(t.question(a1, 1, 'Left?')), r = t.accept(t.question(a1, 1, 'Right?'))
  const shared = t.question([l, r], 1, 'Shared?')
  const text = contextText(t.map, t.node(shared))
  for (const id of ['q1', 'a1', l, r, shared]) assert.equal(text.split(`[${id}]`).length, 2, id)
  assert.match(text, new RegExp(`\\[${shared}\\] Question · follows from ${l} and ${r}`))
})

test('q26 q27 q49: after a correction everything below on the full depth is rechecked, the rest is untouched', () => {
  const t = discussion()
  const a1 = t.accept(t.question('intent', 1)), a2 = t.accept(t.question('intent', 1))
  const q3 = t.question([a1, a2], 1), a3 = t.accept(q3), q4 = t.question(a3, 1), a4 = t.accept(q4)
  const free = t.question(a2, 1)
  t.accept('q1', 'Another answer')
  assert.deepEqual(t.map.issues.map(n => n.id).sort(), [a3, a4, q3, q4].sort())
  assert.ok(!t.node(free).item.issue)
  t.do({ op: 'keep', ids: [q3, a3, q4, a4], why: 'Does not depend on the change' })
  assert.equal(t.map.issues.length, 0)
  assert.equal(t.node(q4).answer.text, 'Answer to ' + q4)
})

test('q49: a synthesis is rechecked when one of its parts changes', () => {
  const t = discussion()
  const q = t.question('intent', 1), part = t.question(q, 1)
  t.accept(part); const whole = t.accept(q)
  t.accept(part, 'Differently')
  assert.deepEqual(t.map.issues.map(n => n.id), [whole])
})

test('q28 q37: deletion names the consequences and needs the human', () => {
  const t = discussion()
  const q1 = t.question('intent', 1), a1 = t.accept(q1), a2 = t.accept(t.question('intent', 1))
  const own = t.question(a1, 1), shared = t.question([a1, a2], 1), below = t.accept(shared)
  const { lost, shared: also, below: deep } = impact(t.map, [t.node(q1)])
  assert.deepEqual(lost.map(n => n.id), [q1, a1, own])
  assert.deepEqual(also.map(n => n.id), [shared])
  assert.deepEqual(deep.map(n => n.id), [below])
  throws(() => t.do({ op: 'delete', ids: [q1], said: 'made up by the agent' }), /not in the person's last message/)
  t.say('delete the first branch completely')
  const said = 'delete the first branch completely'
  throws(() => t.do({ op: 'delete', ids: [q1], said }), /Other nodes will disappear/)
  throws(() => t.do({ op: 'delete', ids: [q1, a1, own], said }), /Other branches need these/)
  t.do({ op: 'delete', ids: [q1, a1, own], keep: [shared], said })
  assert.deepEqual(t.node(shared).item.from, [a2])
  assert.deepEqual(t.map.issues.map(n => n.id), [shared, below])
})

test('q29 q50 q52 q53: a summary needs a closed, reviewed branch and covers every question', () => {
  const t = discussion()
  const top1 = t.question('intent', 1), a1 = t.accept(top1), top2 = t.question('intent', 1), a2 = t.accept(top2)
  const top3 = t.question('intent', 1); t.accept(top3)
  const shared = t.question([a1, a2], 1)
  const op = { op: 'summary', id: top1, text: 'First outcome. Shared outcome.', covers: { [top1]: 'First outcome' } }
  throws(() => t.do(op), /has open questions/)
  throws(() => t.do({ ...op, id: top2 }), /has open questions/)
  t.accept(shared)
  throws(() => t.do(op), /review has not read yet/)
  t.reviewed()
  throws(() => t.do(op), new RegExp('misses these questions: ' + shared))
  throws(() => t.do({ ...op, covers: { ...op.covers, [shared]: 'Something absent' } }), /not in the summary text/)
  for (const q of [top1, top2, top3]) t.summarize(q)
  // q48 q53: a change removes the summaries above it and their confirmation only.
  t.question(t.node(shared).answer.id, 1)
  assert.deepEqual([top1, top2, top3].map(q => !!t.node(q).item.summary), [false, false, true])
  assert.deepEqual([top1, top2, top3].map(q => !!t.node(q).item.confirmed), [false, false, true])
})

test('q53: summaries are rebuilt from the bottom up', () => {
  const t = discussion()
  const top = t.question('intent', 1), low = t.question(t.accept(top), 1)
  t.accept(low); t.summarize(low); t.summarize(top)
  t.accept(low, 'Differently')
  t.reviewed()
  throws(() => t.do({ op: 'summary', id: top, text: 'x', covers: {} }), new RegExp('Update first: ' + low))
})

test('q31 q32: only words of the human close a question', () => {
  const t = discussion()
  const q = t.question('intent', 1), next = t.question('intent', 1)
  const op = { op: 'answer', question: q, text: 'Yes', reason: 'R' }
  throws(() => t.do(op), /said/)
  throws(() => t.do({ ...op, said: 'the person agreed' }), /not in the person's last message/)
  assert.equal(t.map.open.length, 2)
  t.ask(q)
  throws(() => t.do({ ...op, said: 'aga' }), /short consent/)
  t.say('Yes!')
  t.do({ ...op, said: 'yes' })
  // The same "yes" cannot close another question, even if it is asked right away.
  throws(() => t.do({ ...op, question: next, said: 'yes' }), /short consent/)
  t.ask(next)
  throws(() => t.do({ ...op, question: next, said: 'yes' }), /short consent/)
  t.say('why do you ask?')
  throws(() => t.do({ ...op, question: next, said: 'yes' }), /not in the person's last message/)
})

test('q33 q34 q35 q42 q43: a new intention needs consent, rechecks the whole map and keeps history', () => {
  const t = discussion(); t.intent()
  const q = t.question('intent', 3), a = t.accept(q)
  const op = { op: 'intent', text: 'Clients see the reports too', reason: 'Remembered the clients', said: 'clients need the reports too' }
  throws(() => t.do(op), /not in the person's last message/)
  t.say('listen, clients need the reports too')
  t.do(op)
  assert.deepEqual(t.map.issues.map(n => n.id), ['q1', 'a1', q, a])
  const h = t.map.data.history
  assert.deepEqual(h.map(x => x.reason), ['Original request', 'Drawn from the research', 'Remembered the clients'])
  assert.ok(h.every(x => x.text && /^\d{4}-\d\d-\d\d$/.test(x.date)))
  assert.ok(t.node(q).parents.includes(t.map.root))
})

test('q36 q38 q39 q40: a contradiction stops everything until open questions replace the branch', () => {
  const t = discussion()
  const q1 = t.question('intent', 1), a1 = t.accept(q1), q2 = t.question('intent', 1), a2 = t.accept(q2), open = t.question('intent', 1)
  t.do({ op: 'flag', kind: 'conflict', ids: [a1, a2], why: 'Incompatible' })
  for (const fn of [() => t.question('intent', 1), () => t.accept(open), () => t.ask(open)]) throws(fn, /is paused/)
  throws(() => t.do({ op: 'keep', ids: [a1, a2], why: 'It only seemed so' }), /said/)
  assert.deepEqual(queue(t.map).map(n => n.id), [a1, a2])
  t.ask(a2); t.say('replace it')
  const fresh = { from: ['intent'], stage: 1, basis: 'The earlier answers contradicted each other.', text: 'What is right?' }
  throws(() => t.do({ op: 'replace', ids: [q2, a2], said: 'replace it', questions: [{ ...fresh, answer: 'x' }] }), /without ready answers/)
  t.do({ op: 'replace', ids: [q2, a2], said: 'replace it', questions: [fresh] })
  // The conflict is over as soon as the branch is replaced, the new question stays open.
  assert.equal(t.map.issues.length, 0)
  assert.equal(t.map.open.length, 2)
  assert.ok(!readFileSync(t.file, 'utf8').includes('Answer to ' + q2))
  t.accept(open)
})

test('q41: requirements come from the intention, each has a question, the human is asked what is missing', () => {
  const t = discussion(); t.intent()
  throws(() => t.do({ op: 'requirements', items: [{ text: 'Access', kind: 'change', questions: [] }] }), /questions that work out/)
  const q = t.question('intent', 3)
  assert.match(t.do({ op: 'requirements', items: [{ text: 'Access', kind: 'change', questions: [q] }] }).notes[0], /what is missing.*for whom/)
  t.accept(q)
  throws(() => t.do({ op: 'solution', text: 'R', covers: {} }), /has not confirmed the list of requirements/)
})

test('q44 q45: contradictions, stage, blockers, cost, then the current branch', () => {
  const t = discussion()
  const plain = t.question('intent', 1), later = t.question('intent', 2)
  const costly = t.question('intent', 1, 'Costly?', { priority: 'costly' }), blocker = t.question('intent', 1, 'Blocking?', { priority: 'blocker' })
  assert.deepEqual(queue(t.map).map(q => q.id), [blocker, costly, plain, later])
  const near = t.question(t.accept(blocker), 1); t.accept(costly)
  t.do({ op: 'revise', id: near, basis: 'More precise.' })
  assert.deepEqual(queue(t.map).map(q => q.id), [near, plain, later])
  t.say('let us rather discuss this direction')
  t.ask(plain, { said: 'let us rather discuss this' })
  assert.equal(t.map.data.current.target, plain)
  throws(() => t.ask(plain, { why: '' }), /why/)
})

test('q46 q47: the highlight holds all changes since the last decision and the very last one', () => {
  const t = discussion()
  const q = t.question('intent', 1), a = t.accept(q), n1 = t.question(a, 1), n2 = t.question(a, 1)
  assert.deepEqual(t.map.data.step.changed, [a, n1, n2])
  assert.equal(t.map.data.step.last, n2)
  t.say('what does that mean?')
  const n3 = t.question(a, 1)
  assert.deepEqual(t.map.data.step.changed, [a, n1, n2, n3])
  const b = t.accept(n1)
  assert.deepEqual(t.map.data.step.changed, [b])
})

test('q48: a part is confirmed only by a direct answer about it', () => {
  const t = discussion()
  const q = t.question('intent', 1); t.accept(q); t.reviewed()
  t.do({ op: 'summary', id: q, text: 'Branch outcome.', covers: { [q]: 'Branch outcome' } })
  const op = { op: 'confirm', what: 'summary:' + q, said: 'yes' }
  t.say('yes')
  throws(() => t.do(op), /call ask with target/)
  t.say('I would rather have a blue button here')
  throws(() => t.do({ ...op, said: 'I would rather have a blue button here' }), /call ask with target/)
  t.ask('summary:' + q); t.say('yes')
  t.do(op)
  assert.ok(t.node(q).item.confirmed)
  t.question(t.node(q).answer.id, 1)
  assert.ok(!t.node(q).item.confirmed)
})

test('q48 q50: a closed branch is summed up before the discussion moves on', () => {
  const t = discussion(), next = () => /Next: .*/.exec(status(t.map, t.file))?.[0]
  const q = t.question('intent', 1); t.question('intent', 1)
  assert.equal(next(), undefined)
  t.accept(q)
  assert.match(next(), new RegExp(`branch of ${q} is closed.*record its summary`))
  t.summarize(q)
  assert.equal(next(), undefined)
})

test('q48 q53: a better explanation or a fact keeps what was confirmed, a new meaning does not', () => {
  const t = discussion(), { q, a } = t.plan()
  t.summarize(q)
  t.do({ op: 'revise', id: q, basis: 'Explained better.' }, { op: 'revise', id: a, reason: 'More precisely' },
    { op: 'add_fact', from: [a], text: 'F', source: 'https://example.com' })
  const d = t.map.data
  assert.ok([d.criteria, d.solution, d.plan].every(x => x.confirmed) && t.node(q).item.confirmed)
  assert.equal(t.map.issues.length, 0)
  // The card is read again before the next part is confirmed, not after.
  throws(() => t.ask('plan'), /independent review/)
  t.ask('plan', { without_review: 'The reader is not installed' })
  t.accept(q, 'Differently')
  assert.ok(!t.map.data.solution.confirmed && !t.map.data.plan.confirmed && !t.node(q).item.confirmed)
})

test('q48: summaries shown together are confirmed by one yes', () => {
  const t = discussion(), all = [1, 2, 3].map(() => { const q = t.question('intent', 1); t.accept(q); return q })
  t.reviewed()
  const [x, y, z] = all.map(q => 'summary:' + q), sum = q => t.do({ op: 'summary', id: q, text: 'Outcome', covers: { [q]: 'Outcome' } })
  sum(all[0])
  throws(() => t.ask(x, { also: [y] }), /has no summary yet/)
  sum(all[1]); sum(all[2])
  throws(() => t.ask(x, { also: ['plan'] }), /Only summaries/)
  t.ask(x, { also: [y] }); t.say('yes')
  const confirm = what => ({ op: 'confirm', what, said: 'yes' })
  throws(() => t.do(confirm(z)), /call ask with target/)
  t.do(confirm(y)); t.do(confirm(x))
  assert.ok(!t.map.data.current)
})

test('q48: a better link keeps what was confirmed', () => {
  const t = discussion(), { q, a, c } = t.plan()
  t.do({ op: 'revise', id: q, from: ['intent', t.node(c).answer.id] })
  assert.ok(['criteria', 'solution', 'plan'].every(k => t.map.data[k].confirmed) && !t.map.issues.length && a)
})

test('q54: the brief gives a shared reason once', () => {
  const t = discussion(), a = t.accept(t.question('intent', 1)), b = t.accept(t.question('intent', 1)), shared = t.accept(t.question([a, b], 1))
  t.say('it saves us a whole day'); t.do({ op: 'answer', question: 'q3', text: 'Shared', reason: 'It saves a day', said: 'it saves us a whole day' })
  const text = brief(t.map, 'reports')
  assert.equal(text.split('It saves a day').length, 2)
  assert.match(text, new RegExp(`Explained above: \\[${shared}\\]`))
})

test('q28: a deleted id is never given to another card', () => {
  const t = discussion(), q = t.question('intent', 1)
  t.say('delete this question for good'); t.do({ op: 'delete', ids: [q], said: 'delete this question for good' })
  assert.notEqual(t.question('intent', 1), q)
})

test('q48: a yes does not confirm what was changed after the question', () => {
  const t = discussion(), { q, a } = t.solution()
  t.do({ op: 'reopen_solution', why: 'One more look' })
  t.reviewed(); t.ask('solution'); t.say('yes, but clients see them too')
  const said = 'yes, but clients see them too'
  t.do({ op: 'answer', question: q, text: 'The team and the clients', reason: 'Clients too', said })
  throws(() => t.do({ op: 'confirm', what: 'solution', said }), /call ask with target/)
  throws(() => t.ask('plan'), /record plan/)
  assert.ok(a)
})

test('q9 q60: criteria need a new confirmation when their answer changes at any stage', () => {
  const t = discussion(); t.intent()
  const c = t.question('intent', 3); t.accept(c)
  const q = t.question('intent', 3)
  t.do({ op: 'requirements', items: [{ text: 'Access', kind: 'change', questions: [q] }] })
  t.agree('requirements', { op: 'confirm', what: 'requirements' })
  t.do({ op: 'criteria', example: 'E', items: ['problem', 'visible', 'failure', 'mustNot'].map(side => ({ text: 'C', side, question: c })) })
  t.agree('criteria', { op: 'confirm', what: 'criteria' })
  t.accept(c, 'Differently')
  assert.ok(!t.map.data.criteria.confirmed)
  // q41: a requirement that lost its last question is not confirmed any more.
  t.say('delete this question for good'); t.do({ op: 'delete', ids: [q], said: 'delete this question for good' })
  assert.ok(!t.map.data.requirements.confirmed)
  t.reviewed(); t.ask('requirements'); t.say('yes')
  throws(() => t.do({ op: 'confirm', what: 'requirements', said: 'yes' }), /No question works out r1/)
})

test('q5 q6: an answer from another stage cannot make up the solution, the error says how to move it', () => {
  const t = discussion(), { c } = t.solution()
  throws(() => t.do({ op: 'solution', text: 'S', covers: Object.fromEntries(['r1', 'c1', 'c2', 'c3', 'c4'].map(k => [k, [t.node(c).answer.id]])) }), /stage: 3/)
})

test('an unknown field or operation is rejected together with the right usage', () => {
  const t = discussion()
  throws(() => t.do({ op: 'revise', node: 'q1', text: 'x' }), /Unknown field: node.*Usage: revise \{id/)
  throws(() => t.do({ op: 'link' }), /Unknown operation. Available: add_question/)
  assert.equal(t.node(t.question('root', 1)).item.from[0], 'intent')
})

test('q51: the first answer and the summary are kept separately', () => {
  const t = discussion()
  const q = t.question('intent', 1), a = t.accept(q); t.summarize(q)
  assert.equal(t.node(a).text, 'Answer to ' + q)
  assert.equal(t.node(q).item.summary.text, `part ${q}.`)
})

test('q9 q54 q63: the brief is complete, linked and confirmed as a whole', () => {
  const t = discussion(); t.plan()
  assert.match(unfinished(t.map).join(), /no confirmed summary/)
  throws(() => t.ask('brief'), /is not complete/)
  for (const q of t.map.questions.filter(q => q.item.from[0] === 'intent')) t.summarize(q.id)
  assert.deepEqual(unfinished(t.map), [])
  const text = brief(t.map, 'reports')
  for (const part of ['## Problem', '## Intent', '## Acceptance criteria', '## Solution', '## Implementation plan', 'Risks:', 'Why:']) assert.ok(text.includes(part), part)
  const items = text.split('\n').filter(l => /^(- \*\*[rc]|\d+\. |###)/.test(l))
  assert.ok(items.length >= 10 && items.every(l => /\.map\.html#(q\d+|a\d+)\)/.test(l)), items.join('\n'))
  t.agree('brief', { op: 'confirm', what: 'brief' })
  t.question('a1', 1)
  assert.ok(!t.map.data.brief)
})

test('q54 q63: stopping early names every open question with its risk', () => {
  const t = discussion(); t.intent()
  const q = t.question('intent', 3, 'Who sees it?'); const done = t.accept(t.question('intent', 3, 'What do they see?'))
  t.ask('stop'); t.say('enough')
  throws(() => t.do({ op: 'stop', said: 'enough', risks: {} }), /Name the risk/)
  t.do({ op: 'stop', said: 'enough', risks: { [q]: 'They will see too much' } })
  const text = brief(t.map, 'reports')
  assert.match(text, /Who sees it\? Risk: They will see too much/)
  assert.ok(text.includes(t.node(done).text) && text.includes('stopped the discussion'))
})

test('q58 q59: one JSON file per task, existing work is never replaced, a bad batch changes nothing', () => {
  const t = discussion()
  assert.ok(t.file.endsWith(join('mind', 'reports.mind.json')))
  heard(t.project, 's', 'a new idea')
  throws(() => create(t.project, 'reports', 'a new idea'), /already exists/)
  create(t.project, 'second', 'a new idea')
  assert.ok(locate(t.project).endsWith('second.mind.json'))
  throws(() => create(t.project, 'another', 'retold by the agent'), /in the person's words/)
  const before = readFileSync(t.file, 'utf8')
  throws(() => t.do({ op: 'add_question', from: ['intent'], stage: 1, basis: 'b', text: 't' }, { op: 'add_question', from: ['q99'], stage: 1, basis: 'b', text: 't' }), /Operation 2.*was not changed/)
  assert.equal(readFileSync(t.file, 'utf8'), before)
})

test('q10 q12: one batch adds several questions, an answered question may have open ones below', () => {
  const t = discussion()
  t.do({ op: 'add_question', ref: 'x', from: ['intent'], stage: 1, basis: 'b', text: 'One?' }, { op: 'add_question', from: ['x'], stage: 1, basis: 'b', text: 'Two?' })
  assert.deepEqual(t.node('q2').item.from, ['q1'])
  t.accept('q1')
  assert.deepEqual(t.map.open.map(q => q.id), ['q2'])
})

test('q60: criteria are checked from four sides and on an example', () => {
  const t = discussion(); t.intent()
  const c = t.question('intent', 2)
  const items = ['problem', 'visible', 'failure', 'mustNot'].map(side => ({ text: 'C', side, question: c }))
  throws(() => t.do({ op: 'criteria', items: items.slice(0, 2), example: 'E' }), /failing cases; what the result must not do/)
  throws(() => t.do({ op: 'criteria', items }), /example/)
  t.do({ op: 'criteria', items, example: 'E' })
  // One ordinary "yes" accepts the criteria and the answer they are recorded in.
  t.reviewed(); t.ask('criteria'); t.say('yes')
  const op = { op: 'confirm', what: 'criteria', said: 'yes' }, other = t.map.byId.get('q1').id
  throws(() => t.do(op), /no accepted answer/)
  throws(() => t.do({ ...op, answers: [{ question: other, text: 'x', reason: 'y' }] }), /does not hold this part/)
  t.do({ ...op, answers: [{ question: c, text: 'All four conditions', reason: 'They cover every side' }] })
  assert.ok(t.map.data.criteria.confirmed && t.node(c).answer.item.said === 'yes')
})

test('q36: new words that contradict an accepted answer stop the discussion', () => {
  const t = discussion(), q = t.question('intent', 1), a = t.accept(q), open = t.question('intent', 1)
  throws(() => t.do({ op: 'flag', kind: 'conflict', ids: [a], why: 'W' }), /new words/)
  t.say('no, everyone sees the reports')
  throws(() => t.do({ op: 'flag', kind: 'conflict', ids: [a], why: 'W', said: 'nobody sees them' }), /not in the person's last message/)
  t.do({ op: 'flag', kind: 'conflict', ids: [a], why: 'W', said: 'everyone sees the reports' })
  throws(() => t.accept(open), /is paused/)
  t.accept(q, 'Everyone sees them')
  assert.equal(t.map.issues.length, 0)
})

test('the Mind map itself loads, every decision is there', () => {
  const map = read(new URL('../mind/mind.mind.json', import.meta.url))
  assert.equal(map.questions.length, 63)
  assert.equal(map.open.length, 0)
  assert.deepEqual([0, 1, 2, 3].map(s => map.questions.filter(q => q.stage === s).length), [4, 5, 48, 6])
  for (const n of map.nodes) if (n !== map.root) assert.ok(ancestors(map, n).includes(map.root), n.id)
  assert.ok(waits)
})
