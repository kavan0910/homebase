// Visit every site on awwwards.com/websites/animation and record how it animates.
// Output: design/research/awwwards/results.json + <slug>-{0,1,2}.jpg frames.
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { writeFileSync, readFileSync } from 'node:fs'
const require = createRequire(`${homedir()}/Documents/Code/homebase-promo/package.json`)
const { chromium } = require('playwright-core')
const OUT = 'design/research/awwwards'
const rows = readFileSync(`${OUT}/urls.tsv`, 'utf8').trim().split('\n').map(l => l.split('\t'))
const META = Object.fromEntries(rows.map(([slug, url, title, award]) => [slug, { url, title, award }]))
const slugs = rows.map(r => r[0])
const b = await chromium.launch({ executablePath: `${homedir()}/Library/Caches/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-mac-arm64/chrome-headless-shell`, args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist'] })
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
const results = []
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, r) => setTimeout(() => r(new Error('timeout')), ms))])

async function study(slug) {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, userAgent: UA })
  const p = await ctx.newPage()
  const r = { slug }
  try {
    Object.assign(r, META[slug])
    if (!r.url) throw new Error('no site url')
    await p.goto(r.url, { waitUntil: 'domcontentloaded', timeout: 35000 })
    await p.waitForTimeout(4500)
    await p.mouse.move(720, 450); await p.mouse.move(900, 380, { steps: 8 })
    await p.screenshot({ path: `${OUT}/${slug}-0.jpg`, type: 'jpeg', quality: 60 })
    const probe = () => p.evaluate(() => {
      const w = window, all = [...document.querySelectorAll('*')]
      const scripts = [...document.scripts].map(s => s.src).join(' ') + ' ' + [...document.querySelectorAll('link[rel=modulepreload],link[rel=preload]')].map(l => l.href).join(' ')
      const has = re => re.test(scripts)
      const anim = {}; const ease = {}; const props = {}
      for (const e of all.slice(0, 6000)) {
        const s = getComputedStyle(e)
        if (s.animationName && s.animationName !== 'none') for (const n of s.animationName.split(',')) anim[n.trim()] = s.animationDuration
        if (s.transitionDuration && s.transitionDuration !== '0s') { for (const f of s.transitionTimingFunction.split(/,(?![^(]*\))/)) ease[f.trim()] = (ease[f.trim()] || 0) + 1; for (const q of s.transitionProperty.split(',')) props[q.trim()] = (props[q.trim()] || 0) + 1 }
      }
      const fixedTiny = all.filter(e => { const s = getComputedStyle(e); const rc = e.getBoundingClientRect(); return (s.position === 'fixed' || s.position === 'absolute') && s.pointerEvents === 'none' && rc.width > 4 && rc.width < 90 && rc.height < 90 && (s.borderRadius.includes('50%') || parseFloat(s.borderRadius) >= rc.width / 2 - 1 || s.mixBlendMode !== 'normal') }).length
      const splitWords = all.filter(e => (e.tagName === 'SPAN' || e.tagName === 'DIV') && e.children.length === 0 && e.textContent.trim().length > 0 && e.textContent.trim().length <= 2 && /translate|matrix/.test(e.style.transform || getComputedStyle(e).transform)).length
      const canvases = [...document.querySelectorAll('canvas')].map(c => { let gl = 'none'; try { gl = c.getContext('webgl2') ? 'webgl2?' : c.getContext('webgl') ? 'webgl?' : '2d' } catch { } return [c.width, c.height] })
      const big = [...document.querySelectorAll('h1,h2,[class*=title],[class*=hero] *')].filter(e => parseFloat(getComputedStyle(e).fontSize) >= 48).slice(0, 4).map(e => { const s = getComputedStyle(e); return { t: e.textContent.trim().replace(/\s+/g, ' ').slice(0, 50), f: s.fontFamily.split(',')[0].replace(/"/g, ''), size: s.fontSize, w: s.fontWeight, ls: s.letterSpacing, tt: s.textTransform } })
      return {
        libs: Object.entries({
          gsap: !!w.gsap || has(/gsap/i), scrollTrigger: !!w.ScrollTrigger || has(/ScrollTrigger/i), splitText: !!w.SplitText || has(/SplitText|splitting|split-type/i),
          lenis: !!w.Lenis || !!w.lenis || document.documentElement.classList.contains('lenis') || has(/lenis/i), locomotive: document.documentElement.classList.contains('has-scroll-smooth') || has(/locomotive/i),
          three: !!w.THREE || !!w.__THREE__ || has(/three(\.module)?(\.min)?\.js|\/three@/i), pixi: !!w.PIXI || has(/pixi/i), ogl: has(/\bogl\b/i), lottie: !!w.lottie || !!w.bodymovin || has(/lottie|bodymovin/i) || !!document.querySelector('lottie-player,dotlottie-player'),
          barba: !!w.barba || has(/barba/i), swup: !!w.swup || has(/swup/i), framer: !!document.querySelector('[data-framer-name],[data-framer-component-type]'), webflow: !!document.querySelector('html[data-wf-site]'),
          rive: has(/rive/i) || !!document.querySelector('canvas[class*=rive]'), spline: has(/spline/i) || !!document.querySelector('spline-viewer'), motion: has(/framer-motion|motion\.dev|\/motion@/i), anime: !!w.anime || has(/anime(\.min)?\.js/i),
        }).filter(([, v]) => v).map(([k]) => k),
        canvases, videos: document.querySelectorAll('video').length, svgAnims: document.querySelectorAll('animate,animateTransform,animateMotion').length,
        cssAnims: Object.entries(anim).slice(0, 12).map(([k, v]) => `${k} ${v}`), eases: Object.entries(ease).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, n]) => `${k} ×${n}`), transProps: Object.entries(props).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k]) => k),
        cursor: fixedTiny > 0 || /cursor:\s*none/.test([...document.styleSheets].map(s => { try { return [...s.cssRules].map(r => r.cssText).join('') } catch { return '' } }).join('').slice(0, 400000)),
        splitText: splitWords, bg: getComputedStyle(document.body).backgroundColor, display: big, height: document.documentElement.scrollHeight,
        preloader: !!document.querySelector('[class*=preload],[class*=loader],[id*=preload],[id*=loader]'),
        viewTransitions: !!document.querySelector('meta[name="view-transition"]') || [...document.styleSheets].some(s => { try { return [...s.cssRules].some(r => /view-transition/.test(r.cssText)) } catch { return false } }),
        scrollDriven: [...document.styleSheets].some(s => { try { return [...s.cssRules].some(r => /animation-timeline|scroll-timeline|view-timeline/.test(r.cssText)) } catch { return false } }),
      }
    })
    Object.assign(r, await probe())
    await p.mouse.wheel(0, 900); await p.waitForTimeout(1600)
    await p.screenshot({ path: `${OUT}/${slug}-1.jpg`, type: 'jpeg', quality: 60 })
    await p.mouse.wheel(0, 1600); await p.waitForTimeout(1600)
    await p.screenshot({ path: `${OUT}/${slug}-2.jpg`, type: 'jpeg', quality: 60 })
    r.scrolledY = await p.evaluate(() => Math.round(window.scrollY || document.scrollingElement.scrollTop))
    r.ok = true
  } catch (e) { r.ok = false; r.err = String(e.message).slice(0, 140) }
  await ctx.close()
  return r
}
const queue = [...slugs]
await Promise.all(Array.from({ length: 6 }, async () => { while (queue.length) { const s = queue.shift(); const r = await withTimeout(study(s), 90000).catch(e => ({ slug: s, ok: false, err: e.message })); results.push(r); console.log(r.ok ? 'ok  ' : 'FAIL', s, r.ok ? r.libs.join(',') : r.err) } }))
writeFileSync(`${OUT}/results.json`, JSON.stringify(results, null, 1))
await b.close()
