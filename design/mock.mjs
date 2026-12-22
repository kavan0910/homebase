// Design preview server: the real Homebase front end from this worktree, with fictional data.
// Extends the promo mock with terminal panes (scenes "work" and "term") so the session UI can be designed and tested.
// usage: MOCK_PORT=4199 node design/mock.mjs   then set the `scene` cookie: home, split, deep, phone, work, term, recent,
//        limited, limited-open, limited-unknown (usage-limit pause), stress (worst-case data)
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { join, extname, resolve, sep, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { homedir } from 'node:os'
import { WebSocketServer } from 'ws'
import { scene as baseScene, NOW } from '../../homebase-promo/capture/fixtures.mjs'

const APP = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const PORT = Number(process.env.MOCK_PORT) || 4199
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' }
const VENDOR = { '/vendor/xterm.js': 'node_modules/@xterm/xterm/lib/xterm.js', '/vendor/xterm.css': 'node_modules/@xterm/xterm/css/xterm.css', '/vendor/addon-fit.js': 'node_modules/@xterm/addon-fit/lib/addon-fit.js' }
const ROOT = '/Users/maya/Code'
const json = (res, body) => { res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)) }

const E = '5e103254-0000-4000-8000-000000000005'
const term = (id, title, command) => ({ id, kind: 'terminal', cwd: `${ROOT}/atlas-api`, program: 'shell', command, title, status: 'running', createdAt: NOW - 9 * 60e3, lastOutputAt: NOW - 4e3, exitCode: null })
const ESC = '\x1b['
const OUTPUT = {
  'term-dev': [
    `${ESC}2m~/Code/atlas-api${ESC}0m ${ESC}36mmain${ESC}0m ${ESC}1m❯${ESC}0m npm run dev\r\n\r\n`,
    `> atlas-api@2.3.0 dev\r\n> tsx watch src/server.ts\r\n\r\n`,
    `${ESC}32m✔${ESC}0m database connected ${ESC}2m(postgres://localhost:5432/atlas)${ESC}0m\r\n`,
    `${ESC}32m✔${ESC}0m rate limiter ready ${ESC}2m100 req/min per key${ESC}0m\r\n`,
    `${ESC}1m${ESC}34m➜${ESC}0m  listening on ${ESC}1mhttp://localhost:3000${ESC}0m\r\n\r\n`,
    `${ESC}2m10:28:41${ESC}0m ${ESC}32mGET${ESC}0m  /v1/projects        ${ESC}32m200${ESC}0m  ${ESC}2m14ms${ESC}0m\r\n`,
    `${ESC}2m10:28:43${ESC}0m ${ESC}32mGET${ESC}0m  /v1/projects/42     ${ESC}32m200${ESC}0m  ${ESC}2m9ms${ESC}0m\r\n`,
    `${ESC}2m10:29:02${ESC}0m ${ESC}33mPOST${ESC}0m /v1/projects        ${ESC}32m201${ESC}0m  ${ESC}2m31ms${ESC}0m\r\n`,
    `${ESC}2m10:29:30${ESC}0m ${ESC}32mGET${ESC}0m  /v1/projects        ${ESC}31m429${ESC}0m  ${ESC}2m2ms${ESC}0m  ${ESC}33mrate_limited key=demo-key retry-after=21s${ESC}0m\r\n`,
    `${ESC}2m10:30:01${ESC}0m ${ESC}36m↻${ESC}0m  src/middleware/rateLimit.ts changed, restarting…\r\n`,
    `${ESC}32m✔${ESC}0m rate limiter ready ${ESC}2m100 req/min per key${ESC}0m\r\n`,
  ].join(''),
  'term-test': [
    `${ESC}2m~/Code/atlas-api${ESC}0m ${ESC}36mmain${ESC}0m ${ESC}1m❯${ESC}0m npx vitest rate-limit\r\n\r\n`,
    ` ${ESC}1m${ESC}46m${ESC}30m RUN ${ESC}0m ${ESC}36mv2.1.4${ESC}0m ${ESC}2m~/Code/atlas-api${ESC}0m\r\n\r\n`,
    ` ${ESC}32m✓${ESC}0m test/rateLimit.test.ts ${ESC}2m(9 tests)${ESC}0m ${ESC}33m38ms${ESC}0m\r\n`,
    `   ${ESC}32m✓${ESC}0m allows 100 requests per minute\r\n   ${ESC}32m✓${ESC}0m returns 429 with Retry-After\r\n   ${ESC}32m✓${ESC}0m handles key rotation\r\n   ${ESC}32m✓${ESC}0m survives clock skew\r\n\r\n`,
    ` ${ESC}2mTest Files${ESC}0m  ${ESC}1m${ESC}32m1 passed${ESC}0m ${ESC}2m(1)${ESC}0m\r\n ${ESC}2m     Tests${ESC}0m  ${ESC}1m${ESC}32m9 passed${ESC}0m ${ESC}2m(9)${ESC}0m\r\n ${ESC}2m  Duration${ESC}0m  412ms\r\n\r\n`,
    ` ${ESC}1m${ESC}42m${ESC}30m PASS ${ESC}0m ${ESC}32mWaiting for file changes...${ESC}0m\r\n`,
    `       ${ESC}2mpress ${ESC}0m${ESC}1mh${ESC}0m${ESC}2m to show help, ${ESC}0m${ESC}1mq${ESC}0m${ESC}2m to quit${ESC}0m\r\n`,
  ].join(''),
}

