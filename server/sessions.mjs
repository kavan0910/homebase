import { randomUUID } from 'node:crypto'
import { watchFile, unwatchFile, existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { query, listSessions, getSessionMessages } from '@anthropic-ai/claude-agent-sdk'

/** Simple async queue: the SDK reads user turns from it for as long as the session lives. */
class InputQueue {
  constructor() { this.items = []; this.waiters = []; this.closed = false }
  push(v) {
    if (this.closed) return
    const w = this.waiters.shift()
    if (w) w({ value: v, done: false }); else this.items.push(v)
  }
  close() {
    this.closed = true
    for (const w of this.waiters.splice(0)) w({ value: undefined, done: true })
  }
  [Symbol.asyncIterator]() {
    return {
      next: () => {
        if (this.items.length) return Promise.resolve({ value: this.items.shift(), done: false })
        if (this.closed) return Promise.resolve({ value: undefined, done: true })
        return new Promise(r => this.waiters.push(r))
      },
    }
  }
}

const MAX_EVENTS = 3000
const CATALOGS = new Map() // cwd -> last commands/agents/models, so the / menu works before the first message
const PROJECTS_DIR = join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), 'projects')

/** The .jsonl transcript the CLI and SDK both append to for a session id. */
function transcriptPath(id) {
  try {
    for (const d of readdirSync(PROJECTS_DIR)) { const f = join(PROJECTS_DIR, d, `${id}.jsonl`); if (existsSync(f)) return f }
  } catch {}
  return null
}
const MODES = new Set(['default', 'acceptEdits', 'plan', 'bypassPermissions', 'auto'])

export class Session {
  constructor({ cwd, model, permissionMode, resume, fork, title }) {
    this.id = randomUUID()
    this.cwd = cwd
    this.model = model || undefined
    this.permissionMode = MODES.has(permissionMode) ? permissionMode : 'auto'
    this.resume = resume || undefined
    this.fork = Boolean(resume && fork)
    this.sdkSessionId = this.fork ? null : resume || null
    this.title = title || cwd.split('/').pop()
    this.status = 'starting'
    this.createdAt = Date.now()
    this.events = []
    this.seq = 0
    this.clients = new Set()
    this.pending = new Map() // permission request id -> { resolve, suggestions, input }
    this.input = new InputQueue()
    this.init = null
    this.costUsd = 0
    this.seen = new Set()      // transcript uuids already shown
    this.watched = new Map()   // session id -> transcript path
    this.stale = false         // transcript gained turns from elsewhere; restart the SDK before the next send
    this.gen = 0
  }

  summary() {
    return {
      id: this.id, title: this.title, cwd: this.cwd, status: this.status, model: this.model ?? this.init?.model ?? null,
      permissionMode: this.permissionMode, sdkSessionId: this.sdkSessionId, createdAt: this.createdAt,
      pending: this.pending.size, costUsd: this.costUsd,
    }
  }

  emit(ev, { buffer = true } = {}) {
    ev.seq = ++this.seq
    ev.ts = Date.now()
    if (buffer) {
      this.events.push(ev)
      if (this.events.length > MAX_EVENTS) this.events.splice(0, this.events.length - MAX_EVENTS)
    }
    const line = `data: ${JSON.stringify(ev)}\n\n`
    for (const res of this.clients) res.write(line)
  }

  setStatus(s) {
    if (this.status === s) return
    this.status = s
    this.emit({ type: 'cw_status', status: s, summary: this.summary() })
  }

  async loadHistory() {
    if (!this.resume) return
    try {
      const msgs = await getSessionMessages(this.resume, { dir: this.cwd })
      for (const m of msgs) {
        if (m.uuid) this.seen.add(m.uuid)
        const origin = m.origin ? { kind: m.origin.kind, name: m.origin.name, handback: Boolean(m.origin.handback), report: m.origin.handbackReportText } : undefined
        this.emit({ type: m.type, message: m.message, parent_tool_use_id: m.parent_tool_use_id, history: true, is_meta: Boolean(m.is_meta), origin })
      }
      if (this.fork) this.emit({ type: 'cw_note', text: 'Forked: everything above is this session\'s context. The original session is unchanged.' })
    } catch (e) {
      this.emit({ type: 'cw_error', error: `Could not load history: ${e.message ?? e}` })
    }
  }

