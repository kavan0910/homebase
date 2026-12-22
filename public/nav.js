'use strict'
/* Light / dark in one tap (Settings still has "Match device"). The button shows what you switch to. */
;(() => {
  const btn = $('#theme-toggle')
  const SUN = 'M12 3.5V2M12 22v-1.5M3.5 12H2M22 12h-1.5M6 6 4.9 4.9M19.1 19.1 18 18M6 18l-1.1 1.1M19.1 4.9 18 6M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z'
  const MOON = 'M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z'
  const paint = () => {
    const dark = document.documentElement.dataset.theme === 'dark'
    btn.querySelector('path').setAttribute('d', dark ? SUN : MOON)
    btn.querySelector('span').textContent = dark ? 'Light' : 'Dark'
    btn.setAttribute('aria-label', dark ? 'Switch to light' : 'Switch to dark')
  }
  btn.addEventListener('click', () => { applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'); paint() })
  new MutationObserver(paint).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
  paint()
})()
