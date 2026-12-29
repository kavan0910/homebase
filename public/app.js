'use strict'
const $ = (sel, el = document) => el.querySelector(sel)
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)]
const SVGNS = 'http://www.w3.org/2000/svg'
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag)
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue
    if (k === 'class') el.className = v
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v)
    else el.setAttribute(k, v === true ? '' : v)
  }
  for (const kid of kids.flat()) if (kid != null) el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)))
  return el
}
const PATHS = {
  pin: 'M9 4h6l-1 6 3.5 3.5h-11L10 10zM12 13.5V20',
  chev: 'M9 6l6 6-6 6', plus: 'M12 5v14M5 12h14', x: 'M6 6l12 12M18 6L6 18', check: 'M5 12.5l4.5 4.5L19 7.5',
  file: 'M7 3h7l5 5v13H7zM14 3v5h5',
  clip: 'M20.5 11.5l-8.2 8.2a5 5 0 0 1-7-7l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4l7.8-7.8',
  term: 'M5 8l4 4-4 4M12 17h7', pencil: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4', eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6',
  search: 'M11 4.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM20 20l-4.2-4.2', bot: 'M7 9h10a3 3 0 0 1 3 3v4a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3v-4a3 3 0 0 1 3-3zM12 9V5M9 14h.01M15 14h.01',
  globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18', list: 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01',
  spark: 'M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M6 18l2.5-2.5M15.5 8.5L18 6', tool: 'M14 7l3-3 3 3-3 3M4 20l9-9',
}
function icon(name, cls = '') {
  const s = document.createElementNS(SVGNS, 'svg')
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true')
  if (cls) s.setAttribute('class', cls)
  const p = document.createElementNS(SVGNS, 'path'); p.setAttribute('d', PATHS[name] || PATHS.tool)
  s.append(p)
  return s
}

class LockedError extends Error {}
async function api(path, { method = 'GET', body } = {}) {
  const opts = { method, headers: {} }
  if (method !== 'GET') { opts.headers = { 'content-type': 'application/json', 'x-homebase': '1' }; opts.body = JSON.stringify(body ?? {}) }
  const res = await fetch(path, opts)
  const ct = res.headers.get('content-type') || ''
  const data = ct.includes('json') ? await res.json() : await res.text()
  if (res.status === 401 && data?.locked) { showLock(); throw new LockedError('locked') }
  if (!res.ok) throw new Error(data?.error || data || res.statusText)
  return data
}

const state = { projects: [], sessions: new Map(), active: null, recentScope: 'app', all: null, booted: false }
const shortPath = p => (p || '').replace(/^\/Users\/[^/]+/, '~')
const ago = ms => {
  const s = (Date.now() - ms) / 1000
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`
  if (s < 86400 * 7) return `${Math.floor(s / 86400)} d ago`
  return new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}
const isPhone = () => matchMedia('(max-width: 860px)').matches
const projectName = cwd => (cwd || '').split('/').filter(Boolean).pop() || cwd

/* ================= theme ================= */
function applyTheme(pref) {
  localStorage.setItem('cw-theme', pref)
  const dark = pref === 'dark' || (pref === 'system' && matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  document.documentElement.dataset.themePref = pref
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => applyTheme(localStorage.getItem('cw-theme') || 'system'))

/* ================= lock (Face ID / Touch ID) ================= */
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const fromB64u = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), c => c.charCodeAt(0))
const biometricName = () => /iPhone|iPad/.test(navigator.userAgent) ? 'Face ID' : /Mac/.test(navigator.userAgent) ? 'Touch ID' : 'your device lock'

function showLock() {
  $('#app').hidden = true
  $('#lock').hidden = false
  $('#unlock-btn').textContent = `Unlock with ${biometricName()}`
}

async function unlock() {
  $('#lock-err').hidden = true
  try {
    const st = await fetch('/api/lock/status').then(r => r.json())
    const { challenge } = await api('/api/lock/challenge', { method: 'POST' })
    const cred = await navigator.credentials.get({
      publicKey: {
        challenge: fromB64u(challenge), rpId: location.hostname, userVerification: 'required', timeout: 60000,
        allowCredentials: st.deviceIds.map(id => ({ type: 'public-key', id: fromB64u(id), transports: ['internal', 'hybrid'] })),
      },
    })
    await api('/api/lock/unlock', {
      method: 'POST', body: {
        id: b64u(cred.rawId), clientDataJSON: b64u(cred.response.clientDataJSON),
        authenticatorData: b64u(cred.response.authenticatorData), signature: b64u(cred.response.signature),
      },
    })
    $('#lock').hidden = true
    if (state.booted) { $('#app').hidden = false; for (const s of state.sessions.values()) connect(s) } else boot()
  } catch (e) {
    $('#lock-err').textContent = e.name === 'NotAllowedError' ? 'Cancelled. Tap to try again.' : e.message
    $('#lock-err').hidden = false
  }
}
$('#unlock-btn').addEventListener('click', unlock)

/* ================= rail: running, recent, projects ================= */
function renderLanes() {
  if (window.WS) return WS.renderInbox()
  const box = $('#lanes')
  const list = [...state.sessions.values()].sort((a, b) => b.summary.createdAt - a.summary.createdAt)
  box.replaceChildren()
  if (!list.length) { box.append(h('div', { class: 'lanes-empty' }, 'Nothing running. Pick a project below.')); return }
  for (const s of list) {
    const status = s.summary.pending ? 'waiting' : s.summary.status
    box.append(h('button', { class: 'lane' + (s.id === state.active ? ' active' : ''), 'data-status': status, onclick: () => { activate(s.id); closeRail() } },
      h('span', { class: 'status-dot' }), h('span', { class: 'lane-name' }, s.summary.title),
      h('span', { class: 'lane-activity' }, activityText(s))))
  }
}

/* Usage-limit pause: the server sets status 'limited', summary.limitedUntil (epoch ms or null) and summary.held. */
const clockTime = ms => new Date(ms).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
function untilText(ms) {
  if (!ms) return 'when the limit resets'
  const d = new Date(ms), now = new Date()
  const sameDay = d.toDateString() === now.toDateString()
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).toDateString() === d.toDateString()
  return `at ${clockTime(ms)}${sameDay ? '' : tomorrow ? ' tomorrow' : ` on ${d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}`}`
}
function inText(ms) {
  const m = Math.round((ms - Date.now()) / 60000)
  if (!ms || m <= 0) return ''
  return m < 60 ? `in ${m} min` : `in ${Math.floor(m / 60)} h ${m % 60 ? `${m % 60} min` : ''}`.trim()
}
const heldText = n => n ? `${n} message${n > 1 ? 's' : ''} waiting to send` : ''
function limitLine(sum) { return `Usage limit reached, continues ${untilText(sum.limitedUntil)}` }

function activityText(s) {
  const st = s.summary.pending ? 'waiting' : s.summary.status
  if (st === 'waiting') return 'Needs your answer'
  if (st === 'limited') return s.summary.limitedUntil ? `Paused until ${clockTime(s.summary.limitedUntil)}` : 'Paused until the limit resets'
  if (st === 'starting') return 'Starting…'
  if (st === 'running') return s.activity || 'Working…'
  if (st === 'closed') return 'Ended'
  if (st === 'error') return 'Stopped with an error'
  return s.lastDone ? `Finished ${ago(s.lastDone)}` : `Ready in ${projectName(s.summary.cwd)}`
}

async function loadAll() {
  try { state.all = await api('/api/all-sessions') } catch (e) { if (!(e instanceof LockedError)) state.all = { live: [], past: [] } }
  renderRecent()
}

function renderRecent() {
  const box = $('#recent')
  box.replaceChildren()
  const past = (state.all?.past || []).filter(p => state.recentScope === 'all' || p.app).slice(0, 24)
  if (!past.length) {
    box.append(h('div', { class: 'recent-empty' }, state.recentScope === 'app' ? 'Sessions you start in Homebase show up here once they end.' : 'No past sessions yet.'))
    return
  }
  // grouped by day, newest first
  const day = t => { const d = new Date(t), now = new Date(); const start = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime(); const diff = Math.round((start(now) - start(d)) / 864e5); return diff <= 0 ? 'Today' : diff === 1 ? 'Yesterday' : diff < 7 ? 'This week' : 'Earlier' }
  let group = null
  for (const p of past) {
    const g = day(p.lastModified)
    if (g !== group) { group = g; box.append(h('div', { class: 'rc-group' }, g)) }
    box.append(h('button', { class: 'rc', title: 'Continue this conversation', onclick: () => resumeSession(p) },
      h('span', { class: 'rc-title' }, p.title),
      h('span', { class: 'rc-meta' }, h('span', { class: 'rc-proj' }, projectName(p.cwd)), ` · ${ago(p.lastModified)}`),
      h('span', { class: 'rc-go', 'aria-hidden': 'true' }, 'Continue', icon('chev'))))
  }
}

function resumeSession(p) {
  const open = [...state.sessions.values()].find(s => s.summary.sdkSessionId === p.sessionId)
  if (open) { activate(open.id); closeRail(); return }
  startSession({ cwd: p.cwd, resume: p.sessionId, title: p.title.slice(0, 48) })
}

async function loadProjects() {
  state.projects = await api('/api/projects')
  renderProjects()
  renderQuick()
}

function renderQuick() {
  const box = $('#quick')
  box.replaceChildren(...state.projects.slice(0, 6).map(p => h('button', { onclick: () => openNewDialog(p.path) },
    h('b', {}, p.name), h('small', {}, `Changed ${ago(p.mtime)}`))))
}

function renderProjects() {
  const q = $('#project-filter').value.trim().toLowerCase()
  const box = $('#projects')
  box.replaceChildren()
  const count = new Map()
  for (const p of state.projects) count.set(p.name, (count.get(p.name) || 0) + 1)
  for (const p of state.projects) {
    if (q && !p.name.toLowerCase().includes(q)) continue
    const tree = h('div', { class: 'tree', hidden: true })
    const row = h('div', { class: 'proj' })
    row.append(
      h('button', { class: 'proj-name', title: shortPath(p.path), onclick: () => toggleTree(tree, p.path, row) },
        icon('chev', 'chev'), h('span', { class: 'nm' }, p.name),
        count.get(p.name) > 1 ? h('span', { class: 'root-tag' }, shortPath(p.root).replace(/^~\//, '')) : null),
      h('button', { class: 'proj-new', title: `New session in ${p.name}`, 'aria-label': `New session in ${p.name}`, onclick: () => openNewDialog(p.path) }, icon('plus')))
    box.append(h('div', {}, row, tree))
  }
}

async function toggleTree(tree, path, row) {
  tree.hidden = !tree.hidden
  row.classList.toggle('open', !tree.hidden)
  if (!tree.hidden && !tree.dataset.loaded) { tree.dataset.loaded = '1'; await fillDir(tree, path, 1) }
}

async function fillDir(container, path, depth) {
  container.replaceChildren(h('div', { class: 'loading' }, 'Loading…'))
  try {
    const items = await api('/api/tree?path=' + encodeURIComponent(path))
    container.replaceChildren()
    for (const it of items) {
      const label = h('button', { class: 'entry' + (it.dim ? ' dim' : ''), style: `padding-left:${8 + depth * 14}px`, title: shortPath(it.path) },
        it.dir ? icon('chev', 'chev') : icon('file'), it.name)
      if (it.dir) {
        const kids = h('div', { hidden: true })
        label.addEventListener('click', async () => {
          kids.hidden = !kids.hidden
          label.classList.toggle('open', !kids.hidden)
          if (!kids.hidden && !kids.dataset.loaded) { kids.dataset.loaded = '1'; await fillDir(kids, it.path, depth + 1) }
        })
        container.append(label, kids)
      } else {
        label.addEventListener('click', () => viewFile(it.path))
        container.append(label)
      }
    }
    if (!items.length) container.append(h('div', { class: 'loading', style: `padding-left:${8 + depth * 14}px` }, 'Empty folder'))
  } catch (e) {
    container.replaceChildren(h('div', { class: 'loading err' }, e.message))
  }
}

/* File viewer: renders what it can (HTML pages, images, PDF, video, audio, Markdown), shows everything else as text.
   Raw bytes come from /files/<path>, which the server sandboxes (see serveFile in server/start.mjs). */
const VIEW_AS = { html: 'page', htm: 'page', pdf: 'pdf', png: 'img', jpg: 'img', jpeg: 'img', gif: 'img', webp: 'img', avif: 'img', svg: 'img', ico: 'img', mp4: 'video', webm: 'video', mov: 'video', mp3: 'audio', wav: 'audio', m4a: 'audio', md: 'md', markdown: 'md' }
const fileUrl = p => '/files' + (p.startsWith('~/') ? '/' + p : p).split('/').map(encodeURIComponent).join('/')
async function viewFile(path) {
  const kind = VIEW_AS[(path.match(/\.([A-Za-z0-9]+)$/)?.[1] || '').toLowerCase()]
  const stage = $('#viewer-stage'), pre = $('#viewer-body')
  $('#viewer-path').textContent = shortPath(path)
  $('#viewer-path').title = path
  $('#viewer-dl').href = fileUrl(path)
  $('#viewer-dl').setAttribute('download', path.split('/').pop())
  stage.replaceChildren(); stage.hidden = true
  pre.hidden = false; pre.textContent = 'Loading…'
  openSheet('viewer')
  try {
    if (kind) {
      // check first so a missing file or a path outside the workspace shows a readable message, not a broken frame
      const r = await fetch(fileUrl(path), { headers: { 'x-homebase': '1' } })
      if (!r.ok) { let msg = await r.text(); try { msg = JSON.parse(msg).error || msg } catch {} ; throw new Error(r.status === 403 ? `${shortPath(path)} is outside the folders Homebase can open.` : r.status === 404 ? `${shortPath(path)} doesn't exist (anymore).` : msg) }
      const url = fileUrl(path)
      let el
      if (kind === 'md') { r.text().then(t => { el.innerHTML = window.renderMarkdown(t); linkPaths(el, path) }); el = h('div', { class: 'md-view msg assistant' }) }
      else { r.body?.cancel(); el = kind === 'page' ? h('iframe', { src: url, title: shortPath(path), sandbox: 'allow-scripts allow-popups allow-popups-to-escape-sandbox allow-downloads allow-modals allow-forms', referrerpolicy: 'no-referrer' })
        : kind === 'pdf' ? h('iframe', { src: url, title: shortPath(path) })
        : kind === 'img' ? h('img', { src: url, alt: shortPath(path) })
        : h(kind, { src: url, controls: true, playsinline: true }) }
      stage.append(el); stage.dataset.kind = kind; stage.hidden = false; pre.hidden = true
      return
    }
    const f = await api('/api/file?path=' + encodeURIComponent(path))
    pre.textContent = f.binary ? `Binary file (${f.size.toLocaleString()} bytes), not shown. Use download.` : f.text + (f.truncated ? '\n\n… file continues (showing the first 512 KB)' : '')
  } catch (e) { pre.hidden = false; stage.hidden = true; pre.textContent = e.message === 'outside the workspace' ? `${shortPath(path)} is outside the folders Homebase can open.` : e.message === 'not found' ? `${shortPath(path)} doesn't exist (anymore).` : e.message }
}
$('#viewer-full').addEventListener('click', e => {
  const on = $('#viewer').classList.toggle('full')
  e.currentTarget.setAttribute('aria-pressed', String(on))
})

