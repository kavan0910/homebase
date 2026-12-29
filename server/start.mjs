import http from 'node:http'
import { readFile, readdir, stat, realpath, open } from 'node:fs/promises'
import { existsSync, readFileSync, writeFileSync, createReadStream } from 'node:fs'
import { join, resolve, extname, sep, dirname } from 'node:path'
import { homedir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { checkAccess, checkMutation } from './access.mjs'
import { SessionManager, sessionTranscript } from './sessions.mjs'
import { PromptHistory } from './prompts.mjs'
import { transcribe } from './voice.mjs'
import { Lock } from './lock.mjs'
import { Lan, pairPage } from './lan.mjs'
import { TerminalManager, availablePrograms } from './terminals.mjs'
import { Pins } from './pins.mjs'
import { WebSocketServer } from 'ws'
import * as Git from './git.mjs'
import { writeFile as writeFileAsync } from 'node:fs/promises'

const APP_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..')

// Optional .env.local: KEY=value lines (PORT, WORKSPACE_ROOTS, TAILSCALE_ALLOWED_USERS).
const envFile = join(APP_DIR, '.env.local')
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/)
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '')
  }
}

const PORT = Number(process.env.PORT) || 4180
const expand = p => (p.startsWith('~/') ? join(homedir(), p.slice(2)) : p)
const ROOTS = (process.env.WORKSPACE_ROOTS || '~/Documents/Code')
  .split(',').map(s => s.trim()).filter(Boolean).map(expand).filter(p => existsSync(p))
// Optional: where projects used to live (FORMER_ROOTS=~/Documents/Code,...), so ↑ still recalls CLI prompts typed there.
const FORMER_ROOTS = (process.env.FORMER_ROOTS || '').split(',').map(s => s.trim()).filter(Boolean).map(expand)

const manager = new SessionManager()
const lock = new Lock(join(APP_DIR, 'data'))
const lan = new Lan(join(APP_DIR, 'data'))
// A paired Wi-Fi device has already proven itself with the access code (Face ID needs HTTPS, which Wi-Fi access doesn't have).
const unlocked = req => req.wifi === true || lock.allows(req)
const terminals = new TerminalManager()
const pins = new Pins(join(APP_DIR, 'data'), manager, terminals)
const LAYOUT_FILE = join(APP_DIR, 'data', 'layout.json')
// Remember which Claude Code sessions were started from this app, so "Recent" can show them first.
const APP_SESSIONS_FILE = join(APP_DIR, 'data', 'app-sessions.json')
const prompts = new PromptHistory(APP_DIR) // ↑/↓ in the composer, shared with the CLI's history
const appSessions = new Set(existsSync(APP_SESSIONS_FILE) ? JSON.parse(readFileSync(APP_SESSIONS_FILE, 'utf8')) : [])
manager.onSdkId = id => { if (!appSessions.has(id)) { appSessions.add(id); writeFileSync(APP_SESSIONS_FILE, JSON.stringify([...appSessions])) } }
const HIDDEN = new Set(['.git', '.DS_Store', 'node_modules', '.venv', '__pycache__', '.next', '.pytest_cache'])

/** Resolve a path and require it to sit inside one of the workspace roots (symlinks resolved). */
async function insideRoots(p) {
  if (typeof p !== 'string' || !p) throw httpErr(400, 'path required')
  let real
  try { real = await realpath(resolve(expand(p))) } catch { throw httpErr(404, 'not found') }
  for (const r of ROOTS) {
    const rr = await realpath(r)
    if (real === rr || real.startsWith(rr + sep)) return real
  }
  throw httpErr(403, 'outside the workspace')
}

// Unpin first: closing a tab, on this device or another, must never stop a pinned session.
function notPinned(kind, ref) { if (pins.has(kind, ref)) throw httpErr(409, 'This session is pinned. Unpin it to end it.') }
function httpErr(status, message) { const e = new Error(message); e.status = status; return e }

function send(res, status, body, headers = {}) {
  const isStr = typeof body === 'string' || Buffer.isBuffer(body)
  res.writeHead(status, {
    'content-type': isStr ? 'text/plain; charset=utf-8' : 'application/json',
    'cache-control': 'no-store',
    ...headers,
  })
  res.end(isStr ? body : JSON.stringify(body))
}

