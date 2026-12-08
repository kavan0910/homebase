'use strict'
/* Trips: upcoming travel plans. A "Trips" nav item opens a sheet with each trip's flights, a day plan you can tick off,
   and notes; Home shows the next trip with a countdown. Trips are plain data below: add another object to TRIPS. */
;(() => {
  const TRIPS = [
    {
      id: 'dubai-2027',
      title: '15 hours in Dubai',
      eyebrow: 'Layover · Toronto → Ahmedabad',
      sub: 'Friday 8 Jan 2027 · DXB Terminal 3 · Emirates Dubai Connect',
      tz: 4, // the plan's times are Dubai time (UTC+4, no daylight saving)
      start: '2027-01-08T08:00:00+04:00',
      end: '2027-01-08T22:50:00+04:00',
      startWord: 'until you land in Dubai',
      endWord: 'until EK538 departs',
      stats: [
        ['08:00 → 22:50', 'Layover, Dubai time'],
        ['~24°C', 'January weather, sunset about 17:50'],
        ['By 20:00', 'Be back at the airport'],
      ],
      booking: 'Booking ref P6PDS6 · Economy Saver · 2 checked bags · 7 kg carry-on',
      flights: [
        { no: 'EK5818', from: 'Toronto YYZ', to: 'Montréal YUL', note: 'Operated by Air Canada · T1', dep: '7 Jan · 07:00', arr: 'arr 08:25' },
        { no: 'EK244', from: 'Montréal YUL', to: 'Dubai DXB', note: 'Arrives Terminal 3', dep: '7 Jan · 10:40', arr: 'arr 8 Jan 08:00', tag: 'Layover' },
        { no: 'EK538', from: 'Dubai DXB', to: 'Ahmedabad AMD', note: 'Check-in from 19:50 · T3 → T2', dep: '8 Jan · 22:50', arr: 'arr 9 Jan 02:55' },
        { no: 'EK539', from: 'Ahmedabad AMD', to: 'Dubai DXB', note: 'Terminal 2 → T3', dep: '3 Mar · 04:30', arr: 'arr 06:15', tag: '3.5h · stay airside', quiet: true },
        { no: 'EK235', from: 'Dubai DXB', to: 'Chicago ORD', note: 'Arrives Terminal 5', dep: '3 Mar · 09:45', arr: 'arr 14:55' },
        { no: 'EK6666', from: 'Chicago ORD', to: 'Toronto YYZ', note: 'Operated by United · T1', dep: '3 Mar · 18:40', arr: 'arr 21:34' },
      ],
      plan: [
        { from: '08:00', to: '09:30', when: '08:00–09:30', what: 'Land, immigration, Dubai Connect desk', why: 'The desk is in the T3 arrivals hall after immigration. Ask them to confirm your bags go straight through to Ahmedabad.' },
        { from: '09:30', to: '13:00', when: '10:00–13:00', what: 'Hotel: shower, eat, sleep', why: 'Get a few hours of sleep after the overnight flight. Ask what time the transfer back to the airport leaves.' },
        { from: '13:00', to: '16:00', when: '13:30–16:00', what: 'Old Dubai', why: 'Walk around Al Fahidi Historical Neighbourhood, take an abra across Dubai Creek (about 1 AED, cash), then visit the Gold Souk and Spice Souk in Deira.' },
        { from: '16:00', to: '16:30', when: '16:00–16:30', what: 'Go to Downtown Dubai', why: 'Take a taxi, Careem/Uber or the Metro Red Line to Burj Khalifa/Dubai Mall.' },
        { from: '16:30', to: '18:30', when: '16:30–18:30', what: 'Burj Khalifa "At the Top" at sunset, then the Dubai Fountain', why: 'Book a sunset slot online ahead of time. Fountain shows run every 30 minutes from about 18:00.' },
        { from: '18:30', to: '19:15', when: '18:30–19:15', what: 'Dinner', why: 'Eat in Dubai Mall or at a terrace facing the fountain.' },
        { from: '19:15', to: '20:00', when: '19:15–19:45', what: 'Head to the airport', why: 'Take the Emirates transfer from the hotel, or a taxi straight to T3 (20–30 minutes; evening traffic can be slow).', hard: true },
        { from: '20:00', to: '22:50', when: 'By 20:00', what: 'Check in for EK538', why: 'Departs 22:50 from Terminal 3.', hard: true },
      ],
      notes: [
        {
          title: 'Dubai Connect hotel',
          callout: "You won't know the hotel until you check in at the Dubai Connect desk. Emirates assigns it on the day, based on availability.",
          lead: 'Hotels Emirates has used before (not checked for 2027):',
          items: ['Le Méridien Dubai Hotel & Conference Centre', 'Millennium Airport Hotel', 'Copthorne Hotel Dubai', 'Holiday Inn Express Dubai Airport', 'Novotel / Pullman Deira City Centre', 'Crowne Plaza Deira'],
        },
      ],
      checklist: [
        "Confirm you're eligible for Dubai Connect on a Saver fare (Manage Booking or call Emirates). Get it in writing.",
        'Check your UAE visa on arrival for your passport.',
        'Book Burj Khalifa sunset tickets.',
        'Bring some AED cash for the abra and souks.',
        'Buy a Nol card at the airport Metro station.',
        'Wear modest clothes for old Dubai. Friday midday is prayer time.',
      ],
      swaps: [
        ['Museum of the Future', 'Book ahead. Can replace the souks.'],
        ['Dubai Frame', 'Views of old and new Dubai in about an hour.'],
        ['Jumeirah Beach', 'View of the Burj Al Arab. About 40 minutes away, so tight on time.'],
        ['Dubai Shopping Festival', 'Usually runs into January: sales and events.'],
      ],
    },
  ]

  /* ---------------- helpers ---------------- */
  const KEY = id => `hb-trip-${id}`
  const load = id => { try { return JSON.parse(localStorage.getItem(KEY(id))) || {} } catch { return {} } }
  const save = (id, v) => localStorage.setItem(KEY(id), JSON.stringify(v))
  const toMin = t => { const [a, b] = t.split(':').map(Number); return a * 60 + b }
  function left(ms) {
    const m = Math.max(0, Math.floor(ms / 60000)), d = Math.floor(m / 1440), hr = Math.floor((m % 1440) / 60)
    return d ? `${d}d ${hr}h` : `${hr}h ${m % 60}m`
  }
  // Where a trip stands right now: before it, during it, or over.
  function phase(t, now = Date.now()) {
    const s = Date.parse(t.start), e = Date.parse(t.end)
    if (now < s) return { key: 'soon', big: left(s - now), word: t.startWord }
    if (now < e) return { key: 'now', big: left(e - now), word: t.endWord }
    return { key: 'past', big: 'Done', word: 'Trip finished' }
  }
  const upcoming = () => TRIPS.filter(t => Date.parse(t.end) > Date.now()).sort((a, b) => Date.parse(a.start) - Date.parse(b.start))
  const PLANE = 'M10.5 20.5 12 17l4.5 1.5v-1.8L12 13.5V8.2l7.5 4.3v-2L12 6V3.8a1.3 1.3 0 0 0-2.6 0V6L2 10.5v2l7.4-4.3v5.3L5 16.7v1.8L9.5 17z'

  /* ---------------- sheet ---------------- */
  const sheet = h('div', { id: 'trips', class: 'overlay', hidden: true },
    h('div', { class: 'sheet wide trips-sheet', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'trips-h' },
      h('div', { class: 'sheet-head' },
        h('h2', { id: 'trips-h' }, 'Trips'),
        h('button', { class: 'icon-btn', 'data-close': 'trips', 'aria-label': 'Close' }, icon('x'))),
      h('div', { class: 'sheet-body trips-body', id: 'trips-body' })))
  document.body.append(sheet)

  let openId = null
  let timer = 0

  function tripView(t) {
    const st = load(t.id)
    st.plan ||= []; st.check ||= []
    const ph = phase(t)
    const bar = h('i')
    const big = h('b', {}, ph.big), word = h('span', {}, ph.word)

    const steps = t.plan.map((p, i) => {
      const cb = h('input', { type: 'checkbox', 'aria-label': `Done: ${p.what}` })
      cb.checked = Boolean(st.plan[i])
      const li = h('li', { class: 'tp-step' + (p.hard ? ' hard' : '') + (cb.checked ? ' done' : ''), 'data-from': p.from, 'data-to': p.to },
        cb, h('span', { class: 'tp-when' }, p.when), h('div', { class: 'tp-what' }, h('b', {}, p.what), h('p', {}, p.why)))
      cb.addEventListener('change', () => { st.plan[i] = cb.checked; li.classList.toggle('done', cb.checked); save(t.id, st); progress() })
      return li
    })
    const progress = () => { bar.style.width = `${(st.plan.filter(Boolean).length / t.plan.length) * 100}%` }

    const checks = t.checklist.map((c, i) => {
      const cb = h('input', { type: 'checkbox' })
      cb.checked = Boolean(st.check[i])
      const lab = h('label', { class: 'tp-check' + (cb.checked ? ' done' : '') }, cb, h('span', {}, c))
      cb.addEventListener('change', () => { st.check[i] = cb.checked; lab.classList.toggle('done', cb.checked); save(t.id, st) })
      return lab
    })

    // Light up the step you're on, by the trip's own clock.
    function tick() {
      const p = phase(t)
      big.textContent = p.big; word.textContent = p.word
      const local = new Date(Date.now() + t.tz * 3600000)
      const mins = local.getUTCHours() * 60 + local.getUTCMinutes()
      for (const li of steps) li.classList.toggle('now', p.key === 'now' && mins >= toMin(li.dataset.from) && mins < toMin(li.dataset.to))
    }

    const view = h('article', { class: 'trip' },
      h('header', { class: 'tp-head' },
        h('p', { class: 'tp-eyebrow' }, t.eyebrow),
        h('h3', {}, t.title),
        h('p', { class: 'tp-sub' }, t.sub)),
      h('div', { class: 'tp-stats' },
        h('div', { class: 'tp-stat tp-count', 'data-phase': ph.key }, big, word),
        ...t.stats.map(([b, s]) => h('div', { class: 'tp-stat' }, h('b', {}, b), h('span', {}, s)))),
      h('section', { class: 'tp-card' },
        h('h4', {}, 'Flights'),
        h('div', { class: 'tp-flights' }, ...t.flights.map(f => h('div', { class: 'tp-flight' },
          h('span', { class: 'tp-no' }, f.no),
          h('span', { class: 'tp-route' }, h('b', {}, `${f.from} → ${f.to}`, f.tag ? h('i', { class: 'tp-tag' + (f.quiet ? ' quiet' : '') }, f.tag) : null), h('small', {}, f.note)),
          h('span', { class: 'tp-time' }, f.dep, h('small', {}, f.arr))))),
        h('p', { class: 'tp-fine' }, t.booking)),
      h('section', { class: 'tp-card' },
        h('h4', {}, 'Plan for the day'),
        h('div', { class: 'tp-bar', 'aria-hidden': 'true' }, bar),
        h('ol', { class: 'tp-plan' }, ...steps)),
      h('div', { class: 'tp-grid' },
        ...t.notes.map(n => h('section', { class: 'tp-card' },
          h('h4', {}, n.title),
          n.callout ? h('p', { class: 'tp-callout' }, n.callout) : null,
          n.lead ? h('p', { class: 'tp-lead' }, n.lead) : null,
          h('ul', { class: 'tp-list' }, ...n.items.map(x => h('li', {}, x))))),
        h('section', { class: 'tp-card' }, h('h4', {}, 'Before you fly'), h('div', { class: 'tp-checks' }, ...checks))),
      h('section', { class: 'tp-card' },
        h('h4', {}, 'Swaps'),
        h('div', { class: 'tp-swaps' }, ...t.swaps.map(([b, s]) => h('div', { class: 'tp-swap' }, h('b', {}, b), h('span', {}, s))))))
    progress(); tick()
    return { view, tick }
  }

  function tripRow(t, onclick) {
    const p = phase(t)
    return h('button', { class: 'hrow tp-row', 'data-phase': p.key, onclick },
      h('span', { class: 'tp-row-ico', 'aria-hidden': 'true' }, planeIcon()),
      h('span', { class: 'hrow-main' }, h('b', {}, t.title), h('small', {}, t.sub)),
      h('span', { class: 'tp-row-left' }, h('b', {}, p.big), h('small', {}, p.key === 'past' ? '' : p.key === 'now' ? 'left' : 'to go')),
      icon('chev', 'hrow-go'))
  }

  function planeIcon() {
    const s = document.createElementNS(SVGNS, 'svg')
    s.setAttribute('viewBox', '0 0 24 24')
    const p = document.createElementNS(SVGNS, 'path'); p.setAttribute('d', PLANE)
    s.append(p)
    return s
  }

  function render() {
    clearInterval(timer)
    const body = $('#trips-body')
    const t = TRIPS.find(x => x.id === openId)
    if (t) {
      const { view, tick } = tripView(t)
      const backBtn = TRIPS.length > 1 ? h('button', { class: 'link-btn tp-back', onclick: () => { openId = null; render() } }, '← All trips') : null
      body.replaceChildren(...[backBtn, view].filter(Boolean))
      timer = setInterval(tick, 30000)
      return
    }
    const soon = upcoming(), past = TRIPS.filter(x => !soon.includes(x))
    const list = (items) => h('div', { class: 'home-rows' }, ...items.map(x => tripRow(x, () => { openId = x.id; render() })))
    body.replaceChildren(
      soon.length ? h('section', { class: 'tp-group' }, h('h4', {}, 'Upcoming'), list(soon)) : h('p', { class: 'tp-fine' }, 'No upcoming trips.'),
      past.length ? h('section', { class: 'tp-group' }, h('h4', {}, 'Past'), list(past)) : null)
  }

  function open(id) {
    openId = id ?? (TRIPS.length === 1 ? TRIPS[0].id : null)
    render()
    openSheet('trips')
    $('#trips-body').scrollTop = 0
  }
  // stop the clock when the sheet closes
  new MutationObserver(() => { if (sheet.hidden) clearInterval(timer) }).observe(sheet, { attributes: true, attributeFilter: ['hidden'] })

  /* ---------------- entry points ---------------- */
  $('#nav').addEventListener('click', e => { if (e.target.closest('.nav-item[data-go="trips"]')) open() })

  // Home: the next trip, with a countdown
  function renderHome() {
    const sec = $('#home-trips')
    if (!sec) return
    const next = upcoming()[0]
    sec.hidden = !next
    if (next) $('#home-trips-list').replaceChildren(tripRow(next, () => open(next.id)))
  }
  renderHome()
  setInterval(renderHome, 60000)

  window.Trips = { open, list: TRIPS }
})()