/* File paths Claude mentions become tappable and open in the viewer (absolute or ~/ paths that end in a file name).
   Relative paths are resolved against `base` (a file's folder, e.g. links inside a Markdown file). */
const PATH_RE = /(~|\/(?:Users|Volumes|private|tmp|var|opt|home|srv|mnt))\/[^\s`'"“”‘’<>()\[\]{}|]*[^\s`'"“”‘’<>()\[\]{}|.,:;!?]/g
/* Bare web addresses in Claude's messages become links that open in a new tab (http and https only). */
const URL_RE = /https?:\/\/[^\s<>"'`“”‘’]+/g
function linkUrls(root) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: n => n.parentElement.closest('a, button, pre, .path-link') ? NodeFilter.FILTER_REJECT : /https?:\/\//.test(n.data) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT })
  const nodes = []; while (walker.nextNode()) nodes.push(walker.currentNode)
  for (const n of nodes) {
    const frag = document.createDocumentFragment(); let last = 0
    for (const m of n.data.matchAll(URL_RE)) {
      // leave trailing punctuation outside the link: "see http://x.com/a." or "(http://x.com)"
      let url = m[0].replace(/[.,:;!?]+$/, '')
      while (url.endsWith(')') && (url.match(/\(/g) || []).length < (url.match(/\)/g) || []).length) url = url.slice(0, -1)
      while (url.endsWith(']') && !url.includes('[')) url = url.slice(0, -1)
      let ok = false; try { ok = /^https?:$/.test(new URL(url).protocol) } catch {}
      if (!ok) continue
      frag.append(n.data.slice(last, m.index), h('a', { href: url, target: '_blank', rel: 'noopener noreferrer', class: 'url-link' }, url))
      last = m.index + url.length
    }
    if (!last) continue
    frag.append(n.data.slice(last)); n.replaceWith(frag)
  }
}
function linkPaths(root) {
  linkUrls(root)
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: n => n.parentElement.closest('a, button, pre, .path-link') ? NodeFilter.FILTER_REJECT : PATH_RE.test(n.data) ? (PATH_RE.lastIndex = 0, NodeFilter.FILTER_ACCEPT) : NodeFilter.FILTER_REJECT })
  const nodes = []; while (walker.nextNode()) nodes.push(walker.currentNode)
  for (const n of nodes) {
    const frag = document.createDocumentFragment(); let last = 0
    for (const m of n.data.matchAll(PATH_RE)) {
      if (!/\/[^/]*\.[A-Za-z0-9]{1,8}$/.test(m[0])) continue // files only, not folders
      frag.append(n.data.slice(last, m.index), h('button', { class: 'path-link', type: 'button', 'data-path': m[0], title: 'Open ' + m[0] }, m[0]))
      last = m.index + m[0].length
    }
    if (!last) continue
    frag.append(n.data.slice(last)); n.replaceWith(frag)
  }
}
document.addEventListener('click', e => {
  const t = e.target.closest('[data-path]')
  if (!t) return
  e.preventDefault(); e.stopPropagation()
  viewFile(t.dataset.path)
}, true)

/* ================= sheets ================= */
function openSheet(id) { $('#' + id).hidden = false; closeRail() }
function closeSheet(id) { $('#' + id).hidden = true }
document.addEventListener('click', e => {
  const c = e.target.closest('[data-close]')
  if (c) closeSheet(c.dataset.close)
  if (e.target.classList?.contains('overlay')) e.target.hidden = true
})
document.addEventListener('keydown', e => { if (e.key === 'Escape') $$('.overlay').forEach(o => (o.hidden = true)) })

/* ================= new session ================= */
let newCwd = null
function openNewDialog(path) {
  newCwd = path
  $('#nd-cwd').textContent = shortPath(path)
  openSheet('newdlg')
}
$('#newform').addEventListener('submit', e => {
  e.preventDefault()
  closeSheet('newdlg')
  startSession({ cwd: newCwd, permissionMode: $('#nd-mode input:checked').value, model: $('#nd-model').value || undefined })
})

async function startSession(opts, placement) {
  closeRail()
  try {
    const s = await api('/api/sessions', { method: 'POST', body: opts })
    attachSession(s)
    if (window.WS) WS.placeChat(s, placement); else activate(s.id)
    return s
  } catch (e) { if (!(e instanceof LockedError)) alert(`Couldn't start the session: ${e.message}`) }
}