  async start() {
    await this.loadHistory()
    this.runQuery(this.resume, this.fork)
    if (this.resume) this.watch(this.resume)
  }

  runQuery(resume, fork) {
    const gen = ++this.gen
    this.input.close()
    this.input = new InputQueue()
    const options = {
      cwd: this.cwd,
      model: this.model,
      permissionMode: this.permissionMode,
      allowDangerouslySkipPermissions: true, // only takes effect if the user picks "bypass" in the UI
      settingSources: ['user', 'project', 'local'], // CLAUDE.md, skills, agents, commands, hooks — same as the CLI
      systemPrompt: { type: 'preset', preset: 'claude_code' },
      skills: 'all',
      includePartialMessages: true,
      resume,
      forkSession: fork || undefined,
      canUseTool: (toolName, input, opts) => this.askPermission(toolName, input, opts),
      stderr: d => process.stderr.write(`[session ${this.id.slice(0, 8)}] ${d}`),
    }
    const q = this.q = query({ prompt: this.input, options })
    this.setStatus('idle')
    if (!this.catalog && CATALOGS.has(this.cwd)) { this.catalog = CATALOGS.get(this.cwd); this.emit({ type: 'cw_catalog', catalog: this.catalog }) }
    this.loadCatalog() // control requests work before the first turn, so don't wait for init
    ;(async () => {
      try {
        for await (const msg of q) if (gen === this.gen) this.onMessage(msg)
        if (gen === this.gen) this.setStatus('closed')
      } catch (e) {
        if (gen !== this.gen) return
        this.emit({ type: 'cw_error', error: String(e?.message ?? e) })
        this.setStatus('error')
      } finally {
        if (gen === this.gen) {
          for (const p of this.pending.values()) p.resolve({ behavior: 'deny', message: 'Session ended' })
          this.pending.clear()
        }
      }
    })()
  }

  /** Live sync: when the transcript grows while this tab is idle (e.g. the CLI on the laptop continued it), show the new turns. */
  watch(id) {
    if (!id || this.watched.has(id)) return
    const path = transcriptPath(id)
    if (!path) { setTimeout(() => { if (!this.ended) this.watch(id) }, 3000); return }
    this.watched.set(id, path)
    this.syncSeen(id) // whatever is there now is already on screen (loaded history or this tab's own turn)
    watchFile(path, { interval: 1000 }, (cur, prev) => { if (cur.mtimeMs !== prev.mtimeMs) this.syncFrom(id) })
  }

  async syncFrom(id) {
    if (this.syncing) { this.resync = true; return }
    this.syncing = true
    try {
      const msgs = await getSessionMessages(id, { dir: this.cwd }).catch(() => getSessionMessages(id))
      const ours = this.status === 'running' || this.status === 'starting' || this.status === 'waiting'
      const settling = Date.now() - (this.lastOwn || 0) < 4000
      if (settling && !ours) { setTimeout(() => this.syncFrom(id), 4500); return } // let syncSeen record this tab's own turn first
      for (const m of msgs) {
        if (!m.uuid || this.seen.has(m.uuid)) continue
        this.seen.add(m.uuid)
        if (ours) continue // written by this tab's own turn; already streamed
        this.stale = true
        const origin = m.origin ? { kind: m.origin.kind, name: m.origin.name, handback: Boolean(m.origin.handback), report: m.origin.handbackReportText } : undefined
        this.emit({ type: m.type, message: m.message, parent_tool_use_id: m.parent_tool_use_id, history: true, synced: true, is_meta: Boolean(m.is_meta), origin })
      }
    } catch {} finally {
      this.syncing = false
      if (this.resync) { this.resync = false; this.syncFrom(id) }
    }
  }

