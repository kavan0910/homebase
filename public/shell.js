'use strict'
/* Homebase shell: the four destinations (Home, Projects, History, Search), the Home dashboard and phone navigation.
   It sits on top of app.js / workspace.js and only uses what they already expose (state, WS, api, h, icon …). */
;(() => {
  const body = document.body
  const nav = $('#nav')
  const empty = $('#empty')
  let view = 'home'

  /* ---------------- where are we ---------------- */
  const inSpace = () => empty.hidden // #empty is the Home dashboard: hidden means a space is open
  const calm = matchMedia('(prefers-reduced-motion: reduce)')
  // Animate a view change with the View Transitions API where the browser has it (cross-fade + rise), else just do it.
  const morph = fn => (document.startViewTransition && !calm.matches) ? document.startViewTransition(fn) : fn()
  const ind = h('i', { class: 'nav-ind', 'aria-hidden': 'true' })
  nav.prepend(ind)
  function placeInd() {
    const cur = $('.nav-item[aria-current="page"]', nav)
    ind.style.opacity = cur ? '1' : '0'
    if (!cur) return
    const r = cur.getBoundingClientRect(), n = nav.getBoundingClientRect()
    ind.style.transform = `translate(${r.left - n.left}px, ${r.top - n.top}px)`
    ind.style.width = r.width + 'px'; ind.style.height = r.height + 'px'
  }
  addEventListener('resize', () => requestAnimationFrame(placeInd))
  function setView(v) {
    view = v
    body.dataset.view = v
    for (const b of $$('.nav-item[data-go]', nav)) {
      const on = b.dataset.go === v
      if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current')
    }
    requestAnimationFrame(placeInd)
  }
  function railSection(name) { $(`#rail-nav button[data-view="${name}"]`)?.click() }
  function goHome() {
    if (WS.state.activeSpace) { WS.state.activeSpace = null; WS.render() }
    railSection('active')
    setView('home')
    syncSpace()
    renderHome()
  }

  /* ---------------- navigation ---------------- */
  nav.addEventListener('click', e => {
    const b = e.target.closest('.nav-item[data-go]')
    if (!b) return
    const go = b.dataset.go
    if (go === 'home') morph(goHome)
    else if (go === 'projects') { railSection('projects'); setView('projects'); if (!isPhone()) setTimeout(() => $('#project-filter')?.focus({ preventScroll: true }), 0) }
    else if (go === 'history') { railSection('recent'); setView('history') }
    else if (go === 'search') WS.openPalette()
    else if (go === 'theme') $('#theme-toggle')?.click()
    else if (go === 'settings') openAdmin()
  })
  $('#home-settings').addEventListener('click', () => openAdmin())
  $('#home-new').addEventListener('click', () => { railSection('projects'); setView('projects') })
  $('#empty-open').addEventListener('click', () => setView('projects'))

  // Phone: a session opens full screen; Back (button or browser) returns to where you were.
  let pushed = false
  const back = $('#hb-back')
  back.addEventListener('click', () => { if (pushed) history.back(); else morph(goHome) })
  window.addEventListener('popstate', () => { if (pushed && inSpace()) { pushed = false; morph(goHome) } })
  const more = $('#hb-more')
  more.addEventListener('click', () => {
    const pane = $('#stage .pane.focused') || $('#stage .pane')
    if (!pane) return
    const on = pane.classList.toggle('tools-open')
    more.setAttribute('aria-expanded', String(on))
  })
  const syncSpace = () => {
    const on = inSpace()
    body.classList.toggle('in-space', on)
    back.hidden = !on
    more.hidden = !on
    if (on) {
      if (view !== 'space') setView('space')
      if (isPhone() && !pushed) { history.pushState({ hb: 'space' }, ''); pushed = true }
    } else if (view === 'space') { setView('home'); renderHome() }
  }
  new MutationObserver(syncSpace).observe(empty, { attributes: true, attributeFilter: ['hidden'] })
  // picking something from a list on the phone opens it, so leave the list page
  $('#rail').addEventListener('click', e => { if (isPhone() && e.target.closest('.lane, .rc, .proj-name')) setTimeout(() => { if (!inSpace()) setView('home') }, 0) })

  /* ---------------- Home dashboard ---------------- */
  const hello = () => { const hr = new Date().getHours(); return hr < 5 ? 'Working late' : hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening' }
  // Opening a session: the window you tapped grows into the session (shared-element view transition).
  const open = (a, from) => {
    const win = from || $(`#house-wins .win[data-ref="${CSS.escape(a.ref)}"]`)
    if (win && document.startViewTransition && !calm.matches) {
      win.style.viewTransitionName = 'hb-room'
      const vt = document.startViewTransition(() => {
        win.style.viewTransitionName = ''
        WS.reveal(a.kind, a.ref); setView('space')
        const pane = $('#stage .pane.focused') || $('#stage')
        if (pane) pane.style.viewTransitionName = 'hb-room'
      })
      vt.finished.finally(() => $$('[style*="hb-room"]').forEach(e => { e.style.viewTransitionName = '' }))
    } else morph(() => { WS.reveal(a.kind, a.ref); setView('space') })
  }

  /* ---------------- the house: one window per session ---------------- */
  // Windows keep their place while a session lives, so "the second window on the left" stays the same session.
  const winOf = new Map()
  function windowNumber(ref) {
    if (!winOf.has(ref)) { const used = new Set(winOf.values()); let n = 1; while (used.has(n)) n++; winOf.set(ref, n) }
    return winOf.get(ref)
  }
  const STATUS_WORD = { waiting: 'needs you', running: 'working', working: 'working', starting: 'starting', done: 'finished', idle: 'idle', limited: 'paused for limit', error: 'stopped', closed: 'closed', exited: 'stopped' }
  function renderHouse(list, needs, working) {
    const live = new Set(list.map(a => a.ref))
    for (const ref of [...winOf.keys()]) if (!live.has(ref)) winOf.delete(ref)
    const byNum = new Map(list.map(a => [windowNumber(a.ref), a]))
    const cols = 3
    const top = Math.max(6, ...byNum.keys())
    const count = Math.ceil(top / cols) * cols
    const wins = $('#house-wins')
    $('#house').style.setProperty('--rows', String(count / cols))
    const kids = []
    for (let n = 1; n <= count; n++) {
      const a = byNum.get(n)
      if (!a) { kids.push(h('i', { class: 'win empty', 'aria-hidden': 'true' })); continue }
      const label = `Window ${n}: ${a.title}, ${STATUS_WORD[a.status] || a.status}`
      const b = h('button', { class: 'win', 'data-status': a.status, 'data-ref': a.ref, 'data-n': String(n), 'aria-label': label, title: `${a.title}\n${projectName(a.cwd)} · ${STATUS_WORD[a.status] || a.status}`, style: `--d:${(n * 0.37) % 2.4}s`, onclick: e => open(a, e.currentTarget) },
        h('i', { class: 'glass' }), h('i', { class: 'sill' }))
      kids.push(b)
    }
    wins.replaceChildren(...kids)
    const scene = $('#scene')
    scene.dataset.busy = String(working.length > 0)   // chimney smoke
    scene.dataset.porch = String(needs.length > 0)     // porch light: someone's at the door
  }
  // The sky follows the clock where your laptop is.
  function sky() {
    const hr = new Date().getHours()
    $('#scene').dataset.sky = hr >= 21 || hr < 5 ? 'night' : hr < 8 ? 'dawn' : hr < 17 ? 'day' : 'dusk'
  }
  // Hovering a row lights up its window, and the other way round.
  function link(ref, on) { for (const e of $$(`[data-ref="${CSS.escape(ref)}"]`, empty)) e.classList.toggle('hl', on) }
  empty.addEventListener('pointerover', e => { const t = e.target.closest('[data-ref]'); if (t) link(t.dataset.ref, true) })
  empty.addEventListener('pointerout', e => { const t = e.target.closest('[data-ref]'); if (t) link(t.dataset.ref, false) })

  function needCard(a) {
    const s = a.kind === 'chat' ? state.sessions.get(a.ref) : null
    const asks = s ? [...s.asks.values()] : []
    const ask = asks[0]
    const card = h('article', { class: 'need', 'data-status': 'waiting', 'data-ref': a.ref })
    const title = ask?.querySelector('.ask-title')?.textContent || 'Claude needs your answer'
    const detail = ask?.querySelector('pre')?.textContent || ask?.querySelector('.q-text')?.textContent || ''
    const isQuestion = Boolean(ask?.querySelector('.q'))
    card.append(
      h('header', {}, h('span', { class: 'pill', 'data-status': 'waiting' }, 'Needs you'), h('span', { class: 'need-where' }, `W${windowNumber(a.ref)} · ${projectName(a.cwd)}`)),
      h('h3', {}, a.title),
      h('p', { class: 'need-ask' }, title),
      detail ? h('pre', { class: 'need-detail' }, detail.slice(0, 220)) : null,
      h('div', { class: 'need-actions' },
        ask && !isQuestion ? h('button', { class: 'btn', onclick: () => ask.querySelector('.ask-actions .btn:not(.primary)')?.click() }, 'Decline') : null,
        ask && !isQuestion ? h('button', { class: 'btn primary', onclick: () => ask.querySelector('.ask-actions .btn.primary')?.click() }, 'Allow') : null,
        h('button', { class: 'btn ghost', onclick: () => open(a) }, isQuestion ? 'Answer' : 'Open')))
    return card
  }
  function row(a) {
    return h('button', { class: 'hrow', 'data-status': a.status, 'data-ref': a.ref, onclick: () => open(a) },
      h('span', { class: 'hrow-win', 'aria-hidden': 'true' }, `W${windowNumber(a.ref)}`),
      h('span', { class: 'status-dot', role: 'img', 'aria-label': WS.STATUS_TEXT[a.status] || a.status }),
      h('span', { class: 'hrow-main' }, h('b', {}, a.title), h('small', {}, a.detail)),
      h('span', { class: 'hrow-where' }, projectName(a.cwd)),
      icon('chev', 'hrow-go'))
  }
  // Headline words rise in one after another (split-text reveal). Tokens marked with * get a hand-drawn underline.
  // Only rebuilt when the words change, so the 30s refresh doesn't replay it.
  function words(el, text, start) {
    if (el.dataset.text === text) return
    el.dataset.text = text
    const plain = text.replace(/\*/g, '')
    el.setAttribute('aria-label', plain)
    const parts = text.split(/(\*[^*]+\*)/).filter(Boolean)
    let i = start
    const out = []
    for (const part of parts) {
      const marked = part.startsWith('*')
      const ws = part.replace(/\*/g, '').split(' ').filter(Boolean)
      const group = ws.map((w, k) => { const span = h('span', { class: 'w', 'aria-hidden': 'true', style: `--i:${i++}` }, h('span', {}, w)); return k < ws.length - 1 ? [span, ' '] : [span] }).flat()
      if (marked) out.push(h('span', { class: 'mk', 'aria-hidden': 'true', style: `--i:${i}` }, ...group))
      else out.push(...group)
      out.push(' ')
    }
    el.replaceChildren(...out)
  }
  // Legend counts tick to their new value.
  function countTo(k, n) {
    const el = $(`.key[data-k="${k}"] b`)
    if (!el) return
    const from = Number(el.dataset.n) || 0
    el.dataset.n = String(n)
    el.closest('.key').classList.toggle('zero', n === 0)
    if (from === n || calm.matches) { el.textContent = String(n); return }
    const t0 = performance.now(), dur = 480
    const step = t => { const p = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - p, 3); el.textContent = String(Math.round(from + (n - from) * e)); if (p < 1) requestAnimationFrame(step) }
    requestAnimationFrame(step)
  }
  $('#legend').addEventListener('click', e => {
    const k = e.target.closest('.key')?.dataset.k
    const sec = $({ need: '#home-needs', work: '#home-working', done: '#home-done' }[k] || '#none')
    if (sec && !sec.hidden) sec.scrollIntoView({ behavior: calm.matches ? 'auto' : 'smooth', block: 'start' })
    else if (k === 'done') { railSection('recent'); setView('history') }
  })
  function fill(sec, listId, nId, items, make) {
    $(sec).hidden = !items.length
    $(listId).replaceChildren(...items.map(make))
    if (nId) $(nId).textContent = items.length ? String(items.length) : ''
  }

  let pending = 0
  function renderHome() {
    pending = 0
    if (!WS?.agents) return
    const list = WS.agents()
    const needs = list.filter(a => a.status === 'waiting')
    const working = list.filter(a => a.status === 'running' || a.status === 'working' || a.status === 'starting')
    const done = list.filter(a => a.status === 'done' || (a.status === 'idle' && a.kind === 'chat' && state.sessions.get(a.ref)?.lastDone)).slice(0, 5)
    $('#home-date').textContent = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })
    const n = x => x === 1 ? '1 session' : `${x} sessions`
    const headB = needs.length ? `${n(needs.length)} *need${needs.length > 1 ? '' : 's'} you.*` : working.length ? `${n(working.length)} ${working.length > 1 ? 'are' : 'is'} *working.*` : list.length ? 'The house is *resting.*' : 'The house is *quiet.*'
    words($('#home-hello-a'), hello() + '.', 0); words($('#home-hello-b'), headB, 2)
    $('#home-hello').dataset.tone = needs.length ? 'need' : working.length ? 'work' : 'calm'
    countTo('need', needs.length); countTo('work', working.length); countTo('done', done.length)
    renderHouse(list, needs, working); sky()
    // the headline already names the most urgent thing; the line under it adds the rest
    const bits = []
    if (needs.length && working.length) bits.push(`${working.length} more working`)
    if (needs.length) bits.push('approve right here, no need to open the session')
    else if (working.length) bits.push(done.length ? `${done.length} finished recently` : 'it keeps going when you close this page')
    if (!bits.length && list.length) bits.push(`${list.length} session${list.length > 1 ? 's' : ''} open, all idle`)
    const sum = bits.join(' · ')
    $('#home-sum').textContent = sum ? sum[0].toUpperCase() + sum.slice(1) : 'Nothing running right now.'
    fill('#home-needs', '#home-needs-list', '#home-needs-n', needs, needCard)
    fill('#home-working', '#home-working-list', '#home-working-n', working, row)
    fill('#home-done', '#home-done-list', null, done, row)
    $('#home-quiet').hidden = true // the house itself shows the quiet state
    const badge = $('#nav-badge')
    badge.hidden = !needs.length
    badge.textContent = needs.length ? String(needs.length) : ''
    badge.setAttribute('aria-label', `${needs.length} need you`)
  }
  const schedule = () => { if (!pending) pending = requestAnimationFrame(renderHome) }
  // the inbox list re-renders whenever any agent changes, so follow it
  new MutationObserver(schedule).observe($('#lanes'), { childList: true, subtree: true, attributes: true })
  new MutationObserver(schedule).observe($('#sessions'), { childList: true, subtree: true })
  setInterval(renderHome, 30000)

  setView('home')
  // Start on Home (the overview) unless a link points at a session (#<id>); wait for the workspace to boot first.
  // state.booted flips before WS.init() has loaded the layout, so wait until the stage or Home has really rendered.
  let touched = false
  nav.addEventListener('click', () => { touched = true }, true)
  const boot = setInterval(() => {
    if (!state.booted || !WS.state || !document.querySelector('#stage > *, #quick > *')) return
    clearInterval(boot)
    setTimeout(() => { if (!touched) { if (!location.hash) goHome(); else syncSpace() } renderHome(); requestAnimationFrame(() => body.classList.remove('hb-boot')); setTimeout(() => empty.classList.add('home-loaded'), 1800) }, 150)
  }, 100)
  setTimeout(() => body.classList.remove('hb-boot'), 3000) // never stay hidden if boot stalls
  window.HB = { goHome, setView, renderHome, windowNumber }
  WS.renderInbox?.() // redraw the list now that window numbers exist
  document.fonts?.ready.then(placeInd)
})()
