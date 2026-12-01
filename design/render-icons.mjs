// Render the app icon PNGs from design/icon-full.svg (square, full-bleed: iOS and Android apply their own mask).
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { readFileSync } from 'node:fs'
const require = createRequire(`${homedir()}/Documents/Code/homebase-promo/package.json`)
const { chromium } = require('playwright-core')
const svg = readFileSync('design/icon-full.svg', 'utf8')
const b = await chromium.launch({ executablePath: `${homedir()}/Library/Caches/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-mac-arm64/chrome-headless-shell` })
for (const [name, size] of [['apple-touch-icon.png', 180], ['icon-192.png', 192], ['icon-512.png', 512], ['favicon-32.png', 32]]) {
  const p = await b.newPage({ viewport: { width: size, height: size } })
  await p.setContent(`<html><body style="margin:0">${svg.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`)
  await p.screenshot({ path: `public/${name}`, clip: { x: 0, y: 0, width: size, height: size } })
  await p.close()
}
await b.close(); console.log('ok')
