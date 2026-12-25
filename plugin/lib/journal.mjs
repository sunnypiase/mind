// What the human actually said. The hooks write it, the engine only reads it, so
// an agent cannot record a decision the human never made. It keeps the last
// messages of each project outside the project and never goes into the map.
import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

const home = () => process.env.MIND_JOURNAL || join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), 'mind-journal')

export function writeAtomic(file, text) {
  mkdirSync(dirname(file), { recursive: true })
  const temp = `${file}.${process.pid}.tmp`
  writeFileSync(temp, text)
  renameSync(temp, file)
}

function place(project) {
  let path = resolve(project)
  try { path = realpathSync.native(path) } catch { /* a folder that is gone still has a name */ }
  if (process.platform === 'win32') path = path.toLowerCase()
  return join(home(), createHash('sha256').update(path).digest('hex').slice(0, 20) + '.json')
}
export function readJournal(project) {
  try { return JSON.parse(readFileSync(place(project), 'utf8')) } catch { return { messages: [], sessions: {} } }
}
function save(project, journal) { writeAtomic(place(project), JSON.stringify(journal)) }

export function heard(project, session, text) {
  const journal = readJournal(project)
  const message = { id: new Date().toISOString() + '-' + randomUUID().slice(0, 6), session, text: text.slice(0, 40000) }
  journal.messages = [...journal.messages, message].slice(-3)
  save(project, journal)
  return message
}
export const lastMessage = project => readJournal(project).messages.at(-1)

// Which map a session is working on, and whether its latest step is finished.
export function working(project, file, changes = {}) {
  const journal = readJournal(project)
  const session = journal.messages.at(-1)?.session
  if (!session) return
  journal.sessions[session] = { ...journal.sessions[session], file, ...changes, at: Date.now() }
  const recent = Object.entries(journal.sessions).sort((a, b) => b[1].at - a[1].at).slice(0, 20)
  journal.sessions = Object.fromEntries(recent)
  save(project, journal)
}
export const sessionState = (project, session) => readJournal(project).sessions[session]

const plain = text => text.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/[«»"'“”„‘’`*_]/g, '').replace(/\s+/g, ' ').trim()
export const quoted = (message, said) => plain(said) !== '' && plain(message).includes(plain(said))
export const words = said => plain(said).split(/[^\p{L}\p{N}]+/u).filter(Boolean).length
