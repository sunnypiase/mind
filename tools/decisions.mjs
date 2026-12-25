// Rebuild docs/decisions.md. It fails when a decision on the map has no entry.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { read } from '../plugin/lib/engine.mjs'
const E = 'Engine', H = 'Hook', P = 'Page', R = 'Agent rules', V = 'Reader review'
const how = {
  1: [R, 'The plugin starts a discussion from a raw request, and a hook prevents a silent move to project files'],
  2: [R + ', ' + P, 'The agent retells its understanding, the map holds the whole task'],
  3: [R + ', ' + H, 'Implementation starts after the brief is confirmed, earlier it needs the consent of the person'],
  4: [E, 'Questions of a stage cannot be discussed until the previous stage is agreed'],
  5: [E + ', ' + R, 'Implementation questions wait for an agreed solution. The agent draws the boundary by the test from the map'],
  6: [E, 'A solution is accepted only if every requirement and criterion names the answer that covers it. The solution can be reopened'],
  7: [E, 'A plan without checks, order or risks, or one that misses a part of the solution, is rejected'],
  8: [E + ', ' + R, 'The intent cannot be agreed while the research is open or without the words of the person'],
  9: [E, 'A solution cannot be agreed without confirmed acceptance criteria'],
  10: [R + ', ' + E, 'The agent asks one question and stops, a step marks one subject of discussion'],
  11: [P, 'A live map that begins with the intent'],
  12: [E + ', ' + P, 'A branch counts as open while any question below is open'],
  13: [E, 'Four types of nodes, a contradiction and a summary are properties that cannot have links'],
  14: [E + ', ' + R, 'A question cannot be added without a link to the map'],
  15: [E + ', ' + P, 'A basis is required and shown above the question. The reader checks whether it is clear'],
  16: [R + ', ' + V, 'First the need, then the method. The independent reader looks for decisions taken too early'],
  17: [E + ', ' + V, 'A tool gives the local context of a card, the reader sees nothing else'],
  18: [V, 'A separate Claude or Codex process for every card, with the same data'],
  19: [E + ', ' + R, 'A changed card and all cards below count as unread again. A remark can be dismissed with a reason'],
  20: [E, 'An answer without a reason is rejected'],
  21: [E + ', ' + P, 'A question can have several parents, the second link is dashed'],
  22: [P, 'All paths are highlighted, a copy contains each node once'],
  23: [E, 'Nine allowed links, no cycles, one answer per question'],
  24: [E, 'Links answer → fact and fact → fact'],
  25: [E + ', ' + P, 'A source is required and must open: https or a project file'],
  26: [E, 'All bases are needed together. Losing one requires a recheck'],
  27: [E, 'A recheck is marked automatically to the full depth'],
  28: [E, 'A deletion is rejected until all disappearing and shared nodes are named'],
  29: [E, 'No parent branch can get a summary'],
  30: [R, 'Questions to oneself are not put on the map, the result is recorded as a fact'],
  31: [E + ', ' + H, 'An exact quote is needed from the last message of the person, which a hook recorded'],
  32: [E + ', ' + R, 'There is no place to record an unaccepted option: an answer without the words of the person is rejected'],
  33: [E, 'Top-level questions are linked directly to the intent, which can change'],
  34: [E, 'A new wording takes effect only with the words of the person'],
  35: [E, 'After the intent changes, the whole map waits for a recheck'],
  36: [E, 'New questions and answers outside the problem are rejected until it is resolved'],
  37: [E + ', ' + R, 'A branch can be deleted without a replacement, but with consent and with the consequences worked out'],
  38: [E, 'A disputed branch is replaced with open questions in one operation'],
  39: [E, 'Earlier versions of branches are not kept'],
  40: [E, 'A contradiction is removed as soon as the branch is replaced, the new question stays open'],
  41: [E, 'Every requirement is linked to a question, the person confirms the list'],
  42: [E + ', ' + P, 'The history of the intent is kept and shown'],
  43: [E, 'The wording, the reason and the date are required'],
  44: [E + ', ' + R, 'The engine offers a queue, the person can choose something else'],
  45: [E, 'Order of the queue: contradictions, stage, blockers, costly ones, the current branch. A reason for the choice is required'],
  46: [P, 'Three different highlights: the current question, the changes of the step, the last change'],
  47: [E + ', ' + H, 'A step starts with a decision of the person. A hook does not let it end without a question'],
  48: [E, 'Confirmation only by a direct answer to the question about it. A change removes the mark'],
  49: [E + ', ' + R, 'The engine finds everything dependent, the agent says what stays valid and what to review'],
  50: [E + ', ' + R, 'A summary comes after the branch is closed and reviewed. The agent looks for gaps in the context of the whole map'],
  51: [E + ', ' + P, 'The summary is stored apart from the answer and stays visible on a collapsed branch'],
  52: [E, 'Every question of the branch needs an exact fragment of the summary'],
  53: [E, 'Outdated summaries are deleted up all branches and rebuilt from the bottom up'],
  54: [E + ', ' + P, 'One brief with links to the map, with a variant for an early stop'],
  55: [E, 'The parts were built and checked in this order'],
  56: [P, 'Four zones, with the links between them kept'],
  57: [E + ', ' + P, 'The original request word for word in the first zone, the agreed intent in the second'],
  58: [P + ', ' + R, 'A link to a read-only page, export of the map as one file, continuing in a new chat'],
  59: [E + ', ' + H, 'One JSON per task. The agent gets its state with every message, a hook forbids writing the file directly'],
  60: [E, 'Four sides and an example are required'],
  61: [R, 'The agent puts two understandings of the result side by side and shows the difference'],
  62: [R + ', ' + E, 'The main criterion. The final check is a new real task of the person'],
  63: [E, 'The brief is not finished with open questions or without confirmation. On an early stop a risk is named for every question'],
}
const dir = new URL('../test/', import.meta.url)
const titles = readdirSync(dir).filter(f => f.endsWith('.test.mjs')).flatMap(f => [...readFileSync(new URL(f, dir), 'utf8').matchAll(/^test\('([^']+)'/gm)].map(m => m[1]))
const tested = new Set(titles.flatMap(t => [...(/^((?:q\d+ ?)+):/.exec(t)?.[1] || '').matchAll(/\d+/g)].map(m => +m[0])))
const map = read(new URL('../mind/mind.mind.json', import.meta.url))
const rows = map.questions.map(q => {
  const n = +q.id.slice(1)
  if (!how[n]) throw new Error('No entry for ' + q.id)
  return `| ${n} | ${q.text} | ${how[n][0]} | ${how[n][1]} | ${tested.has(n) ? 'Automated test' : 'No automated test'} |`
})
writeFileSync(new URL('../docs/decisions.md', import.meta.url), `# Decisions of the map and how they are carried out

Built from the [map of Mind](../mind/mind.mind.json) by \`node tools/decisions.mjs\`. The number is the question on the map.

- **Engine** and **Hook**: a program carries out the rule, and the agent cannot get around it with the Mind tools.
- **Agent rules**: the decision depends on how the agent follows its instructions. An automated test does not prove it.
- **Automated test** covers the part of the decision that a program carries out. A test is named after the number of its question.

| No. | Question | Where | How | Check |
|---|---|---|---|---|
${rows.join('\n')}
`)
const missing = map.questions.map(q => +q.id.slice(1)).filter(n => !tested.has(n))
console.log(`Decisions: ${rows.length}, with an automated test: ${rows.length - missing.length}, without: ${missing.join(' ')}`)
