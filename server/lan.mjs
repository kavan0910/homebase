/**
 * Wi-Fi access: a second, opt-in entrance on the local network (plain HTTP, its own port).
 *
 * Why a separate listener: the main server trusts "Host: localhost" as "this Mac". If it listened on the Wi-Fi
 * address, any device on the network could send that header and walk in. Requests arriving here are never "local"
 * and never Tailscale; they must carry a paired-device cookie.
 *
 * Pairing: the first visit asks for an access code that is only shown on this Mac (Settings, or
 * `scripts/service.sh lan code`). A correct code pairs the device with a signed cookie that is checked against the
 * device list on every request, so "forget devices" revokes them at once. Wrong guesses are rate limited.
 *
 * What it does not protect: traffic is unencrypted, so someone on the same Wi-Fi who captures it can reuse the cookie.
 * Meant for a trusted home network; Tailscale stays the secure way in.
 */
import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto'
import { readFileSync, writeFileSync, existsSync, renameSync } from 'node:fs'
import { networkInterfaces, hostname } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789' // no 0/O, 1/I/L
const COOKIE = 'hb_wifi'
const DEVICE_DAYS = 30

export class Lan {
  constructor(dataDir) {
    this.file = join(dataDir, 'lan.json')
    this.state = existsSync(this.file) ? JSON.parse(readFileSync(this.file, 'utf8')) : {}
    this.state = { enabled: false, port: 4181, devices: [], ...this.state }
    if (!this.state.secret || !this.state.code) this.rotate(false)
    this.fails = new Map() // ip -> [timestamps]
    this.globalFails = []
  }
  save() { const tmp = this.file + '.tmp'; writeFileSync(tmp, JSON.stringify(this.state, null, 2), { mode: 0o600 }); renameSync(tmp, this.file) }

  /** New code and new signing secret: every paired device is forgotten. */
  rotate(save = true) {
    const group = () => Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')
    this.state.code = [group(), group(), group(), group()].join('-')
    this.state.secret = randomBytes(32).toString('base64url')
    this.state.devices = []
    this.fails?.clear(); this.globalFails = []
    if (save) this.save()
  }
  setEnabled(on) { this.state.enabled = Boolean(on); this.save() }

  sign(id) { return createHmac('sha256', Buffer.from(this.state.secret, 'base64url')).update(id).digest('base64url') }
  /** The paired device behind this request, or null. */
  deviceFor(req) {
    const m = String(req.headers.cookie ?? '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([\\w-]+)\\.([\\w-]+)`))
    if (!m) return null
    const want = Buffer.from(this.sign(m[1])), got = Buffer.from(m[2])
    if (want.length !== got.length || !timingSafeEqual(want, got)) return null
    const d = this.state.devices.find(x => x.id === m[1])
    if (!d || Date.now() - d.addedAt > DEVICE_DAYS * 864e5) return null
    if (Date.now() - (d.lastSeenAt || 0) > 60_000) { d.lastSeenAt = Date.now(); this.save() }
    return d
  }

  /** Check a code from `ip`. Returns { cookie } on success, { error, wait } otherwise. */
  pair(ip, code, userAgent) {
    const now = Date.now()
    const recent = (this.fails.get(ip) || []).filter(t => now - t < 10 * 60_000)
    this.globalFails = this.globalFails.filter(t => now - t < 60 * 60_000)
    if (recent.length >= 5) return { error: 'Too many wrong codes from this device. Try again in 10 minutes.', wait: true }
    if (this.globalFails.length >= 30) return { error: 'Too many wrong codes. Pairing is paused for an hour.', wait: true }
    const clean = s => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
    const a = Buffer.from(clean(code)), b = Buffer.from(clean(this.state.code))
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      recent.push(now); this.fails.set(ip, recent); this.globalFails.push(now)
      return { error: 'That code is not right. It is shown on your Mac in Homebase → Settings → Wi-Fi access.' }
    }
    this.fails.delete(ip)
    const id = randomBytes(12).toString('base64url')
    const ua = String(userAgent ?? '')
    const name = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Macintosh/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows PC' : 'Device'
    this.state.devices.push({ id, name, ip, addedAt: now, lastSeenAt: now })
    this.save()
    return { cookie: `${COOKIE}=${id}.${this.sign(id)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${DEVICE_DAYS * 86400}` }
  }
  forgetCookie() { return `${COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0` }

