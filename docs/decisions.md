# Decisions of the map and how they are carried out

Built from the [map of Mind](../mind/mind.mind.json) by `node tools/decisions.mjs`. The number is the question on the map.

- **Engine** and **Hook**: a program carries out the rule, and the agent cannot get around it with the Mind tools.
- **Agent rules**: the decision depends on how the agent follows its instructions. An automated test does not prove it.
- **Automated test** covers the part of the decision that a program carries out. A test is named after the number of its question.

| No. | Question | Where | How | Check |
|---|---|---|---|---|
| 1 | How did the need for this kind of discussion arise? | Agent rules | The plugin starts a discussion from a raw request, and a hook prevents a silent move to project files | No automated test |
| 2 | What keeps them from understanding each other and holding on to the shared idea? | Agent rules, Page | The agent retells its understanding, the map holds the whole task | No automated test |
| 3 | What should this discussion change in their work with the agent? | Agent rules, Hook | Implementation starts after the brief is confirmed, earlier it needs the consent of the person | No automated test |
| 4 | In what order should the task be worked through, so that no solution is chosen before the goal is clear? | Engine | Questions of a stage cannot be discussed until the previous stage is agreed | Automated test |
| 5 | How can a question about choosing the solution be told from a question about implementing it? | Engine, Agent rules | Implementation questions wait for an agreed solution. The agent draws the boundary by the test from the map | Automated test |
| 6 | How do we know that the solution is ready and we can move on to its implementation? | Engine | A solution is accepted only if every requirement and criterion names the answer that covers it. The solution can be reopened | Automated test |
| 7 | What must the implementation plan contain, and when is it ready? | Engine | A plan without checks, order or risks, or one that misses a part of the solution, is rejected | Automated test |
| 8 | How will the person and the agent know that they understand the situation well enough to word the intent and move on to choosing a solution? | Engine, Agent rules | The intent cannot be agreed while the research is open or without the words of the person | Automated test |
| 9 | How can they tell that they share one picture of the task? | Engine | A solution cannot be agreed without confirmed acceptance criteria | Automated test |
| 10 | How can the person and the agent refine the goal and the conditions of readiness together? | Agent rules, Engine | The agent asks one question and stops, a step marks one subject of discussion | Automated test |
| 11 | How can the course of the discussion be made visible to both of them? | Page | A live map that begins with the intent | No automated test |
| 12 | How can these directions be shown and checked separately? | Engine, Page | A branch counts as open while any question below is open | Automated test |
| 13 | Which elements of the map should be shown on their own, and which information should be attached to them? | Engine | Four types of nodes, a contradiction and a summary are properties that cannot have links | Automated test |
| 14 | Who adds questions to the map, and how do they decide which ones belong there? | Engine, Agent rules | A question cannot be added without a link to the map | Automated test |
| 15 | How can they understand why the question arose exactly here? | Engine, Page | A basis is required and shown above the question. The reader checks whether it is clear | Automated test |
| 16 | How should new notions and capabilities be introduced, so that the reader can understand a question from the path to it? | Agent rules, Reader review | First the need, then the method. The independent reader looks for decisions taken too early | No automated test |
| 17 | What information may the agent rely on when wording a card? | Engine, Reader review | A tool gives the local context of a card, the reader sees nothing else | Automated test |
| 18 | Who should check the meaning of each card, and with what context? | Reader review | A separate Claude or Codex process for every card, with the same data | Automated test |
| 19 | What should be done with a card if the checker found a gap? | Engine, Agent rules | A changed card and all cards below count as unread again. A remark can be dismissed with a reason | Automated test |
| 20 | What must be recorded together with every accepted answer? | Engine | An answer without a reason is rejected | Automated test |
| 21 | How can all its bases be shown on the map? | Engine, Page | A question can have several parents, the second link is dashed | Automated test |
| 22 | How can one see all the bases of a question and pass them to another person without repetition? | Page | All paths are highlighted, a copy contains each node once | Automated test |
| 23 | Which nodes can be linked, and what does the direction of a link mean? | Engine | Nine allowed links, no cycles, one answer per question | Automated test |
| 24 | How can the results of both steps of research be reflected on the map? | Engine | Links answer → fact and fact → fact | Automated test |
| 25 | How can the person check every link of the chain? | Engine, Page | A source is required and must open: https or a project file | Automated test |
| 26 | Does the question need all its bases together, or is any one of them enough? | Engine | All bases are needed together. Losing one requires a recheck | Automated test |
| 27 | Which part of the map must the agent check again? | Engine | A recheck is marked automatically to the full depth | Automated test |
| 28 | How should it be decided with the person what exactly to delete? | Engine | A deletion is rejected until all disappearing and shared nodes are named | Automated test |
| 29 | Can at least one of them be summed up? | Engine | No parent branch can get a summary | Automated test |
| 30 | What from this research is worth moving to the map? | Agent rules | Questions to oneself are not put on the map, the result is recorded as a fact | No automated test |
| 31 | Who decides that this answer is accepted? | Engine, Hook | An exact quote is needed from the last message of the person, which a hook recorded | Automated test |
| 32 | Where should options be shown before an answer is accepted? | Engine, Agent rules | There is no place to record an unaccepted option: an answer without the words of the person is rejected | Automated test |
| 33 | How should the questions on the map be linked to the changing wording of the goal, the intent? | Engine | Top-level questions are linked directly to the intent, which can change | Automated test |
| 34 | Who can propose a change to the intent, and who approves it? | Engine | A new wording takes effect only with the words of the person | Automated test |
| 35 | Which branches have to be reviewed, and who decides what happens to them? | Engine | After the intent changes, the whole map waits for a recheck | Automated test |
| 36 | Can other parts of the task be worked through while these problems are unresolved? | Engine | New questions and answers outside the problem are rejected until it is resolved | Automated test |
| 37 | What should be done with the branch in that case? | Engine, Agent rules | A branch can be deleted without a replacement, but with consent and with the consequences worked out | Automated test |
| 38 | How should the discussion continue in that case? | Engine | A disputed branch is replaced with open questions in one operation | Automated test |
| 39 | Should earlier versions of branches be kept? | Engine | Earlier versions of branches are not kept | Automated test |
| 40 | When does a contradiction count as removed? | Engine | A contradiction is removed as soon as the branch is replaced, the new question stays open | Automated test |
| 41 | How can a check of the map reveal what no branch reflects yet? | Engine | Every requirement is linked to a question, the person confirms the list | Automated test |
| 42 | How can one trace how their understanding of the goal changed? | Engine, Page | The history of the intent is kept and shown | Automated test |
| 43 | What should the history keep together with the wording of the intent? | Engine | The wording, the reason and the date are required | Automated test |
| 44 | Who chooses which question to discuss next? | Engine, Agent rules | The engine offers a queue, the person can choose something else | Automated test |
| 45 | How does the agent set priorities? | Engine | Order of the queue: contradictions, stage, blockers, costly ones, the current branch. A reason for the choice is required | Automated test |
| 46 | How can one see at once what changed and which question is being discussed? | Page | Three different highlights: the current question, the changes of the step, the last change | Automated test |
| 47 | What counts as one step of the discussion, and when does it end? | Engine, Hook | A step starts with a decision of the person. A hook does not let it end without a question | Automated test |
| 48 | How does the agent know that the person has finished checking a part? | Engine | Confirmation only by a direct answer to the question about it. A change removes the mark | Automated test |
| 49 | How should the branches that relied on the earlier answer be checked and updated? | Engine, Agent rules | The engine finds everything dependent, the agent says what stays valid and what to review | Automated test |
| 50 | How should such a part be checked in the context of the whole map? | Engine, Agent rules | A summary comes after the branch is closed and reviewed. The agent looks for gaps in the context of the whole map | Automated test |
| 51 | What should a summary contain, and how can the details stay within reach? | Engine, Page | The summary is stored apart from the answer and stays visible on a collapsed branch | Automated test |
| 52 | How does the agent check that nothing was missed? | Engine | Every question of the branch needs an exact fragment of the summary | Automated test |
| 53 | What should be done with a summary if a new question appears or an earlier decision changes? | Engine | Outdated summaries are deleted up all branches and rebuilt from the bottom up | Automated test |
| 54 | What should be handed over to whoever will carry out the solution? | Engine, Page | One brief with links to the map, with a variant for an early stop | Automated test |
| 55 | In what order should it be implemented, and how should each part be checked? | Engine | The parts were built and checked in this order | No automated test |
| 56 | How can one see at once which stage of the discussion a question belongs to? | Page | Four zones, with the links between them kept | No automated test |
| 57 | What should the beginning of the map show until the goal is agreed? | Engine, Page | The original request word for word in the first zone, the agreed intent in the second | Automated test |
| 58 | Where does the person open the map, and what do they do if they want to correct something in it? | Page, Agent rules | A link to a read-only page, export of the map as one file, continuing in a new chat | Automated test |
| 59 | Where should the map be stored, so that the agent can continue from the same place? | Engine, Hook | One JSON per task. The agent gets its state with every message, a hook forbids writing the file directly | Automated test |
| 60 | How can we check that the discussion covered all the essential acceptance criteria? | Engine | Four sides and an example are required | Automated test |
| 61 | How will the person and the agent remove such differences? | Agent rules | The agent puts two understandings of the result side by side and shows the difference | No automated test |
| 62 | By what conditions will the person know that this system suits them? | Agent rules, Engine | The main criterion. The final check is a new real task of the person | No automated test |
| 63 | What should the breakdown result in, and when is it time to stop? | Engine | The brief is not finished with open questions or without confirmation. On an early stop a risk is named for every question | Automated test |
