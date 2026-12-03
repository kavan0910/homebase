// Real-server checks for image messages (PORT=4188 test server): validation, limits, and one live Claude turn.
import { deflateSync } from 'node:zlib'
const B = 'http://127.0.0.1:4188', H = { 'x-homebase': '1', 'content-type': 'application/json' }
const res = []; const check = (n, ok, x = '') => res.push(`${ok ? 'PASS' : 'FAIL'}  ${n}${x ? '  (' + x + ')' : ''}`)
const post = (path, body) => fetch(B + path, { method: 'POST', headers: H, body: typeof body === 'string' ? body : JSON.stringify(body) })
// a tiny solid-red PNG, built by hand
function png(w, h, [r, g, b]) {
  const crc = buf => { let c, t = []; for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0 } let x = 0xffffffff; for (const v of buf) x = t[(x ^ v) & 0xff] ^ (x >>> 8); return (x ^ 0xffffffff) >>> 0 }
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]) }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2
  const raw = Buffer.alloc((w * 3 + 1) * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set([r, g, b], y * (w * 3 + 1) + 1 + x * 3)
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]).toString('base64')
}
const red = png(64, 64, [220, 20, 20])
const s = await (await post('/api/sessions', { cwd: process.env.HOME + '/Documents/Code/homebase-redesign', permissionMode: 'default', title: 'image test' })).json()
// status code, or the network error code when the server cuts an oversized upload short
const st = async pr => { try { return (await pr).status } catch (e) { return e.cause?.code || e.message } }
const refusedBig = x => x === 413 || x === 'ECONNRESET' || x === 'EPIPE'
const msg = body => post(`/api/sessions/${s.id}/message`, body)
// live turn: listen to the session's event stream, then send image + question
const ctl = new AbortController(); let reply = '', sawImage = false
const stream = fetch(`${B}/api/sessions/${s.id}/events`, { signal: ctl.signal }).then(async r => {
  // SSE events can span many network chunks (an image is hundreds of KB): buffer until the blank line that ends each event
  const dec = new TextDecoder(); let buf = ''
  for await (const chunk of r.body) { buf += dec.decode(chunk, { stream: true }); let i; while ((i = buf.indexOf('\n\n')) >= 0) { const block = buf.slice(0, i); buf = buf.slice(i + 2); const line = block.split('\n').find(l => l.startsWith('data: '))
    if (!line) continue
    let ev; try { ev = JSON.parse(line.slice(6)) } catch { continue }
    if (ev.type === 'user' && ev.cw_local && Array.isArray(ev.message.content) && ev.message.content.some(c => c.type === 'image')) sawImage = true
    if (ev.type === 'assistant') for (const c of ev.message?.content || []) if (c.type === 'text') reply += c.text
    if (ev.type === 'result') ctl.abort()
  } }
}).catch(() => {})
await new Promise(ok => setTimeout(ok, 800)) // let the event stream connect first
const r = await msg({ text: 'What single colour fills this image? Answer with one word.', images: [{ mediaType: 'image/png', data: red }] })
check('image + text accepted', r.status === 200)
await Promise.race([stream, new Promise(ok => setTimeout(ok, 90000))]); ctl.abort()
check('the conversation shows the sent image', sawImage)
check('Claude sees the image (answers "red")', /red/i.test(reply), JSON.stringify(reply.trim().slice(0, 60)))
// abuse checks after the live turn: an upload the server cuts off mid-body can leave Node's pooled connection unusable
check('empty message still refused', (await st(msg({ text: '' }))) === 400)
check('wrong image type refused', (await st(msg({ images: [{ mediaType: 'image/svg+xml', data: red }] }))) === 400)
check('broken base64 refused', (await st(msg({ images: [{ mediaType: 'image/png', data: 'not base64!' }] }))) === 400)
check('more than 10 images refused', (await st(msg({ images: Array(11).fill({ mediaType: 'image/png', data: red }) }))) === 400)
{ const x = await st(msg({ images: [{ mediaType: 'image/png', data: 'A'.repeat(7_000_000) }] })); check('an image over 5 MB refused', x === 400 || x === 413, String(x)) }
{ // the server stops reading at 48 MB and answers 413; the client may see the 413 or a reset mid-upload: both mean refused
  let how; try { how = (await msg({ text: 'x', images: [{ mediaType: 'image/png', data: 'A'.repeat(49_000_000) }] })).status } catch (e) { how = e.cause?.code || e.message }
  check('a body over 48 MB refused', how === 413 || how === 'ECONNRESET' || how === 'EPIPE', String(how)) }
// other endpoints keep the 1 MB limit
{ const x = await st(post(`/api/sessions/${s.id}/mode`, { mode: 'x'.repeat(1_100_000) })); check('other endpoints still capped at 1 MB', refusedBig(x), String(x)) }
// end the test session (retry: the oversized uploads above can leave a pooled connection reset)
for (let i = 0; i < 3; i++) { if (await st(fetch(`${B}/api/sessions/${s.id}`, { method: 'DELETE', headers: H })) === 200) break; await new Promise(ok => setTimeout(ok, 300)) }
console.log(res.join('\n'))