/* ================= sessions ================= */
function attachSession(summary) {
  if (state.sessions.has(summary.id)) return state.sessions.get(summary.id)
  const root = $('#session-tpl').content.firstElementChild.cloneNode(true)
  const s = {
    id: summary.id, summary, root, lastSeq: 0, es: null, refs: [], images: [],
    transcript: $('.transcript', root), textarea: $('textarea', root), dock: $('.dock', root),
    tools: new Map(), live: null, liveThinking: null, catalog: null, init: null, asks: new Map(), activity: '', lastDone: 0,
  }
  state.sessions.set(s.id, s)
  $('#sessions').append(root)

  $('.send', root).addEventListener('click', () => sendMessage(s))
  $('.stop', root).addEventListener('click', () => api(`/api/sessions/${s.id}/interrupt`, { method: 'POST' }).catch(e => notice(s, e.message, 'err')))
  $('.s-end', root).addEventListener('click', () => endSession(s.id))
  $('.s-mode', root).addEventListener('change', e => api(`/api/sessions/${s.id}/mode`, { method: 'POST', body: { mode: e.target.value } }).catch(err => notice(s, err.message, 'err')))
  $('.s-model', root).addEventListener('change', e => api(`/api/sessions/${s.id}/model`, { method: 'POST', body: { model: e.target.value } }).catch(err => notice(s, err.message, 'err')))
  $('.s-catalog-btn', root).addEventListener('click', () => { const c = $('.s-catalog', root); c.hidden = !c.hidden })
  $('.ctx', root).addEventListener('click', () => openPicker('attach', s))
  wireImages(s)
  // "jump to latest" button, shown while scrolled up
  const jump = h('button', { class: 'jump-latest', hidden: true, 'aria-label': 'Scroll to the latest message', onclick: () => s.transcript.scrollTo({ top: s.transcript.scrollHeight, behavior: 'smooth' }) }, icon('chev'), 'Latest')
  s.jump = jump
  s.transcript.after(h('div', { class: 'jump-anchor' }, jump))
  // stick to the bottom unless the user scrolls up; sessions open at the latest message
  s.stick = true
  s.transcript.addEventListener('scroll', () => { if (s.transcript.clientHeight) { s.stick = nearBottom(s); jump.hidden = s.stick } }, { passive: true })
  // re-pin when the pane is shown or resized (history may load while it's hidden) and when images finish loading
  new ResizeObserver(() => scrollToBottom(s)).observe(s.transcript)
  s.transcript.addEventListener('load', () => scrollToBottom(s), true)
  wireComposer(s)
  wireVoice(s)
  updateSummary(s, summary)
  connect(s)
  renderLanes()
  return s
}

function activate(id) {
  if (window.WS && id) return WS.revealChat(id)
  state.active = id
  for (const s of state.sessions.values()) s.root.classList.toggle('active', s.id === id)
  $('#empty').hidden = Boolean(id && state.sessions.has(id))
  const s = state.sessions.get(id)
  if (s) { scrollToBottom(s, true); if (!isPhone()) s.textarea.focus() }
  history.replaceState(null, '', id ? '#' + id : location.pathname)
  renderLanes()
  renderPhonebar()
}

function renderPhonebar() {
  if (window.WS) return WS.renderChrome()
  const s = state.sessions.get(state.active)
  $('.pt-name').textContent = s ? s.summary.title : 'Homebase'
  const st = $('.pt-status')
  const waitingElsewhere = [...state.sessions.values()].filter(x => x !== s && x.summary.pending).length
  st.textContent = s ? activityText(s) + (waitingElsewhere ? `, ${waitingElsewhere} other waiting` : '') : waitingElsewhere ? `${waitingElsewhere} session waiting for you` : `${state.sessions.size} running`
  st.dataset.status = s?.summary.pending || waitingElsewhere ? 'waiting' : ''
}

async function endSession(id) {
  const s = state.sessions.get(id)
  if (!s) return
  const pinned = window.WS?.pinOf('chat', id)
  if (pinned ? !confirm('This session is pinned. Unpin it and end it?') : (s.summary.status === 'running' || s.summary.pending) && !confirm('Claude is still working in this session. End it anyway?')) return
  if (pinned && !(await WS.togglePin('chat', id))) return
  try { await api(`/api/sessions/${id}`, { method: 'DELETE' }) } catch {}
  s.es?.close()
  s.root.remove()
  state.sessions.delete(id)
  if (window.WS) WS.removeRef('chat', id)
  else { const next = [...state.sessions.values()].sort((a, b) => b.summary.createdAt - a.summary.createdAt)[0]; activate(next?.id ?? null) }
  loadAll()
}

function connect(s) {
  s.es?.close()
  const es = new EventSource(`/api/sessions/${s.id}/events?after=${s.lastSeq}`)
  s.es = es
  es.onmessage = m => {
    let ev
    try { ev = JSON.parse(m.data) } catch { return }
    if (ev.seq) s.lastSeq = Math.max(s.lastSeq, ev.seq)
    handleEvent(s, ev)
  }
  es.onerror = () => {
    es.close()
    if (!state.sessions.has(s.id)) return
    setTimeout(async () => {
      try {
        const st = await fetch('/api/lock/status').then(r => r.json())
        if (!st.unlocked) return showLock()
        const list = await api('/api/sessions')
        if (!list.find(x => x.id === s.id)) {
          notice(s, 'The server restarted, so this session stopped. Find it under History to continue.', 'err')
          updateSummary(s, { status: 'closed', pending: 0 })
          return
        }
      } catch {}
      connect(s)
    }, 2000)
  }
}

function updateSummary(s, sum) {
  s.summary = { ...s.summary, ...sum }
  if (window.WS && s.summary.sdkSessionId) WS.noteSdkId(s.id, s.summary.sdkSessionId)
  const { title, cwd, status, permissionMode, model } = s.summary
  $('.s-name', s.root).textContent = title
  $('.s-cwd', s.root).textContent = shortPath(cwd)
  s.root.dataset.status = status
  $('.s-mode', s.root).value = permissionMode
  const busy = status === 'running' || status === 'waiting' || status === 'starting'
  // limited: the composer stays usable; what you send is held and delivered when the limit resets
  const limited = status === 'limited'
  const held = $('.held', s.root)
  if (held) {
    held.hidden = !limited
    if (limited) held.replaceChildren(...[
      h('span', { class: 'held-glyph', 'aria-hidden': 'true' }),
      h('span', { class: 'held-text' }, h('b', {}, `Paused at the usage limit.`), ` Claude continues ${untilText(s.summary.limitedUntil)}${inText(s.summary.limitedUntil) ? ` (${inText(s.summary.limitedUntil)})` : ''}. Messages you send now go out then.`),
      s.summary.held ? h('span', { class: 'held-n' }, heldText(s.summary.held)) : null].filter(Boolean))
  }
  const hasText = Boolean(s.textarea.value.trim() || s.images.length)
  $('.stop', s.root).hidden = !busy || hasText
  $('.send', s.root).hidden = busy && !hasText
  $('.send', s.root).disabled = !hasText
  const sel = $('.s-model', s.root)
  const models = s.catalog?.models?.length ? s.catalog.models : null
  if (!sel.dataset.filled || (models && sel.dataset.filled !== 'catalog')) {
    sel.replaceChildren()
    if (models) { for (const m of models) sel.append(h('option', { value: m.value }, m.displayName || m.value)); sel.dataset.filled = 'catalog' }
    else { sel.append(h('option', { value: model || '' }, model || 'Model')); sel.dataset.filled = 'basic' }
  }
  if (model && ![...sel.options].some(o => o.value === model)) sel.append(h('option', { value: model }, model))
  if (model) sel.value = model
  else if ([...sel.options].some(o => o.value === 'default')) sel.value = 'default'
  const ended = status === 'closed' || status === 'error'
  s.textarea.disabled = ended
  s.textarea.placeholder = ended ? 'This session has ended. Continue it from History.' : limited ? (s.summary.limitedUntil ? `Sends at ${clockTime(s.summary.limitedUntil)}` : 'Sends when the limit resets') : 'Ask Claude, or type /'
  if (status === 'idle' && s.prevStatus === 'running') s.lastDone = Date.now()
  const changed = s.prevStatus !== undefined && s.prevStatus !== status
  s.prevStatus = status
  if (changed && window.WS?.refreshStatuses && WS.state?.spaces) WS.refreshStatuses() // pane and tab labels follow at once
  renderLanes()
  renderPhonebar()
}

/* ================= transcript ================= */
function nearBottom(s) { const t = s.transcript; return t.scrollHeight - t.scrollTop - t.clientHeight < 140 }
function scrollToBottom(s, force) { if (force || s.stick) s.transcript.scrollTop = s.transcript.scrollHeight }
function append(s, el) { s.transcript.append(el); scrollToBottom(s); if (s.jump && !s.stick) s.jump.hidden = false }

/** Long earlier answers fold to a preview so the transcript stays easy to scroll; the newest answer stays open. */
const FOLD_CHARS = 900
function foldOld(s) {
  const msgs = $$(':scope > .msg.assistant', s.transcript)
  const last = msgs.at(-1)
  for (const m of msgs) {
    if (m === last || m.dataset.folded) continue
    m.dataset.folded = '1'
    if (m.textContent.length < FOLD_CHARS) continue
    m.classList.add('clamped')
    const btn = h('button', { class: 'fold-toggle', onclick: () => { const closed = m.classList.toggle('clamped'); btn.textContent = closed ? 'Show more' : 'Show less' } }, 'Show more')
    m.after(btn)
  }
  scrollToBottom(s)
}
function notice(s, text, cls = '') { append(s, h('div', { class: 'notice ' + cls }, text)) }

function containerFor(s, parentId) {
  const card = parentId && s.tools.get(parentId)
  if (!card) return null
  let box = $('.sub', card.el)
  if (!box) { box = h('div', { class: 'sub' }); $('.tool-body', card.el).before(box) }
  return box
}
function put(s, el, parentId) {
  const box = containerFor(s, parentId)
  if (box) { box.append(el); scrollToBottom(s) } else append(s, el)
}

