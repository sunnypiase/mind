import { mkdtempSync, readFileSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

process.env.MIND_JOURNAL = mkdtempSync(join(tmpdir(), 'mind-journal-'))
const { heard } = await import('../plugin/lib/journal.mjs')
const engine = await import('../plugin/lib/engine.mjs')

// A discussion in a temporary project. say() is the human, do() is the agent.
export function discussion(request = 'aga aga, I want the team to have reports') {
  const project = realpathSync(mkdtempSync(join(tmpdir(), 'mind-project-')))
  const say = text => heard(project, 'session', text)
  say('/mind:start ' + request)
  const file = engine.create(project, 'reports', request)
  let seen, parsed
  const t = {
    project, file, say,
    do: (...ops) => engine.edit(project, file, ops),
    ask: (target, extra) => engine.ask(project, file, { target, why: 'Checking', ...extra }),
    get map() {
      const raw = readFileSync(file, 'utf8')
      if (raw !== seen) [seen, parsed] = [raw, engine.read(file)]
      return parsed
    },
    node: id => t.map.byId.get(id),
    question: (from, stage, text = 'What?', extra) => {
      const ids = new Set(t.map.nodes.map(n => n.id))
      t.do({ op: 'add_question', from: [from].flat(), stage, basis: 'There is a basis.', text, ...extra })
      return t.map.nodes.find(n => !ids.has(n.id)).id
    },
    accept: (question, text = 'Answer to ' + question) => {
      const said = `for ${question} I accept this answer: ${text}`
      say(said)
      t.do({ op: 'answer', question, text, reason: 'The person decided so', said })
      return t.node(question).answer.id
    },
    agree: (what, op) => { t.reviewed(); t.ask(what); say('yes'); t.do({ said: 'yes', ...op }) },
    // Mark cards as read by the independent reader without starting one.
    reviewed: () => { const m = t.map; for (const n of m.nodes) engine.recordReview(project, file, n.id, engine.hashOf(m, n), { by: 'claude', verdict: 'ok' }) },
    intent: () => {
      t.accept(t.question('intent', 1, 'How did the task arise?'))
      t.agree('intent', { op: 'intent', text: 'The team sees the reports', reason: 'Drawn from the research', problem: 'Only one person sees the reports' })
    },
    solution: () => {
      t.intent()
      const c = t.question('intent', 2, 'How will we accept the result?'); t.accept(c)
      const q = t.question('intent', 3, 'Who sees the reports?'); const a = t.accept(q)
      t.do({ op: 'requirements', items: [{ text: 'Access to the reports', kind: 'change', questions: [q] }] })
      t.agree('requirements', { op: 'confirm', what: 'requirements' })
      t.do({ op: 'criteria', example: 'Anna opens a report', items: ['problem', 'visible', 'failure', 'mustNot'].map(side => ({ text: 'Condition ' + side, side, question: c })) })
      t.agree('criteria', { op: 'confirm', what: 'criteria' })
      t.do({ op: 'solution', text: 'The team reads shared reports', covers: Object.fromEntries(['r1', 'c1', 'c2', 'c3', 'c4'].map(k => [k, [a]])) })
      t.agree('solution', { op: 'confirm', what: 'solution' })
      return { c, q, a }
    },
    plan: () => {
      const s = t.solution()
      const p = t.question(s.a, 4, 'In what order do we build it?'); t.accept(p)
      t.do({ op: 'plan', question: p, risks: ['Access is set up wrong'], parts: [{ what: 'Access', gives: ['r1', 'c1', 'c2'], check: 'Anna can see it' }, { what: 'Page', gives: ['c3', 'c4'], after: ['p1'], check: 'A stranger cannot see it' }] })
      t.agree('plan', { op: 'confirm', what: 'plan' })
      return { ...s, p }
    },
    summarize: id => {
      t.reviewed()
      const covers = Object.fromEntries([id, ...[...t.descendants(id)]].filter(x => x[0] === 'q').map(x => [x, `part ${x}`]))
      t.do({ op: 'summary', id, text: Object.values(covers).join(', ') + '.', covers })
      t.agree('summary:' + id, { op: 'confirm', what: 'summary:' + id })
    },
    descendants: id => { const out = new Set(), go = n => n.children.forEach(c => { if (!out.has(c.id)) { out.add(c.id); go(c) } }); go(t.node(id)); return out },
  }
  return t
}
