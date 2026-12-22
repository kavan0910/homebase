// Prompt history for the composer's ↑/↓ keys, shared with the Claude Code CLI.
// The CLI appends every prompt to ~/.claude/history.jsonl ({ display, pastedContents, timestamp, project, sessionId }).
// Homebase reads that file, so ↑ in a project recalls what you typed in the terminal there, and keeps its own sends in
// data/prompt-history.jsonl (same shape) so they come back too, on every device. It also reads the prompts out of the
// project's session transcripts (~/.claude/projects/<project>/*.jsonl): sessions driven from Homebase or the SDK never
// reach history.jsonl, so without this a project you only use from your phone would have nothing to recall.
import { readFile, appendFile, mkdir, readdir, stat } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { homedir } from 'node:os'

const CLAUDE_DIR = process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude')
const MAX = 200
const TRANSCRIPTS_PER_PROJECT = 40 // newest session files read per project
const cache = new Map() // transcript path -> { key: mtime+size, entries }

/** The CLI's folder name for a project: every non-alphanumeric character becomes "-". */
const projectDir = p => join(CLAUDE_DIR, 'projects', p.replace(/[^A-Za-z0-9]/g, '-'))

/** What the person typed, from one transcript line; null for tool results, system/meta lines, summaries and sidechains. */
function typedPrompt(r) {
  if (r?.type !== 'user' || r.isSidechain || r.isMeta || r.isCompactSummary || r.toolUseResult !== undefined) return null
  const c = r.message?.content
  if (Array.isArray(c) && c.some(b => b.type === 'tool_result')) return null
  const text = typeof c === 'string' ? c : Array.isArray(c) ? c.filter(b => b.type === 'text').map(b => b.text).join('\n') : ''
  const t = text.trim()
  if (!t || t.startsWith('<') || t.startsWith('This session is being continued from a previous conversation')) return null
  return t
}

async function transcriptPrompts(project) {
  const dir = projectDir(project)
  let files
  try { files = (await readdir(dir)).filter(f => f.endsWith('.jsonl')) } catch { return [] }
  const withTime = await Promise.all(files.map(async f => { const p = join(dir, f); try { const st = await stat(p); return { p, st } } catch { return null } }))
  const newest = withTime.filter(Boolean).sort((a, b) => b.st.mtimeMs - a.st.mtimeMs).slice(0, TRANSCRIPTS_PER_PROJECT)
  const out = []
  for (const { p, st } of newest) {
    const key = `${st.mtimeMs}:${st.size}`
    let hit = cache.get(p)
    if (hit?.key !== key) {
      const entries = []
      for (const line of (await readFile(p, 'utf8').catch(() => '')).split('\n')) {
        if (!line.includes('"type":"user"')) continue
        let r; try { r = JSON.parse(line) } catch { continue }
        const t = typedPrompt(r)
        if (t) entries.push({ display: t, timestamp: Date.parse(r.timestamp) || 0, project, expanded: true })
      }
      hit = { key, entries }; cache.set(p, hit)
    }
    out.push(...hit.entries)
  }
  return out
}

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
    const [cli, ours, ...fromTranscripts] = await Promise.all([readJsonl(join(CLAUDE_DIR, 'history.jsonl')), readJsonl(this.file), ...[...want].map(transcriptPrompts)])
    const entries = [...cli, ...ours, ...fromTranscripts.flat()]
      .filter(e => e && want.has(e.project) && typeof e.display === 'string' && e.display.trim())
      .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0))
    const out = []
    for (const e of entries) {
      const text = e.expanded ? e.display : await expandPastes(e)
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
