// Screenshots of the left panel (Running / History / Projects), desktop + phone. Demo data on :4199.
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
const require = createRequire(`${homedir()}/Documents/Code/homebase-promo/package.json`)
const { chromium } = require('playwright-core')
const [tag = 'r', themes = 'dark,light'] = process.argv.slice(2)
const b = await chromium.launch({ executablePath: `${homedir()}/Library/Caches/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-mac-arm64/chrome-headless-shell` })
for (const theme of themes.split(',')) for (const phone of [false, true]) {
  const ctx = await b.newContext(phone ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 } })
  await ctx.addCookies([{ name: 'scene', value: 'work', url: 'http://127.0.0.1:4199' }])
  await ctx.addInitScript(t => { localStorage.setItem('cw-theme', t); localStorage.setItem('cw-recent', 'all') }, theme)
  const p = await ctx.newPage(); await p.clock.setFixedTime(new Date('2026-11-20T10:30:00-05:00'))
  await p.goto('http://127.0.0.1:4199/'); await p.waitForTimeout(2200)
  const dev = phone ? 'phone' : 'desk'
  if (!phone) { await p.evaluate(() => { WS.state.activeSpace = 'sp-atlas-api'; WS.render() }); await p.waitForTimeout(900); await p.screenshot({ path: `design/shots/${tag}-${theme}-running-${dev}.png`, clip: { x: 0, y: 0, width: 520, height: 900 } }) }
  for (const go of ['history', 'projects']) {
    await p.locator(`.nav-item[data-go="${go}"]`).click(); await p.waitForTimeout(700)
    if (go === 'projects') { await p.locator('#projects .proj-name, #projects button').first().click().catch(() => {}); await p.waitForTimeout(600) }
    await p.screenshot({ path: `design/shots/${tag}-${theme}-${go}-${dev}.png`, ...(phone ? {} : { clip: { x: 0, y: 0, width: 520, height: 900 } }) })
  }
  await ctx.close()
}
await b.close(); console.log('ok')