  onMessage(msg) {
    if (msg.uuid) this.seen.add(msg.uuid)
    this.lastOwn = Date.now()
    if (msg.session_id && msg.session_id !== this.sdkSessionId) {
      this.sdkSessionId = msg.session_id
      this.watch(msg.session_id)
      this.onSdkId?.(msg.session_id, this)
    }
    if (msg.type === 'system' && msg.subtype === 'init') {
      this.init = msg
      this.emit({ type: 'cw_init', init: msg, summary: this.summary() })
      return
    }
    if (msg.type === 'stream_event') {
      // Live text deltas only; the full assistant message that follows is what gets buffered for replay.
      const e = msg.event
      if (e?.type === 'content_block_delta' && (e.delta?.type === 'text_delta' || e.delta?.type === 'thinking_delta')) {
        this.emit({ type: 'cw_delta', kind: e.delta.type, text: e.delta.text ?? e.delta.thinking ?? '', parent_tool_use_id: msg.parent_tool_use_id }, { buffer: false })
      }
      return
    }
    if (msg.type === 'result') {
      if (typeof msg.total_cost_usd === 'number') this.costUsd = msg.total_cost_usd
      this.emit(msg)
      if (this.status !== 'closed') this.setStatus(this.pending.size ? 'waiting' : 'idle')
      // mark this turn's transcript lines as seen so they aren't replayed as "from elsewhere"
      for (const id of new Set([...this.watched.keys(), this.sdkSessionId])) if (id) this.syncSeen(id)
      return
    }
    this.emit(msg)
  }

  async syncSeen(id) {
    try { for (const m of await getSessionMessages(id, { dir: this.cwd })) if (m.uuid) this.seen.add(m.uuid) } catch {}
  }

  async loadCatalog() {
    try {
      const [commands, agents, models] = await Promise.all([
        this.q.supportedCommands().catch(() => []),
        this.q.supportedAgents().catch(() => []),
        this.q.supportedModels().catch(() => []),
      ])
      if (!commands.length && this.catalog?.commands?.length) return
      this.catalog = { commands, agents, models }
      CATALOGS.set(this.cwd, this.catalog)
      this.emit({ type: 'cw_catalog', catalog: this.catalog })
    } catch {}
  }

  askPermission(toolName, input, opts) {
    const reqId = randomUUID()
    return new Promise(resolve => {
      const done = r => { this.pending.delete(reqId); this.emit({ type: 'cw_permission_done', reqId, behavior: r.behavior }); this.setStatus('running'); resolve(r) }
      this.pending.set(reqId, { resolve: done, suggestions: opts?.suggestions, input })
      opts?.signal?.addEventListener('abort', () => { if (this.pending.has(reqId)) done({ behavior: 'deny', message: 'Aborted' }) })
      this.emit({
        type: 'cw_permission', reqId, toolName, input,
        title: opts?.title, description: opts?.description, decisionReason: opts?.decisionReason,
        canAlways: Boolean(opts?.suggestions?.length),
      })
      this.setStatus('waiting')
    })
  }

  answerPermission(reqId, { decision, message, answers }) {
    const p = this.pending.get(reqId)
    if (!p) return false
    if (decision === 'deny') p.resolve({ behavior: 'deny', message: message || 'The user denied this.' })
    else if (answers) p.resolve({ behavior: 'allow', updatedInput: { ...p.input, answers } }) // AskUserQuestion
    else p.resolve({ behavior: 'allow', updatedInput: p.input, ...(decision === 'always' && p.suggestions ? { updatedPermissions: p.suggestions } : {}) })
    return true
  }

