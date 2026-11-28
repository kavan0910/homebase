// Browser checks for the file viewer and path links, against a real Homebase server from this worktree (PORT=4188).
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
const require = createRequire(`${homedir()}/Documents/Code/homebase-promo/package.json`)
const { chromium } = require('playwright-core')
const B = 'http://127.0.0.1:4188'
const REPORT = `${homedir()}/Downloads/Code/.lavish/homebase-studio/report.html`
const results = []; const check = (n, ok, x = '') => results.push(`${ok ? 'PASS' : 'FAIL'}  ${n}${x ? '  (' + x + ')' : ''}`)
const b = await chromium.launch({ executablePath: `${homedir()}/Library/Caches/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-mac-arm64/chrome-headless-shell` })
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
await ctx.addInitScript(() => localStorage.setItem('cw-theme', 'dark'))
const p = await ctx.newPage()
const files = []; p.on('response', r => { if (r.url().includes('/files/')) files.push(`${r.status()} ${decodeURIComponent(r.url().split('/files')[1]).split('/').pop()}`) })
p.on('pageerror', e => { if (!/sandboxed and lacks the 'allow-same-origin'/.test(e.message)) check('no page errors', false, e.message) }) // sandbox denials inside viewed pages are expected
await p.goto(B + '/'); await p.waitForTimeout(2500)
// a Claude message that mentions files (the way the report path appeared in chat)
await p.evaluate(rep => {
  const el = document.createElement('div'); el.className = 'msg assistant'; el.id = 't-msg'
  el.innerHTML = window.renderMarkdown(`The report is at ${rep} and the code is in \`~/Documents/Code/homebase-redesign/public/house.css\`. The folder ~/Downloads/Code stays plain text.`)
  linkPaths(el); document.body.append(el)
}, REPORT)
const links = await p.$$eval('#t-msg .path-link', ls => ls.map(l => l.dataset.path))
check('file paths in a message become links (folders stay text)', links.length === 2 && links[0].endsWith('report.html') && links[1].endsWith('house.css'), links.join(' | '))
await p.evaluate(() => document.querySelector('#t-msg .path-link').scrollIntoView())
await p.locator('#t-msg .path-link').first().tap(); await p.waitForTimeout(2500)
const frame = p.locator('#viewer-stage iframe')
check('tapping the report path opens it as a page', await p.locator('#viewer').isVisible() && await frame.count() === 1 && (await frame.getAttribute('src')).endsWith('report.html'))
check('the report and its images load', files.some(f => f === '200 report.html') && files.filter(f => /^200 .*\.jpg$/.test(f)).length >= 3, `${files.length} files: ${files.slice(0, 5).join(', ')}…`)
await p.screenshot({ path: 'design/shots/viewer-phone.png' })
await p.locator('#viewer-full').tap(); await p.waitForTimeout(400)
const box = await p.$eval('#viewer .sheet', s => { const r = s.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)] })
check('full screen fills the phone', box[0] === 390 && box[1] >= 840, box.join('×'))
await p.screenshot({ path: 'design/shots/viewer-phone-full.png' })
await p.locator('#viewer-full').tap(); await p.locator('[data-close="viewer"]').tap(); await p.waitForTimeout(300)
// text and markdown files
await p.evaluate(() => viewFile('~/Documents/Code/homebase-redesign/design/REDESIGN.md')); await p.waitForTimeout(800)
check('Markdown renders formatted', await p.locator('#viewer-stage .md-view :is(h1,h2,h3,h4)').count() >= 1)
await p.evaluate(() => viewFile('~/Documents/Code/homebase-redesign/server/start.mjs')); await p.waitForTimeout(800)
check('code shows as text', (await p.locator('#viewer-body').textContent()).includes('import http'))
await p.evaluate(() => viewFile('~/Documents/Code/homebase-redesign/design/_viewer-test.pdf')); await p.waitForTimeout(800)
check('PDF opens in a frame', await p.locator('#viewer-stage[data-kind="pdf"] iframe').count() === 1)
await p.evaluate(() => viewFile('/etc/hosts')); await p.waitForTimeout(600)
check('outside the workspace: clear message', (await p.locator('#viewer-body').textContent()).includes('outside the folders'), await p.locator('#viewer-body').textContent())
await p.evaluate(() => viewFile('~/Documents/Code/nope/missing.html')); await p.waitForTimeout(600)
check('missing file: clear message', /doesn.t exist|outside/.test(await p.locator('#viewer-body').textContent()), await p.locator('#viewer-body').textContent())
// security: a page opened in the viewer can't reach Homebase
const probe = p.evaluate(() => new Promise(res => { addEventListener('message', e => e.data?.probe && res(e.data.probe)); setTimeout(() => res(null), 5000) }))
await p.evaluate(() => viewFile('~/Documents/Code/homebase-redesign/design/_probe.html'))
const r = await probe
check('sandboxed page runs scripts in an opaque origin', r && r.origin === 'null', JSON.stringify(r))
check('…and cannot read the Homebase API', r && !/^status 200/.test(r.apiRead), r?.apiRead)
check('…cannot call the Homebase API', r && !/^status 2/.test(r.apiWrite), r?.apiWrite)
check('…cannot touch the Homebase page', r && r.parentDom === 'blocked' && r.cookie === 'blocked' && r.storage === 'blocked', `parent: ${r?.parentDom}, cookie: ${r?.cookie}, storage: ${r?.storage}`)
await b.close()
console.log(results.join('\n'))
