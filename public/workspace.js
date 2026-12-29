'use strict'
/* Workspace: projects ("spaces") → tabs → split panes. A pane holds a Claude chat or a real terminal.
   Also: the inbox (every agent, sorted by who needs you), notifications, and the phone key bar. */

const WS = (() => {
  const W = { spaces: [], activeSpace: null, terms: new Map(), mounts: new Map(), focused: null, zoom: null, programs: [], pins: [], pending: null, ctrl: false }
  const uid = () => Math.random().toString(36).slice(2, 10)
  const ORDER = { waiting: 0, done: 1, working: 2, running: 2, starting: 2, limited: 3, idle: 4, exited: 5, closed: 5, error: 5 }
  let saveTimer = null

  /* ---------------- persistence ---------------- */
  function save() {
    clearTimeout(saveTimer)
    saveTimer = setTimeout(() => {
      const strip = n => n.t === 'split' ? { t: 'split', dir: n.dir, ratio: n.ratio, a: strip(n.a), b: strip(n.b) } : { t: 'pane', id: n.id, kind: n.kind, ref: n.ref, cwd: n.cwd, program: n.program, command: n.command, sdk: n.sdk, title: n.title }
      const spaces = W.spaces.map(sp => ({ id: sp.id, cwd: sp.cwd, name: sp.name, activeTab: sp.activeTab, tabs: sp.tabs.map(t => ({ id: t.id, name: t.name, focus: t.focus, root: strip(t.root) })) }))
      api('/api/layout', { method: 'PUT', body: { spaces, activeSpace: W.activeSpace } }).catch(() => {})
    }, 400)
  }

  /* ---------------- tree helpers ---------------- */
  const panesOf = n => !n ? [] : n.t === 'pane' ? [n] : [...panesOf(n.a), ...panesOf(n.b)]
  function findPane(pred) {
    for (const sp of W.spaces) for (const tab of sp.tabs) for (const p of panesOf(tab.root)) if (pred(p)) return { sp, tab, pane: p }
    return null
  }
  function replaceNode(root, target, replacement) {
    if (root === target) return replacement
    if (root.t === 'split') { root.a = replaceNode(root.a, target, replacement); root.b = replaceNode(root.b, target, replacement) }
    return root
  }
  function removeNode(root, target) {
    if (root === target) return null
    if (root.t !== 'split') return root
    if (root.a === target) return root.b
    if (root.b === target) return root.a
    root.a = removeNode(root.a, target); root.b = removeNode(root.b, target)
    return root
  }
  const space = () => W.spaces.find(s => s.id === W.activeSpace)
  const tab = () => { const sp = space(); return sp?.tabs.find(t => t.id === sp.activeTab) }

  function spaceFor(cwd) {
    let sp = W.spaces.find(s => s.cwd === cwd)
    if (!sp) { sp = { id: uid(), cwd, name: projectName(cwd), tabs: [], activeTab: null }; W.spaces.push(sp) }
    return sp
  }

  /* ---------------- status ---------------- */
  function chatStatus(s) {
    if (!s) return 'closed'
    if (s.summary.pending) return 'waiting'
    const st = s.summary.status
    if (st === 'idle' && s.lastDone && s.lastDone > (s.viewedAt || 0) && !isVisible('chat', s.id)) return 'done'
    return st
  }
  function paneStatus(p) {
    if (p.kind === 'chat') return chatStatus(state.sessions.get(p.ref))
    if (p.kind === 'diff') return 'idle'
    const t = W.terms.get(p.ref)
    return t ? t.status : 'exited'
  }
  function paneTitle(p) {
    if (p.kind === 'chat') return state.sessions.get(p.ref)?.summary.title || p.title || 'Claude chat'
    if (p.kind === 'diff') return `Changes · ${projectName(p.cwd)}`
    return W.terms.get(p.ref)?.title || p.title || 'Terminal'
  }
  function isVisible(kind, ref) {
    if (document.hidden) return false
    const t = tab()
    if (!t) return false
    const ps = isPhone() ? panesOf(t.root).filter(p => p.id === (t.focus || panesOf(t.root)[0]?.id)) : panesOf(t.root)
    return ps.some(p => p.kind === kind && p.ref === ref)
  }
  const STATUS_TEXT = { waiting: 'Needs you', done: 'Done', working: 'Working', running: 'Working', starting: 'Starting', limited: 'Paused', idle: 'Idle', exited: 'Exited', closed: 'Ended', error: 'Error' }
  // the word shown next to a pane or tab; a paused session also says when it continues
  function statusWord(st, ref) {
    if (st === 'limited') { const s = state.sessions.get(ref); return `Paused until ${s?.summary.limitedUntil ? clockTime(s.summary.limitedUntil) : 'the limit resets'}` }
    return STATUS_TEXT[st] || ''
  }

  /* ---------------- pinned sessions ----------------
     The server keeps the list. Closing the tab of a pinned session only puts it away; it goes on running, and if it
     does stop (it exited, or the Mac restarted) its place in the sidebar stays and opening it starts it again. */
  const pinOf = (kind, ref) => W.pins.find(p => p.kind === kind && p.ref === ref)
  function setPins(pins) {
    let moved = false
    for (const p of pins) {
      const was = W.pins.find(x => x.id === p.id)
      if (!was || was.ref === p.ref) continue
      // started again as a new session: panes that showed the old one follow it
      for (let loc; (loc = findPane(x => x.kind === p.kind && x.ref === was.ref));) { loc.pane.ref = p.ref; moved = true }
      if (p.kind === 'chat') { const s = state.sessions.get(was.ref); s?.es?.close(); s?.root.remove(); state.sessions.delete(was.ref) } else W.terms.delete(was.ref)
    }
    W.pins = pins
    if (moved) { save(); render() }
  }
  async function togglePin(kind, ref) {
    const pin = pinOf(kind, ref)
    try {
      setPins(pin ? await api(`/api/pins/${pin.id}`, { method: 'DELETE' }) : await api('/api/pins', { method: 'POST', body: { kind, ref } }))
      refreshStatuses()
      return true
    } catch (e) { if (!(e instanceof LockedError)) alert(`Couldn't ${pin ? 'unpin' : 'pin'} it: ${e.message}`); return false }
  }
  const opening = new Set()
  async function openPin(pin) {
    if (opening.has(pin.id)) return
    opening.add(pin.id)
    try {
      const r = await api(`/api/pins/${pin.id}/open`, { method: 'POST' })
      if (r.kind === 'chat') attachSession(r.session); else W.terms.set(r.session.id, r.session)
      setPins(r.pins)
      showRef(r.kind, r.session.id)
    } catch (e) { if (!(e instanceof LockedError)) alert(`Couldn't open it: ${e.message}`) } finally { opening.delete(pin.id) }
  }
  function pinButton(kind, ref, title, cls) {
    const on = Boolean(pinOf(kind, ref))
    const b = h('button', { class: cls, title: on ? 'Unpin' : 'Pin: keep it running and in the sidebar', 'aria-label': `Pin ${title}`, 'aria-pressed': String(on), onclick: async () => {
      const inLanes = Boolean(b.closest('#lanes'))
      await togglePin(kind, ref)
      // the list was redrawn: keep the keyboard where it was
      if (inLanes) $(`#lanes .lane-pin[data-ref="${CSS.escape(ref)}"]`)?.focus({ preventScroll: true })
    }, 'data-ref': ref }, icon('pin'))
    return b
  }

  /* ---------------- inbox ---------------- */
  function agents() {
    const out = []
    for (const s of state.sessions.values()) out.push({ kind: 'chat', ref: s.id, title: s.summary.title, cwd: s.summary.cwd, status: chatStatus(s), detail: activityText(s), at: s.summary.createdAt })
    for (const t of W.terms.values()) out.push({ kind: 'term', ref: t.id, title: t.title, cwd: t.cwd, status: t.status, detail: `${STATUS_TEXT[t.status] || t.status} in ${projectName(t.cwd)}`, at: t.lastOutputAt || t.createdAt })
    for (const a of out) a.pinned = Boolean(pinOf(a.kind, a.ref))
    // pinned but not running: still listed, so it can be opened again
    for (const p of W.pins) if (!out.some(a => a.kind === p.kind && a.ref === p.ref)) out.push({ kind: p.kind, ref: p.ref, title: p.title, cwd: p.cwd, status: 'closed', detail: `Stopped · ${projectName(p.cwd)}`, at: 0, pinned: true })
    return out.sort((a, b) => (ORDER[a.status] ?? 5) - (ORDER[b.status] ?? 5) || b.at - a.at)
  }

  function renderInbox() {
    const box = $('#lanes')
    if (!box) return
    const all = agents()
    // pinned ones come first and keep their order, whatever they are doing
    const list = [...W.pins.map(p => all.find(a => a.kind === p.kind && a.ref === p.ref)), ...all.filter(a => !a.pinned)]
    box.replaceChildren()
    if (!list.length) box.append(h('div', { class: 'lanes-empty' }, 'No agents running. Open a project to start one.'))
    const cur = W.focused
    // grouped by what they need from you; each carries its window number from the house on Home
    const GROUP = st => st === 'waiting' ? 'Needs you' : st === 'done' ? 'Finished' : (st === 'running' || st === 'working' || st === 'starting') ? 'Working' : st === 'limited' ? 'Paused' : (st === 'error' || st === 'exited' || st === 'closed') ? 'Stopped' : 'Idle'
    let group = null
    for (const a of list) {
      const g = a.pinned ? 'Pinned' : GROUP(a.status)
      if (g !== group) { group = g; box.append(h('div', { class: 'lane-group', 'data-group': g }, g)) }
      const isCur = cur && cur.kind === a.kind && cur.ref === a.ref
      box.append(h('div', { class: 'lane-row' }, h('button', { class: 'lane' + (isCur ? ' active' : ''), 'data-status': a.status, 'data-ref': a.ref, 'data-kind': a.kind, 'aria-current': isCur ? 'true' : null, title: `${a.title} (${a.kind === 'chat' ? 'Claude session' : 'terminal'})`, onclick: () => { reveal(a.kind, a.ref); closeRail() } },
        h('span', { class: 'status-dot', role: 'img', 'aria-label': STATUS_TEXT[a.status] || a.status }),
        h('span', { class: 'lane-name' }, a.title, h('span', { class: 'lane-kind', 'aria-label': a.kind === 'chat' ? 'Claude session' : 'terminal' }, icon(a.kind === 'chat' ? 'spark' : 'term'))),
        h('span', { class: 'lane-activity' }, a.kind === 'chat' ? a.detail : `${W.terms.get(a.ref)?.command || STATUS_TEXT[a.status] || a.status} · ${projectName(a.cwd)}`)),
        pinButton(a.kind, a.ref, a.title, 'lane-pin')))
    }
    const waiting = list.filter(a => a.status === 'waiting').length
    document.title = waiting ? `(${waiting}) Homebase` : 'Homebase'
  }

  /* ---------------- chrome: tabs bar, phone title ---------------- */
  function renderChrome() {
    const sp = space()
    const bar = $('#tabs')
    bar.replaceChildren()
    $('#space-title').textContent = sp ? sp.name : ''
    $('#space-title').title = sp ? shortPath(sp.cwd) : ''
    $('#new-tab').hidden = !sp
    if (sp) {
      for (const t of sp.tabs) {
        const sts = panesOf(t.root).map(paneStatus)
        const st = sts.sort((a, b) => (ORDER[a] ?? 5) - (ORDER[b] ?? 5))[0] || 'idle'
        const el = h('div', { class: 'tab' + (t.id === sp.activeTab ? ' active' : ''), 'data-status': st },
          h('button', { class: 'tab-main', 'aria-current': t.id === sp.activeTab ? 'true' : null, title: STATUS_TEXT[st] ? `${t.name} · ${STATUS_TEXT[st]}` : t.name, onclick: () => { sp.activeTab = t.id; save(); render() }, ondblclick: () => renameTab(t) }, h('span', { class: 'status-dot', role: 'img', 'aria-label': STATUS_TEXT[st] || st }), h('span', { class: 'tab-name' }, t.name)),
          h('button', { class: 'tab-x', 'aria-label': `Close ${t.name}`, onclick: () => closeTab(sp, t) }, icon('x')))
        bar.append(el)
      }
    }
    const t = tab()
    const fp = t && panesOf(t.root).find(p => p.id === t.focus) || (t && panesOf(t.root)[0])
    $('.pt-name').textContent = fp ? paneTitle(fp) : sp ? sp.name : 'Homebase'
    const waitingElsewhere = agents().filter(a => a.status === 'waiting' && !(fp && a.kind === fp.kind && a.ref === fp.ref)).length
    const st = $('.pt-status')
    const parts = []
    if (fp && STATUS_TEXT[paneStatus(fp)]) parts.push(statusWord(paneStatus(fp), fp.ref))
    if (waitingElsewhere && !fp) parts.push(`${waitingElsewhere} need${waitingElsewhere > 1 ? '' : 's'} you`)
    st.textContent = parts.join(' · ')
    st.dataset.status = fp ? paneStatus(fp) : waitingElsewhere ? 'waiting' : ''
    const pinBtn = $('#hb-pin')
    pinBtn.hidden = !fp || fp.kind === 'diff'
    if (fp) { const on = Boolean(pinOf(fp.kind, fp.ref)); pinBtn.setAttribute('aria-pressed', String(on)); pinBtn.onclick = () => togglePin(fp.kind, fp.ref) }
    for (const el of $$('#stage .pane')) {
      const p = t && panesOf(t.root).find(x => x.id === el.dataset.pane), old = $('.pane-pin', el)
      if (p && old && old.getAttribute('aria-pressed') !== String(Boolean(pinOf(p.kind, p.ref)))) old.replaceWith(pinButton(p.kind, p.ref, paneTitle(p), 'icon-btn sm pane-pin'))
    }
    // on a phone, sessions waiting elsewhere show as a count on the Back button
    const back = $('#hb-back')
    if (back) { back.dataset.badge = fp && waitingElsewhere ? String(waitingElsewhere) : ''; back.setAttribute('aria-label', fp && waitingElsewhere ? `Back to Home, ${waitingElsewhere} other session${waitingElsewhere > 1 ? 's' : ''} need${waitingElsewhere > 1 ? '' : 's'} you` : 'Back to Home') }
    renderInbox()
  }

  /* ---------------- stage: render the active tab's split tree ---------------- */
  function render() {
    const sp = space(), t = tab()
    $('#empty').hidden = Boolean(sp)
    const stage = $('#stage')
    stage.hidden = !sp
    // park every mounted element so re-rendering never destroys a live terminal or chat
    for (const m of W.mounts.values()) $('#sessions').append(m.el)
    for (const s of state.sessions.values()) if (!s.root.closest('#sessions')) $('#sessions').append(s.root)
    stage.replaceChildren()
    if (sp && !t) stage.append(emptySpace(sp))
    if (t) {
      if (!t.focus || !panesOf(t.root).some(p => p.id === t.focus)) t.focus = panesOf(t.root)[0]?.id
      const root = W.zoom && panesOf(t.root).find(p => p.id === W.zoom) || (isPhone() ? panesOf(t.root).find(p => p.id === t.focus) : t.root)
      stage.append(renderNode(root, t))
    }
    updateKeybar()
    renderChrome()
    requestAnimationFrame(fitAll)
  }

  function emptySpace(sp) {
    return h('div', { class: 'empty space-empty' }, h('div', { class: 'empty-inner' },
      h('h1', {}, 'Start something'),
      h('p', {}, `New tabs open in ${shortPath(sp.cwd)}`),
      h('div', { class: 'quick' }, launchItems().map(it => h('button', { disabled: it.disabled ? true : null, onclick: () => it.run({ cwd: sp.cwd }) }, h('b', {}, it.label), h('small', {}, it.hint))))))
  }

  function renderNode(n, t) {
    if (n.t === 'split') {
      const el = h('div', { class: `split ${n.dir}` })
      const a = renderNode(n.a, t), b = renderNode(n.b, t)
      a.style.flex = `${n.ratio} 1 0`; b.style.flex = `${1 - n.ratio} 1 0`
      const div = h('div', { class: 'divider', role: 'separator', 'aria-orientation': n.dir === 'h' ? 'vertical' : 'horizontal' })
      div.addEventListener('pointerdown', e => {
        e.preventDefault(); div.setPointerCapture(e.pointerId)
        const rect = el.getBoundingClientRect()
        const move = ev => {
          const r = n.dir === 'h' ? (ev.clientX - rect.left) / rect.width : (ev.clientY - rect.top) / rect.height
          n.ratio = Math.min(0.85, Math.max(0.15, r))
          a.style.flex = `${n.ratio} 1 0`; b.style.flex = `${1 - n.ratio} 1 0`
          fitAll()
        }
        const up = () => { div.removeEventListener('pointermove', move); div.removeEventListener('pointerup', up); save() }
        div.addEventListener('pointermove', move); div.addEventListener('pointerup', up)
      })
      el.append(a, div, b)
      return el
    }
    return renderPane(n, t)
  }

  function renderPane(p, t) {
    const st = paneStatus(p)
    const panes = panesOf(t.root)
    const head = h('div', { class: 'pane-head' },
      h('span', { class: 'status-dot' }),
      isPhone() && panes.length > 1
        ? (() => { const sel = h('select', { class: 'pane-switch', 'aria-label': 'Switch pane' }, panes.map(x => h('option', { value: x.id, selected: x.id === p.id ? true : null }, paneTitle(x)))); sel.addEventListener('change', () => { t.focus = sel.value; save(); render() }); return sel })()
        : h('span', { class: 'pane-title', title: p.cwd ? shortPath(p.cwd) : '' }, paneTitle(p)),
      h('span', { class: 'pane-status' }, p.kind === 'diff' ? '' : statusWord(st, p.ref)),
      p.kind === 'term' && W.terms.get(p.ref)?.command ? h('code', { class: 'pane-sub', title: W.terms.get(p.ref).command }, W.terms.get(p.ref).command) : null,
      h('span', { class: 'pane-tools' },
        p.kind === 'chat' ? h('button', { class: 'icon-btn sm pane-more', title: 'Session settings', 'aria-label': 'Session settings', 'aria-expanded': 'false', onclick: e => { const pane = e.currentTarget.closest('.pane'); const on = pane.classList.toggle('tools-open'); e.currentTarget.setAttribute('aria-expanded', String(on)) } }, moreIcon()) : null,
        p.kind === 'diff' ? null : pinButton(p.kind, p.ref, paneTitle(p), 'icon-btn sm pane-pin'),
        h('button', { class: 'icon-btn sm', title: 'Split right', 'aria-label': 'Split right', onclick: () => openChooser({ cwd: p.cwd || space()?.cwd, split: { pane: p.id, dir: 'h' } }) }, splitIcon('h')),
        h('button', { class: 'icon-btn sm', title: 'Split down', 'aria-label': 'Split down', onclick: () => openChooser({ cwd: p.cwd || space()?.cwd, split: { pane: p.id, dir: 'v' } }) }, splitIcon('v')),
        panes.length > 1 && !isPhone() ? h('button', { class: 'icon-btn sm', title: W.zoom === p.id ? 'Restore' : 'Zoom', 'aria-label': 'Zoom pane', onclick: () => { W.zoom = W.zoom === p.id ? null : p.id; render() } }, zoomIcon(W.zoom === p.id)) : null,
        h('button', { class: 'icon-btn sm', title: 'Close pane', 'aria-label': 'Close pane', onclick: () => closePane(p) }, icon('x'))))
    const body = h('div', { class: 'pane-body' })
    const el = h('section', { class: 'pane' + (t.focus === p.id ? ' focused' : '') + (p.kind === 'term' ? ' term' : p.kind === 'diff' ? ' diff' : ' chat'), 'data-status': st, 'data-pane': p.id }, head, body)
    el.addEventListener('pointerdown', () => { if (t.focus !== p.id) { t.focus = p.id; $$('.pane', $('#stage')).forEach(x => x.classList.toggle('focused', x === el)); W.focused = { kind: p.kind, ref: p.ref }; save(); updateKeybar(); renderChrome() } }, true)
    if (t.focus === p.id) W.focused = { kind: p.kind, ref: p.ref }
    if (p.kind === 'chat') mountChat(p, body)
    else if (p.kind === 'diff') mountDiff(p, body)
    else mountTerm(p, body)
    return el
  }

  function splitIcon(dir) {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true')
    const r = document.createElementNS(s.namespaceURI, 'rect'); r.setAttribute('x', '4'); r.setAttribute('y', '5'); r.setAttribute('width', '16'); r.setAttribute('height', '14'); r.setAttribute('rx', '2')
    const l = document.createElementNS(s.namespaceURI, 'path'); l.setAttribute('d', dir === 'h' ? 'M12 5v14' : 'M4 12h16')
    s.append(r, l); return s
  }
  function moreIcon() {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true')
    for (const x of [6, 12, 18]) { const c = document.createElementNS(s.namespaceURI, 'circle'); c.setAttribute('cx', String(x)); c.setAttribute('cy', '12'); c.setAttribute('r', '1.4'); s.append(c) }
    return s
  }
  function zoomIcon(on) {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true')
    const p = document.createElementNS(s.namespaceURI, 'path'); p.setAttribute('d', on ? 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5' : 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5')
    s.append(p); return s
  }

  /* ---------------- chat panes ---------------- */
  function mountChat(p, body) {
    const s = state.sessions.get(p.ref)
    if (s) {
      s.root.classList.add('active')
      body.append(s.root)
      s.viewedAt = Date.now()
      if (state.active !== s.id) state.active = s.id
      requestAnimationFrame(() => scrollToBottom(s, true))
      return
    }
    body.append(h('div', { class: 'pane-gone' },
      h('p', {}, 'This chat is no longer running (the server restarted or it was ended).'),
      p.sdk ? h('button', { class: 'btn primary', onclick: async () => {
        const ns = await api('/api/sessions', { method: 'POST', body: { cwd: p.cwd, resume: p.sdk, title: p.title } })
        attachSession(ns); p.ref = ns.id; save(); render()
      } }, 'Continue where it left off') : null))
  }

  /* ---------------- changes (git diff review) panes ---------------- */
  const KIND_LETTER = { modified: 'M', added: 'A', deleted: 'D', renamed: 'R', untracked: 'U', conflict: '!' }
  function mountDiff(p, body) {
    const list = h('div', { class: 'diff-files' })
    const view = h('div', { class: 'diff-view' }, h('p', { class: 'muted pad' }, 'Loading changes…'))
    const summary = h('span', { class: 'diff-summary' })
    const refresh = h('button', { class: 'btn small', onclick: () => load() }, 'Refresh')
    const back = h('button', { class: 'btn small only-phone diff-back', onclick: () => wrap.classList.remove('showing') }, 'Files')
    const wrap = h('div', { class: 'diffpane' }, h('div', { class: 'diff-bar' }, back, summary, refresh), h('div', { class: 'diff-main' }, list, view))
    body.append(wrap)
    async function load() {
      let st
      try { st = await api(`/api/git/status?path=${encodeURIComponent(p.cwd)}`) } catch (e) { view.replaceChildren(h('p', { class: 'muted pad' }, e.message)); return }
      if (!st.isRepo) { summary.textContent = 'Not a git repository'; list.replaceChildren(); view.replaceChildren(h('p', { class: 'muted pad' }, `${shortPath(p.cwd)} isn't tracked by git, so there is nothing to compare.`)); return }
      summary.textContent = `${st.branch}${st.ahead ? ` ↑${st.ahead}` : ''}${st.behind ? ` ↓${st.behind}` : ''} · ${st.files.length} changed file${st.files.length === 1 ? '' : 's'}`
      list.replaceChildren(...st.files.map(f => h('button', { class: 'diff-file' + (f.path === p.file ? ' on' : ''), 'data-kind': f.kind, title: f.path, onclick: () => { p.file = f.path; save(); show(f.path); $$('.diff-file', list).forEach(b => b.classList.toggle('on', b.title === f.path)) } },
        h('span', { class: 'diff-k' }, KIND_LETTER[f.kind] || 'M'), h('span', { class: 'diff-name' }, f.path.split('/').pop()), h('span', { class: 'diff-dir' }, f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/')) : ''))))
      if (!st.files.length) { view.replaceChildren(h('p', { class: 'muted pad' }, 'Working tree is clean. Nothing to review.')); return }
      if (!p.file || !st.files.some(f => f.path === p.file)) p.file = isPhone() ? null : st.files[0].path
      if (p.file) { show(p.file); $$('.diff-file', list).forEach(b => b.classList.toggle('on', b.title === p.file)) } else view.replaceChildren(h('p', { class: 'muted pad' }, 'Pick a file.'))
    }
    async function show(file) {
      wrap.classList.add('showing')
      view.replaceChildren(h('p', { class: 'muted pad' }, 'Loading…'))
      try {
        const d = await api(`/api/git/diff?path=${encodeURIComponent(p.cwd)}&file=${encodeURIComponent(file)}`)
        const pre = h('div', { class: 'diff-code' })
        let oldN = 0, newN = 0
        for (const line of d.diff.split('\n')) {
          if (/^(diff --git|index |--- |\+\+\+ |new file mode|deleted file mode|similarity|rename )/.test(line)) continue
          const hm = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)/)
          if (hm) { oldN = Number(hm[1]); newN = Number(hm[2]); pre.append(h('div', { class: 'dl hunk' }, h('span', { class: 'ln' }), h('span', { class: 'ln' }), h('span', { class: 'tx' }, line))); continue }
          const c = line[0]
          const cls = c === '+' ? 'add' : c === '-' ? 'del' : ''
          pre.append(h('div', { class: 'dl ' + cls }, h('span', { class: 'ln' }, c === '+' ? '' : oldN || ''), h('span', { class: 'ln' }, c === '-' ? '' : newN || ''), h('span', { class: 'tx' }, line.slice(1) || ' ')))
          if (c !== '+') oldN++
          if (c !== '-') newN++
        }
        if (!pre.childElementCount) pre.append(h('p', { class: 'muted pad' }, 'No textual changes (binary file or mode change).'))
        view.replaceChildren(h('div', { class: 'diff-head path' }, d.file), pre)
      } catch (e) { view.replaceChildren(h('p', { class: 'muted pad' }, e.message)) }
    }
    load()
  }

  /* ---------------- terminal panes ---------------- */
  function cssVar(n) { return getComputedStyle(document.documentElement).getPropertyValue(n).trim() }
  function termTheme() {
    const dark = document.documentElement.dataset.theme === 'dark'
    return {
      // palette comes from the design tokens (--t-*), so terminals match the rest of the app in both themes
      background: cssVar('--term-bg'), foreground: cssVar('--t-fg') || cssVar('--ink'), cursor: cssVar('--t-cursor') || cssVar('--cobalt'), cursorAccent: cssVar('--term-bg'),
      selectionBackground: cssVar('--t-sel') || cssVar('--cobalt-soft'),
      black: cssVar('--t-black') || (dark ? '#2a303d' : '#171a21'), brightBlack: cssVar('--t-dim') || '#737c8d',
      red: cssVar('--t-red') || cssVar('--red'), green: cssVar('--t-green') || cssVar('--green'), yellow: cssVar('--t-yellow') || cssVar('--amber'), blue: cssVar('--t-blue') || cssVar('--cobalt'),
      magenta: cssVar('--t-magenta') || (dark ? '#d6a4ff' : '#8a3ffc'), cyan: cssVar('--t-cyan') || (dark ? '#7fd6e0' : '#0b7285'), white: cssVar('--t-white') || (dark ? '#e6e9f0' : '#e2e5eb'), brightWhite: cssVar('--t-bright') || '#ffffff',
      brightRed: cssVar('--t-red'), brightGreen: cssVar('--t-green'), brightYellow: cssVar('--t-yellow'), brightBlue: cssVar('--t-blue'), brightMagenta: cssVar('--t-magenta'), brightCyan: cssVar('--t-cyan'),
    }
  }

  /*
   * xterm.js 6 has no touch scrolling, so on a phone the terminal could not be scrolled back.
   * A one-finger vertical drag scrolls the history line by line, and a flick keeps gliding.
   * Short touches are left alone, so a tap still focuses the terminal and opens the keyboard.
   */
  function touchScroll(term, el) {
    let startY = null, lastY = 0, lastT = 0, vel = 0, acc = 0, dragging = false, glide = 0
    const lineH = () => el.querySelector('.xterm-rows > div')?.getBoundingClientRect().height || 17
    const move = dy => { acc += dy; const n = Math.trunc(acc / lineH()); if (n) { term.scrollLines(-n); acc -= n * lineH() } }
    el.addEventListener('touchstart', e => {
      cancelAnimationFrame(glide)
      if (e.touches.length !== 1) { startY = null; return }
      startY = lastY = e.touches[0].clientY; lastT = performance.now(); vel = 0; acc = 0; dragging = false
    }, { passive: true, capture: true })
    el.addEventListener('touchmove', e => {
      if (startY === null || e.touches.length !== 1) return
      const y = e.touches[0].clientY, t = performance.now()
      if (!dragging && Math.abs(y - startY) < 8) return
      dragging = true
      e.preventDefault(); e.stopPropagation()
      const dy = y - lastY
      vel = 0.8 * (dy / Math.max(1, t - lastT)) + 0.2 * vel   // px per ms, smoothed
      lastY = y; lastT = t
      move(dy)
    }, { passive: false, capture: true })
    el.addEventListener('touchend', e => {
      if (!dragging) { startY = null; return }
      e.stopPropagation()
      startY = null; dragging = false
      if (matchMedia('(prefers-reduced-motion: reduce)').matches || Math.abs(vel) < 0.2) return
      let v = vel * 16, prev = performance.now()
      const step = now => { const k = (now - prev) / 16; prev = now; move(v * k); v *= Math.pow(0.95, k); if (Math.abs(v) > 0.5) glide = requestAnimationFrame(step) }
      glide = requestAnimationFrame(step)
    }, { capture: true })
  }

  function mountTerm(p, body) {
    let m = W.mounts.get(p.id)
    if (m && m.ref !== p.ref) { disposeMount(p.id); m = null }
    if (!W.terms.has(p.ref) && !m) {
      body.append(h('div', { class: 'pane-gone' },
        h('p', {}, `${p.title || 'This terminal'} is not running anymore.`),
        h('button', { class: 'btn primary', onclick: () => restartTerm(p) }, 'Start it again')))
      return
    }
    if (!m) {
      const el = h('div', { class: 'xterm-host' })
      const term = new Terminal({ fontFamily: cssVar('--mono'), fontSize: isPhone() ? 12.5 : 13, lineHeight: 1.3, cursorBlink: true, allowProposedApi: true, scrollback: 5000, theme: termTheme(), macOptionIsMeta: true, minimumContrastRatio: 4.5 })
      const fit = new FitAddon.FitAddon()
      term.loadAddon(fit)
      term.open(el)
      touchScroll(term, el)
      m = { el, term, fit, ref: p.ref, ws: null, paneId: p.id }
      W.mounts.set(p.id, m)
      connectTerm(m)
      term.onData(d => {
        if (W.ctrl && d.length === 1) { const c = d.toUpperCase().charCodeAt(0); if (c >= 64 && c <= 95) d = String.fromCharCode(c - 64); W.ctrl = false; updateKeybar() }
        if (m.ws?.readyState === 1) m.ws.send(d)
      })
      new ResizeObserver(() => fitMount(m)).observe(el)
      // the mono web font may arrive after the terminal measured its cells; re-measure once it has
      document.fonts?.ready.then(() => { term.options.fontFamily = cssVar('--mono'); fitMount(m) })
    }
    body.append(m.el)
    requestAnimationFrame(() => { fitMount(m); if (!isPhone() && tab()?.focus === p.id) m.term.focus() })
  }

  function connectTerm(m) {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws'
    const ws = new WebSocket(`${proto}://${location.host}/ws/terminal/${m.ref}`)
    m.ws = ws
    let first = true
    ws.onopen = () => { fitMount(m, true) }
    ws.onmessage = e => {
      const d = e.data
      if (typeof d === 'string' && d.startsWith('\u0001')) return
      if (first) { m.term.reset(); first = false }
      m.term.write(d)
    }
    ws.onclose = () => {
      if (!W.mounts.has(m.paneId) || W.mounts.get(m.paneId) !== m) return
      setTimeout(() => { if (W.terms.has(m.ref) && W.mounts.get(m.paneId) === m) connectTerm(m) }, 1500)
    }
  }

  function fitMount(m, force) {
    if (!m.el.isConnected || !m.el.clientWidth) return
    try { m.fit.fit() } catch { return }
    const key = `${m.term.cols}x${m.term.rows}`
    if ((force || key !== m.size) && m.ws?.readyState === 1) { m.ws.send(`\u0001resize:${key}`); m.size = key }
  }
  function fitAll() { for (const m of W.mounts.values()) fitMount(m) }
  function disposeMount(paneId) {
    const m = W.mounts.get(paneId)
    if (!m) return
    W.mounts.delete(paneId)
    try { m.ws?.close() } catch {}
    m.term.dispose(); m.el.remove()
  }

  async function restartTerm(p) {
    const pin = pinOf('term', p.ref)
    if (pin) return openPin(pin)
    const t = await api('/api/terminals', { method: 'POST', body: { cwd: p.cwd, program: p.program, command: p.command, title: p.title } })
    W.terms.set(t.id, t)
    disposeMount(p.id)
    p.ref = t.id
    save(); render()
  }

  /* ---------------- creating things ---------------- */
  function launchItems() {
    const avail = k => W.programs.find(x => x.key === k)?.available
    return [
      { label: 'Claude chat', hint: 'Rich view with approvals, skills and agents', run: opts => newChat(opts) },
      { label: 'Claude Code', hint: avail('claude') ? 'The claude CLI in a terminal' : 'claude CLI not found', disabled: !avail('claude'), run: opts => newTerm({ ...opts, program: 'claude' }) },
      { label: 'Codex', hint: avail('codex') ? 'The codex CLI in a terminal' : 'Not installed on this Mac', disabled: !avail('codex'), run: opts => newTerm({ ...opts, program: 'codex' }) },
      { label: 'Shell', hint: 'Your login shell in this folder', run: opts => newTerm({ ...opts, program: 'shell' }) },
      { label: 'Run a command…', hint: 'Dev server, tests, any program', run: opts => { const c = prompt('Command to run', 'npm run dev'); if (c) newTerm({ ...opts, program: 'custom', command: c, title: c.slice(0, 40) }) } },
      { label: 'Changes', hint: 'Review the git diff of this folder', run: opts => place({ t: 'pane', id: uid(), kind: 'diff', cwd: opts.cwd }, { ...opts, tabName: 'Changes' }) },
      { label: 'New worktree…', hint: 'A separate checkout on its own branch, opened as a new space', run: opts => newWorktree(opts.cwd) },
    ]
  }

  /* ---------------- worktrees ---------------- */
  async function newWorktree(cwd) {
    const branch = prompt(`New branch for a worktree of ${projectName(cwd)}`, 'feature/')
    if (!branch || !branch.trim() || branch.trim().endsWith('/')) return
    try {
      const wt = await api('/api/git/worktree', { method: 'POST', body: { cwd, branch: branch.trim() } })
      const sp = spaceFor(wt.path); sp.name = `${projectName(cwd)} · ${wt.branch}`
      openSpace(wt.path)
    } catch (e) { if (!(e instanceof LockedError)) alert(`Couldn't create the worktree: ${e.message}`) }
  }
  async function removeWorktree(sp) {
    const busy = sp.tabs.flatMap(t => panesOf(t.root)).filter(p => ['working', 'waiting'].includes(paneStatus(p))).length
    if (!confirm(`Remove the worktree folder ${shortPath(sp.cwd)}?${busy ? ` ${busy} running thing${busy > 1 ? 's' : ''} in it will be stopped.` : ''} The branch itself is kept.`)) return
    const mainPath = (await api(`/api/git/worktrees?path=${encodeURIComponent(sp.cwd)}`).catch(() => []))[0]?.path
    const go = async force => api('/api/git/worktree/remove', { method: 'POST', body: { path: sp.cwd, force } })
    try { await go(false) } catch (e) {
      if (e instanceof LockedError) return
      if (!confirm(`Git refused: ${e.message}\n\nRemove it anyway? Uncommitted changes in that worktree will be lost.`)) return
      try { await go(true) } catch (e2) { alert(`Couldn't remove it: ${e2.message}`); return }
    }
    setPins(await api('/api/pins').catch(() => W.pins)) // the folder's pins went with it
    for (const t of sp.tabs) for (const p of panesOf(t.root)) await killPaneProcess(p, false)
    W.spaces = W.spaces.filter(x => x !== sp)
    if (mainPath) return openSpace(mainPath)
    W.activeSpace = W.spaces[0]?.id ?? null
    save(); render(); loadAll()
  }
  function closeSpace(sp) {
    const running = busyIn(sp.tabs.flatMap(t => panesOf(t.root)))
    if (running && !confirm(`${running} thing${running > 1 ? 's are' : ' is'} still running in ${sp.name}. Close the space and stop ${running > 1 ? 'them' : 'it'}?`)) return
    ;(async () => {
      for (const t of sp.tabs) for (const p of panesOf(t.root)) await killPaneProcess(p, false)
      W.spaces = W.spaces.filter(x => x !== sp)
      if (W.activeSpace === sp.id) W.activeSpace = W.spaces[0]?.id ?? null
      save(); render(); loadAll()
    })()
  }

  /* ---------------- command palette (Cmd/Ctrl+K) ---------------- */
  async function paletteItems() {
    const sp = space(), items = []
    const add = (group, label, hint, run, keys = '') => items.push({ group, label, hint, run, keys })
    if (sp) {
      for (const it of launchItems()) if (!it.disabled) add('New in ' + sp.name, it.label, it.hint, () => it.run({ cwd: sp.cwd }))
      add('New in ' + sp.name, 'Split right…', 'Add a pane beside the focused one', () => { const t = tab(); if (t) openChooser({ cwd: sp.cwd, split: { pane: t.focus, dir: 'h' } }) }, 'Alt D')
    }
    for (const a of agents()) add('Agents', a.title, `${STATUS_TEXT[a.status] || a.status} · ${projectName(a.cwd)}`, () => reveal(a.kind, a.ref))
    for (const x of W.spaces) {
      add('Spaces', x.name, shortPath(x.cwd) + (x.id === W.activeSpace ? ' · current' : ''), () => openSpace(x.cwd))
      for (const t of x.tabs) add('Tabs', `${x.name} › ${t.name}`, panesOf(t.root).map(paneTitle).join(', '), () => { W.activeSpace = x.id; x.activeTab = t.id; W.zoom = null; save(); render() })
    }
    if (sp) {
      try {
        const wts = await api(`/api/git/worktrees?path=${encodeURIComponent(sp.cwd)}`)
        for (const w of wts) if (w.path !== sp.cwd) add('Worktrees', w.branch || w.head?.slice(0, 7), shortPath(w.path) + (w.main ? ' · main checkout' : ''), () => { const s2 = spaceFor(w.path); if (!w.main && w.branch) s2.name = `${projectName(w.path)} · ${w.branch}`; openSpace(w.path) })
        const me = wts.find(w => w.path === sp.cwd)
        if (me && !me.main) add('Worktrees', 'Remove this worktree', `${shortPath(sp.cwd)} · branch ${me.branch} is kept`, () => removeWorktree(sp))
      } catch {}
      add('Spaces', `Close space ${sp.name}`, 'Stops everything in it that is not pinned', () => closeSpace(sp))
    }
    for (const pr of state.projects || []) if (!W.spaces.some(x => x.cwd === pr.path)) add('Projects', pr.name, 'Open as a space', () => openSpace(pr.path))
    const pref = localStorage.getItem('cw-theme') || 'system'
    add('App', pref === 'dark' ? 'Light mode' : 'Dark mode', 'Switch theme', () => applyTheme(pref === 'dark' ? 'light' : 'dark'))
    add('App', 'Settings', 'Theme, alerts, Face ID, sessions', () => openAdmin())
    add('App', 'Jump to whoever needs you', 'Next agent waiting or done', () => { const a = agents().find(x => x.status === 'waiting') || agents().find(x => x.status === 'done'); if (a) reveal(a.kind, a.ref) }, 'Alt N')
    return items
  }
  function score(item, q) {
    if (!q) return 1
    const hay = (item.label + ' ' + item.group + ' ' + item.hint).toLowerCase()
    if (item.label.toLowerCase().startsWith(q)) return 100
    if (item.label.toLowerCase().includes(q)) return 50
    if (hay.includes(q)) return 20
    let i = 0; for (const ch of hay) if (ch === q[i]) i++
    return i === q.length ? 5 : 0
  }
  async function openPalette() {
    const box = $('#palette')
    if (!box.hidden) return closePalette()
    closeRail(); $('#chooser').hidden = true
    const input = h('input', { class: 'pal-input', placeholder: 'Jump to an agent, space, tab or action…', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Command' })
    const list = h('div', { class: 'pal-list', role: 'listbox', 'aria-label': 'Results' })
    box.replaceChildren(h('div', { class: 'pal-card' }, input, list))
    box.hidden = false
    input.focus()
    let items = [], shown = [], sel = 0
    const draw = () => {
      const q = input.value.trim().toLowerCase()
      shown = items.map(it => [it, score(it, q)]).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]).map(x => x[0]).slice(0, 60)
      if (!q) shown = items.slice(0, 60)
      sel = Math.min(sel, Math.max(0, shown.length - 1))
      list.replaceChildren()
      let g = null
      shown.forEach((it, i) => {
        if (!q && it.group !== g) { g = it.group; list.append(h('div', { class: 'pal-group' }, g)) }
        list.append(h('button', { class: 'pal-item' + (i === sel ? ' on' : ''), role: 'option', 'aria-selected': String(i === sel), onclick: () => runIt(it), onpointermove: () => { if (sel !== i) { sel = i; draw() } } },
          h('span', { class: 'pal-label' }, it.label), h('span', { class: 'pal-hint' }, it.hint), it.keys ? h('kbd', {}, it.keys) : null))
      })
      if (!shown.length) list.append(h('p', { class: 'muted pad' }, 'No matches'))
      list.querySelector('.pal-item.on')?.scrollIntoView({ block: 'nearest' })
    }
    const runIt = it => { closePalette(); it.run() }
    input.addEventListener('input', () => { sel = 0; draw() })
    input.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(sel + 1, shown.length - 1); draw() }
      else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(sel - 1, 0); draw() }
      else if (e.key === 'Enter') { e.preventDefault(); if (shown[sel]) runIt(shown[sel]) }
      else if (e.key === 'Escape') { e.preventDefault(); closePalette() }
    })
    items = await paletteItems()
    if (!box.hidden) draw()
  }
  function closePalette() { $('#palette').hidden = true; $('#palette').replaceChildren() }
  document.addEventListener('keydown', e => { if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'k') { e.preventDefault(); openPalette() } }, true)
  document.addEventListener('pointerdown', e => { const b = $('#palette'); if (!b.hidden && e.target === b) closePalette() })

  function openChooser(opts) {
    const box = $('#chooser')
    closeRail()
    box.replaceChildren(
      h('div', { class: 'chooser-head' }, opts.split ? `Split ${opts.split.dir === 'h' ? 'right' : 'down'}` : `New tab in ${projectName(opts.cwd)}`),
      ...launchItems().map(it => h('button', { class: 'chooser-item', role: 'menuitem', disabled: it.disabled ? true : null, onclick: () => { box.hidden = true; it.run(opts) } }, h('b', {}, it.label), h('small', {}, it.hint))))
    box.hidden = false
    const first = box.querySelector('button:not([disabled])'); first?.focus()
  }
  document.addEventListener('pointerdown', e => { const box = $('#chooser'); if (!box.hidden && !box.contains(e.target) && !e.target.closest('#new-tab,.pane-tools,.proj-new')) box.hidden = true })
  document.addEventListener('keydown', e => { if (e.key === 'Escape') $('#chooser').hidden = true })

  function place(pane, opts) {
    const sp = spaceFor(opts.cwd || pane.cwd)
    if (opts.split) {
      const loc = findPane(p => p.id === opts.split.pane)
      if (loc) {
        loc.tab.root = replaceNode(loc.tab.root, loc.pane, { t: 'split', dir: opts.split.dir, ratio: 0.5, a: loc.pane, b: pane })
        loc.tab.focus = pane.id
        W.activeSpace = loc.sp.id; loc.sp.activeTab = loc.tab.id
        save(); render(); return
      }
    }
    const t = { id: uid(), name: opts.tabName || pane.title || 'Tab', root: pane, focus: pane.id }
    sp.tabs.push(t); sp.activeTab = t.id; W.activeSpace = sp.id
    save(); render()
  }

  function newChat(opts) {
    W.pending = opts
    window.__origNewDialog(opts.cwd)
  }

  function placeChat(s, placement) {
    const opts = placement || W.pending || { cwd: s.cwd }
    W.pending = null
    place({ t: 'pane', id: uid(), kind: 'chat', ref: s.id, cwd: s.cwd, title: s.title, sdk: s.sdkSessionId || undefined }, { ...opts, cwd: opts.cwd || s.cwd, tabName: s.title })
  }

  async function newTerm(opts) {
    try {
      const t = await api('/api/terminals', { method: 'POST', body: { cwd: opts.cwd, program: opts.program, command: opts.command, title: opts.title } })
      W.terms.set(t.id, t)
      place({ t: 'pane', id: uid(), kind: 'term', ref: t.id, cwd: t.cwd, program: t.program, command: t.command, title: t.title }, { ...opts, tabName: t.title })
    } catch (e) { if (!(e instanceof LockedError)) alert(`Couldn't start it: ${e.message}`) }
  }

  /* ---------------- closing ---------------- */
  // the things in these panes that closing them would interrupt; pinned ones just go on running
  const busyIn = panes => panes.filter(p => !pinOf(p.kind, p.ref) && ['working', 'waiting'].includes(paneStatus(p))).length
  async function killPaneProcess(p, ask = true) {
    if (pinOf(p.kind, p.ref)) { disposeMount(p.id); return true }
    const st = paneStatus(p)
    if (p.kind === 'chat') {
      const s = state.sessions.get(p.ref)
      if (!s) return true
      if (ask && (st === 'working' || st === 'waiting') && !confirm('Claude is still working in this chat. End it?')) return false
      try { await api(`/api/sessions/${p.ref}`, { method: 'DELETE' }) } catch {}
      s.es?.close(); s.root.remove(); state.sessions.delete(p.ref)
      return true
    }
    if (W.terms.has(p.ref)) {
      if (ask && st === 'working' && !confirm(`${paneTitle(p)} is still running. Stop it?`)) return false
      try { await api(`/api/terminals/${p.ref}`, { method: 'DELETE' }) } catch {}
      W.terms.delete(p.ref)
    }
    disposeMount(p.id)
    return true
  }

  async function closePane(p) {
    const loc = findPane(x => x.id === p.id)
    if (!loc) return
    if (!(await killPaneProcess(p))) return
    loc.tab.root = removeNode(loc.tab.root, p)
    if (!loc.tab.root) { loc.sp.tabs = loc.sp.tabs.filter(t => t !== loc.tab); loc.sp.activeTab = loc.sp.tabs.at(-1)?.id ?? null }
    if (W.zoom === p.id) W.zoom = null
    save(); render(); loadAll()
  }

  async function closeTab(sp, t) {
    const ps = panesOf(t.root)
    const busy = busyIn(ps)
    if (busy && !confirm(`${busy} thing${busy > 1 ? 's are' : ' is'} still running in this tab. Close it and stop ${busy > 1 ? 'them' : 'it'}?`)) return
    for (const p of ps) await killPaneProcess(p, false)
    sp.tabs = sp.tabs.filter(x => x !== t)
    sp.activeTab = sp.tabs.at(-1)?.id ?? null
    save(); render(); loadAll()
  }

  function renameTab(t) { const n = prompt('Rename tab', t.name); if (n && n.trim()) { t.name = n.trim().slice(0, 40); save(); renderChrome() } }

  function removeRef(kind, ref) {
    const loc = findPane(p => p.kind === kind && p.ref === ref)
    if (!loc) return render()
    loc.tab.root = removeNode(loc.tab.root, loc.pane)
    if (!loc.tab.root) { loc.sp.tabs = loc.sp.tabs.filter(t => t !== loc.tab); loc.sp.activeTab = loc.sp.tabs.at(-1)?.id ?? null }
    save(); render()
  }

  /* ---------------- navigation ---------------- */
  function openSpace(cwd) {
    const sp = spaceFor(cwd)
    W.activeSpace = sp.id
    if (!sp.activeTab && sp.tabs.length) sp.activeTab = sp.tabs[0].id
    W.zoom = null
    save(); render(); closeRail()
  }

  function reveal(kind, ref) {
    const pin = pinOf(kind, ref)
    if (pin && !pin.live) return openPin(pin)
    showRef(kind, ref)
  }
  function showRef(kind, ref) {
    const loc = findPane(p => p.kind === kind && p.ref === ref)
    if (loc) {
      W.activeSpace = loc.sp.id; loc.sp.activeTab = loc.tab.id; loc.tab.focus = loc.pane.id
      if (W.zoom && W.zoom !== loc.pane.id) W.zoom = null
      save(); render()
      if (kind === 'term') api(`/api/terminals/${ref}/viewed`, { method: 'POST' }).catch(() => {})
      return
    }
    if (kind === 'chat') { const s = state.sessions.get(ref); if (s) placeChat({ id: s.id, cwd: s.summary.cwd, title: s.summary.title, sdkSessionId: s.summary.sdkSessionId }) }
    else { const t = W.terms.get(ref); if (t) place({ t: 'pane', id: uid(), kind: 'term', ref, cwd: t.cwd, program: t.program, command: t.command, title: t.title }, { cwd: t.cwd, tabName: t.title }) }
  }
  function revealChat(id) { reveal('chat', id) }
  function noteSdkId(sessionId, sdk) {
    const loc = findPane(p => p.kind === 'chat' && p.ref === sessionId)
    if (loc && loc.pane.sdk !== sdk) { loc.pane.sdk = sdk; save() }
  }

  /* ---------------- phone key bar ---------------- */
  const KEYS = { esc: '\x1b', tab: '\t', up: '\x1b[A', down: '\x1b[B', right: '\x1b[C', left: '\x1b[D', 'ctrl-c': '\x03', enter: '\r' }
  function focusedMount() { const t = tab(); return t && W.mounts.get(t.focus) }
  function updateKeybar() {
    const t = tab()
    const p = t && panesOf(t.root).find(x => x.id === t.focus)
    $('#keybar').hidden = !(isPhone() && p && p.kind === 'term' && W.mounts.has(p.id))
    $('#keybar [data-key="ctrl"]').classList.toggle('on', W.ctrl)
  }
  $('#keybar').addEventListener('pointerdown', e => e.preventDefault())
  $('#keybar').addEventListener('click', e => {
    const b = e.target.closest('button[data-key]')
    if (!b) return
    const m = focusedMount()
    if (!m) return
    if (b.dataset.key === 'ctrl') { W.ctrl = !W.ctrl; updateKeybar(); m.term.focus(); return }
    if (m.ws?.readyState === 1) m.ws.send(KEYS[b.dataset.key])
    m.term.focus()
  })

  /* ---------------- notifications ---------------- */
  let audio = null
  document.addEventListener('pointerdown', () => { if (!audio) try { audio = new (window.AudioContext || window.webkitAudioContext)() } catch {} }, { once: true })
  function chime(kind) {
    if (!audio || localStorage.getItem('cw-sound') === 'off') return
    const now = audio.currentTime
    const notes = kind === 'waiting' ? [660, 880] : [880, 660]
    notes.forEach((f, i) => {
      const o = audio.createOscillator(), g = audio.createGain()
      o.frequency.value = f; o.type = 'sine'
      g.gain.setValueAtTime(0.0001, now + i * 0.14); g.gain.exponentialRampToValueAtTime(0.12, now + i * 0.14 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.14 + 0.22)
      o.connect(g).connect(audio.destination); o.start(now + i * 0.14); o.stop(now + i * 0.14 + 0.25)
    })
  }
  function notify(a) {
    if (isVisible(a.kind, a.ref) && document.hasFocus()) return
    chime(a.status)
    if (localStorage.getItem('cw-notify') !== 'on' || !('Notification' in window) || Notification.permission !== 'granted') return
    try {
      const n = new Notification(a.status === 'waiting' ? `${a.title} needs you` : `${a.title} is done`, { body: projectName(a.cwd), tag: `${a.kind}:${a.ref}`, icon: '/icon-192.png' })
      n.onclick = () => { window.focus(); reveal(a.kind, a.ref); n.close() }
    } catch {}
  }
  const lastStatus = new Map()
  function watchTransitions() {
    for (const a of agents()) {
      const k = `${a.kind}:${a.ref}`
      const prev = lastStatus.get(k)
      if (prev && prev !== a.status && (a.status === 'waiting' || (a.status === 'done') || (a.kind === 'chat' && a.status === 'idle' && prev === 'working'))) notify({ ...a, status: a.status === 'idle' ? 'done' : a.status })
      lastStatus.set(k, a.status)
    }
  }

  /* ---------------- live status stream ---------------- */
  function stream() {
    const es = new EventSource('/api/events')
    es.onmessage = m => {
      let ev; try { ev = JSON.parse(m.data) } catch { return }
      if (ev.type !== 'agents') return
      const ids = new Set(ev.terminals.map(t => t.id))
      for (const id of [...W.terms.keys()]) if (!ids.has(id)) W.terms.delete(id)
      for (const t of ev.terminals) W.terms.set(t.id, t)
      // pick up terminals/chats started from another device
      for (const sum of ev.sessions) if (!state.sessions.has(sum.id)) attachSession(sum)
      setPins(ev.pins || [])
      watchTransitions()
      refreshStatuses()
    }
    es.onerror = () => { es.close(); setTimeout(stream, 3000) }
  }
  function refreshStatuses() {
    for (const el of $$('#stage .pane')) {
      const loc = findPane(p => p.id === el.dataset.pane)
      if (!loc) continue
      const st = paneStatus(loc.pane)
      el.dataset.status = st
      const s = $('.pane-status', el); if (s) s.textContent = statusWord(st, loc.pane.ref)
      const tt = $('.pane-title', el); if (tt) tt.textContent = paneTitle(loc.pane)
    }
    renderChrome()
  }

  /* ---------------- keyboard ---------------- */
  document.addEventListener('keydown', e => {
    if (!e.altKey || e.metaKey || e.ctrlKey) return
    const sp = space(), t = tab()
    if (e.code === 'KeyT' && sp) { e.preventDefault(); openChooser({ cwd: sp.cwd }) }
    else if ((e.code === 'BracketRight' || e.code === 'BracketLeft') && sp?.tabs.length > 1) {
      e.preventDefault()
      const i = sp.tabs.findIndex(x => x.id === sp.activeTab)
      sp.activeTab = sp.tabs[(i + (e.code === 'BracketRight' ? 1 : sp.tabs.length - 1)) % sp.tabs.length].id
      save(); render()
    } else if (/^Digit[1-9]$/.test(e.code) && sp) {
      const x = sp.tabs[Number(e.code.slice(5)) - 1]; if (x) { e.preventDefault(); sp.activeTab = x.id; save(); render() }
    } else if (e.code === 'KeyD' && t) { e.preventDefault(); openChooser({ cwd: sp.cwd, split: { pane: t.focus, dir: e.shiftKey ? 'v' : 'h' } }) }
    else if (e.code === 'KeyW' && t) { e.preventDefault(); const p = panesOf(t.root).find(x => x.id === t.focus); if (p) closePane(p) }
    else if (e.code === 'KeyZ' && t && panesOf(t.root).length > 1) { e.preventDefault(); W.zoom = W.zoom ? null : t.focus; render() }
    else if (e.code === 'KeyN') {
      e.preventDefault()
      const a = agents().find(x => x.status === 'waiting') || agents().find(x => x.status === 'done')
      if (a) reveal(a.kind, a.ref)
    }
  })

  /* ---------------- boot ---------------- */
  async function init() {
    const [layout, terms, programs, pins] = await Promise.all([api('/api/layout'), api('/api/terminals'), api('/api/programs').catch(() => []), api('/api/pins').catch(() => [])])
    W.programs = programs
    W.pins = Array.isArray(pins) ? pins : []
    for (const t of terms) W.terms.set(t.id, t)
    const fix = n => n && (n.t === 'split' ? (n.a && n.b ? { ...n, a: fix(n.a), b: fix(n.b) } : fix(n.a || n.b)) : n)
    W.spaces = (layout.spaces || []).map(sp => ({ ...sp, tabs: (sp.tabs || []).map(t => ({ ...t, root: fix(t.root) })).filter(t => t.root) }))
    W.activeSpace = layout.activeSpace
    // chat panes whose session ended with a restart: offer to continue (handled in mountChat)
    // running chats that are not in any pane get a tab of their own, except pinned ones, whose tab was closed on purpose
    for (const s of state.sessions.values()) if (!pinOf('chat', s.id) && !findPane(p => p.kind === 'chat' && p.ref === s.id)) placeChat({ id: s.id, cwd: s.summary.cwd, title: s.summary.title, sdkSessionId: s.summary.sdkSessionId }, { cwd: s.summary.cwd })
    if (!space() && W.spaces[0]) W.activeSpace = W.spaces[0].id
    for (const t of W.terms.values()) lastStatus.set(`term:${t.id}`, t.status)
    for (const s of state.sessions.values()) lastStatus.set(`chat:${s.id}`, chatStatus(s))
    render()
    stream()
  }

  // hook into the existing UI
  window.__origNewDialog = openNewDialog
  openNewDialog = path => openChooser({ cwd: path })
  $('#space-title').addEventListener('click', () => openPalette())
  $('#open-palette').addEventListener('click', () => openPalette())
  $('#new-tab').addEventListener('click', () => { const sp = space(); if (sp) openChooser({ cwd: sp.cwd }) })
  matchMedia('(max-width: 860px)').addEventListener('change', render)
  document.addEventListener('visibilitychange', () => { if (!document.hidden) renderChrome() })
  new MutationObserver(() => { for (const m of W.mounts.values()) m.term.options.theme = termTheme() }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
  window.addEventListener('resize', () => requestAnimationFrame(fitAll))

  return { init, render, renderInbox, renderChrome, refreshStatuses, agents, STATUS_TEXT, statusWord, pinOf, togglePin, revealChat, reveal, placeChat, removeRef, noteSdkId, openSpace, openChooser, openPalette, newWorktree, state: W }
})()
window.WS = WS

/* Projects: clicking a project opens its space; the arrow shows its files. */
const _renderProjects = renderProjects
renderProjects = function () {
  _renderProjects()
  $$('#projects .proj').forEach((row, i) => {
    const name = $('.proj-name', row)
    const p = state.projects.filter(x => !$('#project-filter').value.trim() || x.name.toLowerCase().includes($('#project-filter').value.trim().toLowerCase()))[i]
    if (!p || !name) return
    const chev = $('.chev', name)
    const fresh = name.cloneNode(true)
    name.replaceWith(fresh)
    const tree = row.nextElementSibling
    fresh.addEventListener('click', e => {
      if (e.target.closest('.chev')) { toggleTree(tree, p.path, row); return }
      WS.openSpace(p.path)
    })
    void chev
  })
}
const _renderQuick = renderQuick
renderQuick = function () {
  _renderQuick()
  $$('#quick button').forEach((b, i) => { const p = state.projects[i]; const nb = b.cloneNode(true); b.replaceWith(nb); nb.addEventListener('click', () => WS.openSpace(p.path)) })
}

boot()
