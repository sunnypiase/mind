#!/usr/bin/env node
// One entry for all hooks. A broken hook must never break the person's session,
// so any failure here is silent and lets Claude Code go on.
import { readFileSync } from 'node:fs'
import { basename, relative, resolve } from 'node:path'
import { SUFFIX, findMaps, projectOf, read } from './lib/engine.mjs'
import { heard, sessionState, speaking, working, lastMessage } from './lib/journal.mjs'
import { status } from './lib/state.mjs'

const event = process.argv[2]
const input = JSON.parse(readFileSync(0, 'utf8'))
const project = process.env.CLAUDE_PROJECT_DIR || input.cwd
const context = text => process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: input.hook_event_name, additionalContext: text.slice(0, 9500) } }))
const decide = (permissionDecision, permissionDecisionReason) => process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision, permissionDecisionReason } }))
const active = () => sessionState(project, input.session_id)

const current = file => {
  try {
    if (read(file).data.brief?.confirmed) return `The Mind discussion "${basename(file, SUFFIX)}" is finished and its brief is confirmed. If the person changes a decision, read the map with the read tool and make the change with edit.`
    return 'Current state of the Mind map, read from the file just now:\n' + status(read(file), file)
  } catch (e) { return `The Mind map "${basename(file, SUFFIX)}" cannot be read: ${e.message}. Tell the person about it.` }
}

const events = {
  // The map is read before every reply, and the person's words are kept so that
  // the engine can tell their decision from the agent's proposal.
  prompt() {
    if (/^\s*<(task-notification|system)/.test(input.prompt || '')) return
    heard(project, input.session_id, input.prompt || '')
    const state = active()
    if (state?.file) context(current(state.file))
  },
  // An answer picked from a list is also the person speaking.
  picked() {
    const r = input.tool_response, answers = r?.answers || input.tool_input?.answers
    if (!answers) return
    heard(project, input.session_id, Object.values(answers).flat().join('\n'))
  },
  start() {
    const state = active()
    if (state?.file) return context(current(state.file))
    const maps = findMaps(project)
    if (maps.length) context(`This project has Mind maps: ${maps.map(f => basename(f, SUFFIX)).join(', ')}. If the person asks to return to a discussion, use the mind:start skill. Do not bring the maps up yourself.`)
  },
  // Mind tools do not know which chat calls them, so the hook tells them.
  tool() { speaking(project, input.session_id) },
  // Links and decisions are checked by the engine, so nothing else writes a map.
  // Other files wait for the person's consent until the description is confirmed.
  write() {
    const path = input.tool_input?.file_path || input.tool_input?.notebook_path
    if (!path) return
    if (path.endsWith(SUFFIX)) return decide('deny', "Only the edit tool of the Mind plugin changes a map. It checks the links and the person's words.")
    const state = active()
    if (!state?.file) return
    const inside = relative(resolve(projectOf(state.file)), resolve(path))
    if (inside.startsWith('..') || /^[a-z]:/i.test(inside)) return
    const { data } = read(state.file)
    if (!data.brief?.confirmed) decide('ask', `The discussion "${basename(state.file, SUFFIX)}" is not finished and its final brief is not confirmed. Start changing project files?`)
  },
  // A step ends with a valid map and one question, or with nothing left to ask.
  stop() {
    const state = active()
    if (!state?.changed || input.stop_hook_active) return
    const block = reason => process.stdout.write(JSON.stringify({ decision: 'block', reason }))
    let map
    try { map = read(state.file) } catch (e) { return block(`The Mind map is damaged: ${e.message}`) }
    if (map.data.brief?.confirmed || map.data.stopped && !map.data.current) return working(project, state.file, { changed: false })
    // Asked in this very turn and still in force: a late correction does not need the question again.
    if (map.data.current && (!state.changed || map.data.current.message === lastMessage(project)?.id)) return working(project, state.file, { changed: false })
    block('This Mind step is not finished: ask was not called, or the thing asked about has changed since. If your message above already puts the right question to the person, call ask with its target and finish with one short sentence, without repeating the message. Otherwise choose what to ask, call ask and put one question in the chat. If there is nothing left to ask, offer to confirm the next part or the final brief.')
  },
}
try { events[event]?.() } catch (e) { process.stderr.write(e.message) }
