// Captures the Home load choreography as a filmstrip and records a short video of the motion (demo data on :4199).
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
const require = createRequire(`${homedir()}/Documents/Code/homebase-promo/package.json`)
const { chromium } = require('playwright-core')
const b = await chromium.launch({ executablePath: `${homedir()}/Library/Caches/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-mac-arm64/chrome-headless-shell` })
const out = []
for (const theme of ['dark']) {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } })
  await ctx.addCookies([{ name: 'scene', value: 'split', url: 'http://127.0.0.1:4199' }])
  await ctx.addInitScript(t => localStorage.setItem('cw-theme', t), theme)
  const p = await ctx.newPage()
  await p.goto('http://127.0.0.1:4199/')
  await p.waitForFunction(() => document.querySelector('#home-hello-a .w'), null, { timeout: 8000 })
  const t0 = Date.now()
  for (const ms of [50, 250, 500, 900, 1500]) { await p.waitForTimeout(Math.max(0, ms - (Date.now() - t0))); await p.screenshot({ path: `design/shots/m-${theme}-${ms}.png`, clip: { x: 76, y: 0, width: 1364, height: 560 } }) }
  // is motion running? sample the headline, windows, smoke, porch light and underline
  out.push(await p.evaluate(() => ({
    words: document.querySelectorAll('#home-hello .w').length,
    wordAnim: getComputedStyle(document.querySelector('#home-hello .w > span')).animationName,
    windows: [...document.querySelectorAll('#house-wins .win:not(.empty)')].map(w => `W${w.dataset.n} ${w.dataset.status} glass:${getComputedStyle(w.querySelector('.glass')).animationName}`),
    sky: document.querySelector('#scene').dataset.sky, smoke: getComputedStyle(document.querySelector('.smoke')).animationName, porch: getComputedStyle(document.querySelector('.porch')).animationName,
    underline: getComputedStyle(document.querySelector('#home-hello .mk'), '::after').animationName,
    scrollTimeline: CSS.supports('animation-timeline: scroll()'),
    viewTransitions: 'startViewTransition' in document,
    font: document.fonts.check('640 40px "Bricolage Grotesque"'),
    sections: [...document.querySelectorAll('.home-sec:not([hidden]) .sec-title')].map(e => getComputedStyle(e, '::before').content + ' ' + e.textContent),
  })))
  // scroll Home: progress bar grows
  await p.$eval('#empty', e => e.scrollTo(0, e.scrollHeight)); await p.waitForTimeout(300)
  out.push({ progressAtBottom: await p.$eval('.home-progress', e => getComputedStyle(e).transform) })
  await ctx.close()
}
// reduced motion: nothing animates
{
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
  await ctx.addCookies([{ name: 'scene', value: 'split', url: 'http://127.0.0.1:4199' }])
  const p = await ctx.newPage(); await p.goto('http://127.0.0.1:4199/'); await p.waitForTimeout(1500)
  out.push({ reduced: await p.evaluate(() => { const d = el => { const s = getComputedStyle(el); return s.animationDuration + ' x' + s.animationIterationCount }; return { word: d(document.querySelector('#home-hello .w > span')), smoke: d(document.querySelector('.smoke')), window: d(document.querySelector('.win:not(.empty) .glass')), porch: d(document.querySelector('.porch')) } }) })
  await ctx.close()
}
// video of the phone flow: load -> open a session -> back
{
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, recordVideo: { dir: 'design/shots/video', size: { width: 390, height: 844 } } })
  await ctx.addCookies([{ name: 'scene', value: 'split', url: 'http://127.0.0.1:4199' }])
  await ctx.addInitScript(() => localStorage.setItem('cw-theme', 'dark'))
  const p = await ctx.newPage(); await p.goto('http://127.0.0.1:4199/'); await p.waitForTimeout(2600)
  await p.locator('.hrow').first().click(); await p.waitForTimeout(1500)
  await p.goBack(); await p.waitForTimeout(1500)
  await p.locator('.nav-item[data-go="projects"]').click(); await p.waitForTimeout(900)
  await p.locator('.nav-item[data-go="home"]').click(); await p.waitForTimeout(1500)
  await ctx.close()
}
await b.close()
console.log(JSON.stringify(out, null, 1))