const TOOL_ICONS = { Bash: 'term', Read: 'eye', Write: 'pencil', Edit: 'pencil', NotebookEdit: 'pencil', Grep: 'search', Glob: 'search', Task: 'bot', Agent: 'bot', WebFetch: 'globe', WebSearch: 'globe', TodoWrite: 'list', Skill: 'spark' }
const TOOL_VERBS = { Bash: 'Running', Read: 'Reading', Write: 'Writing', Edit: 'Editing', Grep: 'Searching', Glob: 'Finding files', Task: 'Agent', Agent: 'Agent', WebFetch: 'Fetching', WebSearch: 'Searching the web', TodoWrite: 'Planning', Skill: 'Using skill' }

function toolSummary(name, i = {}) {
  i = i || {}
  if (name === 'Bash') return i.command
  if (['Read', 'Write', 'Edit', 'NotebookEdit'].includes(name)) return shortPath(i.file_path || i.notebook_path || '')
  if (name === 'Grep' || name === 'Glob') return i.pattern + (i.path ? ` in ${shortPath(i.path)}` : '')
  if (name === 'Task' || name === 'Agent') return `${i.subagent_type || 'agent'}: ${i.description || ''}`
  if (name === 'Skill') return i.skill || i.command || ''
  if (name === 'WebFetch') return i.url
  if (name === 'WebSearch') return i.query
  if (name === 'TodoWrite') return `${(i.todos || []).filter(t => t.status === 'completed').length} of ${(i.todos || []).length} done`
  const str = JSON.stringify(i)
  return str.length > 140 ? str.slice(0, 140) + '…' : str
}

function renderTodos(input) {
  return h('ul', { class: 'todos' }, (input?.todos || []).map(t => h('li', { class: t.status }, t.status === 'in_progress' ? t.activeForm || t.content : t.content)))
}

function toolCard(s, block, parentId) {
  const isAgent = block.name === 'Task' || block.name === 'Agent'
  const el = h('details', { class: 'tool' + (isAgent ? ' agent' : ''), open: isAgent || block.name === 'TodoWrite' ? true : null },
    h('summary', {}, icon(TOOL_ICONS[block.name] || 'tool', 'tool-icon'),
      h('span', { class: 'tool-name' }, isAgent ? 'Agent' : block.name),
      h('span', { class: 'tool-sum' }, toolSummary(block.name, block.input))),
    h('div', { class: 'tool-body' }))
  // the open-file button sits beside the summary, not inside it (a button inside <summary> is a nested control)
  const fp = block.input?.file_path || block.input?.notebook_path
  const row = h('div', { class: 'tool-row' }, el, fp ? h('button', { class: 'tool-open', type: 'button', 'data-path': fp, 'aria-label': `Open ${shortPath(fp)}`, title: 'Open file' }, icon('file')) : null)
  const body = $('.tool-body', el)
  if (block.name === 'TodoWrite') body.append(renderTodos(block.input))
  else if (block.name === 'Edit' && block.input?.old_string != null) {
    body.append(h('pre', { class: 'diff' },
      ...String(block.input.old_string).split('\n').map(l => h('span', { class: 'del' }, '- ' + l + '\n')),
      ...String(block.input.new_string ?? '').split('\n').map(l => h('span', { class: 'add' }, '+ ' + l + '\n'))))
  } else if (!isAgent) body.append(h('pre', {}, block.name === 'Bash' ? String(block.input?.command ?? '') : JSON.stringify(block.input, null, 2)))
  else body.append(h('pre', {}, String(block.input?.prompt ?? '').slice(0, 4000)))
  s.tools.set(block.id, { el, name: block.name })
  put(s, row, parentId)
  if (!parentId) { s.activity = `${TOOL_VERBS[block.name] || block.name}: ${toolSummary(block.name, block.input)}`.slice(0, 120); renderLanes(); renderPhonebar() }
}

function toolResult(s, block) {
  const card = s.tools.get(block.tool_use_id)
  if (!card) return
  card.el.classList.add(block.is_error ? 'failed' : 'done')
  if (card.name === 'TodoWrite') return
  let text = typeof block.content === 'string' ? block.content
    : Array.isArray(block.content) ? block.content.map(c => (c.type === 'text' ? c.text : c.type === 'image' ? '[image]' : '')).join('\n') : ''
  if (!text) return
  const max = 6000
  if (text.length > max) text = text.slice(0, max) + `\n… ${text.length - max} more characters`
  $('.tool-body', card.el).append(h('pre', { class: block.is_error ? 'err' : '' }, text))
}

const textOf = c => typeof c === 'string' ? c : Array.isArray(c) ? c.filter(b => b.type === 'text').map(b => b.text).join('\n') : ''
const imagesOf = c => Array.isArray(c) ? c.filter(b => b.type === 'image' && b.source?.type === 'base64' && b.source.data).map(b => `data:${b.source.media_type};base64,${b.source.data}`) : []

/** Messages the harness injected (subagent reports, skill text, usage notes): small collapsed cards, never "you" bubbles. */
function metaCard(s, text, origin) {
  const t = text.trim()
  if (/^<task-notification>/.test(t)) return userBubble(s, t)
  if (/^<(system-reminder|local-command-caveat)/.test(t)) return
  let title, body, md = false
  if (origin?.handback || /^Another Claude session sent a message/.test(t)) {
    title = `Report from ${origin?.name ? origin.name + ' ' : ''}agent`
    body = origin?.report || t.replace(/^[\s\S]*?The report follows:\n/, '').replace(/^ {2}/gm, '').replace(/<\/agent-message>\s*$/, '')
    md = true
  } else if (/^Base directory for this skill:/.test(t)) {
    title = `Loaded skill: ${(t.match(/^Base directory for this skill: (\S+)/) || [])[1]?.split('/').pop() || 'skill'}`
    body = t
  } else {
    title = t.replace(/^\[|\]$/g, '').split(/(?<=[.;])\s/)[0].slice(0, 90)
    body = t
  }
  const content = h('div', { class: md ? 'meta-body msg assistant' : 'meta-body pre' })
  if (md) { content.innerHTML = window.renderMarkdown(body); linkPaths(content) }
  else content.textContent = body
  append(s, h('details', { class: 'meta-card' }, h('summary', {}, icon(md ? 'bot' : 'spark'), h('span', {}, title)), content))
}

function userBubble(s, text, refs, imgs = []) {
  foldOld(s)
  const cmd = text.match(/<command-name>([^<]*)<\/command-name>/)
  if (cmd) text = `${cmd[1]} ${(text.match(/<command-args>([^<]*)<\/command-args>/) || [])[1] || ''}`.trim()
  const out = text.match(/<local-command-stdout>([\s\S]*?)<\/local-command-stdout>/)
  if (out) return append(s, h('div', { class: 'notice pre' }, out[1]))
  if (/^<task-notification>/.test(text.trim())) {
    const tag = n => (text.match(new RegExp(`<${n}>([\\s\\S]*?)</${n}>`)) || [])[1]?.trim()
    const ok = !/failed|error|killed/i.test(tag('status') || '')
    return append(s, h('div', { class: 'resolved-line' + (ok ? '' : ' deny') }, icon(ok ? 'check' : 'x'), tag('summary') || `Background task ${tag('status') || 'finished'}`))
  }
  if (/^<(system-reminder|local-command-caveat|[a-z-]+-notification)/.test(text.trim())) return
  if (/^<reference_session/.test(text.trim())) {
    refs = [...text.matchAll(/<reference_session title="([^"]*)"/g)].map(m => m[1])
    text = text.replace(/^[\s\S]*Use them as background for this request:\n\n/, '')
  }
  if (text === '(see the attached image)' && imgs.length) text = ''
  const bubble = text ? h('div', { class: 'bubble' + (text.length > FOLD_CHARS ? ' clamped' : '') }, text) : null
  const more = text.length > FOLD_CHARS ? h('button', { class: 'fold-toggle', onclick: () => { more.textContent = bubble.classList.toggle('clamped') ? 'Show more' : 'Show less' } }, 'Show more') : null
  const pics = imgs.length ? h('div', { class: 'msg-images' }, imgs.map(src => h('img', { src, alt: 'Attached image', loading: 'lazy', onclick: e => e.currentTarget.classList.toggle('big') }))) : null
  append(s, h('div', { class: 'msg user' },
    refs?.length ? h('div', { class: 'ref-tags' }, refs.map(r => h('span', { class: 'ref-tag' }, icon('clip'), r))) : null,
    pics, bubble, more))
}

function assistantText(s, text, parentId) {
  if (!text.trim()) return
  const el = h('div', { class: 'msg assistant' + (parentId ? ' nested' : '') })
  el.innerHTML = window.renderMarkdown(text)
  linkPaths(el)
  put(s, el, parentId)
}

function clearLive(s) {
  s.live?.remove(); s.live = null; s.liveText = ''
  s.liveThinking?.remove(); s.liveThinking = null
}