function scene(name) {
  if (name === 'work') {
    const S = baseScene('deep')
    S.terminals = [term('term-dev', 'dev server', 'npm run dev'), term('term-test', 'tests', 'npx vitest rate-limit')]
    const cp = (id, ref, title) => ({ t: 'pane', id, kind: 'chat', ref, cwd: `${ROOT}/atlas-api`, title })
    const tp = (id, ref, title) => ({ t: 'pane', id, kind: 'term', ref, cwd: `${ROOT}/atlas-api`, title })
    S.layout = { activeSpace: 'sp-atlas-api', spaces: [{ id: 'sp-atlas-api', cwd: `${ROOT}/atlas-api`, name: 'atlas-api', activeTab: 't1', tabs: [
      { id: 't1', name: 'Main', focus: 'p1', root: { t: 'split', dir: 'h', ratio: 0.58, a: cp('p1', E, 'Ship the rate limiter'), b: { t: 'split', dir: 'v', ratio: 0.55, a: tp('p2', 'term-dev', 'dev server'), b: tp('p3', 'term-test', 'tests') } } },
      { id: 't2', name: 'Docs', focus: 'p4', root: tp('p4', 'term-test', 'tests') },
    ] }] }
    return S
  }
  if (name === 'term') {
    const S = baseScene('recent')
    S.terminals = [term('term-dev', 'dev server', 'npm run dev')]
    S.layout = { activeSpace: 'sp-atlas-api', spaces: [{ id: 'sp-atlas-api', cwd: `${ROOT}/atlas-api`, name: 'atlas-api', activeTab: 't1', tabs: [{ id: 't1', name: 'Main', focus: 'p1', root: { t: 'pane', id: 'p1', kind: 'term', ref: 'term-dev', cwd: `${ROOT}/atlas-api`, title: 'dev server' } }] }] }
    return S
  }
  if (name === 'limited' || name === 'limited-open' || name === 'limited-unknown') return limitedScene(name)
  if (name === 'stress') return stressScene()
  return { terminals: [], ...baseScene(name) }
}

