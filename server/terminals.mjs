import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import pty from 'node-pty'

/**
 * Real terminals (PTYs) for any program: a shell, the claude CLI, codex, a dev server…
 * They live in this server process, so they keep running when the browser closes.
 *
 * Status, per terminal:
 *   working  – the program is busy (recent output, or an "esc to interrupt" style footer)
 *   waiting  – it is asking you something (approval prompts, y/n, "Do you want to…")
 *   done     – it finished while nobody was looking (cleared when you view it)
 *   idle     – nothing happening
 * Programs can also report status themselves with OSC 7501: ESC ] 7501 ; state=<working|blocked|done|idle> ESC \
 */
const SCROLLBACK = 400_000 // characters kept for replay when a client attaches
const ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(\x07|\x1b\\)|\x1b[@-Z\\-_]|[\x00-\x08\x0b-\x1f]/g
const WAITING = /(Do you want to (proceed|make this edit|create|run|allow)|Would you like to|❯\s*1\.\s*Yes|\b1\.\s*Yes\b.*\b2\.\s*(Yes|No)|Allow (command|this|once)|Approve\?|\(y\/n\)|\[y\/N\]|\[Y\/n\]|Press Enter to continue|waiting for (your )?(input|approval))/i
const BUSY = /(esc to interrupt|ctrl\+c to interrupt|esc to cancel)/i

export const PROGRAMS = {
  shell: { label: 'Shell', cmd: process.env.SHELL || '/bin/zsh', args: ['-l'] },
  claude: { label: 'Claude Code', cmd: 'claude', args: [] },
  codex: { label: 'Codex', cmd: 'codex', args: [] },
}

function which(cmd) {
  if (cmd.includes('/')) return existsSync(cmd) ? cmd : null
  for (const dir of (process.env.PATH || '').split(':')) if (dir && existsSync(`${dir}/${cmd}`)) return `${dir}/${cmd}`
  return null
}
export function availablePrograms() {
  return Object.entries(PROGRAMS).map(([key, p]) => ({ key, label: p.label, available: Boolean(which(p.cmd)) }))
}

class Terminal {
  constructor({ cwd, program, command, title, cols = 100, rows = 30, onChange }) {
    this.id = randomUUID()
    this.cwd = cwd
    this.program = program
    this.command = command || null
    this.title = title || (program === 'custom' ? command : PROGRAMS[program]?.label) || 'Terminal'
    this.createdAt = Date.now()
    this.buffer = ''
    this.clients = new Set()
    this.status = 'idle'
    this.reported = null
    this.lastOutputAt = 0
    this.viewedAt = Date.now()
    this.exitCode = null
    this.onChange = onChange

    const shell = process.env.SHELL || '/bin/zsh'
    let file, args
    if (program === 'custom') { file = shell; args = ['-l', '-c', command] }
    else {
      const p = PROGRAMS[program] || PROGRAMS.shell
      // Run agents through a login shell so PATH and the user's environment match their terminal.
      if (p === PROGRAMS.shell) { file = p.cmd; args = p.args } else { file = shell; args = ['-l', '-c', `exec ${p.cmd} ${p.args.join(' ')}`.trim()] }
    }
    this.pty = pty.spawn(file, args, {
      name: 'xterm-256color', cols, rows, cwd,
      env: (() => { const e = { ...process.env, TERM: 'xterm-256color', COLORTERM: 'truecolor', CLAUDE_WEB_TERMINAL_ID: this.id }; delete e.TMUX; delete e.TMUX_PANE; return e })(),
    })
    this.pty.onData(d => this.onData(d))
    this.pty.onExit(({ exitCode }) => {
      this.exitCode = exitCode
      this.setStatus('exited')
      this.broadcast({ type: 'exit', code: exitCode })
    })
    this.timer = setInterval(() => this.evaluate(), 700)
  }

  summary() {
    return { id: this.id, kind: 'terminal', cwd: this.cwd, program: this.program, command: this.command, title: this.title, status: this.status, createdAt: this.createdAt, lastOutputAt: this.lastOutputAt, exitCode: this.exitCode }
  }

