// Screenshot the redesign with demo data (mock server on :4199 serving this worktree's public/).
// usage: node design/shoot.mjs <tag> [scene,...]   → design/shots/<tag>-<scene>-<desk|phone>.png
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
const require = createRequire(`${homedir()}/Documents/Code/homebase-promo/package.json`)
const { chromium } = require('playwright-core')
const NOW = Date.parse(process.env.HB_NOW || '2026-11-20T10:30:00-05:00') // HB_NOW changes the clock (the sky follows it)
const exe = `${homedir()}/Library/Caches/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-mac-arm64/chrome-headless-shell`
const tag = process.argv[2] || 'shot'
const scenes = (process.argv[3] || 'home,split,deep,phone').split(',')
const themes = (process.argv[4] || 'light').split(',')
const b = await chromium.launch({ executablePath: exe })
for (const theme of themes) for (const sc of scenes) for (const dev of ['desk', 'phone']) {
  const phone = dev === 'phone'
  const ctx = await b.newContext(phone ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
  await ctx.addCookies([{ name: 'scene', value: sc, url: 'http://127.0.0.1:4199' }])
  await ctx.addInitScript((t) => { localStorage.setItem('cw-theme', t); localStorage.setItem('cw-recent', 'all') }, theme)
  const page = await ctx.newPage()
  await page.clock.setFixedTime(new Date(NOW))
  page.on('pageerror', (e) => console.log(sc, dev, 'pageerror', e.message))
  await page.goto('http://127.0.0.1:4199/' + (sc === 'home' ? '' : ''))
  await page.waitForTimeout(2200)
  await page.screenshot({ path: `design/shots/${tag}-${theme}-${sc}-${dev}.png` })
  await ctx.close()
}
await b.close()
console.log('ok')
