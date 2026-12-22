// Usage-limit pause: messages are held while limited and the task continues on its own after the reset.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Session, CONTINUE_PROMPT, isUsageLimitMessage } from '../server/sessions.mjs'

const limitMsg = { type: 'assistant', error: 'rate_limit', message: { model: '<synthetic>', role: 'assistant', content: [{ type: 'text', text: "You've hit your 5-hour limit · resets 12:30am (America/Toronto)" }] }, parent_tool_use_id: null }
const result = { type: 'result', subtype: 'success', is_error: true, result: "You've hit your 5-hour limit" }
const okResult = { type: 'result', subtype: 'success', is_error: false }

function session() {
  const s = new Session({ cwd: '/tmp/project' })
  s.status = 'running'
  const sent = []
  s.input = { push: m => sent.push(m), close() {} }
  const events = []
  s.emit = ev => events.push(ev)
  return { s, sent, events }
}
const textOf = m => typeof m.message.content === 'string' ? m.message.content : m.message.content.find(b => b.type === 'text')?.text

test('recognises the synthetic limit reply, not ordinary text', () => {
  assert.equal(isUsageLimitMessage(limitMsg), true)
  assert.equal(isUsageLimitMessage({ type: 'assistant', message: { content: [{ type: 'text', text: 'Done. All tests pass.' }] } }), false)
})

test('pauses with the reset time, holds new messages, then continues and delivers them in order', () => {
  const { s, sent, events } = session()
  const resetsAt = Math.floor(Date.now() / 1000) + 3600
  s.onMessage({ type: 'rate_limit_event', rate_limit_info: { status: 'rejected', resetsAt } })
  s.onMessage(limitMsg)
  s.onMessage(result)
  assert.equal(s.status, 'limited')
  assert.equal(s.summary().limitedUntil, resetsAt * 1000)
  assert.ok(s.limitTimer, 'a resume timer is set')

  s.send('also update the README')
  s.send('and run the tests')
  assert.equal(sent.length, 0, 'nothing reaches Claude while limited')
  assert.equal(s.summary().held, 2)
  assert.ok(events.some(e => e.type === 'user' && e.cw_held), 'held messages still show in the transcript')

  s.resumeAfterLimit()
  assert.equal(s.status, 'running')
  assert.equal(textOf(sent[0]), CONTINUE_PROMPT, 'the interrupted task continues first')
  s.onMessage(okResult)
  assert.equal(textOf(sent[1]), 'also update the README')
  s.onMessage(okResult)
  assert.equal(textOf(sent[2]), 'and run the tests')
  s.onMessage(okResult)
  assert.equal(s.status, 'idle')
  assert.equal(sent.length, 3)
  clearTimeout(s.limitTimer)
})

test('hitting the limit again while catching up pauses again without losing messages', () => {
  const { s, sent } = session()
  s.onMessage(limitMsg); s.onMessage(result)
  assert.equal(s.summary().limitedUntil, null, 'unknown reset time still pauses')
  s.send('second task')
  s.resumeAfterLimit()
  assert.equal(textOf(sent[0]), CONTINUE_PROMPT)
  s.onMessage(limitMsg); s.onMessage(result)
  assert.equal(s.status, 'limited')
  assert.equal(s.summary().held, 1, 'second task still held')
  s.resumeAfterLimit()
  assert.equal(textOf(sent[1]), CONTINUE_PROMPT, 'continues the task again first')
  s.onMessage(okResult)
  assert.equal(textOf(sent[2]), 'second task')
  clearTimeout(s.limitTimer)
})

test('Stop while paused cancels the automatic continuation', async () => {
  const { s, sent } = session()
  s.onMessage(limitMsg); s.onMessage(result)
  s.send('later')
  await s.interrupt()
  assert.equal(s.status, 'idle')
  assert.equal(s.limitTimer, null)
  s.resumeAfterLimit()
  assert.equal(sent.length, 0)
})

test('normal sends are unaffected', () => {
  const { s, sent } = session()
  s.status = 'idle'
  s.send('hello')
  assert.equal(textOf(sent[0]), 'hello')
  assert.equal(s.status, 'running')
})
