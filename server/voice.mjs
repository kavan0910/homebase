import { spawn } from 'node:child_process'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir, homedir } from 'node:os'
import { join } from 'node:path'

/**
 * Voice prompts are transcribed on this Mac with whisper.cpp, so audio never leaves the machine.
 * WHISPER_MODEL overrides the model path; WHISPER_BIN / FFMPEG_BIN override the binaries.
 */
const MODEL_CANDIDATES = [
  process.env.WHISPER_MODEL,
  join(homedir(), 'Library/Application Support/fr.my-monkey.opensuperwhisper/whisper-models/ggml-large-v3-turbo-q8_0.bin'),
  join(homedir(), '.cache/whisper/ggml-base.en.bin'),
].filter(Boolean)

const WHISPER = process.env.WHISPER_BIN || '/opt/homebrew/bin/whisper-cli'
const FFMPEG = process.env.FFMPEG_BIN || '/opt/homebrew/bin/ffmpeg'

function run(cmd, args, timeoutMs = 120000) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] })
    let out = '', err = ''
    const t = setTimeout(() => { p.kill('SIGKILL'); reject(new Error(`${cmd} timed out`)) }, timeoutMs)
    p.stdout.on('data', d => (out += d))
    p.stderr.on('data', d => (err += d))
    p.on('error', e => { clearTimeout(t); reject(e) })
    p.on('close', code => { clearTimeout(t); code === 0 ? resolve(out) : reject(new Error(`${cmd} failed: ${err.trim().split('\n').pop()}`)) })
  })
}

export async function transcribe(audio, contentType) {
  const model = MODEL_CANDIDATES.find(p => existsSync(p))
  if (!model) throw Object.assign(new Error('No Whisper model found. Set WHISPER_MODEL in .env.local.'), { status: 501 })
  if (!audio.length) throw Object.assign(new Error('empty recording'), { status: 400 })
  const dir = await mkdtemp(join(tmpdir(), 'claude-web-voice-'))
  try {
    const ext = contentType.includes('mp4') || contentType.includes('m4a') ? 'm4a' : contentType.includes('ogg') ? 'ogg' : 'webm'
    const src = join(dir, `in.${ext}`)
    const wav = join(dir, 'in.wav')
    await writeFile(src, audio)
    await run(FFMPEG, ['-y', '-loglevel', 'error', '-i', src, '-ar', '16000', '-ac', '1', wav])
    const out = await run(WHISPER, ['-m', model, '-f', wav, '-nt', '-np', '-l', 'auto'])
    return out.replace(/\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim()
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