function handleEvent(s, ev) {
  switch (ev.type) {
    case 'cw_hello':
      updateSummary(s, ev.summary)
      if (ev.init) s.init = ev.init
      if (ev.catalog) setCatalog(s, ev.catalog)
      return
    case 'cw_status': return updateSummary(s, ev.summary)
    case 'cw_init': s.init = ev.init; if (s.catalog) setCatalog(s, s.catalog); return updateSummary(s, ev.summary)
    case 'cw_catalog': return setCatalog(s, ev.catalog)
    case 'cw_error': return notice(s, ev.error, 'err')
    case 'cw_limit': {
      // the summary from cw_hello / cw_status is the source of truth; a replayed cw_limit never lowers the held count
      const sum = {}
      if (!ev.resuming) {
        sum.limitedUntil = ev.until ?? s.summary.limitedUntil ?? null
        sum.held = Math.max(Number(ev.held) || 0, Number(s.summary.held) || 0)
        if (!ev.history) sum.status = 'limited'
      }
      if (!ev.history || !s.limitNoted) append(s, h('div', { class: 'notice limit' + (ev.resuming ? ' resumed' : '') }, ev.resuming
        ? `The usage limit reset. Claude is continuing${ev.held ? ` and sending your ${ev.held} held message${ev.held > 1 ? 's' : ''}` : ''}.`
        : `${limitLine(sum)}. It picks up on its own.`))
      s.limitNoted = !ev.resuming
      return updateSummary(s, sum)
    }
    case 'cw_note': return notice(s, ev.text)
    case 'cw_delta': {
      if (ev.parent_tool_use_id) return
      if (ev.kind === 'thinking_delta') {
        if (!s.liveThinking && !s.live) { s.liveThinking = h('div', { class: 'thinking live' }, 'Thinking…'); append(s, s.liveThinking) }
        s.activity = 'Thinking'
        return
      }
      s.liveThinking?.remove(); s.liveThinking = null
      if (!s.live) { s.live = h('div', { class: 'msg assistant live' }); s.liveText = ''; append(s, s.live) }
      s.liveText += ev.text
      s.live.innerHTML = window.renderMarkdown(s.liveText); linkPaths(s.live)
      scrollToBottom(s)
      if (s.activity !== 'Writing a reply') { s.activity = 'Writing a reply'; renderLanes(); renderPhonebar() }
      return
    }
    case 'assistant': {
      if (!ev.parent_tool_use_id) clearLive(s)
      const content = ev.message?.content
      if (typeof content === 'string') return assistantText(s, content, ev.parent_tool_use_id)
      for (const b of content || []) {
        if (b.type === 'text') assistantText(s, b.text, ev.parent_tool_use_id)
        else if (b.type === 'tool_use') toolCard(s, b, ev.parent_tool_use_id)
        else if (b.type === 'thinking' && b.thinking?.trim()) put(s, h('details', { class: 'thinking' }, h('summary', {}, 'Thinking'), h('div', { class: 'pre' }, b.thinking)), ev.parent_tool_use_id)
      }
      return
    }
    case 'user': {
      const content = ev.message?.content
      if (Array.isArray(content) && content.some(c => c.type === 'tool_result')) { for (const c of content) if (c.type === 'tool_result') toolResult(s, c); return }
      if (ev.parent_tool_use_id) return
      if (ev.history && (ev.is_meta || ev.origin)) { const t = textOf(content); if (t || ev.origin?.report) metaCard(s, t || '', ev.origin); return }
      if (ev.cw_local || ev.history) { const t = textOf(content), imgs = imagesOf(content); if (t || imgs.length) userBubble(s, t, ev.refs, imgs) }
      return
    }
    case 'result': {
      clearLive(s)
      foldOld(s)
      s.activity = ''
      if (ev.is_error || (ev.subtype && ev.subtype !== 'success')) notice(s, `Claude stopped: ${ev.subtype === 'error_max_turns' ? 'reached the turn limit' : ev.result || ev.subtype || 'error'}`, 'err')
      else {
        const parts = []
        if (ev.duration_ms) parts.push(`${(ev.duration_ms / 1000).toFixed(ev.duration_ms < 10000 ? 1 : 0)} s`)
        if (typeof ev.total_cost_usd === 'number') parts.push(`$${ev.total_cost_usd.toFixed(ev.total_cost_usd < 1 ? 3 : 2)}`)
        append(s, h('div', { class: 'turn-end' }, `Done${parts.length ? ' in ' + parts.join(', ') : ''}`))
      }
      if (!ev.history) loadAll()
      return
    }
    case 'cw_permission': return askCard(s, ev)
    case 'cw_permission_done': {
      const card = s.asks.get(ev.reqId)
      if (card) {
        card.remove(); s.asks.delete(ev.reqId)
        append(s, h('div', { class: 'resolved-line' + (ev.behavior === 'deny' ? ' deny' : '') }, icon(ev.behavior === 'deny' ? 'x' : 'check'), `${ev.behavior === 'deny' ? 'Declined' : 'Allowed'}: ${card.dataset.label}`))
      }
      return
    }
    case 'system':
      if (ev.subtype === 'compact_boundary') notice(s, 'Older messages were summarised to free up context.')
      else if (ev.subtype === 'local_command_output' && ev.content) append(s, h('div', { class: 'notice pre' }, ev.content))
      else if (ev.subtype === 'informational' && ev.content) notice(s, ev.content)
      return
    case 'conversation_reset':
      foldOld(s)
      notice(s, 'Conversation cleared. Claude starts fresh from here.')
      return
    default: return
  }
}

/* ================= the dock: permission prompts and questions ================= */
function askCard(s, ev) {
  if (s.asks.has(ev.reqId)) return
  const answer = body => api(`/api/sessions/${s.id}/permission`, { method: 'POST', body: { reqId: ev.reqId, ...body } }).catch(e => notice(s, e.message, 'err'))
  const who = h('div', { class: 'ask-who' }, h('span', { class: 'status-dot' }), 'Claude needs you')
  let card
  if (ev.toolName === 'AskUserQuestion' && Array.isArray(ev.input?.questions)) {
    const answers = {}
    const qs = ev.input.questions.map(q => {
      const opts = h('div', { class: 'q-opts' })
      for (const o of q.options || []) {
        opts.append(h('button', {
          class: 'q-opt', type: 'button', 'data-label': o.label, 'data-multi': q.multiSelect ? '' : null, 'aria-pressed': 'false', onclick: e => {
            if (q.multiSelect) { e.currentTarget.classList.toggle('sel'); answers[q.question] = $$('.sel', opts).map(b => b.dataset.label).join(', ') }
            else { $$('.sel', opts).forEach(b => b.classList.remove('sel')); e.currentTarget.classList.add('sel'); answers[q.question] = o.label }
            $$('.q-opt', opts).forEach(b => b.setAttribute('aria-pressed', String(b.classList.contains('sel'))))
          },
        }, h('b', {}, o.label), o.description ? h('span', {}, o.description) : null))
      }
      const other = h('input', { class: 'q-other', placeholder: 'Or write your own answer', oninput: e => { if (e.target.value.trim()) answers[q.question] = e.target.value.trim() } })
      return h('div', { class: 'q' }, h('div', { class: 'q-text' }, q.question), opts, other)
    })
    card = h('div', { class: 'ask' }, who, ...qs,
      h('div', { class: 'ask-actions' },
        h('button', { class: 'btn', onclick: () => answer({ decision: 'deny', message: 'The user skipped the question.' }) }, 'Skip'),
        h('button', { class: 'btn primary', onclick: () => answer({ decision: 'allow', answers }) }, 'Send answer')))
    card.dataset.label = 'question answered'
  } else {
    const isPlan = ev.toolName === 'ExitPlanMode'
    const detail = ev.toolName === 'Bash' ? ev.input?.command : isPlan ? ev.input?.plan : ev.toolName === 'Write' ? `${shortPath(ev.input?.file_path)}\n\n${String(ev.input?.content ?? '').slice(0, 3000)}` : JSON.stringify(ev.input, null, 2)
    const body = isPlan ? h('div', { class: 'plan msg assistant' }) : h('pre', {}, String(detail ?? ''))
    if (isPlan) body.innerHTML = window.renderMarkdown(String(detail ?? ''))
    const title = isPlan ? 'Here is the plan. Start working on it?' : ev.title || `Allow ${ev.toolName}?`
    card = h('div', { class: 'ask' }, who,
      h('div', { class: 'ask-title' }, title),
      ev.description && ev.description !== title ? h('div', { class: 'ask-desc' }, ev.description) : null,
      ev.decisionReason ? h('div', { class: 'ask-desc' }, ev.decisionReason) : null,
      body,
      h('div', { class: 'ask-actions' },
        h('button', { class: 'btn', onclick: () => { const why = prompt('What should Claude do instead? (optional)') ?? ''; answer({ decision: 'deny', message: why || undefined }) } }, isPlan ? 'Keep planning' : 'Decline'),
        ev.canAlways && !isPlan ? h('button', { class: 'btn', title: 'Allow this kind of action for the rest of the session', onclick: () => answer({ decision: 'always' }) }, 'Always') : null,
        h('button', { class: 'btn primary', onclick: () => answer({ decision: 'allow' }) }, isPlan ? 'Start' : 'Allow')))
    card.dataset.label = `${ev.toolName} ${toolSummary(ev.toolName, ev.input)}`.slice(0, 100)
  }
  card.dataset.tool = ev.toolName || ''
  card.dataset.at = String(Date.now())
  s.asks.set(ev.reqId, card)
  s.dock.append(card)
  renderLanes(); renderPhonebar()
}

/* ================= catalog + composer ================= */
function setCatalog(s, catalog) {
  s.catalog = catalog
  updateSummary(s, {})
  const box = $('.s-catalog', s.root)
  box.replaceChildren()
  const insert = text => { s.textarea.value = text; autoGrow(s.textarea); updateSummary(s, {}); box.hidden = true; s.textarea.focus() }
  const section = (title, items, render) => items?.length ? h('div', { class: 'cat-sec' }, h('h3', {}, `${title} (${items.length})`), h('div', { class: 'cat-items' }, items.map(render))) : null
  const skillNames = new Set(s.init?.skills || [])
  const skills = (catalog.commands || []).filter(c => skillNames.has(c.name))
  const cmds = (catalog.commands || []).filter(c => !skillNames.has(c.name))
  box.append(
    section('Skills', skills, c => h('button', { class: 'cat', title: c.description, onclick: () => insert(`/${c.name} `) }, h('b', {}, c.name), h('span', {}, c.description))),
    section('Agents', catalog.agents, a => h('button', { class: 'cat', title: a.description, onclick: () => insert(`Use the ${a.name} agent to `) }, h('b', {}, a.name), h('span', {}, a.description || ''))),
    section('Slash commands', cmds, c => h('button', { class: 'cat', title: c.description, onclick: () => insert(`/${c.name} `) }, h('b', {}, '/' + c.name), h('span', {}, c.description))),
  )
}

/* ↑/↓ prompt history, like the CLI: ↑ on the first line recalls older prompts from this project (including ones typed
   in the terminal CLI), ↓ on the last line goes back towards newer ones and finally restores what you were typing. */
