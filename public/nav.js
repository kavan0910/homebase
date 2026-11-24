'use strict'
/* Sidebar: one list at a time (Active, Recent, Projects) instead of three stacked sections. */
;(() => {
  const KEY = 'cw-rail-view'
  const nav = $('#rail-nav')
  function show(view, remember = true) {
    $$('button', nav).forEach(b => { const on = b.dataset.view === view; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)) })
    $$('#rail .rail-sec').forEach(s => { s.hidden = s.dataset.view !== view })
    if (remember) localStorage.setItem(KEY, view)
    if (view === 'projects' && !isPhone()) setTimeout(() => $('#project-filter').focus({ preventScroll: true }), 0)
  }
  nav.addEventListener('click', e => { const b = e.target.closest('button[data-view]'); if (b) show(b.dataset.view) })

  // the Active tab shows how many agents need you; with nothing running, open on Projects
  function count() {
    const lanes = $$('#lanes .lane')
    const waiting = lanes.filter(l => l.dataset.status === 'waiting').length
    const c = $('#rn-active')
    c.textContent = waiting ? String(waiting) : lanes.length ? String(lanes.length) : ''
    c.classList.toggle('alert', waiting > 0)
    return lanes.length
  }
  new MutationObserver(count).observe($('#lanes'), { childList: true, subtree: true, attributes: true, attributeFilter: ['data-status'] })
  const saved = localStorage.getItem(KEY)
  setTimeout(() => show(saved || (count() ? 'active' : 'projects'), false), 600)

  $('#empty-open').addEventListener('click', () => show('projects'))

  // light / dark in one tap (Settings still has "Match device")
  const themeBtn = $('#theme-toggle')
  const SUN = 'M12 4V2M12 22v-2M4 12H2M22 12h-2M5.6 5.6 4.2 4.2M19.8 19.8l-1.4-1.4M5.6 18.4l-1.4 1.4M19.8 4.2l-1.4 1.4M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z'
  const MOON = 'M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z'
  const paintTheme = () => { themeBtn.querySelector('path').setAttribute('d', document.documentElement.dataset.theme === 'dark' ? SUN : MOON) }
  themeBtn.addEventListener('click', () => { applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'); paintTheme() })
  new MutationObserver(paintTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
  paintTheme()
})()
