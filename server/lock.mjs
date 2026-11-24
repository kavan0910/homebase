/**
 * Face ID / Touch ID lock, built on passkeys (WebAuthn, platform authenticator, user verification required).
 * This sits behind the Tailscale allowlist: it's a lock for a phone or laptop someone else picks up, not a login.
 * Requests made on the Mac itself (localhost) are not locked.
 */
import { createHash, createHmac, createPublicKey, randomBytes, timingSafeEqual, verify } from 'node:crypto'
import { readFileSync, writeFileSync, mkdirSync, existsSync, renameSync } from 'node:fs'
import { join } from 'node:path'

const b64u = buf => Buffer.from(buf).toString('base64url')
const fromB64u = s => Buffer.from(String(s ?? ''), 'base64url')
const sha256 = d => createHash('sha256').update(d).digest()

export class Lock {
  constructor(dataDir) {
    this.file = join(dataDir, 'auth.json')
    mkdirSync(dataDir, { recursive: true })
    this.state = existsSync(this.file) ? JSON.parse(readFileSync(this.file, 'utf8')) : {}
    this.state.credentials ??= []
    this.state.enabled ??= false
    this.state.timeoutHours ??= 12
    this.state.secret ??= b64u(randomBytes(32))
    this.challenges = new Map() // challenge -> expiry
    this.save()
  }

  save() {
    const tmp = this.file + '.tmp'
    writeFileSync(tmp, JSON.stringify(this.state, null, 2), { mode: 0o600 })
    renameSync(tmp, this.file)
  }

  publicState() {
    return {
      enabled: this.state.enabled,
      timeoutHours: this.state.timeoutHours,
      devices: this.state.credentials.map(c => ({ id: c.id, name: c.name, createdAt: c.createdAt, lastUsedAt: c.lastUsedAt ?? null })),
    }
  }

  /* ---- cookie ---- */
  sign(exp) { return createHmac('sha256', fromB64u(this.state.secret)).update(String(exp)).digest('base64url') }
  cookieFor() {
    const exp = Date.now() + this.state.timeoutHours * 3600_000
    return `cw_unlock=${exp}.${this.sign(exp)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${this.state.timeoutHours * 3600}`
  }
  clearCookie() { return 'cw_unlock=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0' }
  isUnlocked(req) {
    const m = String(req.headers.cookie ?? '').match(/(?:^|;\s*)cw_unlock=(\d+)\.([\w-]+)/)
    if (!m) return false
    const exp = Number(m[1])
    if (!(exp > Date.now())) return false
    const want = Buffer.from(this.sign(exp)), got = Buffer.from(m[2])
    return want.length === got.length && timingSafeEqual(want, got)
  }
  /** Whether this request may use the app. */
  allows(req) { return !this.state.enabled || req.who === 'local' || this.isUnlocked(req) }

  /* ---- WebAuthn ---- */
  challenge() {
    const now = Date.now()
    for (const [c, exp] of this.challenges) if (exp < now) this.challenges.delete(c)
    const c = b64u(randomBytes(32))
    this.challenges.set(c, now + 120_000)
    return c
  }

  checkClientData(clientDataJSON, type, req) {
    const raw = fromB64u(clientDataJSON)
    let cd
    try { cd = JSON.parse(raw.toString('utf8')) } catch { throw new Error('bad clientData') }
    if (cd.type !== type) throw new Error('wrong ceremony type')
    if (!this.challenges.has(cd.challenge)) throw new Error('challenge expired, try again')
    this.challenges.delete(cd.challenge)
    const host = String(req.headers.host ?? '')
    if (cd.origin !== `https://${host}`) throw new Error(`origin mismatch (${cd.origin})`)
    return raw
  }

  register(req, { id, publicKey, alg, clientDataJSON, name }) {
    this.checkClientData(clientDataJSON, 'webauthn.create', req)
    if (![-7, -257].includes(Number(alg))) throw new Error('unsupported key type')
    createPublicKey({ key: fromB64u(publicKey), format: 'der', type: 'spki' }) // validates the key
    if (this.state.credentials.some(c => c.id === id)) throw new Error('this device is already registered')
    this.state.credentials.push({ id: String(id), publicKey: String(publicKey), alg: Number(alg), name: String(name || 'Device').slice(0, 60), createdAt: Date.now() })
    this.save()
  }

  verifyAssertion(req, { id, clientDataJSON, authenticatorData, signature }) {
    const cred = this.state.credentials.find(c => c.id === id)
    if (!cred) throw new Error('unknown device; add it in Admin first')
    const cd = this.checkClientData(clientDataJSON, 'webauthn.get', req)
    const auth = fromB64u(authenticatorData)
    if (auth.length < 37) throw new Error('bad authenticator data')
    const rpId = String(req.headers.host ?? '').replace(/:\d+$/, '')
    if (!auth.subarray(0, 32).equals(sha256(rpId))) throw new Error('wrong site')
    const flags = auth[32]
    if (!(flags & 0x01) || !(flags & 0x04)) throw new Error('Face ID / Touch ID was not confirmed')
    const key = createPublicKey({ key: fromB64u(cred.publicKey), format: 'der', type: 'spki' })
    const ok = verify('sha256', Buffer.concat([auth, sha256(cd)]), key, fromB64u(signature))
    if (!ok) throw new Error('signature check failed')
    cred.lastUsedAt = Date.now()
    this.save()
  }

  setEnabled(enabled) {
    if (enabled && !this.state.credentials.length) throw new Error('Add this device first, then turn the lock on')
    this.state.enabled = Boolean(enabled)
    this.save()
  }
  setTimeout(hours) { this.state.timeoutHours = Math.min(168, Math.max(0.25, Number(hours) || 12)); this.save() }
  removeDevice(id) {
    this.state.credentials = this.state.credentials.filter(c => c.id !== id)
    if (!this.state.credentials.length) this.state.enabled = false
    this.save()
  }
}