async function loadPromptHistory(s) {
  if (s.hist) return s.hist
  s.histLoading ??= api(`/api/prompt-history?path=${encodeURIComponent(s.summary.cwd)}`).then(list => (s.hist = Array.isArray(list) ? list : [])).catch(() => (s.hist = [])).finally(() => { s.histLoading = null })
  return s.histLoading
}
function rememberPrompt(s, text) {
  if (!text) return
  if (s.hist && s.hist[0] !== text) s.hist.unshift(text)
  s.histIdx = -1; s.histDraft = ''
}
function recallPrompt(s, dir) {
  const t = s.textarea, list = s.hist || []
  const next = (s.histIdx ?? -1) + dir
  if (next < -1 || next >= list.length) return false
  if ((s.histIdx ?? -1) === -1) s.histDraft = t.value // leaving the draft: keep it to come back to
  s.histIdx = next
  t.value = next === -1 ? s.histDraft || '' : list[next]
  const at = dir > 0 ? 0 : t.value.length // stepping back lands at the top, so ↑ keeps going; forward lands at the end
  t.setSelectionRange(at, at)
  s.histSetting = true; t.dispatchEvent(new Event('input')); s.histSetting = false
  return true
}

function autoGrow(t) { t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight, 220) + 'px' }

function wireComposer(s) {
  const t = s.textarea
  const sug = $('.suggest', s.root)
  let items = [], idx = 0
  const close = () => { sug.hidden = true; items = [] }
  const pick = i => { const c = items[i]; if (!c) return; t.value = `/${c.name} `; close(); autoGrow(t); updateSummary(s, {}); t.focus() }
  const show = () => {
    const m = t.value.match(/^\/(\S*)$/)
    if (!m) return close()
    if (!s.catalog?.commands) s.catalog = { ...(s.catalog || {}), commands: [] }
    const q = m[1].toLowerCase()
    const all = [...LOCAL_COMMANDS, ...s.catalog.commands.filter(c => !LOCAL_COMMANDS.some(l => l.name === c.name))]
    const rank = c => { const n = c.name.toLowerCase(); return n.startsWith(q) ? 0 : n.includes(q) ? 1 : (c.description || '').toLowerCase().includes(q) ? 2 : 9 }
    items = all.filter(c => rank(c) < 9).sort((a, b) => rank(a) - rank(b)).slice(0, 60)
    if (!items.length) return close()
    idx = 0
    sug.replaceChildren(...items.map((c, i) => h('button', { class: 'sug' + (i === 0 ? ' on' : ''), type: 'button', onmousedown: e => { e.preventDefault(); pick(i) } }, h('b', {}, '/' + c.name), h('span', {}, c.description))))
    sug.hidden = false
  }
  t.addEventListener('input', () => { if (s.histSetting) close(); else { s.histIdx = -1; show() } autoGrow(t); updateSummary(s, {}) })
  t.addEventListener('keydown', e => {
    if (!sug.hidden && items.length) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        idx = (idx + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length
        ;[...sug.children].forEach((b, i) => b.classList.toggle('on', i === idx))
        return
      }
      const exact = e.key === 'Enter' && t.value.trim() === `/${items[idx]?.name}`
      if (exact) close() // already typed in full: send it
      else if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) { e.preventDefault(); pick(idx); return }
      if (e.key === 'Escape') { close(); return }
    }
    if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !e.shiftKey && !e.altKey && !e.metaKey && !e.ctrlKey && !e.isComposing && t.selectionStart === t.selectionEnd) {
      const up = e.key === 'ArrowUp'
      const onEdge = up ? !t.value.slice(0, t.selectionStart).includes('\n') : !t.value.slice(t.selectionEnd).includes('\n')
      if (onEdge && (up || (s.histIdx ?? -1) > -1)) {
        e.preventDefault()
        if (s.hist) recallPrompt(s, up ? 1 : -1)
        else loadPromptHistory(s).then(() => recallPrompt(s, up ? 1 : -1))
        return
      }
    }
    if (e.key === 'Enter' && !e.shiftKey && !matchMedia('(pointer: coarse)').matches && !e.isComposing) { e.preventDefault(); sendMessage(s) }
  })
  t.addEventListener('focus', () => { loadPromptHistory(s) }, { once: true })
  t.addEventListener('blur', () => setTimeout(close, 150))
}

// Commands the CLI only offers in its terminal UI; the web app answers them itself.
const LOCAL_COMMANDS = [
  { name: 'help', description: 'Show every skill, agent and slash command' },
  { name: 'status', description: 'Model, permission mode, folder and cost for this session' },
]
function runLocalCommand(s, text) {
  const name = (text.match(/^\/(\S+)\s*$/) || [])[1]
  if (name === 'help') { const c = $('.s-catalog', s.root); c.hidden = false; return true }
  if (name === 'status') {
    const sum = s.summary || {}
    const lines = [`Model: ${sum.model || s.init?.model || 'default'}`, `Permission mode: ${sum.permissionMode || 'default'}`, `Folder: ${sum.cwd || ''}`, `Cost so far: $${(sum.costUsd || 0).toFixed(2)}`, `Commands available: ${s.catalog?.commands?.length || 0}`]
    if (s.init?.mcp_servers?.length) lines.push(`MCP: ${s.init.mcp_servers.map(m => `${m.name} (${m.status})`).join(', ')}`)
    append(s, h('div', { class: 'notice pre' }, lines.join('\n')))
    return true
  }
  return false
}

async function sendMessage(s) {
  const text = s.textarea.value.trim()
  if (s.imagesPending) return notice(s, 'Still preparing your image, one moment.')
  if (!text && !s.images.length) return
  rememberPrompt(s, text)
  if (!s.images.length && runLocalCommand(s, text)) { s.textarea.value = ''; autoGrow(s.textarea); updateSummary(s, {}); return }
  const refs = s.refs, images = s.images
  s.textarea.value = ''; autoGrow(s.textarea)
  s.refs = []; s.images = []; renderChips(s)
  s.stick = true
  updateSummary(s, {})
  try { await api(`/api/sessions/${s.id}/message`, { method: 'POST', body: { text, refs, images: images.map(i => ({ mediaType: i.mediaType, data: i.data })) } }) }
  catch (e) { notice(s, e.message, 'err'); s.textarea.value = text; s.refs = refs; s.images = images; renderChips(s); updateSummary(s, {}) }
}

/* ================= image attachments: picker button, paste, drag and drop ================= */
const IMG_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp']
const IMG_MAX_B64 = 4_900_000 // the API takes up to 5 MB per image
const IMG_MAX_SIDE = 2000 // larger gets downscaled anyway; this keeps uploads small from phones
const IMG_MAX_COUNT = 10

const fileToDataUrl = f => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(f) })

/** Read an image file into { mediaType, data, url }, re-encoding it when it's too big or a format the API won't take (e.g. HEIC). */
async function prepareImage(file) {
  let bmp = null
  try { bmp = await createImageBitmap(file) } catch {}
  const supported = IMG_TYPES.includes(file.type)
  if (supported && file.size * 4 / 3 < IMG_MAX_B64 && (!bmp || Math.max(bmp.width, bmp.height) <= IMG_MAX_SIDE)) {
    bmp?.close?.()
    const url = await fileToDataUrl(file)
    return { mediaType: file.type, data: url.slice(url.indexOf(',') + 1), url }
  }
  if (!bmp) throw new Error(`Couldn't read ${file.name || 'that image'}. Try a PNG or JPEG.`)
  let side = IMG_MAX_SIDE, url = ''
  for (let attempt = 0; attempt < 6; attempt++) {
    const scale = Math.min(1, side / Math.max(bmp.width, bmp.height))
    const c = document.createElement('canvas')
    c.width = Math.max(1, Math.round(bmp.width * scale)); c.height = Math.max(1, Math.round(bmp.height * scale))
    const ctx = c.getContext('2d')
    const png = file.type === 'image/png' && attempt === 0
    if (!png) { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height) } // JPEG has no transparency
    ctx.drawImage(bmp, 0, 0, c.width, c.height)
    url = png ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', attempt < 3 ? 0.86 : 0.72)
    if (url.length - url.indexOf(',') - 1 < IMG_MAX_B64) break
    if (attempt >= 1) side = Math.round(side * 0.75)
    url = ''
  }
  bmp.close?.()
  if (!url) throw new Error(`${file.name || 'That image'} is too large to send.`)
  return { mediaType: url.slice(5, url.indexOf(';')), data: url.slice(url.indexOf(',') + 1), url }
}

async function addImages(s, files) {
  files = [...files].filter(f => f && (f.type.startsWith('image/') || /\.(heic|heif|png|jpe?g|gif|webp)$/i.test(f.name || '')))
  if (!files.length) return
  const room = IMG_MAX_COUNT - s.images.length
  if (room <= 0) return notice(s, `You can attach up to ${IMG_MAX_COUNT} images per message.`, 'err')
  if (files.length > room) notice(s, `Only the first ${room} image${room === 1 ? '' : 's'} were added (${IMG_MAX_COUNT} per message at most).`, 'err')
  s.imagesPending = (s.imagesPending || 0) + 1
  try {
    for (const f of files.slice(0, room)) {
      try { s.images.push({ ...(await prepareImage(f)), name: f.name || 'Pasted image' }) }
      catch (e) { notice(s, e.message, 'err') }
      renderChips(s)
    }
  } finally { s.imagesPending--; updateSummary(s, {}) }
}

