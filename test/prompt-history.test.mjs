// ↑/↓ prompt history: reads the CLI's history.jsonl for the project, adds Homebase's own sends, newest first.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const home = mkdtempSync(join(tmpdir(), 'hb-hist-'))
process.env.CLAUDE_CONFIG_DIR = join(home, '.claude')
mkdirSync(join(home, '.claude', 'paste-cache'), { recursive: true })
writeFileSync(join(home, '.claude', 'paste-cache', 'abcdef0123456789.txt'), 'line one\nline two')
const row = (display, timestamp, project, pastedContents = {}) => JSON.stringify({ display, pastedContents, timestamp, project })
writeFileSync(join(home, '.claude', 'history.jsonl'), [
  row('fix the login bug', 1000, '/p/app'),
  row('run the tests', 2000, '/p/app'),
  row('run the tests', 2500, '/p/app'),
  row('something elsewhere', 3000, '/p/other'),
  row('look at [Pasted text #1 +1 lines]', 3500, '/p/app', { 1: { id: 1, type: 'text', contentHash: 'abcdef0123456789' } }),
  row('inline [Pasted text #2]', 3600, '/p/app', { 2: { id: 2, type: 'text', content: 'small paste' } }),
  'not json',
].join('\n'))
// a Homebase-driven session: its prompts live only in the transcript
mkdirSync(join(home, '.claude', 'projects', '-p-phone-only'), { recursive: true })
const line = o => JSON.stringify(o)
writeFileSync(join(home, '.claude', 'projects', '-p-phone-only', 'sess.jsonl'), [
  line({ type: 'user', timestamp: '2026-12-01T10:00:00Z', message: { role: 'user', content: 'build the landing page' } }),
  line({ type: 'assistant', timestamp: '2026-12-01T10:00:05Z', message: { content: [{ type: 'text', text: 'ok' }] } }),
  line({ type: 'user', timestamp: '2026-12-01T10:00:06Z', toolUseResult: {}, message: { content: [{ type: 'tool_result', content: 'x' }] } }),
  line({ type: 'user', timestamp: '2026-12-01T10:01:00Z', isMeta: true, message: { content: 'meta' } }),
  line({ type: 'user', timestamp: '2026-12-01T10:02:00Z', message: { content: [{ type: 'text', text: '<system-reminder>x</system-reminder>' }] } }),
  line({ type: 'user', timestamp: '2026-12-01T10:03:00Z', isCompactSummary: true, message: { content: 'This session is being continued from a previous conversation' } }),
  line({ type: 'user', timestamp: '2026-12-01T10:04:00Z', isSidechain: true, message: { content: 'subagent prompt' } }),
  line({ type: 'user', timestamp: '2026-12-01T10:05:00Z', message: { content: [{ type: 'image' }, { type: 'text', text: 'fix this' }] } }),
].join('\n'))
const { PromptHistory } = await import('../server/prompts.mjs')

test('reads the CLI history for this project only, newest first, duplicates collapsed, pastes expanded', async () => {
  const h = new PromptHistory(join(home, 'app'))
  assert.deepEqual(await h.list('/p/app'), ['inline small paste', 'look at line one\nline two', 'run the tests', 'fix the login bug'])
})

test("Homebase's own sends come back too, ahead of older CLI prompts", async () => {
  const h = new PromptHistory(join(home, 'app'))
  await h.add('/p/app', 'deploy it')
  await h.add('/p/other', 'not here')
  const list = await h.list(['/p/app'])
  assert.equal(list[0], 'deploy it')
  assert.ok(!list.includes('not here'))
})

test('a project used only from Homebase recalls the prompts from its session transcripts', async () => {
  const h = new PromptHistory(join(home, 'app'))
  assert.deepEqual(await h.list('/p/phone-only'), ['fix this', 'build the landing page'])
})
