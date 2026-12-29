import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Pins } from '../server/pins.mjs'

let n = 0
const manager = () => ({
  canResume: id => Boolean(id) && id !== 'never-used',
  all: new Map(), get(id) { return this.all.get(id) }, close(id) { return this.all.delete(id) },
  create(o) { const x = { ...o, id: `new-${++n}`, status: 'idle', sdkSessionId: o.resume }; this.all.set(x.id, x); return x },
})
const setup = (dir = mkdtempSync(join(tmpdir(), 'pins-'))) => { const chats = manager(), terms = manager(); return { dir, chats, terms, pins: new Pins(dir, chats, terms) } }

test('a pinned terminal survives a restart and starts again with the same program, once', () => {
  const a = setup()
  const t = a.terms.create({ cwd: '/w/app', title: 'dev', program: 'custom', command: 'npm run dev' })
  assert.equal(a.pins.add('term', t.id), true)
  a.pins.add('term', t.id)
  assert.equal(a.pins.list().length, 1)
  const b = setup(a.dir)
  assert.equal(b.pins.list()[0].live, false)
  const x = b.pins.open(b.pins.pins[0])
  assert.deepEqual([x.cwd, x.title, x.program, x.command], ['/w/app', 'dev', 'custom', 'npm run dev'])
  assert.equal(b.pins.open(b.pins.pins[0]), x)
  assert.deepEqual([b.terms.all.size, b.pins.list()[0].live, b.pins.list()[0].ref], [1, true, x.id])
})

test('a pinned chat continues its conversation with its latest settings', () => {
  const a = setup()
  const s = a.chats.create({ cwd: '/w/app', title: 'Chat', permissionMode: 'default' })
  a.pins.add('chat', s.id)
  Object.assign(s, { sdkSessionId: 'conv', permissionMode: 'plan', model: 'm', title: 'Renamed' })
  a.pins.list()
  const b = setup(a.dir)
  const x = b.pins.open(b.pins.pins[0])
  assert.deepEqual([x.resume, x.permissionMode, x.model, x.title], ['conv', 'plan', 'm', 'Renamed'])
})

test('a chat never comes back with permission checks off', () => {
  const { chats, pins } = setup()
  const s = chats.create({ cwd: '/w', title: 'c', permissionMode: 'bypassPermissions' })
  pins.add('chat', s.id); s.status = 'error'
  assert.equal(pins.open(pins.pins[0]).permissionMode, 'default')
  assert.equal(chats.get(s.id), undefined)
})

test('continuing a stopped pinned chat from History moves its pin; a running one keeps it', () => {
  const { chats, pins } = setup()
  const s = chats.create({ cwd: '/w', title: 'c', resume: 'conv' })
  pins.add('chat', s.id)
  const other = chats.create({ cwd: '/w', title: 'c', resume: 'conv' })
  pins.adopt(other); assert.equal(pins.list()[0].ref, s.id)
  s.status = 'closed'
  pins.adopt(other); assert.equal(pins.list()[0].ref, other.id)
})

test('a chat that never got a message starts empty instead of failing to resume', () => {
  const { chats, pins } = setup()
  const s = chats.create({ cwd: '/w', title: 'c', resume: 'never-used' })
  pins.add('chat', s.id); s.status = 'closed'
  assert.equal(pins.open(pins.pins[0]).resume, undefined)
})

test('unpinning, removed folders, unknown sessions and a damaged file', () => {
  const { dir, terms, pins } = setup()
  for (const cwd of ['/w/a', '/w/a/sub', '/w/ab']) pins.add('term', terms.create({ cwd, title: cwd, program: 'shell' }).id)
  assert.equal(pins.add('term', 'nope'), false)
  pins.removeUnder('/w/a')
  assert.deepEqual(pins.list().map(p => p.cwd), ['/w/ab'])
  pins.remove(pins.pins[0].id)
  assert.equal(readFileSync(join(dir, 'pins.json'), 'utf8'), '[]')
  writeFileSync(join(dir, 'pins.json'), '{oops')
  assert.deepEqual(setup(dir).pins.list(), [])
})