function wireImages(s) {
  const input = $('.img-input', s.root)
  $('.img', s.root).addEventListener('click', () => input.click())
  input.addEventListener('change', () => { addImages(s, input.files); input.value = ''; if (!isPhone()) s.textarea.focus() })
  s.textarea.addEventListener('paste', e => {
    // some browsers (iPhone Safari) expose a pasted image only through clipboardData.items, not .files
    const cd = e.clipboardData
    let files = [...(cd?.files || [])].filter(f => f.type.startsWith('image/'))
    if (!files.length) files = [...(cd?.items || [])].filter(i => i.kind === 'file' && i.type.startsWith('image/')).map(i => i.getAsFile()).filter(Boolean)
    if (!files.length) return
    if (!cd.getData('text/plain')) e.preventDefault() // keep any text that came along; a bare screenshot pastes nothing
    addImages(s, files)
  })
  const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files')
  let depth = 0
  s.root.addEventListener('dragenter', e => { if (!hasFiles(e)) return; e.preventDefault(); depth++; s.root.classList.add('drop-on') })
  s.root.addEventListener('dragover', e => { if (hasFiles(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy' } })
  s.root.addEventListener('dragleave', e => { if (!hasFiles(e)) return; if (--depth <= 0) { depth = 0; s.root.classList.remove('drop-on') } })
  s.root.addEventListener('drop', e => {
    if (!hasFiles(e)) return
    e.preventDefault(); depth = 0; s.root.classList.remove('drop-on')
    addImages(s, e.dataTransfer.files)
  })
}

/* ================= session picker: continue, branch, attach ================= */
function renderChips(s) {
  const box = $('.chips', s.root)
  box.hidden = !s.refs.length && !s.images.length
  box.replaceChildren(
    ...s.images.map((im, i) => h('span', { class: 'chip img-chip', title: im.name },
      h('img', { src: im.url, alt: '' }), h('span', {}, im.name),
      h('button', { 'aria-label': `Remove ${im.name}`, onclick: () => { s.images.splice(i, 1); renderChips(s); updateSummary(s, {}) } }, icon('x')))),
    ...s.refs.map((r, i) => h('span', { class: 'chip', title: shortPath(r.cwd) },
      icon('clip'), h('span', {}, r.title),
      h('button', { 'aria-label': `Remove ${r.title}`, onclick: () => { s.refs.splice(i, 1); renderChips(s) } }, icon('x')))))
}

let pickerMode = 'open', pickerTarget = null
async function openPicker(mode, target = null) {
  pickerMode = mode; pickerTarget = target
  $('#picker-title').textContent = mode === 'attach' ? 'Attach a session' : 'All sessions'
  $('#picker-help').textContent = mode === 'attach'
    ? 'Claude gets a summary of the conversation you pick along with your next message here.'
    : 'Continue picks up a conversation where it left off. Branch starts a copy with the same context and leaves the original as it was. Attach gives its context to the session you have open.'
  $('#picker-filter').value = ''
  $('#picker-list').replaceChildren(h('div', { class: 'loading' }, 'Loading…'))
  openSheet('picker')
  await loadAll()
  renderPicker()
}

function renderPicker() {
  const q = $('#picker-filter').value.trim().toLowerCase()
  const list = $('#picker-list')
  list.replaceChildren()
  const active = pickerTarget || state.sessions.get(state.active)
  const match = (title, cwd) => !q || title.toLowerCase().includes(q) || (cwd || '').toLowerCase().includes(q)
  const attach = (sessionId, cwd, title) => {
    if (!active) return alert('Open a session first, then attach another one to it.')
    if (!sessionId) return alert('That session has not started yet.')
    if (!active.refs.some(r => r.sessionId === sessionId)) active.refs.push({ sessionId, cwd, title: title.slice(0, 60) })
    renderChips(active); closeSheet('picker'); activate(active.id); active.textarea.focus()
  }
  const branch = (sessionId, cwd, title) => { if (!sessionId) return alert('That session has not started yet.'); closeSheet('picker'); startSession({ cwd, resume: sessionId, fork: true, title: `${title.slice(0, 36)} (branch)` }) }
  const row = (title, meta, actions, badge) => h('div', { class: 'pk' },
    h('div', { class: 'pk-main' }, h('div', { class: 'pk-title' }, title, badge ? h('span', { class: 'app-badge' }, badge) : null), h('div', { class: 'pk-meta' }, meta)),
    h('div', { class: 'pk-actions' }, actions.filter(Boolean)))
  const live = (state.all?.live || []).filter(x => match(x.title, x.cwd))
  const past = (state.all?.past || []).filter(x => match(x.title, x.cwd))
  if (live.length) list.append(h('div', { class: 'pk-group' }, 'Running now'), ...live.map(x => row(x.title, `${shortPath(x.cwd)}, ${x.status}`, [
    pickerMode !== 'attach' ? h('button', { class: 'btn small', onclick: () => { closeSheet('picker'); activate(x.id) } }, 'Open') : null,
    pickerMode !== 'attach' ? h('button', { class: 'btn small', onclick: () => branch(x.sdkSessionId, x.cwd, x.title) }, 'Branch') : null,
    active && active.id !== x.id ? h('button', { class: 'btn small primary', onclick: () => attach(x.sdkSessionId, x.cwd, x.title) }, 'Attach') : null,
  ])))
  if (past.length) list.append(h('div', { class: 'pk-group' }, 'Earlier'), ...past.map(x => row(x.title, `${shortPath(x.cwd)}, ${ago(x.lastModified)}${x.gitBranch && x.gitBranch !== 'HEAD' ? `, on ${x.gitBranch}` : ''}`, [
    pickerMode !== 'attach' ? h('button', { class: 'btn small', onclick: () => { closeSheet('picker'); resumeSession(x) } }, 'Continue') : null,
    pickerMode !== 'attach' ? h('button', { class: 'btn small', onclick: () => branch(x.sessionId, x.cwd, x.title) }, 'Branch') : null,
    active ? h('button', { class: 'btn small primary', onclick: () => attach(x.sessionId, x.cwd, x.title) }, 'Attach') : null,
  ], x.app ? 'Homebase' : null)))
  if (!live.length && !past.length) list.append(h('div', { class: 'loading' }, q ? 'No sessions match that search.' : 'No sessions yet.'))
}

/* ================= voice prompts (transcribed on the Mac) ================= */
function wireVoice(s) {
  const btn = $('.mic', s.root)
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') { btn.hidden = true; return }
  let rec = null, chunks = [], stream = null
  btn.addEventListener('click', async () => {
    if (rec && rec.state === 'recording') { rec.stop(); return }
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }) } catch (e) { return notice(s, `Microphone is blocked: ${e.message}`, 'err') }
    const type = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'].find(t => MediaRecorder.isTypeSupported?.(t)) || ''
    rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined)
    chunks = []
    rec.ondataavailable = e => e.data.size && chunks.push(e.data)
    rec.onstop = async () => {
      stream.getTracks().forEach(t => t.stop())
      btn.classList.remove('rec'); btn.classList.add('busy'); btn.setAttribute('aria-label', 'Record a voice prompt')
      const blob = new Blob(chunks, { type: rec.mimeType || type || 'audio/webm' })
      const prev = s.textarea.placeholder
      s.textarea.placeholder = 'Transcribing on your Mac…'
      try {
        const res = await fetch('/api/transcribe', { method: 'POST', headers: { 'content-type': (blob.type || 'audio/webm').split(';')[0], 'x-homebase': '1' }, body: blob })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(data.error || res.statusText)
        if (data.text) { s.textarea.value = (s.textarea.value ? s.textarea.value.trimEnd() + ' ' : '') + data.text; autoGrow(s.textarea); updateSummary(s, {}); s.textarea.focus() }
        else notice(s, "Didn't catch any speech. Try again a little closer to the mic.")
      } catch (e) { notice(s, `Couldn't transcribe: ${e.message}`, 'err') }
      finally { btn.classList.remove('busy'); s.textarea.placeholder = prev }
    }
    rec.start()
    btn.classList.add('rec'); btn.setAttribute('aria-label', 'Stop recording')
  })
}

