import { execFile } from 'node:child_process'
import { join, resolve, sep, basename, dirname } from 'node:path'
import { mkdir } from 'node:fs/promises'

/** Read-only git views (status, diff, worktrees) plus creating/removing worktrees. Never deletes branches. */
function git(cwd, args, { maxBuffer = 8 * 1024 * 1024, allowFail = false } = {}) {
  return new Promise((res, rej) => {
    execFile('git', ['-C', cwd, ...args], { maxBuffer, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' } }, (err, stdout, stderr) => {
      if (err && !allowFail) return rej(Object.assign(new Error((stderr || err.message).trim().split('\n').pop()), { status: 400 }))
      res(stdout)
    })
  })
}

export async function repoRoot(cwd) {
  try { return (await git(cwd, ['rev-parse', '--show-toplevel'])).trim() } catch { return null }
}

export async function status(cwd) {
  const root = await repoRoot(cwd)
  if (!root) return { isRepo: false }
  const out = await git(root, ['status', '--porcelain=v1', '-b', '-uall'])
  const lines = out.split('\n').filter(Boolean)
  const head = lines.shift() || ''
  const m = head.match(/^## (?:No commits yet on )?([^.\s]+)(?:\.\.\.(\S+))?(?: \[(?:ahead (\d+))?(?:, )?(?:behind (\d+))?\])?/)
  const files = lines.map(l => {
    const x = l[0], y = l[1]
    let path = l.slice(3)
    if (path.includes(' -> ')) path = path.split(' -> ')[1]
    path = path.replace(/^"|"$/g, '')
    const kind = x === '?' ? 'untracked' : x === 'A' || y === 'A' ? 'added' : x === 'D' || y === 'D' ? 'deleted' : x === 'R' ? 'renamed' : x === 'U' || y === 'U' ? 'conflict' : 'modified'
    return { path, x, y, kind, staged: x !== ' ' && x !== '?' }
  })
  return { isRepo: true, root, branch: m?.[1] || 'HEAD', upstream: m?.[2] || null, ahead: Number(m?.[3] || 0), behind: Number(m?.[4] || 0), files }
}

export async function diff(cwd, file) {
  const root = await repoRoot(cwd)
  if (!root) throw Object.assign(new Error('not a git repository'), { status: 400 })
  const abs = resolve(root, file)
  if (abs !== root && !abs.startsWith(root + sep)) throw Object.assign(new Error('outside the repository'), { status: 403 })
  const rel = abs.slice(root.length + 1)
  const tracked = (await git(root, ['ls-files', '--error-unmatch', '--', rel], { allowFail: true })).trim()
  let text
  if (tracked) text = await git(root, ['diff', '--no-color', '--no-ext-diff', 'HEAD', '--', rel], { allowFail: true })
  if (!tracked || !text) text = await git(root, ['diff', '--no-color', '--no-ext-diff', '--no-index', '--', '/dev/null', rel], { allowFail: true })
  if (text.length > 400_000) text = text.slice(0, 400_000) + '\n… diff truncated'
  return { file: rel, diff: text }
}

export async function worktrees(cwd) {
  const root = await repoRoot(cwd)
  if (!root) return []
  const out = await git(root, ['worktree', 'list', '--porcelain'])
  return out.trim().split('\n\n').filter(Boolean).map(block => {
    const o = {}
    for (const line of block.split('\n')) { const [k, ...v] = line.split(' '); o[k] = v.join(' ') || true }
    return { path: o.worktree, branch: (o.branch || '').replace('refs/heads/', '') || null, head: o.HEAD, main: false, detached: Boolean(o.detached) }
  }).map((w, i) => ({ ...w, main: i === 0 }))
}

/** New worktree at <workspace root>/.worktrees/<repo>/<branch>, on a new branch from base (default: current HEAD). */
export async function addWorktree(cwd, branch, base, workspaceRoot) {
  const root = await repoRoot(cwd)
  if (!root) throw Object.assign(new Error('not a git repository'), { status: 400 })
  if (!/^[\w][\w./-]{0,80}$/.test(branch) || branch.includes('..')) throw Object.assign(new Error('Use letters, numbers, dashes, dots or slashes for the branch name'), { status: 400 })
  const main = (await worktrees(root)).find(w => w.main)?.path || root
  const dest = join(workspaceRoot, '.worktrees', basename(main), branch.replace(/\//g, '-'))
  await mkdir(dirname(dest), { recursive: true })
  const exists = (await git(root, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`], { allowFail: true })).trim()
  const args = exists ? ['worktree', 'add', dest, branch] : ['worktree', 'add', '-b', branch, dest, ...(base ? [base] : [])]
  await git(root, args)
  return { path: dest, branch }
}

export async function removeWorktree(path, force) {
  const root = await repoRoot(path)
  if (!root) throw Object.assign(new Error('not a worktree'), { status: 400 })
  const list = await worktrees(path)
  const wt = list.find(w => w.path === root)
  if (!wt || wt.main) throw Object.assign(new Error("That's the main checkout, not a worktree"), { status: 400 })
  await git(list[0].path, ['worktree', 'remove', ...(force ? ['--force'] : []), root])
  return { ok: true, branchKept: wt.branch }
}