const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp'])

async function readJson(req, limit = 1_000_000) {
  let size = 0
  const chunks = []
  for await (const c of req) {
    size += c.length
    if (size > limit) throw httpErr(413, 'body too large')
    chunks.push(c)
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') } catch { throw httpErr(400, 'bad json') }
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.webp': 'image/webp' }
const SECURITY_HEADERS = {
  'content-security-policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
}

const VENDOR = {
  '/vendor/xterm.js': 'node_modules/@xterm/xterm/lib/xterm.js',
  '/vendor/xterm.css': 'node_modules/@xterm/xterm/css/xterm.css',
  '/vendor/addon-fit.js': 'node_modules/@xterm/addon-fit/lib/addon-fit.js',
}

async function serveStatic(req, res, pathname) {
  if (VENDOR[pathname]) {
    const file = join(APP_DIR, VENDOR[pathname])
    res.writeHead(200, { 'content-type': TYPES[extname(file)], 'cache-control': 'max-age=86400', ...SECURITY_HEADERS })
    return res.end(await readFile(file))
  }
  const pub = join(APP_DIR, 'public')
  const file = resolve(pub, '.' + (pathname === '/' ? '/index.html' : pathname))
  if (!file.startsWith(pub + sep)) return send(res, 404, 'not found')
  try {
    const data = await readFile(file)
    const host = String(req.headers.host ?? '').replace(/[^\w.:-]/g, '')
    const csp = SECURITY_HEADERS['content-security-policy'].replace("connect-src 'self'", `connect-src 'self' wss://${host} ws://${host}`)
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache', ...SECURITY_HEADERS, 'content-security-policy': csp })
    res.end(data)
  } catch {
    send(res, 404, 'not found')
  }
}

/* Raw files from the workspace, so the viewer can show HTML pages, images, PDFs and video (e.g. a report Claude wrote).
   Same rules as /api/file: inside the workspace roots only, and only when Homebase is unlocked.
   Everything except PDFs is served with a CSP sandbox: an HTML file runs in an opaque origin, so its scripts work
   but it can't read Homebase's cookies or call its API. (Chrome refuses to show PDFs in sandboxed frames; a PDF can't script us.) */
const FILE_TYPES = {
  ...TYPES, '.htm': 'text/html; charset=utf-8', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.avif': 'image/avif', '.ico': 'image/x-icon',
  '.pdf': 'application/pdf', '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4',
  '.json': 'application/json; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8', '.csv': 'text/plain; charset=utf-8', '.log': 'text/plain; charset=utf-8',
  '.woff': 'font/woff', '.ttf': 'font/ttf', '.otf': 'font/otf', '.mjs': 'text/javascript; charset=utf-8',
}
const FILE_SANDBOX = "sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox allow-downloads allow-modals allow-forms; default-src * data: blob: 'unsafe-inline' 'unsafe-eval'; frame-ancestors 'self'"
async function serveFile(req, res, url) {
  if (!unlocked(req)) return send(res, 401, 'locked')
  let p
  try { p = decodeURIComponent(url.pathname.slice('/files'.length)) } catch { return send(res, 400, 'bad path') }
  if (p.startsWith('/~/')) p = p.slice(1)
  const file = await insideRoots(p)
  const st = await stat(file)
  if (!st.isFile()) throw httpErr(400, 'not a file')
  const type = FILE_TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream'
  res.writeHead(200, {
    'content-type': type, 'content-length': st.size, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer',
    'content-security-policy': type === 'application/pdf' ? "frame-ancestors 'self'" : FILE_SANDBOX,
    ...(type === 'application/octet-stream' ? { 'content-disposition': 'attachment' } : {}),
  })
  createReadStream(file).pipe(res)
}

async function listProjects() {
  const out = []
  for (const root of ROOTS) {
    for (const d of await readdir(root, { withFileTypes: true })) {
      if (!d.isDirectory() || d.name.startsWith('.')) continue
      const p = join(root, d.name)
      const st = await stat(p).catch(() => null)
      if (st) out.push({ name: d.name, path: p, root, mtime: st.mtimeMs })
    }
  }
  return out.sort((a, b) => b.mtime - a.mtime)
}

async function listDir(p) {
  const dir = await insideRoots(p)
  const entries = await readdir(dir, { withFileTypes: true })
  const items = []
  for (const e of entries) {
    if (e.name === '.DS_Store') continue
    const full = join(dir, e.name)
    const isDir = e.isDirectory() || (e.isSymbolicLink() && (await stat(full).catch(() => null))?.isDirectory())
    items.push({ name: e.name, path: full, dir: Boolean(isDir), dim: HIDDEN.has(e.name) || e.name.startsWith('.') })
  }
  return items.sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name) : a.dir ? -1 : 1))
}

