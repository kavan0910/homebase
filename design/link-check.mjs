// Web addresses in Claude's messages become tappable links (demo server on :4199).
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
const require = createRequire(`${homedir()}/Documents/Code/homebase-promo/package.json`)
const { chromium } = require('playwright-core')
const res = []; const check = (n, ok, x = '') => res.push(`${ok ? 'PASS' : 'FAIL'}  ${n}${x ? '  (' + x + ')' : ''}`)
const b = await chromium.launch({ executablePath: `${homedir()}/Library/Caches/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-mac-arm64/chrome-headless-shell` })
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
const p = await ctx.newPage(); p.on('pageerror', e => check('no page errors', false, e.message))
await p.goto('http://127.0.0.1:4199/'); await p.waitForTimeout(2000)
const md = [
  'On your phone open:\n\n**http://192.168.1.20:8090**',
  'Or http://My-MacBook-Air.local:4181. Also (see https://example.com/docs) and https://en.wikipedia.org/wiki/Foo_(bar), then `https://in.code/span`.',
  'A [named link](https://named.example/x) and javascript:alert(1) and https://host/Users/me/file.html here.',
].join('\n\n')
const links = await p.evaluate(md => {
  const el = document.createElement('div'); el.className = 'msg assistant'; el.id = 't'
  el.innerHTML = window.renderMarkdown(md); linkPaths(el); document.body.append(el)
  return [...el.querySelectorAll('a')].map(a => ({ href: a.getAttribute('href'), text: a.textContent, target: a.target, rel: a.rel }))
}, md)
const hrefs = links.map(l => l.href)
check('bold address becomes a link', hrefs.includes('http://192.168.1.20:8090'), hrefs[0])
check('trailing full stop stays outside', hrefs.includes('http://My-MacBook-Air.local:4181'))
check('surrounding brackets stay outside', hrefs.includes('https://example.com/docs'))
check('brackets inside a URL are kept', hrefs.includes('https://en.wikipedia.org/wiki/Foo_(bar)'))
check('address inside code is linked', hrefs.includes('https://in.code/span'))
check('Markdown [text](url) still works', links.some(l => l.href === 'https://named.example/x' && l.text === 'named link'))
check('javascript: is never a link', !hrefs.some(h => /^javascript/i.test(h)))
check('a URL with a path is a web link, not a file link', hrefs.includes('https://host/Users/me/file.html') && !(await p.$('#t .path-link')))
check('every link opens in a new tab, safely', links.every(l => l.target === '_blank' && /noopener/.test(l.rel) && /noreferrer/.test(l.rel)), `${links.length} links`)
const [popup] = await Promise.all([ctx.waitForEvent('page', { timeout: 3000 }).catch(() => null), p.locator('#t a', { hasText: '192.168.1.20:8090' }).tap()])
check('tapping the address opens it', Boolean(popup) && popup.url().startsWith('http://192.168.1.20:8090'), popup?.url())
await b.close(); console.log(res.join('\n'))