  send(text, refs = [], images = []) {
    if (this.status === 'closed' || this.status === 'error') throw new Error('Session has ended')
    if (this.stale && this.sdkSessionId && !this.pending.size) {
      // the running SDK process doesn't know about turns added elsewhere: resume fresh from the transcript
      this.stale = false
      const old = this.q
      this.runQuery(this.sdkSessionId, false)
      try { old?.close() } catch {}
    }
    const imageBlocks = images.map(i => ({ type: 'image', source: { type: 'base64', media_type: i.mediaType, data: i.data } }))
    const blocks = t => [...imageBlocks, ...(t ? [{ type: 'text', text: t }] : [])]
    this.emit({ type: 'user', message: { role: 'user', content: imageBlocks.length ? blocks(text) : text }, cw_local: true, refs: refs.map(r => r.title) })
    const prefix = refs.map(r => `<reference_session title="${r.title.replace(/"/g, "'")}" cwd="${r.cwd ?? ''}">\n${r.text}\n</reference_session>`).join('\n\n')
    const ask = text || (imageBlocks.length ? '(see the attached image)' : '')
    const content = prefix ? `${prefix}\n\nThe user attached the session transcript(s) above as reference context. Use them as background for this request:\n\n${ask}` : text
    this.input.push({ type: 'user', message: { role: 'user', content: imageBlocks.length ? blocks(content) : content }, parent_tool_use_id: null })
    this.setStatus('running')
  }

  async interrupt() { await this.q?.interrupt() }
  async setMode(mode) {
    if (!MODES.has(mode)) throw new Error('bad mode')
    await this.q.setPermissionMode(mode)
    this.permissionMode = mode
    this.emit({ type: 'cw_status', status: this.status, summary: this.summary() })
  }
  async setModel(model) {
    await this.q.setModel(model || undefined)
    this.model = model || undefined
    this.emit({ type: 'cw_status', status: this.status, summary: this.summary() })
  }
  close() {
    this.ended = true
    for (const p of this.watched.values()) unwatchFile(p)
    this.watched.clear()
    this.input.close()
    try { this.q?.close() } catch {}
    for (const res of this.clients) res.end()
    this.clients.clear()
  }
}

/** Condense a stored session into readable text (user/assistant text and tool calls), capped to keep prompts sane. */
export async function sessionTranscript(sessionId, dir, maxChars = 40000) {
  const msgs = await getSessionMessages(sessionId, dir ? { dir } : undefined)
  const lines = []
  for (const m of msgs) {
    if (m.parent_tool_use_id) continue
    const c = m.message?.content
    const blocks = typeof c === 'string' ? [{ type: 'text', text: c }] : Array.isArray(c) ? c : []
    for (const b of blocks) {
      if (b.type === 'text' && b.text?.trim() && !/^<(system-reminder|local-command|command-|task-notification)/.test(b.text.trim())) lines.push(`${m.type === 'user' ? 'USER' : 'ASSISTANT'}: ${b.text.trim()}`)
      else if (b.type === 'tool_use') lines.push(`[tool ${b.name}: ${JSON.stringify(b.input).slice(0, 200)}]`)
    }
  }
  let out = lines.join('\n\n')
  if (out.length > maxChars) out = '[…earlier part trimmed…]\n\n' + out.slice(out.length - maxChars)
  return out
}

export class SessionManager {
  constructor() { this.sessions = new Map() }
  create(opts) {
    const s = new Session(opts)
    s.onSdkId = id => this.onSdkId?.(id, s)
    this.sessions.set(s.id, s)
    s.start()
    return s
  }
  get(id) { return this.sessions.get(id) }
  list() { return [...this.sessions.values()].map(s => s.summary()).sort((a, b) => b.createdAt - a.createdAt) }
  close(id) {
    const s = this.sessions.get(id)
    if (!s) return false
    s.close()
    this.sessions.delete(id)
    return true
  }
  async history(dir, limit = 40) {
    const items = await listSessions(dir ? { dir, limit } : { limit })
    return items.filter(i => !i.archived).map(i => ({
      sessionId: i.sessionId, title: i.customTitle || i.summary || i.firstPrompt || i.sessionId,
      lastModified: i.lastModified, gitBranch: i.gitBranch, cwd: i.cwd,
    }))
  }
}
