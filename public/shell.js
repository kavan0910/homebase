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
  const open = a => morph(() => { WS.reveal(a.kind, a.ref); setView('space') })

  function needCard(a) {
    const s = a.kind === 'chat' ? state.sessions.get(a.ref) : null
    const asks = s ? [...s.asks.values()] : []
    const ask = asks[0]
    const card = h('article', { class: 'need', 'data-status': 'waiting' })
    const title = ask?.querySelector('.ask-title')?.textContent || 'Claude needs your answer'
    const detail = ask?.querySelector('pre')?.textContent || ask?.querySelector('.q-text')?.textContent || ''
    const isQuestion = Boolean(ask?.querySelector('.q'))
    card.append(
      h('header', {}, h('span', { class: 'pill', 'data-status': 'waiting' }, 'Needs you'), h('span', { class: 'need-where' }, projectName(a.cwd))),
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
    return h('button', { class: 'hrow', 'data-status': a.status, onclick: () => open(a) },
      h('span', { class: 'status-dot', role: 'img', 'aria-label': WS.STATUS_TEXT[a.status] || a.status }),
      h('span', { class: 'hrow-main' }, h('b', {}, a.title), h('small', {}, a.detail)),
      h('span', { class: 'hrow-where' }, projectName(a.cwd)),
      icon('chev', 'hrow-go'))
  }
  // Headline words rise in one after another (split-text reveal, as on a quarter of the award sites).
  // Only rebuilt when the words change, so the 30s refresh doesn't replay it.
  function words(el, text, start) {
    if (el.dataset.text === text) return
    el.dataset.text = text
    el.setAttribute('aria-label', text)
    el.replaceChildren(...text.split(' ').flatMap((w, i, all) => {
      const span = h('span', { class: 'w', 'aria-hidden': 'true', style: `--i:${start + i}` }, h('span', {}, w))
      return i < all.length - 1 ? [span, ' '] : [span]
    }))
  }
  // Stat tiles: numbers count up to their new value (Higgsfield/Linear-style live counters).
  function countTo(k, n) {
    const el = $(`.stat[data-k="${k}"] .stat-n`)
    if (!el) return
    const from = Number(el.dataset.n) || 0
    el.dataset.n = String(n)
    el.closest('.stat').classList.toggle('zero', n === 0)
    if (from === n) { el.textContent = String(n); return }
    if (calm.matches) { el.textContent = String(n); return }
    const t0 = performance.now(), dur = 520
    const step = t => { const p = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - p, 3); el.textContent = String(Math.round(from + (n - from) * e)); if (p < 1) requestAnimationFrame(step) }
    requestAnimationFrame(step)
    const tile = el.closest('.stat'); tile.classList.remove('bump'); void tile.offsetWidth; tile.classList.add('bump')
  }
  $('#home-stats').addEventListener('click', e => {
    const k = e.target.closest('.stat')?.dataset.k
    const go = { need: '#home-needs', work: '#home-working', done: '#home-done' }[k]
    if (k === 'proj') { railSection('projects'); setView('projects'); return }
    const sec = go && $(go)
    if (sec && !sec.hidden) sec.scrollIntoView({ behavior: calm.matches ? 'auto' : 'smooth', block: 'start' })
    else if (k === 'done') { railSection('recent'); setView('history') }
  })
  // Cursor spotlight on cards: a soft light follows the pointer (desktop only; touch has no hover).
  empty.addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse') return
    const c = e.target.closest('.need, .stat, .home-rows, .quick button, .home-quiet')
    if (!c) return
    const r = c.getBoundingClientRect()
    c.style.setProperty('--mx', `${e.clientX - r.left}px`); c.style.setProperty('--my', `${e.clientY - r.top}px`)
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
    const headB = needs.length ? `${needs.length} need${needs.length > 1 ? '' : 's'} you.` : working.length ? `${working.length} working.` : 'All clear.'
    words($('#home-hello-a'), hello() + '.', 0); words($('#home-hello-b'), headB, 2)
    $('#home-hello').dataset.tone = needs.length ? 'need' : working.length ? 'work' : 'calm'
    countTo('need', needs.length); countTo('work', working.length); countTo('done', done.length); countTo('proj', state.projects?.length || 0)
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
    $('#home-quiet').hidden = Boolean(list.length)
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
    setTimeout(() => { if (!touched) { if (!location.hash) goHome(); else syncSpace() } renderHome(); requestAnimationFrame(() => body.classList.remove('hb-boot')) }, 150)
  }, 100)
  setTimeout(() => body.classList.remove('hb-boot'), 3000) // never stay hidden if boot stalls
  window.HB = { goHome, setView, renderHome }
  document.fonts?.ready.then(placeInd)
})()