  onData(d) {
    const osc = d.match(/\x1b\]7501;state=([a-z]+)/)
    if (osc) this.reported = { state: osc[1], at: Date.now() }
    this.buffer += d
    if (this.buffer.length > SCROLLBACK) this.buffer = this.buffer.slice(this.buffer.length - SCROLLBACK)
    this.lastOutputAt = Date.now()
    for (const ws of this.clients) if (ws.readyState === 1) ws.send(d)
  }

  tail() { return this.buffer.slice(-3000).replace(ANSI, '').slice(-1500) }

  evaluate() {
    if (this.exitCode !== null) return
    const now = Date.now()
    let next
    if (this.reported && now - this.reported.at < 10 * 60_000) {
      next = { working: 'working', blocked: 'waiting', waiting: 'waiting', done: 'done', idle: 'idle' }[this.reported.state] || 'idle'
    } else {
      const last = this.tail().slice(-700)
      const agent = this.program === 'claude' || this.program === 'codex'
      if (WAITING.test(last)) next = 'waiting'
      // Agent TUIs redraw constantly, so for them only their own "esc to interrupt" footer means busy.
      else if (BUSY.test(last) || (!agent && now - this.lastOutputAt < 1500)) next = 'working'
      else next = 'idle'
    }
    if (next === 'working') { this.workStarted ??= now } else if (next !== 'done') {
      // Finished real work (more than a few seconds) while nobody was watching: "done" until viewed.
      if (next === 'idle' && this.workStarted && now - this.workStarted > 3000 && this.clients.size === 0) next = 'done'
      if (next !== 'done' || this.status === 'done') this.workStarted = null
    }
    if (next === 'idle' && this.status === 'done') next = 'done'
    this.setStatus(next)
  }

  setStatus(s) {
    if (s === this.status) return
    const prev = this.status
    this.status = s
    this.onChange?.(this, prev)
  }

  markViewed() { this.viewedAt = Date.now(); this.workStarted = null; if (this.status === 'done') this.setStatus('idle') }

  attach(ws) {
    this.clients.add(ws)
    this.markViewed()
    ws.send(this.buffer)
    if (this.exitCode !== null) ws.send(`\r\n\x1b[2m[process exited with code ${this.exitCode}]\x1b[0m\r\n`)
    ws.on('message', raw => {
      const msg = raw.toString()
      if (msg.startsWith('\u0001resize:')) {
        const [cols, rows] = msg.slice(8).split('x').map(Number)
        if (cols > 1 && rows > 1 && cols < 1000 && rows < 500) try { this.pty.resize(cols, rows) } catch {}
        return
      }
      if (this.exitCode === null) this.pty.write(msg)
    })
    ws.on('close', () => { this.clients.delete(ws); this.markViewed() })
  }

  broadcast(obj) { const s = `\u0001${JSON.stringify(obj)}`; for (const ws of this.clients) if (ws.readyState === 1) ws.send(s) }

  kill() {
    clearInterval(this.timer)
    try { this.pty.kill() } catch {}
    for (const ws of this.clients) try { ws.close() } catch {}
  }
}

export class TerminalManager {
  constructor({ onChange } = {}) { this.terms = new Map(); this.onChange = onChange }
  create(opts) {
    if (opts.program === 'custom' && !String(opts.command || '').trim()) throw Object.assign(new Error('command required'), { status: 400 })
    if (opts.program !== 'custom' && !PROGRAMS[opts.program]) throw Object.assign(new Error('unknown program'), { status: 400 })
    const t = new Terminal({ ...opts, onChange: (term, prev) => this.onChange?.(term, prev) })
    this.terms.set(t.id, t)
    return t
  }
  get(id) { return this.terms.get(id) }
  list() { return [...this.terms.values()].map(t => t.summary()) }
  close(id) { const t = this.terms.get(id); if (!t) return false; t.kill(); this.terms.delete(id); return true }
  closeAll() { for (const id of [...this.terms.keys()]) this.close(id) }
}