/* ---------- usage-limit pause: status 'limited', summary.limitedUntil / summary.held, and a cw_limit event ---------- */
const L = '6f214365-0000-4000-8000-000000000006'
let tn = 0
const say = text => ({ type: 'assistant', message: { content: [{ type: 'text', text }] }, history: true })
const ask = text => ({ type: 'user', message: { role: 'user', content: text }, history: true })
const step = (name, input, result) => {
  const id = `toolu_l${++tn}`
  const out = [{ type: 'assistant', message: { content: [{ type: 'tool_use', id, name, input }] }, history: true }]
  if (result !== undefined) out.push({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content: result }] }, history: true })
  return out
}
function limitedScene(name) {
  tn = 0
  const S = { terminals: [], ...baseScene('home') }
  const until = name === 'limited-unknown' ? null : NOW + 72 * 60e3
  S.sessions.push({ id: L, title: 'Refactor billing webhooks', cwd: `${ROOT}/lumen-app`, status: 'limited', model: 'claude-opus-5-5', permissionMode: 'default', sdkSessionId: 'sdk-6f214365', createdAt: NOW - 55 * 60e3, pending: 0, costUsd: 1.21, limitedUntil: until, held: 2 })
  S.events[L] = [
    ask('Move the Stripe webhook handlers into one module and make them idempotent.'),
    ...step('Grep', { pattern: 'stripe.webhooks', path: `${ROOT}/lumen-app/src` }, 'src/api/webhooks.ts\nsrc/api/billing/hooks.ts'),
    ...step('Read', { file_path: `${ROOT}/lumen-app/src/api/webhooks.ts` }, 'export async function handle(req) {…}'),
    ...step('Read', { file_path: `${ROOT}/lumen-app/src/api/billing/hooks.ts` }, '…'),
    ...step('Write', { file_path: `${ROOT}/lumen-app/src/billing/webhooks.ts`, content: '…' }, 'File created.'),
    ...step('Edit', { file_path: `${ROOT}/lumen-app/src/api/webhooks.ts`, old_string: 'export async function handle(req) {', new_string: 'export { handle } from "../billing/webhooks"' }, 'The file was updated.'),
    ...step('Bash', { command: 'npm test -- billing' }, ' ✓ dedupes a replayed event (8 ms)\n ✓ ignores unknown event types (2 ms)\n\n Tests  14 passed (14)'),
    say('The handlers now live in `src/billing/webhooks.ts` and skip events they have already processed. Next I\'ll remove the old file.'),
    { type: 'cw_limit', until, held: 0, resuming: false, history: true },
    { type: 'user', message: { role: 'user', content: 'Also add a retry for the 502s from Stripe.' }, history: true },
    { type: 'user', message: { role: 'user', content: 'And keep the old route working until Friday.' }, history: true },
  ]
  if (name === 'limited-open') S.layout = { activeSpace: 'sp-lumen-app', spaces: [{ id: 'sp-lumen-app', cwd: `${ROOT}/lumen-app`, name: 'lumen-app', activeTab: 't1', tabs: [{ id: 't1', name: 'Main', focus: 'p1', root: { t: 'pane', id: 'p1', kind: 'chat', ref: L, cwd: `${ROOT}/lumen-app`, title: 'Refactor billing webhooks' } }] }] }
  return S
}

