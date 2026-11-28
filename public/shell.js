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
  function setView(v) {
    view = v
    body.dataset.view = v
    for (const b of $$('.nav-item[data-go]', nav)) {
      const on = b.dataset.go === v
      if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current')
    }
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
    if (go === 'home') goHome()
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
  back.addEventListener('click', () => { if (pushed) history.back(); else goHome() })
  window.addEventListener('popstate', () => { if (pushed && inSpace()) { pushed = false; goHome() } })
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
  const open = a => { WS.reveal(a.kind, a.ref); setView('space') }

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
    $('#home-hello').textContent = hello()
    const bits = []
    if (needs.length) bits.push(`${needs.length} need${needs.length > 1 ? '' : 's'} you`)
    if (working.length) bits.push(`${working.length} working`)
    if (!bits.length && list.length) bits.push(`${list.length} session${list.length > 1 ? 's' : ''} open, all idle`)
    $('#home-sum').textContent = bits.length ? bits.join(' · ') : 'Nothing running right now.'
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
    setTimeout(() => { if (!touched) { if (!location.hash) goHome(); else syncSpace() } renderHome() }, 150)
  }, 100)
  window.HB = { goHome, setView, renderHome }
})()