async function readTextFile(p) {
  const file = await insideRoots(p)
  const st = await stat(file)
  if (!st.isFile()) throw httpErr(400, 'not a file')
  const LIMIT = 512 * 1024
  const fh = await open(file, 'r')
  try {
    const buf = Buffer.alloc(Math.min(st.size, LIMIT))
    await fh.read(buf, 0, buf.length, 0)
    if (buf.includes(0)) return { path: file, size: st.size, binary: true }
    return { path: file, size: st.size, truncated: st.size > LIMIT, text: buf.toString('utf8') }
  } finally { await fh.close() }
}

function sessionOr404(id) {
  const s = manager.get(id)
  if (!s) throw httpErr(404, 'no such session')
  return s
}

async function api(req, res, url) {
  const { pathname } = url
  const method = req.method
  if (method !== 'GET' && method !== 'HEAD') {
    const bad = checkMutation(req, pathname === '/api/transcribe' ? 'audio/' : 'application/json')
    if (bad) throw httpErr(403, bad)
  }

  // ---- Face ID / Touch ID lock: these work while locked ----
  if (pathname === '/api/lock/status' && method === 'GET') {
    return send(res, 200, { enabled: lock.state.enabled, unlocked: unlocked(req), local: req.who === 'local', who: req.who, deviceIds: lock.state.credentials.map(c => c.id) })
  }
  if (pathname === '/api/lock/challenge' && method === 'POST') return send(res, 200, { challenge: lock.challenge() })
  if (pathname === '/api/lock/unlock' && method === 'POST') {
    try { lock.verifyAssertion(req, await readJson(req)) } catch (e) { throw httpErr(401, e.message) }
    return send(res, 200, { ok: true }, { 'set-cookie': lock.cookieFor() })
  }
  if (pathname === '/api/lock/lock' && method === 'POST') return send(res, 200, { ok: true }, { 'set-cookie': lock.clearCookie() })
  if (!unlocked(req)) return send(res, 401, { error: 'locked', locked: true })
  // Wi-Fi devices can use Homebase but not change its security settings (lock, devices, Wi-Fi access itself).
  if (req.wifi && pathname.startsWith('/api/admin') && method !== 'GET') throw httpErr(403, 'Change settings from your Mac or over Tailscale.')
  if (pathname === '/api/admin/wifi' && method === 'POST') {
    const b = await readJson(req)
    if (b.rotate) lan.rotate()
    if (b.enabled !== undefined) lan.setEnabled(b.enabled)
    await syncLan()
    return send(res, 200, lan.publicState(true))
  }

  // ---- admin ----
  if (pathname === '/api/admin' && method === 'GET') {
    return send(res, 200, { ...lock.publicState(), who: req.who, wifiDevice: Boolean(req.wifi), roots: ROOTS, sessions: manager.list().length, allowedUsers: process.env.TAILSCALE_ALLOWED_USERS || '', wifi: lan.publicState(!req.wifi) })
  }
  if (pathname === '/api/admin/devices' && method === 'POST') {
    try { lock.register(req, await readJson(req)) } catch (e) { throw httpErr(400, e.message) }
    return send(res, 200, lock.publicState(), { 'set-cookie': lock.cookieFor() })
  }
  if (pathname === '/api/admin/devices/remove' && method === 'POST') { lock.removeDevice(String((await readJson(req)).id)); return send(res, 200, lock.publicState()) }
  if (pathname === '/api/admin/lock' && method === 'POST') {
    const b = await readJson(req)
    try {
      if (b.timeoutHours !== undefined) lock.setTimeout(b.timeoutHours)
      if (b.enabled !== undefined) lock.setEnabled(b.enabled)
    } catch (e) { throw httpErr(400, e.message) }
    return send(res, 200, lock.publicState(), lock.state.enabled ? { 'set-cookie': lock.cookieFor() } : {})
  }
  if (pathname === '/api/admin/end-all' && method === 'POST') { for (const x of manager.list()) manager.close(x.id); terminals.closeAll(); return send(res, 200, { ok: true }) }

  if (method === 'GET' && pathname === '/api/meta') return send(res, 200, { roots: ROOTS, who: req.who })

  // ---- terminals ----
  if (method === 'GET' && pathname === '/api/programs') return send(res, 200, availablePrograms())
  if (pathname === '/api/terminals') {
    if (method === 'GET') return send(res, 200, terminals.list())
    if (method === 'POST') {
      const b = await readJson(req)
      const cwd = await insideRoots(b.cwd)
      const t = terminals.create({ cwd, program: String(b.program || 'shell'), command: b.command ? String(b.command).slice(0, 2000) : undefined, title: b.title ? String(b.title).slice(0, 60) : undefined, cols: Number(b.cols) || 100, rows: Number(b.rows) || 30 })
      return send(res, 201, t.summary())
    }
  }
  const tm = pathname.match(/^\/api\/terminals\/([0-9a-f-]{36})(?:\/(\w+))?$/)
  if (tm) {
    const t = terminals.get(tm[1])
    if (!t) throw httpErr(404, 'no such terminal')
    if (!tm[2] && method === 'DELETE') { notPinned('term', t.id); terminals.close(t.id); return send(res, 200, { ok: true }) }
    if (tm[2] === 'rename' && method === 'POST') { t.title = String((await readJson(req)).title || t.title).slice(0, 60); return send(res, 200, t.summary()) }
    if (tm[2] === 'viewed' && method === 'POST') { t.markViewed(); return send(res, 200, t.summary()) }
    throw httpErr(405, 'method not allowed')
  }

  // ---- pinned sessions ----
  if (pathname === '/api/pins') {
    if (method === 'GET') return send(res, 200, pins.list())
    if (method === 'POST') {
      const b = await readJson(req)
      if (!pins.add(b.kind === 'chat' ? 'chat' : 'term', String(b.ref))) throw httpErr(404, 'that session is not running')
      return send(res, 201, pins.list())
    }
  }
  const pm = pathname.match(/^\/api\/pins\/([0-9a-f-]{36})(\/open)?$/)
  if (pm) {
    const pin = pins.pins.find(p => p.id === pm[1])
    if (!pin) throw httpErr(404, 'no longer pinned')
    if (!pm[2] && method === 'DELETE') { pins.remove(pin.id); return send(res, 200, pins.list()) }
    if (pm[2] && method === 'POST') {
      await insideRoots(pin.cwd).catch(e => { throw e.status === 404 ? httpErr(404, `The folder ${pin.cwd} no longer exists.`) : e })
      const x = pins.open(pin)
      return send(res, 200, { kind: pin.kind, session: x.summary(), pins: pins.list() })
    }
    throw httpErr(405, 'method not allowed')
  }

  // ---- git: changes, diffs, worktrees ----
  if (method === 'GET' && pathname === '/api/git/status') return send(res, 200, await Git.status(await insideRoots(url.searchParams.get('path'))))
  if (method === 'GET' && pathname === '/api/git/diff') return send(res, 200, await Git.diff(await insideRoots(url.searchParams.get('path')), String(url.searchParams.get('file') || '')))
  if (method === 'GET' && pathname === '/api/git/worktrees') return send(res, 200, await Git.worktrees(await insideRoots(url.searchParams.get('path'))))
  if (method === 'POST' && pathname === '/api/git/worktree') {
    const b = await readJson(req)
    const cwd = await insideRoots(b.cwd)
    let root = null
    for (const r of ROOTS) { const rr = await realpath(r); if ((cwd === rr || cwd.startsWith(rr + sep)) && (!root || rr.length > root.length)) root = rr }
    const branch = String(b.branch || '').trim()
    const base = b.base ? String(b.base).trim() : undefined
    if (base && !/^[\w][\w./-]{0,80}$/.test(base)) throw httpErr(400, 'bad base ref')
    return send(res, 201, await Git.addWorktree(cwd, branch, base, root))
  }
  if (method === 'POST' && pathname === '/api/git/worktree/remove') {
    const b = await readJson(req)
    const path = await insideRoots(b.path)
    for (const t of terminals.list()) if (t.cwd === path || t.cwd.startsWith(path + sep)) terminals.close(t.id)
    const removed = await Git.removeWorktree(path, Boolean(b.force))
    pins.removeUnder(path)
    return send(res, 200, removed)
  }

  // ---- layout (spaces, tabs, splits) ----
  if (pathname === '/api/layout') {
    if (method === 'GET') {
      try { return send(res, 200, JSON.parse(await readFile(LAYOUT_FILE, 'utf8'))) } catch { return send(res, 200, { spaces: [] }) }
    }
    if (method === 'PUT') {
      const b = await readJson(req)
      if (!Array.isArray(b.spaces)) throw httpErr(400, 'spaces required')
      const text = JSON.stringify(b)
      if (text.length > 300_000) throw httpErr(413, 'layout too large')
      await writeFileAsync(LAYOUT_FILE, text)
      return send(res, 200, { ok: true })
    }
  }

  // ---- one stream of every agent's status, for the inbox and notifications ----
  if (method === 'GET' && pathname === '/api/events') {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive', 'x-accel-buffering': 'no' })
    let last = ''
    const tick = () => {
      const snap = JSON.stringify({ type: 'agents', terminals: terminals.list(), sessions: manager.list(), pins: pins.list() })
      if (snap !== last) { last = snap; res.write(`data: ${snap}\n\n`) }
    }
    tick()
    const iv = setInterval(tick, 1000)
    const ping = setInterval(() => res.write(': ping\n\n'), 20000)
    req.on('close', () => { clearInterval(iv); clearInterval(ping) })
    return
  }
  if (method === 'GET' && pathname === '/api/projects') return send(res, 200, await listProjects())
  if (method === 'GET' && pathname === '/api/tree') return send(res, 200, await listDir(url.searchParams.get('path')))
  if (method === 'GET' && pathname === '/api/file') return send(res, 200, await readTextFile(url.searchParams.get('path')))
  if (method === 'GET' && pathname === '/api/prompt-history') {
    const raw = url.searchParams.get('path')
    const dir = await insideRoots(raw)
    const paths = [dir, resolve(expand(raw))]
    // projects that moved keep their CLI history: ~/code/app also reads what was typed in <former root>/app
    for (const r of ROOTS) {
      const rr = await realpath(r).catch(() => r)
      if (dir.startsWith(rr + sep)) for (const f of FORMER_ROOTS) paths.push(join(f, dir.slice(rr.length + 1)))
    }
    return send(res, 200, await prompts.list(paths))
  }
  if (method === 'GET' && pathname === '/api/history') {
    const dir = await insideRoots(url.searchParams.get('path'))
    return send(res, 200, await manager.history(dir))
  }

  if (method === 'GET' && pathname === '/api/all-sessions') {
    // Every session you could pick as context: live ones here, plus past ones from any project in the workspace.
    const live = manager.list()
    const liveIds = new Set(live.map(s => s.sdkSessionId).filter(Boolean))
    const past = []
    for (const p of await manager.history(undefined, 150)) {
      if (liveIds.has(p.sessionId) || !p.cwd) continue
      try { await insideRoots(p.cwd); past.push({ ...p, app: appSessions.has(p.sessionId) }) } catch {}
    }
    return send(res, 200, { live, past })
  }
  if (method === 'POST' && pathname === '/api/transcribe') {
    const chunks = []
    let size = 0
    for await (const c of req) { size += c.length; if (size > 25_000_000) throw httpErr(413, 'recording too long'); chunks.push(c) }
    return send(res, 200, { text: await transcribe(Buffer.concat(chunks), String(req.headers['content-type'])) })
  }

  if (pathname === '/api/sessions') {
    if (method === 'GET') return send(res, 200, manager.list())
    if (method === 'POST') {
      const b = await readJson(req)
      const cwd = await insideRoots(b.cwd)
      if (!(await stat(cwd)).isDirectory()) throw httpErr(400, 'cwd must be a folder')
      const s = manager.create({ cwd, model: b.model, permissionMode: b.permissionMode, resume: b.resume, fork: b.fork, title: b.title })
      pins.adopt(s)
      return send(res, 201, s.summary())
    }
  }

  const m = pathname.match(/^\/api\/sessions\/([0-9a-f-]{36})(?:\/(\w+))?$/)
  if (m) {
    const s = sessionOr404(m[1])
    const action = m[2]
    if (!action && method === 'DELETE') { notPinned('chat', s.id); manager.close(s.id); return send(res, 200, { ok: true }) }
    if (action === 'events' && method === 'GET') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive', 'x-accel-buffering': 'no' })
      const after = Number(url.searchParams.get('after') || 0)
      res.write(`data: ${JSON.stringify({ type: 'cw_hello', summary: s.summary(), init: s.init, catalog: s.catalog ?? null })}\n\n`)
      for (const ev of s.events) if (ev.seq > after) res.write(`data: ${JSON.stringify(ev)}\n\n`)
      s.clients.add(res)
      const ping = setInterval(() => res.write(': ping\n\n'), 20000)
      req.on('close', () => { clearInterval(ping); s.clients.delete(res) })
      return
    }
    if (method !== 'POST') throw httpErr(405, 'method not allowed')
    const b = await readJson(req, action === 'message' ? 48_000_000 : undefined)
    if (action === 'message') {
      const text = String(b.text ?? '').trim()
      const images = []
      for (const im of Array.isArray(b.images) ? b.images : []) {
        const mediaType = String(im?.mediaType || '')
        const data = String(im?.data || '')
        if (!IMAGE_TYPES.has(mediaType)) throw httpErr(400, `unsupported image type ${mediaType || '(none)'}: use PNG, JPEG, GIF or WebP`)
        if (!data || data.length > 5 * 1024 * 1024 || !/^[A-Za-z0-9+/]+=*$/.test(data)) throw httpErr(400, 'image too large or not valid (5 MB each at most)')
        images.push({ mediaType, data })
      }
      if (images.length > 10) throw httpErr(400, 'at most 10 images per message')
      if (!text && !images.length) throw httpErr(400, 'empty message')
      const refs = []
      for (const r of (Array.isArray(b.refs) ? b.refs : []).slice(0, 4)) {
        const dir = r.cwd ? await insideRoots(r.cwd) : undefined
        refs.push({ title: String(r.title || r.sessionId).slice(0, 80), cwd: dir, text: await sessionTranscript(String(r.sessionId), dir) })
      }
      s.send(text, refs, images)
      if (text) prompts.add(s.cwd, text, s.sdkSessionId).catch(e => console.error('prompt history:', e.message))
      return send(res, 200, { ok: true })
    }
    if (action === 'permission') {
      if (!s.answerPermission(String(b.reqId), b)) throw httpErr(404, 'no such pending request')
      return send(res, 200, { ok: true })
    }
    if (action === 'interrupt') { await s.interrupt(); return send(res, 200, { ok: true }) }
    if (action === 'mode') { await s.setMode(String(b.mode)); return send(res, 200, s.summary()) }
    if (action === 'model') { await s.setModel(b.model ? String(b.model) : ''); return send(res, 200, s.summary()) }
    if (action === 'rename') { s.title = String(b.title ?? '').slice(0, 80) || s.title; s.setStatus(s.status); return send(res, 200, s.summary()) }
  }
  throw httpErr(404, 'unknown endpoint')
}

