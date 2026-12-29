'use strict'
/* Homebase shell: the destinations (Home, Projects, History, Search), the Home overview and phone navigation.
   It sits on top of app.js / workspace.js and only uses what they already expose (state, WS, api, h, icon …).
   Design brief: design/REDESIGN.md. The signature is the step trace: every Claude session drawn as the tool
   steps it has taken (look, edit, run, agent), newest at the right, the step in progress lit. */
;(() => {
  const body = document.body
  const nav = $('#nav')
  const home = $('#empty')
  const stage = $('#stage')
  const pages = { home, projects: $('#page-projects'), history: $('#page-history') }
  const calm = matchMedia('(prefers-reduced-motion: reduce)')
  const hover = matchMedia('(hover: hover) and (pointer: fine)')
  let view = 'home'

  /* ---------------- where are we ---------------- */
  const inSpace = () => !stage.hidden && Boolean(WS.state?.activeSpace)
  // View changes cross-fade with the View Transitions API where the browser has it.
  const morph = fn => (document.startViewTransition && !calm.matches) ? document.startViewTransition(fn) : fn()
  function setView(v) {
    view = v
    body.dataset.view = v
    for (const [k, el] of Object.entries(pages)) el.hidden = k === 'home' ? (v !== 'home' || inSpace()) : v !== k
    body.classList.toggle('in-space', v === 'space')
    $('#hb-back').hidden = v !== 'space'
    $('#hb-more').hidden = v !== 'space'
    const cur = v === 'space' ? null : v
    for (const b of $$('.nav-item[data-go]', nav)) {
      if (b.dataset.go === cur) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current')
    }
  }
  function goHome() {
    if (WS.state.activeSpace) { WS.state.activeSpace = null; WS.render() }
    setView('home')
    renderHome()
  }
  function goList(v) {
    setView(v)
    const pg = pages[v]
    pg.scrollTop = 0
    if (v === 'projects' && !isPhone()) setTimeout(() => $('#project-filter')?.focus({ preventScroll: true }), 0)
    if (v === 'history') loadAll()
  }

  /* ---------------- navigation ---------------- */
  nav.addEventListener('click', e => {
    const b = e.target.closest('.nav-item[data-go]')
    if (!b) return
    const go = b.dataset.go
    if (go === 'home') morph(goHome)
    else if (go === 'projects' || go === 'history') morph(() => goList(go))
    else if (go === 'search') WS.openPalette()
  })
  $('#home-settings').addEventListener('click', () => openAdmin())
  $('#home-search').addEventListener('click', () => WS.openPalette())
  $('#home-new').addEventListener('click', () => morph(() => goList('projects')))
  $('#home-new-top').addEventListener('click', () => morph(() => goList('projects')))
  $('#side-new').addEventListener('click', () => morph(() => goList('projects')))
  $('#empty-open').addEventListener('click', () => morph(() => goList('projects')))
  $('#history-all').addEventListener('click', () => openPicker('open'))
  document.addEventListener('keydown', e => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); WS.openPalette() }
  })

  // The stage re-renders whenever a space, tab or pane opens; that is the moment to leave Home or a list page.
  new MutationObserver(() => {
    if (inSpace()) { if (view !== 'space') { setView('space'); pushSpace() } }
    else if (view === 'space') { setView('home'); renderHome() }
  }).observe(stage, { childList: true, attributes: true, attributeFilter: ['hidden'] })

  // Phone: a session opens full screen; Back (button or browser) returns Home.
  let pushed = false
  let ready = false
  function pushSpace() { if (ready && isPhone() && !pushed) { history.pushState({ hb: 'space' }, ''); pushed = true } }
  $('#hb-back').addEventListener('click', () => { if (pushed) history.back(); else morph(goHome) })
  addEventListener('popstate', () => { if (pushed) { pushed = false; if (view === 'space') morph(goHome) } })
  $('#hb-more').addEventListener('click', e => {
    const pane = $('#stage .pane.focused') || $('#stage .pane')
    if (!pane) return
    const on = pane.classList.toggle('tools-open')
    e.currentTarget.setAttribute('aria-expanded', String(on))
  })
  // Tapping the session title on a phone opens the palette, to jump to another session.
  $('#phonebar-title').addEventListener('click', e => { e.stopImmediatePropagation(); WS.openPalette() }, true)

  /* ---------------- the step trace ---------------- */
  const KIND = { Read: 'look', Grep: 'look', Glob: 'look', WebFetch: 'look', WebSearch: 'look', LS: 'look', Edit: 'edit', MultiEdit: 'edit', Write: 'edit', NotebookEdit: 'edit', Bash: 'run', BashOutput: 'run', Task: 'agent', Agent: 'agent' }
  const KIND_WORD = { look: 'read or search', edit: 'edit', run: 'command', agent: 'agent', plan: 'plan or other' }
  const MAX_TICKS = 28
  const seen = new Map() // ref → step count at the last render, so only new steps animate in
  function steps(ref) {
    const s = state.sessions.get(ref)
    if (!s) return []
    return [...s.tools.values()].map(t => ({ k: KIND[t.name] || 'plan', name: t.name, st: t.el.classList.contains('failed') ? 'fail' : t.el.classList.contains('done') ? 'done' : 'open' }))
  }
  function trace(a, size = '') {
    const all = steps(a.ref)
    if (!all.length) return null
    const live = a.status === 'running' || a.status === 'working' || a.status === 'starting'
    const shown = all.slice(-MAX_TICKS)
    const before = seen.get(a.ref) ?? (entering ? 0 : all.length)
    seen.set(a.ref, all.length)
    const counts = {}
    for (const x of all) counts[x.k] = (counts[x.k] || 0) + 1
    const label = `${all.length} step${all.length > 1 ? 's' : ''}: ` + Object.entries(counts).map(([k, n]) => `${n} ${KIND_WORD[k]}${n > 1 && k !== 'plan' ? 's' : ''}`).join(', ') + (all.some(x => x.st === 'fail') ? `, ${all.filter(x => x.st === 'fail').length} failed` : '')
    const off = all.length - shown.length
    return h('span', { class: 'trace' + (size ? ' ' + size : ''), role: 'img', 'aria-label': label, title: label },
      off ? h('span', { class: 'trace-more', 'aria-hidden': 'true' }, `+${off}`) : null,
      h('span', { class: 'ticks', 'aria-hidden': 'true' }, shown.map((x, i) => {
        const idx = off + i
        const last = idx === all.length - 1
        const cls = [x.st, last && live && x.st === 'open' ? 'live' : '', idx >= before ? 'fresh' : ''].filter(Boolean).join(' ')
        return h('i', { 'data-k': x.k, class: cls, style: idx >= before ? `--t:${Math.min(idx - before, 24) * 18}ms` : null })
      })),
      h('span', { class: 'trace-n', 'aria-hidden': 'true' }, String(all.length)))
  }

  /* ---------------- Home ---------------- */
  const WORKING = st => st === 'running' || st === 'working' || st === 'starting'
  let entering = true // the first render plays the entrance; later renders only animate what changed
  const open = a => morph(() => WS.reveal(a.kind, a.ref))

  function askOf(a) {
    const s = a.kind === 'chat' ? state.sessions.get(a.ref) : null
    return s ? [...s.asks.values()][0] : null
  }
  const ASK_VERB = { Bash: 'wants to run a command', Write: 'wants to create a file', Edit: 'wants to edit a file', MultiEdit: 'wants to edit a file', NotebookEdit: 'wants to edit a notebook', WebFetch: 'wants to open a web page', ExitPlanMode: 'has a plan ready', AskUserQuestion: 'has a question for you' }
  const askVerb = ask => ASK_VERB[ask?.dataset.tool] || (ask?.querySelector('.q') ? 'has a question for you' : 'is waiting for your OK')

  function needCard(a) {
    const ask = askOf(a)
    const q = ask?.querySelectorAll('.q') || []
    const isQuestion = q.length > 0
    const title = ask?.querySelector('.ask-title')?.textContent
    const desc = ask?.querySelector('.ask-desc')?.textContent
    const detail = ask?.querySelector(':scope > pre')?.textContent || ''
    // a press answers at once: the card dims and says what it's doing until the session confirms (or 8 s pass)
    const sent = (btn, word) => {
      card.classList.add('sent'); btn.textContent = word
      for (const b of card.querySelectorAll('.need-actions .btn, .need-opts .btn')) b.disabled = true
      setTimeout(() => { if (card.isConnected) { sigs.delete('#home-needs-list'); schedule() } }, 8000)
    }
    const click = (sel, word) => e => { const btn = e.currentTarget; const target = ask?.querySelector(sel); if (!target) return; if (word) sent(btn, word); target.click() }
    const card = h('article', { class: 'need', 'data-status': 'waiting', 'data-ref': a.ref, 'aria-labelledby': `need-${a.ref}` })
    let body
    if (isQuestion && q.length === 1 && !ask.querySelector('.q-opt[data-multi]')) {
      // one question: answer it right here, each option is a button
      const opts = [...q[0].querySelectorAll('.q-opt')]
      body = [
        h('p', { class: 'need-q' }, q[0].querySelector('.q-text')?.textContent || 'Claude has a question'),
        h('div', { class: 'need-opts' }, opts.slice(0, 4).map(o => h('button', { class: 'btn opt', onclick: e => { const b = e.currentTarget; o.click(); sent(b.querySelector('b') || b, 'Sending…'); ask.querySelector('.ask-actions .btn.primary')?.click() } },
          h('b', {}, o.dataset.label), o.querySelector('span') ? h('small', {}, o.querySelector('span').textContent) : null))),
        h('div', { class: 'need-actions' }, h('button', { class: 'btn ghost', onclick: () => open(a) }, opts.length > 4 ? `All ${opts.length} answers` : 'Write my own answer')),
      ]
    } else if (isQuestion) {
      body = [h('p', { class: 'need-q' }, `${q.length} questions`), h('div', { class: 'need-actions' }, h('button', { class: 'btn primary', onclick: () => open(a) }, 'Answer'))]
    } else {
      const isPlan = ask?.dataset.tool === 'ExitPlanMode'
      body = [
        desc || title ? h('p', { class: 'need-ask' }, desc || title) : null,
        detail ? h('pre', { class: 'need-cmd', tabindex: '0', 'aria-label': 'Requested action' }, detail.length > 600 ? detail.slice(0, 600) + '…' : detail) : null,
        ask ? h('div', { class: 'need-actions' },
          h('button', { class: 'btn', onclick: click('.ask-actions .btn:first-child', isPlan ? 'Sending…' : 'Declining…') }, isPlan ? 'Keep planning' : 'Decline'),
          h('button', { class: 'btn primary', onclick: click('.ask-actions .btn.primary', isPlan ? 'Starting…' : 'Allowing…') }, isPlan ? 'Start' : 'Allow'))
          : h('div', { class: 'need-actions' }, h('button', { class: 'btn primary', onclick: () => open(a) }, 'Open')),
      ]
    }
    card.append(
      h('header', { class: 'need-top' },
        h('span', { class: 'glyph', 'data-status': 'waiting', 'aria-hidden': 'true' }),
        h('span', { class: 'need-who' }, h('b', { id: `need-${a.ref}` }, a.title), h('small', {}, segs([h('span', { class: 'need-verb' }, askVerb(ask)), projectName(a.cwd), ask?.dataset.at && Date.now() - Number(ask.dataset.at) > 60e3 ? `waiting ${ago(Number(ask.dataset.at)).replace(' ago', '')}` : null]))),
        h('button', { class: 'need-open icon-btn', 'aria-label': `Open ${a.title}`, title: 'Open the session', onclick: () => open(a) }, icon('chev'))),
      ...[body].flat().filter(Boolean))
    return card
  }

  // meta lines break between their parts, never inside one ("in 1 h 12 min" stays together)
  function segs(parts) {
    const out = []
    for (const p of parts.filter(Boolean)) {
      const first = !out.length
      const part = typeof p === 'string' ? h('span', { class: 'seg-part' }, first ? p : `· ${p}`) : (first ? p : h('span', { class: 'seg-part' }, '· ', p))
      if (!first) out.push(' ')
      out.push(part)
    }
    return out
  }
  function rowParts(a) {
    const s = state.sessions.get(a.ref)
    if (a.status !== 'limited') return [rowDetail(a)]
    const u = s?.summary.limitedUntil
    return [`Continues ${untilText(u)}`, inText(u)]
  }
  function rowDetail(a) {
    if (a.kind === 'term') return WS.state.terms.get(a.ref)?.command || a.detail
    if (!state.sessions.has(a.ref)) return a.detail
    if (/^Ready in /.test(a.detail || '')) return 'Waiting for your next message'
    const s = state.sessions.get(a.ref)
    if (a.status === 'limited') {
      const u = s?.summary.limitedUntil
      return [`Continues ${untilText(u)}`, inText(u), heldText(s?.summary.held)].filter(Boolean).join(' · ')
    }
    return a.detail
  }
  function row(a) {
    const word = WS.statusWord(a.status, a.ref)
    return h('button', { class: 'row', 'data-status': a.status, 'data-ref': a.ref, 'data-kind': a.kind, onclick: () => open(a), 'aria-label': `${a.title}, ${word || a.status}. ${rowDetail(a)}` },
      h('span', { class: 'glyph', 'data-status': a.status, 'aria-hidden': 'true' }),
      h('span', { class: 'row-main', 'aria-hidden': 'true' },
        h('b', {}, a.title, a.kind === 'term' ? h('span', { class: 'kind-tag' }, 'terminal') : null, a.pinned ? h('span', { class: 'kind-tag' }, 'pinned') : null),
        h('small', {}, a.status === 'limited' ? segs(rowParts(a)) : rowDetail(a)),
        a.status === 'limited' && state.sessions.get(a.ref)?.summary.held ? h('small', { class: 'row-held' }, heldText(state.sessions.get(a.ref).summary.held)) : null),
      a.kind === 'chat' && a.status !== 'limited' ? trace(a) : null,
      h('span', { class: 'row-where', 'aria-hidden': 'true' }, projectName(a.cwd)))
  }

  // Each list is redrawn only when what it shows has changed, so a tap is never lost to a re-render.
  const sigs = new Map()
  function fill(secId, listId, items, make, sig) {
    $(secId).hidden = !items.length
    const key = items.map(sig).join('|')
    if (sigs.get(listId) === key) return
    sigs.set(listId, key)
    const list = $(listId)
    const keepFocus = list.contains(document.activeElement) ? document.activeElement.closest('[data-ref]')?.dataset.ref : null
    list.replaceChildren(...items.map(make))
    if (keepFocus) list.querySelector(`[data-ref="${CSS.escape(keepFocus)}"] button, [data-ref="${CSS.escape(keepFocus)}"]`)?.focus({ preventScroll: true })
  }
  const sigOf = a => [a.ref, a.status, a.title, a.pinned, rowDetail(a), steps(a.ref).map(x => x.st[0]).join('')].join('~')
  const needSig = a => { const ask = askOf(a); return [a.ref, a.title, ask?.textContent?.length || 0, ask?.querySelectorAll('.q-opt').length || 0].join('~') }

  // The big number ticks to its new value.
  function countTo(el, n) {
    // the first value is simply shown; only a change animates (a count-up on load would just be decoration)
    const first = el.dataset.n === undefined
    const from = Number(el.dataset.n ?? n)
    el.dataset.n = String(n)
    if (first || from === n || calm.matches) { el.textContent = String(n); return }
    const t0 = performance.now(), dur = 380
    const step = t => { const p = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - p, 3); el.textContent = String(Math.round(from + (n - from) * e)); if (p < 1) requestAnimationFrame(step) }
    requestAnimationFrame(step)
  }

  const TALLY = [['waiting', 'need you', 'needs you', '#home-needs'], ['working', 'working', 'working', '#home-working'], ['limited', 'paused', 'paused', '#home-paused'], ['done', 'finished', 'finished', '#home-done'], ['idle', 'idle', 'idle', '#home-other']]
  let pending = 0
  function renderHome() {
    pending = 0
    if (!WS?.agents) return
    const list = WS.agents()
    const needs = list.filter(a => a.status === 'waiting')
    const working = list.filter(a => WORKING(a.status))
    const paused = list.filter(a => a.status === 'limited')
    const done = list.filter(a => a.status === 'done' || (a.status === 'idle' && a.kind === 'chat' && state.sessions.get(a.ref)?.lastDone)).slice(0, 5)
    const doneSet = new Set(done.map(a => a.ref))
    // pinned ones first, so the short list never leaves them out
    const other = list.filter(a => !needs.includes(a) && !working.includes(a) && !paused.includes(a) && !doneSet.has(a.ref)).sort((a, b) => b.pinned - a.pinned)

    // the statement: the one number that matters right now, in plain words
    const n = el => el.length
    let num, words, sum, tone
    if (needs.length) {
      num = needs.length; words = needs.length > 1 ? 'need you' : 'needs you'; tone = 'need'
      const ask = askOf(needs[0])
      sum = needs.length > 1 ? `${needs[0].title} and ${needs.length - 1} more are waiting on you. Answer them right here.` : `${needs[0].title} ${askVerb(ask)}. You can answer right here.`
    } else if (working.length) {
      num = working.length; words = 'working'; tone = 'work'
      sum = 'Nothing needs you. Sessions keep going on your Mac when you close this page.'
    } else if (paused.length) {
      num = paused.length; words = 'paused'; tone = 'held'
      const u = Math.min(...paused.map(a => state.sessions.get(a.ref)?.summary.limitedUntil || Infinity))
      sum = `Your plan's usage limit was reached. ${paused.length > 1 ? 'They continue' : 'It continues'} ${untilText(Number.isFinite(u) ? u : null)} on ${paused.length > 1 ? 'their' : 'its'} own.`
    } else if (list.length) {
      num = list.length; words = 'idle'; tone = 'calm'
      sum = `Nothing needs you and nothing is working. Open ${list.length > 1 ? 'one' : 'it'} to give Claude the next step.`
    } else {
      num = 0; words = 'All quiet'; tone = 'calm'
      sum = 'Nothing is running. Pick a project to start a session; it keeps running when you close the page.'
    }
    home.dataset.tone = tone
    const stn = $('#st-n')
    stn.hidden = !list.length
    countTo(stn, num)
    $('#st-words').textContent = words
    $('#home-title').setAttribute('aria-label', list.length ? `${num} ${words}` : words)
    $('#home-sum').textContent = sum

    // the tally: every status in one row, each a shortcut to its section
    const counts = { waiting: needs.length, working: working.length, limited: paused.length, done: done.length, idle: other.length }
    const lead = { need: 'waiting', work: 'working', held: 'limited' }[tone]
    const chips = TALLY.filter(([k]) => counts[k] && k !== lead)
    const tally = $('#tally')
    tally.hidden = !chips.length || !lead
    const tkey = chips.map(([k]) => k + counts[k]).join()
    if (tally.dataset.key !== tkey) {
      tally.dataset.key = tkey
      tally.replaceChildren(...chips.map(([k, many, one, sec]) => h('button', { class: 'chip-st', 'data-status': k, onclick: () => $(sec)?.scrollIntoView({ behavior: calm.matches ? 'auto' : 'smooth', block: 'start' }) },
        h('span', { class: 'glyph', 'data-status': k, 'aria-hidden': 'true' }), h('b', {}, String(counts[k])), ' ', counts[k] > 1 ? many : one)))
    }
    $('#home-new').hidden = list.length > 0
    $('#home-new-top').hidden = !list.length

    fill('#home-needs', '#home-needs-list', needs, needCard, needSig)
    $('#home-needs-n').textContent = needs.length > 1 ? String(needs.length) : ''
    fill('#home-working', '#home-working-list', working, row, sigOf)
    $('#home-working-n').textContent = working.length > 1 ? String(working.length) : ''
    fill('#home-paused', '#home-paused-list', paused, row, sigOf)
    $('#home-paused-n').textContent = paused.length > 1 ? String(paused.length) : ''
    fill('#home-done', '#home-done-list', done, row, sigOf)
    fill('#home-other', '#home-other-list', other.slice(0, 8), row, sigOf)
    $('#home-other-n').textContent = other.length > 1 ? String(other.length) : ''

    const badge = $('#nav-badge')
    badge.hidden = !needs.length
    badge.textContent = needs.length ? String(needs.length) : ''
    const homeBtn = $('.nav-item[data-go="home"]')
    homeBtn.setAttribute('aria-label', needs.length ? `Home, ${needs.length} need${needs.length > 1 ? '' : 's'} you` : 'Home')
  }
  const schedule = () => { if (!pending) pending = requestAnimationFrame(renderHome) }
  // the sidebar list re-renders whenever any agent changes, and transcripts grow as steps arrive: follow both
  new MutationObserver(schedule).observe($('#lanes'), { childList: true, subtree: true, attributes: true })
  new MutationObserver(schedule).observe($('#sessions'), { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] })
  setInterval(renderHome, 30000)

  // A soft light follows the pointer across cards (mouse and trackpad only).
  document.addEventListener('pointermove', e => {
    if (!hover.matches) return
    const c = e.target.closest?.('.need, .row, .quick button, .proj, .rc')
    if (!c) return
    const r = c.getBoundingClientRect()
    c.style.setProperty('--mx', `${e.clientX - r.left}px`)
    c.style.setProperty('--my', `${e.clientY - r.top}px`)
  }, { passive: true })

  setView('home')
  // Start on Home unless a link points at a session (#<id>); wait for the workspace to boot first.
  let touched = false
  nav.addEventListener('click', () => { touched = true }, true)
  const boot = setInterval(() => {
    if (!state.booted || !WS.state || !document.querySelector('#stage > *, #quick > *')) return
    clearInterval(boot)
    setTimeout(() => {
      if (!touched) {
        const id = location.hash.slice(1)
        if (id && state.sessions.has(id)) WS.reveal('chat', id)
        else goHome()
      }
      ready = true
      if (view === 'space') pushSpace()
      body.classList.add('hb-enter')
      renderHome()
      requestAnimationFrame(() => body.classList.remove('hb-boot'))
      setTimeout(() => { entering = false; body.classList.remove('hb-enter') }, 1400)
    }, 120)
  }, 80)
  setTimeout(() => body.classList.remove('hb-boot'), 3000) // never stay hidden if boot stalls
  window.HB = { goHome, setView, renderHome }
})()