/* ================= settings / admin ================= */
async function openAdmin() {
  openSheet('admin')
  const body = $('#admin-body')
  body.replaceChildren(h('div', { class: 'loading' }, 'Loading…'))
  let a, ls
  try { [a, ls] = await Promise.all([api('/api/admin'), fetch('/api/lock/status').then(r => r.json())]) } catch (e) { body.replaceChildren(h('div', { class: 'loading err' }, e.message)); return }
  const bio = biometricName()
  const pref = localStorage.getItem('cw-theme') || 'system'
  const seg = h('div', { class: 'seg', role: 'radiogroup', 'aria-label': 'Appearance' },
    ...[['system', 'Match device'], ['light', 'Light'], ['dark', 'Dark']].map(([v, l]) => h('button', { class: v === pref ? 'on' : '', role: 'radio', 'aria-checked': String(v === pref), onclick: e => { applyTheme(v); $$('button', seg).forEach(b => { b.classList.toggle('on', b === e.currentTarget); b.setAttribute('aria-checked', String(b === e.currentTarget)) }) } }, l)))

  const canPasskey = window.PublicKeyCredential && location.protocol === 'https:'
  const msg = h('p', { class: 'help', hidden: true })
  const say = (t, err) => { msg.textContent = t; msg.hidden = false; msg.style.color = err ? 'var(--red)' : '' }
  const toggle = h('input', { type: 'checkbox', role: 'switch', 'aria-label': `Require ${bio}`, checked: a.enabled ? true : null, disabled: !a.devices.length ? true : null })
  toggle.addEventListener('change', async () => {
    try { await api('/api/admin/lock', { method: 'POST', body: { enabled: toggle.checked } }); say(toggle.checked ? 'On. Your phone and other computers will ask for Face ID or Touch ID before opening Homebase.' : 'Off. Anyone signed in to your Tailscale account can open it.') }
    catch (e) { toggle.checked = !toggle.checked; say(e.message, true) }
  })
  const timeout = h('select', { 'aria-label': 'Lock again after' }, ...[[1, '1 hour'], [4, '4 hours'], [12, '12 hours'], [24, '1 day'], [168, '1 week']].map(([v, l]) => h('option', { value: v, selected: Number(a.timeoutHours) === v ? true : null }, l)))
  timeout.addEventListener('change', () => api('/api/admin/lock', { method: 'POST', body: { timeoutHours: Number(timeout.value) } }).catch(e => say(e.message, true)))

  const devices = h('div', { class: 'devices' }, a.devices.length ? a.devices.map(d => h('div', { class: 'device' },
    h('div', {}, h('b', {}, d.name), h('small', {}, `Added ${ago(d.createdAt)}${d.lastUsedAt ? `, last used ${ago(d.lastUsedAt)}` : ''}`)),
    h('button', { class: 'btn small danger', onclick: async () => { if (!confirm(`Remove ${d.name}? It won't be able to unlock Homebase.`)) return; await api('/api/admin/devices/remove', { method: 'POST', body: { id: d.id } }); openAdmin() } }, 'Remove'))) : h('p', {}, 'No devices yet. Add this one, then turn the lock on.'))

  const addBtn = h('button', { class: 'btn primary', disabled: canPasskey ? null : true, onclick: async () => {
    try {
      const name = prompt('Name this device', /iPhone/.test(navigator.userAgent) ? 'iPhone' : /iPad/.test(navigator.userAgent) ? 'iPad' : /Mac/.test(navigator.userAgent) ? 'Mac' : 'This device')
      if (name === null) return
      const { challenge } = await api('/api/lock/challenge', { method: 'POST' })
      const cred = await navigator.credentials.create({
        publicKey: {
          challenge: fromB64u(challenge), rp: { name: 'Homebase', id: location.hostname },
          user: { id: crypto.getRandomValues(new Uint8Array(16)), name: 'Homebase', displayName: `Homebase (${name})` },
          pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
          authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' },
          attestation: 'none', timeout: 60000,
          excludeCredentials: ls.deviceIds.map(id => ({ type: 'public-key', id: fromB64u(id) })),
        },
      })
      const pk = cred.response.getPublicKey?.()
      if (!pk) throw new Error('This browser is too old to add a device.')
      await api('/api/admin/devices', { method: 'POST', body: { id: b64u(cred.rawId), publicKey: b64u(pk), alg: cred.response.getPublicKeyAlgorithm(), clientDataJSON: b64u(cred.response.clientDataJSON), name } })
      openAdmin()
    } catch (e) { say(e.name === 'NotAllowedError' ? 'Cancelled.' : e.name === 'InvalidStateError' ? 'This device is already added.' : e.message, true) }
  } }, 'Add this device')

  body.replaceChildren(
    h('section', { class: 'adm' }, h('h3', {}, 'Appearance'), seg),
    (() => {
      const mk = (key, label, sub, onOn) => {
        const inp = h('input', { type: 'checkbox', role: 'switch', 'aria-label': label, checked: localStorage.getItem(key) === 'on' || (key === 'cw-sound' && localStorage.getItem(key) !== 'off') ? true : null })
        inp.addEventListener('change', async () => {
          if (inp.checked && onOn && !(await onOn())) { inp.checked = false; return }
          localStorage.setItem(key, inp.checked ? 'on' : 'off')
        })
        return h('div', { class: 'row' }, h('div', { class: 'label' }, h('b', {}, label), h('small', {}, sub)), h('label', { class: 'switch' }, inp, h('span')))
      }
      const canNotify = 'Notification' in window
      return h('section', { class: 'adm' }, h('h3', {}, 'Alerts'),
        h('p', {}, 'When an agent needs you or finishes in a tab you are not looking at.'),
        mk('cw-sound', 'Play a sound', 'A short chime in this browser'),
        canNotify ? mk('cw-notify', 'Show notifications', Notification.permission === 'denied' ? 'Blocked in browser settings' : 'System notifications from this browser', async () => (await Notification.requestPermission()) === 'granted') : h('p', {}, 'On iPhone, add Homebase to your Home Screen to allow notifications.'))
    })(),
    h('section', { class: 'adm' },
      h('h3', {}, 'Face ID and Touch ID'),
      h('p', {}, `Ask for ${bio} before Homebase opens on your phone or another computer. It never asks on this Mac itself.`),
      h('div', { class: 'row' }, h('div', { class: 'label' }, h('b', {}, `Require ${bio}`), h('small', {}, a.devices.length ? `${a.devices.length} device${a.devices.length > 1 ? 's' : ''} can unlock` : 'Add a device first')), h('label', { class: 'switch' }, toggle, h('span'))),
      h('div', { class: 'row' }, h('div', { class: 'label' }, h('b', {}, 'Lock again after')), timeout),
      devices,
      canPasskey ? null : h('p', {}, 'Open Homebase from its Tailscale address (https) to add a device. It can’t be done from localhost.'),
      h('div', { class: 'row' }, addBtn, a.enabled && !ls.local ? h('button', { class: 'btn', onclick: async () => { await api('/api/lock/lock', { method: 'POST' }); location.reload() } }, 'Lock now') : null),
      msg),
    wifiSection(a.wifi, a.wifiDevice),
    h('section', { class: 'adm' },
      h('h3', {}, 'Sessions'),
      h('div', { class: 'row' }, h('div', { class: 'label' }, h('b', {}, `${state.sessions.size} running`), h('small', {}, 'Ending a session stops Claude. You can continue it later from History.')),
        h('button', { class: 'btn danger', disabled: state.sessions.size ? null : true, onclick: async () => { if (!confirm('End every running session?')) return; await api('/api/admin/end-all', { method: 'POST' }); location.reload() } }, 'End all'))),
    h('section', { class: 'adm' },
      h('h3', {}, 'Access'),
      h('dl', { class: 'kv' },
        h('dt', {}, 'You are'), h('dd', {}, a.who === 'local' ? 'On this Mac' : a.who),
        h('dt', {}, 'Allowed accounts'), h('dd', {}, a.allowedUsers || 'Anyone on your tailnet'),
        h('dt', {}, 'Project folders'), h('dd', {}, a.roots.map(shortPath).join(', ')))),
  )
}
/* Wi-Fi access (server/lan.mjs): plain HTTP on the local network, paired with an access code shown only here. */
function wifiSection(w, onWifi) {
  if (!w) return null
  if (onWifi) return h('section', { class: 'adm' }, h('h3', {}, 'Wi-Fi access'), h('p', {}, 'You are connected over Wi-Fi. Change Wi-Fi and lock settings from your Mac or over Tailscale.'))
  const msg = h('p', { class: 'help', hidden: true })
  const toggle = h('input', { type: 'checkbox', role: 'switch', 'aria-label': 'Allow Wi-Fi access', checked: w.enabled ? true : null })
  toggle.addEventListener('change', async () => {
    try { await api('/api/admin/wifi', { method: 'POST', body: { enabled: toggle.checked } }); openAdmin() }
    catch (e) { toggle.checked = !toggle.checked; msg.textContent = e.message; msg.hidden = false }
  })
  const code = h('code', { class: 'wifi-code', 'data-hidden': 'true' }, w.code || '')
  const reveal = h('button', { class: 'btn small', onclick: () => { const hid = code.dataset.hidden === 'true'; code.dataset.hidden = String(!hid); reveal.textContent = hid ? 'Hide' : 'Show' } }, 'Show')
  return h('section', { class: 'adm' },
    h('h3', {}, 'Wi-Fi access'),
    h('p', {}, 'Open Homebase from a phone or computer on the same Wi-Fi without Tailscale. Each device is paired once with the code below.'),
    h('div', { class: 'row' }, h('div', { class: 'label' }, h('b', {}, 'Allow Wi-Fi access'), h('small', {}, w.enabled ? `On, port ${w.port}` : 'Off')), h('label', { class: 'switch' }, toggle, h('span'))),
    w.enabled ? h('div', { class: 'wifi-box' },
      h('div', { class: 'row' }, h('div', { class: 'label' }, h('b', {}, 'Open on your phone'), ...w.urls.map(u => h('small', { class: 'wifi-url' }, u)))),
      h('div', { class: 'row' }, h('div', { class: 'label' }, h('b', {}, 'Access code'), code), reveal),
      h('div', { class: 'devices' }, w.devices.length ? w.devices.map(d => h('div', { class: 'device' }, h('div', {}, h('b', {}, d.name), h('small', {}, `Paired ${ago(d.addedAt)} from ${d.ip?.replace(/^::ffff:/, '')}${d.lastSeenAt ? `, last seen ${ago(d.lastSeenAt)}` : ''}`)))) : h('p', {}, 'No devices paired yet.')),
      h('div', { class: 'row' }, h('button', { class: 'btn danger', onclick: async () => { if (!confirm('Make a new code and forget every paired Wi-Fi device?')) return; await api('/api/admin/wifi', { method: 'POST', body: { rotate: true } }); openAdmin() } }, 'New code, forget devices')),
      h('p', { class: 'help' }, 'Wi-Fi access is not encrypted: someone on the same network could capture it. Use it on Wi-Fi you trust; Tailscale stays the secure way in, and voice input only works there (browsers allow the microphone on HTTPS only).')) : null,
    msg)
}
$('#open-admin').addEventListener('click', openAdmin)
$('#open-admin-phone').addEventListener('click', openAdmin)

/* ================= shell ================= */
function openRail() { document.body.classList.add('rail-open') }
function closeRail() { document.body.classList.remove('rail-open') }
$('#open-rail').addEventListener('click', openRail)
$('#phonebar-title').addEventListener('click', openRail)
$('#empty-open').addEventListener('click', openRail)
$('#close-rail').addEventListener('click', closeRail)
$('#scrim').addEventListener('click', closeRail)
$('#project-filter').addEventListener('input', renderProjects)
$('#open-picker').addEventListener('click', () => openPicker('open'))
$('#picker-filter').addEventListener('input', renderPicker)
$('#recent-scope').addEventListener('click', e => {
  const b = e.target.closest('button[data-scope]')
  if (!b) return
  state.recentScope = b.dataset.scope
  localStorage.setItem('cw-recent', state.recentScope)
  $$('#recent-scope button').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', String(x === b)) })
  renderRecent()
})
setInterval(() => { renderLanes(); renderRecent() }, 60000)

async function boot() {
  try {
    const st = await fetch('/api/lock/status').then(r => r.json())
    if (!st.unlocked) return showLock()
    state.recentScope = localStorage.getItem('cw-recent') || 'app'
    $$('#recent-scope button').forEach(x => { x.classList.toggle('on', x.dataset.scope === state.recentScope); x.setAttribute('aria-checked', String(x.dataset.scope === state.recentScope)) })
    $('#app').hidden = false
    await loadProjects()
    const existing = await api('/api/sessions')
    for (const sum of existing) attachSession(sum)
    state.booted = true
    await WS.init()
    loadAll()
  } catch (e) {
    if (e instanceof LockedError) return
    document.body.replaceChildren(h('div', { class: 'fatal' }, `Couldn't load Homebase: ${e.message}`))
  }
}