async function handle(req, res) {
  const url = new URL(req.url ?? '/', 'http://localhost')
  try {
    if (url.pathname.startsWith('/api/')) return await api(req, res, url)
    if (req.method !== 'GET') return send(res, 405, 'method not allowed')
    if (url.pathname.startsWith('/files/')) return await serveFile(req, res, url)
    return await serveStatic(req, res, url.pathname)
  } catch (e) {
    const status = e.status ?? 500
    if (status === 500) console.error(e)
    if (!res.headersSent) send(res, status, { error: e.message ?? String(e) })
  }
}

// Main entrance: this Mac (localhost) and Tailscale Serve. Listens on 127.0.0.1 only.
const server = http.createServer((req, res) => {
  const access = checkAccess(req)
  if (!access.ok) return send(res, 403, access.reason)
  req.who = access.who
  return handle(req, res)
})

// Wi-Fi entrance (opt-in, see server/lan.mjs): its own port on the local network; requests are never "local".
const PAIR_HEADERS = { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer',
  'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'" }
const lanServer = http.createServer(async (req, res) => {
  if (!lan.state.enabled) return send(res, 404, 'not found')
  const url = new URL(req.url ?? '/', 'http://localhost')
  if (url.pathname === '/wifi/pair' && req.method === 'POST') {
    let body = ''
    for await (const c of req) { body += c; if (body.length > 2000) return send(res, 413, 'too long') }
    const r = lan.pair(req.socket.remoteAddress, new URLSearchParams(body).get('code'), req.headers['user-agent'])
    if (r.cookie) { res.writeHead(303, { location: '/', 'set-cookie': r.cookie, 'cache-control': 'no-store' }); return res.end() }
    res.writeHead(r.wait ? 429 : 401, PAIR_HEADERS); return res.end(pairPage(r.error))
  }
  const dev = lan.deviceFor(req)
  if (!dev) {
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/files/')) return send(res, 401, { error: 'Pair this device first.' })
    res.writeHead(200, PAIR_HEADERS); return res.end(pairPage())
  }
  req.who = `${dev.name} on Wi-Fi`
  req.wifi = true
  return handle(req, res)
})
async function syncLan() {
  if (lan.state.enabled && !lanServer.listening) {
    await new Promise(ok => { lanServer.once('error', e => { console.error('Wi-Fi access could not start:', e.message); ok() }); lanServer.listen(lan.state.port, '0.0.0.0', ok) })
    if (lanServer.listening) console.log(`Wi-Fi access on ${lan.urls().join(', ')}`)
  } else if (!lan.state.enabled && lanServer.listening) {
    await new Promise(ok => { lanServer.close(() => ok()); lanServer.closeAllConnections() })
    console.log('Wi-Fi access off')
  }
}

// Terminal I/O over WebSocket: same access rules as everything else, plus a same-origin check.
const wss = new WebSocketServer({ noServer: true, maxPayload: 1_000_000 })
function upgrade(identify) {
  return (req, socket, head) => {
    const deny = code => { socket.write(`HTTP/1.1 ${code} Forbidden\r\n\r\n`); socket.destroy() }
    if (!identify(req)) return deny(403)
    if (!unlocked(req)) return deny(401)
    try { if (req.headers.origin && new URL(req.headers.origin).host !== req.headers.host) return deny(403) } catch { return deny(403) }
    const m = (req.url || '').match(/^\/ws\/terminal\/([0-9a-f-]{36})$/)
    const t = m && terminals.get(m[1])
    if (!t) return deny(404)
    wss.handleUpgrade(req, socket, head, ws => t.attach(ws))
  }
}
server.on('upgrade', upgrade(req => { const a = checkAccess(req); if (!a.ok) return false; req.who = a.who; return true }))
lanServer.on('upgrade', upgrade(req => { const d = lan.state.enabled && lan.deviceFor(req); if (!d) return false; req.who = `${d.name} on Wi-Fi`; req.wifi = true; return true }))

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Homebase running at http://localhost:${PORT}`)
  console.log(`Workspace roots: ${ROOTS.join(', ')}`)
  syncLan()
})

const shutdown = () => { pins.list(); for (const s of manager.list()) manager.close(s.id); terminals.closeAll(); process.exit(0) }
process.on('SIGTERM', shutdown)
process.on('SIGINT', shutdown)
