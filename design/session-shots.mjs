// Screenshots of the session UI (inside a space), desktop + phone, both themes. Demo data on :4199.
// usage: node design/session-shots.mjs <tag> [themes]
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
const require = createRequire(`${homedir()}/Documents/Code/homebase-promo/package.json`)
const { chromium } = require('playwright-core')
const [tag = 's', themes = 'dark,light'] = process.argv.slice(2)
const b = await chromium.launch({ executablePath: `${homedir()}/Library/Caches/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-mac-arm64/chrome-headless-shell` })
for (const theme of themes.split(',')) {
  for (const phone of [false, true]) {
    const ctx = await b.newContext(phone ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 } })
    await ctx.addCookies([{ name: 'scene', value: 'split', url: 'http://127.0.0.1:4199' }])
    await ctx.addInitScript(t => localStorage.setItem('cw-theme', t), theme)
    const p = await ctx.newPage()
    await p.clock.setFixedTime(new Date('2026-11-20T10:30:00-05:00'))
    await p.goto('http://127.0.0.1:4199/'); await p.waitForTimeout(2200)
    const dev = phone ? 'phone' : 'desk'
    // a working session
    await p.locator('.hrow').first().click(); await p.waitForTimeout(1200)
    await p.screenshot({ path: `design/shots/${tag}-${theme}-work-${dev}.png` })
    // the session that needs you
    await p.evaluate(() => HB.goHome()); await p.waitForTimeout(500)
    await p.locator('.need .btn.ghost').first().click(); await p.waitForTimeout(1200)
    await p.screenshot({ path: `design/shots/${tag}-${theme}-ask-${dev}.png` })
    // chat + terminals side by side (scene "work"), and a terminal on its own (scene "term")
    for (const sc of ['work', 'term']) {
      await ctx.addCookies([{ name: 'scene', value: sc, url: 'http://127.0.0.1:4199' }])
      await p.goto('http://127.0.0.1:4199/'); await p.waitForTimeout(1800)
      await p.evaluate(() => { WS.state.activeSpace = 'sp-atlas-api'; WS.render() }); await p.waitForTimeout(1500)
      await p.screenshot({ path: `design/shots/${tag}-${theme}-${sc}-${dev}.png` })
    }
    if (!phone) { // single pane maximised
      const max = p.locator('#stage .pane.focused [aria-label*="aximi"], #stage .pane.focused [title*="aximi"]').first()
      if (await max.count()) { await max.click(); await p.waitForTimeout(600); await p.screenshot({ path: `design/shots/${tag}-${theme}-max-${dev}.png` }) }
    }
    await ctx.close()
  }
}
await b.close(); console.log('ok')
