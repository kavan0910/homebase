// Prompt history for the composer's ↑/↓ keys, shared with the Claude Code CLI.
// The CLI appends every prompt to ~/.claude/history.jsonl ({ display, pastedContents, timestamp, project, sessionId }).
// Homebase reads that file, so ↑ in a project recalls what you typed in the terminal there, and keeps its own sends in
// data/prompt-history.jsonl (same shape) so they come back too, on every device.
import { readFile, appendFile, mkdir } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { homedir } from 'node:os'

const CLAUDE_DIR = process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude')
const MAX = 200

async function readJsonl(file) {
  if (!existsSync(file)) return []
  const out = []
  for (const line of (await readFile(file, 'utf8')).split('\n')) {
    if (!line.trim()) continue
    try { out.push(JSON.parse(line)) } catch {}
  }
  return out
}

/** "[Pasted text #2 +74 lines]" → the pasted text, from the entry itself or the CLI's paste cache; otherwise left as is. */
async function expandPastes(entry) {
  let text = String(entry.display ?? '')
  const pasted = entry.pastedContents || {}
  for (const [id, p] of Object.entries(pasted)) {
    if (p?.type !== 'text') continue
    let content = typeof p.content === 'string' ? p.content : null
    if (content == null && /^[0-9a-f]{8,64}$/.test(p.contentHash || '')) {
      const f = join(CLAUDE_DIR, 'paste-cache', `${p.contentHash}.txt`)
      if (existsSync(f)) content = await readFile(f, 'utf8').catch(() => null)
    }
    if (content != null) text = text.replace(new RegExp(`\\[Pasted text #${id}(?: \\+\\d+ lines)?\\]`), () => content)
  }
  return text
}

export class PromptHistory {
  constructor(appDir) { this.file = join(appDir, 'data', 'prompt-history.jsonl') }

  /** Newest first, consecutive duplicates collapsed, like the CLI. */
  async list(projects) {
    const want = new Set([projects].flat().filter(Boolean))
    const [cli, ours] = await Promise.all([readJsonl(join(CLAUDE_DIR, 'history.jsonl')), readJsonl(this.file)])
    const entries = [...cli, ...ours]
      .filter(e => e && want.has(e.project) && typeof e.display === 'string' && e.display.trim())
      .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0))
    const out = []
    for (const e of entries) {
      const text = await expandPastes(e)
      if (out[out.length - 1] !== text) out.push(text)
      if (out.length >= MAX) break
    }
    return out
  }

  async add(project, text, sessionId) {
    text = String(text ?? '').trim()
    if (!text || !project) return
    await mkdir(dirname(this.file), { recursive: true })
    await appendFile(this.file, JSON.stringify({ display: text, pastedContents: {}, timestamp: Date.now(), project, sessionId: sessionId || undefined }) + '\n')
  }
}
