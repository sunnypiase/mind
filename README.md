# Mind

A Claude Code plugin. You bring a raw idea, and Claude helps you understand what to do and why before any implementation starts. It asks one question at a time, and the decisions, their reasons and links are visible on a live map in the browser.

## Installation

You need Claude Code and Node.js 22 or newer. The repository is private, so the computer must be signed in to GitHub. In a terminal:

```
claude plugin marketplace add sunnypiase/mind
claude plugin install mind@mind
```

Open a new Claude Code session in your project folder. To update the plugin: `claude plugin marketplace update mind`, then `claude plugin update mind@mind`.

## Usage

| Command | What it does |
|---|---|
| `/mind:start <idea>` | Starts a discussion and gives a link to the map |
| `/mind:start <map name>` | Continues a discussion, also in a new chat |
| `/mind:map` | Opens the map page |
| `/mind:review` | Checks the cards with independent readers |
| `/mind:brief` | Builds the final brief for the implementer |

Reply in the chat in plain words, in your own language. You can correct an earlier answer, choose another direction or stop early. On first use Claude Code asks for permission to use the Mind tools.

## What happens

1. **Research.** How the task arose and what the problem is.
2. **Intent.** What you want to achieve, the requirements and the acceptance criteria.
3. **Solution.** What the person will get and be able to do.
4. **Implementation.** Parts of the work, their order, checks and risks.

The next stage opens once you have agreed on the previous one. The result is `mind/<name>.brief.md`, where every item links to its place on the map. `mind/<name>.map.html` next to it is a copy of the map that opens in any browser without Claude.

## What the program guarantees

- A decision reaches the map only with an exact quote from your last message. A short "yes" covers only what Claude has just asked about.
- When an answer changes, everything that relied on it waits for a recheck. A contradiction pauses the discussion.
- A summary cannot be recorded while its branch has an open question or an answer is left out.
- Until the brief is confirmed, Claude asks for permission before editing other project files. Terminal commands are not intercepted by this rule.

The program cannot prove that the questions themselves are good. The [agent rules](plugin/skills/start/SKILL.md) and the independent reader are responsible for that. Full comparison with the map: [docs/decisions.md](docs/decisions.md).

## Data

The map lies in `mind/<name>.mind.json` in your project. The page opens only on this computer and works while the session is alive. To check quotes, the hooks keep the last message of up to five recent chats of every project where the plugin is enabled in `~/.claude/mind-journal`. Only quotes of decisions reach the map.

The independent review starts a separate `claude -p` process for every new or changed card and uses your subscription limit. To review with Codex, set the variable `MIND_READER=codex`.

## Development

```
npm test
node plugin/mind.mjs check mind/mind.mind.json
node plugin/mind.mjs serve mind/mind.mind.json
claude --plugin-dir ./plugin
```

`mind/mind.mind.json` is the map of Mind itself, which the plugin implements.
