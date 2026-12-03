// Pasting, picking and sending images from the composer (demo server on :4199; the request body is captured).
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
const require = createRequire(`${homedir()}/Documents/Code/homebase-promo/package.json`)
const { chromium } = require('playwright-core')
const res = []; const check = (n, ok, x = '') => res.push(`${ok ? 'PASS' : 'FAIL'}  ${n}${x ? '  (' + x + ')' : ''}`)
const b = await chromium.launch({ executablePath: `${homedir()}/Library/Caches/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-mac-arm64/chrome-headless-shell` })
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
await ctx.addCookies([{ name: 'scene', value: 'deep', url: 'http://127.0.0.1:4199' }])
const p = await ctx.newPage(); p.on('pageerror', e => check('no page errors', false, e.message))
const bodies = []; p.on('request', r => { if (r.method() === 'POST' && r.url().endsWith('/message')) bodies.push(JSON.parse(r.postData() || '{}')) })
await p.goto('http://127.0.0.1:4199/'); await p.waitForTimeout(2000)
await p.locator('.hrow').first().tap(); await p.waitForTimeout(1200)
const pane = '#stage .pane.chat'
// paste a screenshot (an image with no text on the clipboard)
await p.evaluate(async sel => {
  const c = document.createElement('canvas'); c.width = 800; c.height = 500; const g = c.getContext('2d'); g.fillStyle = '#c00'; g.fillRect(0, 0, 800, 500); g.fillStyle = '#fff'; g.font = '40px sans-serif'; g.fillText('screenshot', 40, 80)
  const blob = await new Promise(r => c.toBlob(r, 'image/png'))
  const file = new File([blob], 'shot.png', { type: 'image/png' })
  // like iPhone Safari: the image is only reachable through clipboardData.items, .files is empty
  const fake = { files: [], items: [{ kind: 'file', type: 'image/png', getAsFile: () => file }], getData: () => '' }
  const ev = new Event('paste', { bubbles: true, cancelable: true }); Object.defineProperty(ev, 'clipboardData', { value: fake })
  document.querySelector(sel + ' textarea').dispatchEvent(ev); window.__pastePrevented = ev.defaultPrevented
}, pane)
await p.waitForTimeout(800)
check('a pasted screenshot (iPhone-style clipboard) shows as a thumbnail', await p.locator(`${pane} .img-chip img`).count() === 1)
check('…and nothing lands in the text box', (await p.locator(`${pane} textarea`).inputValue()) === '' && await p.evaluate(() => window.__pastePrevented))
check('send is enabled with only an image', await p.locator(`${pane} .send`).isEnabled())
await p.locator(`${pane} .send`).tap(); await p.waitForTimeout(600)
const b1 = bodies.at(-1)
check('image-only message is sent (not "empty")', b1 && b1.text === '' && b1.images?.length === 1 && b1.images[0].mediaType === 'image/png', b1 && `text "${b1.text}", ${b1.images?.length} image, ${b1.images?.[0]?.mediaType}, ${Math.round((b1.images?.[0]?.data.length || 0) * 0.75 / 1024)} KB`)
check('the composer clears after sending', await p.locator(`${pane} .img-chip`).count() === 0)
// a huge photo through the picker + text
await p.evaluate(async sel => {
  const c = document.createElement('canvas'); c.width = 6000; c.height = 4000; const g = c.getContext('2d'); const d = g.createImageData(6000, 4000)
  for (let i = 0; i < d.data.length; i += 4) { d.data[i] = Math.random() * 255; d.data[i + 1] = Math.random() * 255; d.data[i + 2] = Math.random() * 255; d.data[i + 3] = 255 }
  g.putImageData(d, 0, 0)
  const blob = await new Promise(r => c.toBlob(r, 'image/png'))
  window.__bigSize = blob.size
  const dt = new DataTransfer(); dt.items.add(new File([blob], 'photo.png', { type: 'image/png' }))
  const input = document.querySelector(sel + ' .img-input'); input.files = dt.files; input.dispatchEvent(new Event('change', { bubbles: true }))
}, pane)
await p.waitForTimeout(4000)
await p.locator(`${pane} textarea`).fill('What is in this photo?')
await p.locator(`${pane} .send`).tap(); await p.waitForTimeout(600)
const b2 = bodies.at(-1), big = await p.evaluate(() => window.__bigSize)
const sentBytes = Math.round((b2?.images?.[0]?.data.length || 0) * 0.75)
const dims = await p.evaluate(async im => { const bm = await createImageBitmap(await (await fetch(`data:${im.mediaType};base64,${im.data}`)).blob()); return [bm.width, bm.height] }, b2.images[0])
check('a huge photo is resized before sending', dims[0] <= 2000 && dims[1] <= 2000 && sentBytes < 4_500_000, `${(big / 1e6).toFixed(1)} MB 6000×4000 → ${(sentBytes / 1e6).toFixed(2)} MB ${dims.join('×')} ${b2.images[0].mediaType}`)
check('text and image go out together', b2.text === 'What is in this photo?' && b2.images.length === 1)
check('whole request stays well under the server limit', JSON.stringify(b2).length < 32_000_000, `${(JSON.stringify(b2).length / 1e6).toFixed(2)} MB`)
// non-images are refused
await p.evaluate(sel => { const dt = new DataTransfer(); dt.items.add(new File(['hello'], 'notes.txt', { type: 'text/plain' })); const input = document.querySelector(sel + ' .img-input'); input.files = dt.files; input.dispatchEvent(new Event('change', { bubbles: true })) }, pane)
await p.waitForTimeout(500)
check('a non-image file is ignored', await p.locator(`${pane} .img-chip`).count() === 0 && true)
await p.screenshot({ path: 'design/shots/image-composer.png' })
await b.close(); console.log(res.join('\n'))
