import { randomUUID } from 'node:crypto'
import { readFileSync, writeFileSync, renameSync } from 'node:fs'
import { join, sep } from 'node:path'

/**
 * Pinned sessions: chats and terminals that closing a tab doesn't stop.
 * A pin outlives what it points at. After a server restart, or once the program exits, it stays in the list
 * and open() starts it again: a chat continues its conversation, a terminal runs the same program in the same folder.
 */
export class Pins {
  constructor(dataDir, chats, terminals) {
    this.file = join(dataDir, 'pins.json')
    this.chats = chats
    this.terminals = terminals
    this.pins = []
    try { this.pins = JSON.parse(readFileSync(this.file, 'utf8')) } catch (e) { if (e.code !== 'ENOENT') console.error('pins:', e.message) }
  }

  save() {
    writeFileSync(this.file + '.tmp', JSON.stringify(this.pins), { mode: 0o600 })
    renameSync(this.file + '.tmp', this.file)
  }

  manager(kind) { return kind === 'chat' ? this.chats : this.terminals }
  live(pin) {
    const x = this.manager(pin.kind).get(pin.ref)
    return x && !['closed', 'error', 'exited'].includes(x.status) ? x : null
  }
  /** What is needed to start it again. */
  details(kind, x) {
    return kind === 'chat'
      ? { title: x.title, cwd: x.cwd, sdk: x.sdkSessionId, model: x.model, permissionMode: x.permissionMode }
      : { title: x.title, cwd: x.cwd, program: x.program, command: x.command }
  }

  /** Every pin, oldest first, after noting anything that changed while it ran (title, model, conversation id). */
  list() {
    const before = JSON.stringify(this.pins)
    for (const p of this.pins) { const x = this.live(p); if (x) Object.assign(p, this.details(p.kind, x)) }
    if (JSON.stringify(this.pins) !== before) this.save()
    return this.pins.map(p => ({ id: p.id, kind: p.kind, ref: p.ref, title: p.title, cwd: p.cwd, live: Boolean(this.live(p)) }))
  }

  has(kind, ref) { return this.pins.some(p => p.kind === kind && p.ref === ref) }

  add(kind, ref) {
    const x = this.manager(kind).get(ref)
    if (!x) return false
    if (!this.has(kind, ref)) { this.pins.push({ id: randomUUID(), kind, ref, ...this.details(kind, x) }); this.save() }
    return true
  }

  remove(id) { this.pins = this.pins.filter(p => p.id !== id); this.save() }
  /** The folder is gone (a removed worktree), so there is nothing to start again. */
  removeUnder(path) { this.pins = this.pins.filter(p => p.cwd !== path && !p.cwd.startsWith(path + sep)); this.save() }

  /** The running chat or terminal behind a pin, started again if it stopped. */
  open(pin) {
    const running = this.live(pin)
    if (running) return running
    this.manager(pin.kind).close(pin.ref) // drop what is left of the one that stopped
    const x = pin.kind === 'chat'
      // never come back with every permission check off; that is a choice to make each time
      ? this.chats.create({ cwd: pin.cwd, title: pin.title, resume: this.chats.canResume(pin.sdk) ? pin.sdk : undefined, model: pin.model, permissionMode: pin.permissionMode === 'bypassPermissions' ? 'default' : pin.permissionMode })
      : this.terminals.create({ cwd: pin.cwd, title: pin.title, program: pin.program, command: pin.command })
    pin.ref = x.id
    this.save()
    return x
  }

  /** A stopped pinned chat was continued some other way, such as from History: point its pin at the new session. */
  adopt(session) {
    const pin = this.pins.find(p => p.kind === 'chat' && p.sdk && p.sdk === session.sdkSessionId && !this.live(p))
    if (pin) { pin.ref = session.id; this.save() }
  }
}