/* ---------- worst case: long names, a long command, many sessions, every status ---------- */
function stressScene() {
  tn = 0
  const S = { terminals: [term('term-dev', 'dev server for the customer analytics platform monorepo', 'npm run dev --workspace=@acme/customer-analytics-platform -- --port 3000 --inspect')], ...baseScene('recent') }
  const P = n => `${ROOT}/${n}`
  const mk = (i, title, proj, status, extra = {}) => ({ id: `7a00000${i}-0000-4000-8000-00000000000${i}`, title, cwd: P(proj), status, model: 'claude-opus-5-5', permissionMode: 'default', sdkSessionId: `sdk-7a${i}`, createdAt: NOW - (10 + i) * 60e3, pending: 0, costUsd: 0.4, ...extra })
  const long = 'Investigate why the nightly export to the partner SFTP server silently skips files larger than two gigabytes on Sundays'
  S.sessions = [
    mk(1, long, 'customer-analytics-platform-monorepo', 'idle', { pending: 1 }),
    mk(2, 'Ünïcødé façade — 日本語のテスト 🚀', 'atlas-api', 'running'),
    mk(3, 'x', 'pine-cli', 'running'),
    mk(4, 'Rotate the staging database credentials', 'atlas-api', 'idle', { pending: 1 }),
    mk(5, 'Upgrade every dependency to the latest major version', 'nova-site', 'limited', { limitedUntil: null, held: 14 }),
    mk(6, 'Write the 2026 security review', 'harbor-docs', 'error'),
    mk(7, 'Tidy up README', 'orbit-ml', 'idle'),
    mk(8, 'Profile the image pipeline again', 'orbit-ml', 'starting'),
  ]
  const cmd = 'rsync -avz --partial --progress --exclude "*.tmp" --exclude "node_modules" ./exports/2026-11-20/ partner@sftp.example.net:/inbound/acme/customer-analytics/very/deep/folder/structure/ && ./scripts/notify --channel ops --message "export done"'
  S.events = {
    [S.sessions[0].id]: [ask(long), ...Array.from({ length: 40 }, (_, k) => step(['Read', 'Grep', 'Bash', 'Edit'][k % 4], k % 4 === 2 ? { command: 'ls -la exports' } : { file_path: P('customer-analytics-platform-monorepo/src/export.ts'), pattern: 'size', old_string: 'a', new_string: 'b' }, 'ok')).flat(), { type: 'cw_permission', reqId: 'req-long', toolName: 'Bash', input: { command: cmd }, description: 'Copy the export to the partner server and post to #ops', canAlways: true }],
    [S.sessions[3].id]: [ask('Rotate the staging database credentials'), { type: 'cw_permission', reqId: 'req-q', toolName: 'AskUserQuestion', input: { questions: [{ question: 'Which environment should I rotate first?', options: [{ label: 'Staging', description: 'Safe to break' }, { label: 'Preview', description: 'Used by the design team' }] }] } }],
    [S.sessions[1].id]: [ask('Ünïcødé'), ...step('Read', { file_path: P('atlas-api/src/i18n.ts') })],
  }
  return S
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x')
  const p = url.pathname
  const S = scene((req.headers.cookie || '').match(/scene=([\w-]+)/)?.[1] || 'home')
  try {
    if (p.startsWith('/api/')) {
      if (req.method !== 'GET') { req.resume(); return json(res, { ok: true }) }
      if (p === '/api/lock/status') return json(res, { unlocked: true, enabled: false })
      if (p === '/api/meta') return json(res, { roots: [ROOT], who: 'maya' })
      if (p === '/api/admin') return json(res, { devices: [{ id: 'dev-1', name: 'iPhone', createdAt: NOW - 9 * 864e5, lastUsedAt: NOW - 3600e3 }], enabled: true, timeoutHours: 12, who: 'maya@example.com', allowedUsers: 'maya@example.com', roots: [ROOT], wifiDevice: false, wifi: { enabled: true, port: 4181, urls: ['http://192.0.2.10:4181'], code: '4821 0937', devices: [{ name: 'iPad', ip: '192.0.2.24', addedAt: NOW - 3 * 864e5, lastSeenAt: NOW - 2 * 3600e3 }] } })
      if (p === '/api/projects') return json(res, S.projects)
      if (p === '/api/sessions') return json(res, S.sessions)
      if (p === '/api/all-sessions') return json(res, { live: S.sessions, past: S.past })
      if (p === '/api/layout') return json(res, S.layout)
      if (p === '/api/terminals') return json(res, S.terminals)
      if (p === '/api/programs') return json(res, [])
      if (p === '/api/tree') { const base = url.searchParams.get('path') || ROOT; return json(res, [['src', true], ['test', true], ['node_modules', true, true], ['README.md'], ['package.json'], ['tsconfig.json']].map(([name, dir, dim]) => ({ name, path: `${base}/${name}`, dir: Boolean(dir), dim: Boolean(dim) }))) }
      if (p.startsWith('/api/git/')) return json(res, p.endsWith('worktrees') ? [] : { files: [], branch: 'main' })
      if (p === '/api/events') {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' })
        res.write(`data: ${JSON.stringify({ type: 'agents', terminals: S.terminals, sessions: S.sessions })}\n\n`)
        return
      }
      const m = p.match(/^\/api\/sessions\/([0-9a-f-]{36})\/events$/)
      if (m) {
        const summary = S.sessions.find(s => s.id === m[1])
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' })
        let seq = 0
        const send = ev => res.write(`data: ${JSON.stringify({ ...ev, seq: ++seq })}\n\n`)
        send({ type: 'cw_hello', summary })
        for (const ev of S.events[m[1]] || []) send(ev)
        return
      }
      return json(res, {})
    }
    const file = VENDOR[p] ? join(APP, VENDOR[p]) : resolve(join(APP, 'public'), '.' + (p === '/' ? '/index.html' : p))
    if (!VENDOR[p] && !file.startsWith(join(APP, 'public') + sep)) { res.writeHead(404); return res.end() }
    const data = await readFile(file)
    res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' })
    res.end(data)
  } catch (e) { res.writeHead(404); res.end(String(e.message)) }
})
const wss = new WebSocketServer({ noServer: true })
server.on('upgrade', (req, sock, head) => {
  const id = req.url.match(/^\/ws\/terminal\/([\w-]+)/)?.[1]
  if (!id) return sock.destroy()
  wss.handleUpgrade(req, sock, head, ws => { ws.send(OUTPUT[id] || ''); ws.on('message', () => {}) })
})
server.listen(PORT, '127.0.0.1', () => console.log(`design mock on http://127.0.0.1:${PORT}`))