  /** Addresses to type on the phone. */
  urls() {
    const ips = Object.values(networkInterfaces()).flat().filter(i => i && i.family === 'IPv4' && !i.internal && !i.address.startsWith('100.')).map(i => i.address)
    // the Bonjour name phones resolve ("My-MacBook-Air.local"); os.hostname() can be a generic "Mac"
    let host = hostname().replace(/\.local$/, '')
    try { host = execFileSync('scutil', ['--get', 'LocalHostName'], { encoding: 'utf8', timeout: 1000 }).trim() || host } catch {}
    return [...ips.map(ip => `http://${ip}:${this.state.port}`), `http://${host}.local:${this.state.port}`]
  }
  publicState(includeCode) {
    return { enabled: this.state.enabled, port: this.state.port, urls: this.urls(), code: includeCode ? this.state.code : undefined, devices: this.state.devices.map(({ id, name, ip, addedAt, lastSeenAt }) => ({ id, name, ip, addedAt, lastSeenAt })) }
  }
}

/** The pairing page: plain HTML form, works without JavaScript. */
export function pairPage(error = '') {
  const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Homebase · pair this device</title><meta name="color-scheme" content="dark light">
<style>
:root{--bg:#13110f;--card:#1d1916;--ink:#f3ebdf;--muted:rgba(243,235,223,.66);--line:rgba(255,236,214,.14);--lamp:#f4b860;--signal:#ff7a59;color-scheme:dark}
@media (prefers-color-scheme:light){:root{--bg:#f4efe7;--card:#fffdf9;--ink:#221b14;--muted:rgba(34,27,20,.66);--line:rgba(43,32,20,.16);--lamp:#c27a0e;--signal:#d4461f;color-scheme:light}}
*{box-sizing:border-box}body{margin:0;min-height:100dvh;display:grid;place-items:center;background:var(--bg);color:var(--ink);font:16px/1.5 -apple-system,BlinkMacSystemFont,system-ui,sans-serif;padding:24px}
main{width:min(420px,100%);background:var(--card);border:1px solid var(--line);border-radius:20px;padding:28px 24px}
h1{font-size:26px;letter-spacing:-.02em;margin:14px 0 6px}p{margin:0 0 18px;color:var(--muted)}
svg{width:44px;height:44px}input{width:100%;font:600 20px/1 ui-monospace,Menlo,monospace;letter-spacing:.08em;text-transform:uppercase;padding:14px;border-radius:12px;border:1px solid var(--line);background:var(--bg);color:var(--ink)}
input:focus{outline:2px solid var(--lamp);outline-offset:2px}button{margin-top:14px;width:100%;min-height:48px;border:0;border-radius:12px;background:var(--ink);color:var(--bg);font:600 16px/1 inherit;cursor:pointer}
.err{color:var(--signal);font-size:14px;margin:12px 0 0}small{display:block;margin-top:16px;color:var(--muted);font-size:13px}
</style></head><body><main>
<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M5.5 15.5 16 7l10.5 8.5"/><path d="M8.5 13.5V25.5h15V13.5"/><rect x="13" y="16" width="6" height="6" rx="1.2" fill="#f4b860" stroke="none"/></svg>
<h1>Pair this device</h1>
<p>Enter the access code shown on your Mac in Homebase → Settings → Wi-Fi access.</p>
<form method="post" action="/wifi/pair"><label for="code" style="position:absolute;left:-9999px">Access code</label>
<input id="code" name="code" autocomplete="one-time-code" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-XXXX-XXXX" required autofocus>
<button type="submit">Pair</button>${error ? `<p class="err" role="alert">${esc(error)}</p>` : ''}</form>
<small>This connection is not encrypted. Use it on a Wi-Fi network you trust.</small>
</main></body></html>`
}
