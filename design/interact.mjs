// Interaction checks for the redesign (demo data via the mock server on :4199).
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
const require = createRequire(`${homedir()}/Documents/Code/homebase-promo/package.json`)
const { chromium } = require('playwright-core')
const b = await chromium.launch({ executablePath: `${homedir()}/Library/Caches/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-mac-arm64/chrome-headless-shell` })
const results = []
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  (' + extra + ')' : ''}`) }

// ---- phone ----
{
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  await ctx.addCookies([{ name: 'scene', value: 'split', url: 'http://127.0.0.1:4199' }])
  const p = await ctx.newPage(); p.on('pageerror', e => check('no page errors (phone)', false, e.message))
  await p.goto('http://127.0.0.1:4199/'); await p.waitForTimeout(2500)
  const st = () => p.evaluate(() => ({ view: document.body.dataset.view, inSpace: document.body.classList.contains('in-space'), nav: getComputedStyle(document.querySelector('#nav')).display, header: getComputedStyle(document.querySelector('#spacebar')).display }))
  let s = await st(); check('phone opens on Home', s.view === 'home' && !s.inSpace && s.nav !== 'none', JSON.stringify(s))
  await p.locator('.hrow').first().click(); await p.waitForTimeout(800)
  s = await st(); check('tapping a Working row opens the session full screen', s.inSpace && s.nav === 'none' && s.header !== 'none', JSON.stringify(s))
  check('back button visible in session', await p.locator('#hb-back').isVisible())
  await p.screenshot({ path: 'design/shots/i-phone-session.png' })
  await p.locator('#hb-more').click(); await p.waitForTimeout(300)
  check('⋯ reveals session settings', await p.locator('.pane.tools-open .s-head').isVisible())
  await p.screenshot({ path: 'design/shots/i-phone-settings.png' })
  await p.goBack(); await p.waitForTimeout(800)
  s = await st(); check('browser Back returns to Home', s.view === 'home' && !s.inSpace, JSON.stringify(s))
  await p.locator('.nav-item[data-go="projects"]').click(); await p.waitForTimeout(500)
  s = await st(); check('Projects tab shows the projects page', s.view === 'projects' && await p.locator('#projects').isVisible(), JSON.stringify(s))
  await p.screenshot({ path: 'design/shots/i-phone-projects.png' })
  await p.locator('.nav-item[data-go="history"]').click(); await p.waitForTimeout(500)
  check('History tab shows past sessions', await p.locator('#recent .rc').first().isVisible())
  await p.screenshot({ path: 'design/shots/i-phone-history.png' })
  await p.locator('.nav-item[data-go="search"]').click(); await p.waitForTimeout(500)
  check('Search opens the palette', await p.locator('#palette').isVisible())
  await ctx.close()
}
// ---- desktop ----
{
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } })
  await ctx.addCookies([{ name: 'scene', value: 'split', url: 'http://127.0.0.1:4199' }])
  const p = await ctx.newPage(); p.on('pageerror', e => check('no page errors (desktop)', false, e.message))
  const posts = []
  p.on('request', r => { if (r.method() === 'POST') posts.push(r.url().replace('http://127.0.0.1:4199', '') + ' ' + (r.postData() || '')) })
  await p.goto('http://127.0.0.1:4199/'); await p.waitForTimeout(2500)
  check('desktop opens on Home with the Needs-you card', await p.locator('.need').first().isVisible())
  check('nav badge shows the waiting count', (await p.locator('#nav-badge').textContent()) === '1')
  await p.locator('.need .btn.primary').first().click(); await p.waitForTimeout(400)
  const perm = posts.find(x => /\/permission /.test(x))
  check('inline Allow sends the permission answer', Boolean(perm && /"decision":"allow"/.test(perm)), perm || 'no POST')
  await p.keyboard.press('Meta+k'); await p.waitForTimeout(300)
  check('⌘K still opens the palette', await p.locator('#palette').isVisible())
  await p.keyboard.press('Escape')
  const wins = await p.$$eval('#house-wins .win:not(.empty)', ws => ws.map(w => w.dataset.status))
  check('house shows one lit window per session', wins.length === 4 && wins.includes('waiting'), wins.join(','))
  check('porch light is on while a session needs you', (await p.$eval('#scene', e => e.dataset.porch)) === 'true')
  await p.locator('#house-wins .win[data-status="working"], #house-wins .win[data-status="running"]').first().click(); await p.waitForTimeout(900)
  check('tapping a window opens that session', await p.locator('#stage .pane').first().isVisible() && await p.evaluate(() => document.body.classList.contains('in-space')))
  await p.locator('.nav-item[data-go="home"]').click(); await p.waitForTimeout(600)
  await p.locator('.hrow').first().hover(); await p.waitForTimeout(200)
  check('hovering a row lights its window', await p.$eval('.hrow', r => !!document.querySelector(`#house-wins .win.hl[data-ref="${CSS.escape(r.dataset.ref)}"]`)))
  await p.locator('.hrow').first().click(); await p.waitForTimeout(600)
  check('opening a session shows the stage', await p.locator('#stage .pane').first().isVisible())
  await p.screenshot({ path: 'design/shots/i-desk-session.png' })
  await p.locator('.nav-item[data-go="home"]').click(); await p.waitForTimeout(400)
  check('Home nav returns to the dashboard', await p.locator('#empty').isVisible())
  // keyboard: every nav item reachable with Tab and labelled
  const labels = await p.$$eval('.nav-item', els => els.map(e => e.getAttribute('aria-label') || e.textContent.trim()))
  check('every nav item has a label', labels.every(Boolean), labels.join(', '))
  await ctx.close()
}
await b.close()
console.log(results.join('\n'))
