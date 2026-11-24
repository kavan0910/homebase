/**
 * Who may use Claude Web.
 *  - On this Mac (localhost): allowed.
 *  - From anywhere else: only through Tailscale Serve, which authenticates the person on your tailnet and adds a
 *    "Tailscale-User-Login" header (and strips any copy a client tries to send). Public tunnels (ngrok, Cloudflare,
 *    Tailscale Funnel) do not add it, so they are refused.
 * The server listens on 127.0.0.1 only, so nothing on your Wi-Fi can reach it directly.
 */
const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]', '::1'])

export function checkAccess(req) {
  const host = String(req.headers.host ?? '').replace(/:\d+$/, '').toLowerCase()
  const login = String(req.headers['tailscale-user-login'] ?? '').trim().toLowerCase()
  if (!login) {
    if (LOCAL.has(host) && !req.headers['x-forwarded-for']) return { ok: true, who: 'local' }
    return { ok: false, reason: 'Remote access is only allowed through Tailscale Serve.' }
  }
  const allowed = (process.env.TAILSCALE_ALLOWED_USERS ?? '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean)
  if (allowed.length && !allowed.includes(login)) return { ok: false, reason: 'This Tailscale account is not allowed.' }
  return { ok: true, who: login }
}

/** Mutating requests must be same-origin JSON with our custom header, which a cross-site form or image can't send. */
export function checkMutation(req, expectType = 'application/json') {
  if (req.headers['x-claude-web'] !== '1') return 'missing x-claude-web header'
  if (!String(req.headers['content-type'] ?? '').startsWith(expectType)) return `expected ${expectType}`
  const origin = req.headers.origin
  if (origin) {
    try {
      if (new URL(origin).host !== req.headers.host) return 'cross-origin request refused'
    } catch { return 'bad origin' }
  }
  return null
}
