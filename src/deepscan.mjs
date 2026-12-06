/**
 * 文件级互助补全（deep scan）。
 *
 * 只在索引覆盖不到时使用：多通道从不同"起点"开始（不是切文件），
 * 共享已处理/在途集合，按 path/hash 去重；带预算与完整性标记。
 *
 * 起点模式：
 *   forward  从头
 *   reverse  从尾
 *   middle   从中间向两边
 *   binary   中点 → 1/4、3/4 → 1/8 …（起点序列，不是切文件）
 *   random   按查询种子打散
 *
 * 自动模式按 CPU 数、文件量、平均文件大小、可用内存选通道数和并发；
 * 手动模式可强制单通道，用户也可显式给并发。
 */
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { segments } from './text.mjs'

const TEXT_EXT = new Set(['.md', '.txt', '.json', '.yml', '.yaml'])
const SKIP_DIRS = new Set(['_trash', '_backup', '_ingest', '_mcp', 'node_modules'])
const MAX_BYTES = 512 * 1024
export const CHANNELS = ['forward', 'reverse', 'middle', 'binary', 'random']

function walk(dir, base, out = []) {
  let entries
  try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return out }
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue
    const abs = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue
      walk(abs, base, out)
    } else if (TEXT_EXT.has(path.extname(entry.name).toLowerCase())) {
      try {
        const stat = fs.statSync(abs)
        if (stat.size <= MAX_BYTES) out.push({ abs, rel: path.relative(base, abs).split(path.sep).join('/'), size: stat.size })
      } catch { /* ignore */ }
    }
  }
  return out
}

function tokensOf(query) {
  const tokens = new Set()
  for (const seg of segments(query)) {
    if (seg.kind === 'cjk') {
      if (seg.text.length === 1) tokens.add(seg.text)
      else seg.bigrams.forEach((t) => tokens.add(t))
    } else {
      tokens.add(seg.text.toLowerCase())
    }
  }
  return [...tokens].filter(Boolean)
}

function frontmatter(text) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)
  if (!match) return {}
  const meta = {}
  for (const line of match[1].split(/\r?\n/)) {
    const m = /^([a-zA-Z_]+):\s*(.*)$/.exec(line)
    if (m) meta[m[1]] = m[2].replace(/^["']|["']$/g, '')
  }
  return meta
}

/** 起点序列：中点 → 1/4、3/4 → 1/8、3/8、5/8、7/8 …… */
export function binaryOrder(n) {
  const out = []
  const seen = new Set()
  const push = (index) => {
    if (index >= 0 && index < n && !seen.has(index)) {
      seen.add(index)
      out.push(index)
    }
  }
  push(Math.floor(n / 2))
  const levels = Math.ceil(Math.log2(Math.max(1, n))) + 1
  for (let level = 2; level <= levels; level += 1) {
    const parts = 2 ** level
    for (let j = 0; j < parts; j += 2) push(Math.floor(((j + 1) * n) / parts))
  }
  for (let i = 0; i < n; i += 1) push(i)
  return out
}

function ordersFor(n, query) {
  const forward = Array.from({ length: n }, (_, i) => i)
  const reverse = forward.slice().reverse()
  const middle = (() => {
    if (!n) return []
    const out = []
    let left = Math.floor(n / 2)
    let right = left + 1
    out.push(left)
    while (out.length < n) {
      if (right < n) out.push(right++)
      if (left - 1 >= 0) out.push(--left)
    }
    return out
  })()
  let seed = 1
  for (const ch of String(query)) seed = (seed * 31 + ch.charCodeAt(0)) % 2147483647
  const random = forward.slice()
  const rand = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648 }
  for (let i = n - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1))
    ;[random[i], random[j]] = [random[j], random[i]]
  }
  return { forward, reverse, middle, binary: binaryOrder(n), random }
}

/**
 * 设备/语料自适应计划。可单独调用，便于测试和 UI 展示。
 * @param {Array<{size:number}>} files
 * @param {{mode?:string, channels?:string[], concurrency?:number, adaptive?:boolean}} options
 */
export function planDeepScan(files, { mode = 'auto', channels, concurrency, adaptive = true } = {}) {
  const n = files.length
  const cpu = Math.max(1, os.availableParallelism?.() ?? os.cpus()?.length ?? 1)
  const avgSize = n ? Math.round(files.reduce((sum, f) => sum + f.size, 0) / n) : 0
  const freeMem = os.freemem()

  let autoConcurrency = Math.min(8, Math.max(1, cpu - 1))
  const reasons = [`CPU ${cpu} 核 → 并发 ${autoConcurrency}（上限 8）`]
  if (n < 200) { autoConcurrency = 1; reasons.push('文件少于 200，单通道单并发') }
  if (avgSize > 128 * 1024) { autoConcurrency = Math.min(autoConcurrency, 2); reasons.push('平均文件 >128KB，降到 2 并发') }
  if (freeMem < 512 * 1024 * 1024) { autoConcurrency = Math.min(autoConcurrency, 2); reasons.push('可用内存 <512MB，降到 2 并发') }

  let picked
  if (Array.isArray(channels) && channels.length) {
    picked = channels.filter((name) => CHANNELS.includes(name))
    if (!picked.length) picked = ['forward']
  } else if (mode === 'auto' || mode === 'cooperative') {
    if (n >= 2000) picked = ['forward', 'reverse', 'middle', 'binary']
    else if (n >= 200) picked = ['forward', 'reverse', 'middle']
    else picked = ['forward']
  } else if (CHANNELS.includes(mode)) {
    picked = [mode]
  } else {
    picked = ['forward']
  }
  picked = [...new Set(picked)]

  const requested = Number(concurrency)
  const finalConcurrency = Number.isFinite(requested) && requested > 0
    ? Math.min(8, Math.max(1, Math.floor(requested)))
    : autoConcurrency

  return {
    mode,
    channels: picked,
    concurrency: finalConcurrency,
    adaptive: adaptive !== false && !channels?.length && (mode === 'auto' || mode === 'cooperative'),
    cpu,
    avgSize,
    freeMem,
    reason: reasons.join('；'),
  }
}

export async function deepScan(home, query, {
  limit = 8,
  budgetMs = 300,
  concurrency,
  complete = false,
  channels,
  mode = 'auto',
  adaptive = true,
  onHit = null,
  shouldStop = null,
} = {}) {
  const tokens = tokensOf(query)
  if (!tokens.length) return { hits: [], complete: true, coverage: 1, filesRead: 0, bytes: 0, elapsedMs: 0, scanEndedAt: 0, firstHitAt: null, lastHitAt: null, timeline: [], plan: null, strategies: [], deduped: 0, skipped: 0 }

  const files = walk(path.join(home, 'blocks'), path.join(home, 'blocks')).sort((a, b) => a.rel.localeCompare(b.rel))
  if (!files.length) return { hits: [], complete: true, coverage: 1, filesRead: 0, bytes: 0, elapsedMs: 0, scanEndedAt: 0, firstHitAt: null, lastHitAt: null, timeline: [], plan: null, strategies: [], deduped: 0, skipped: 0 }

  const plan = planDeepScan(files, { mode, channels, concurrency, adaptive })
  const orders = ordersFor(files.length, query)
  const cursors = plan.channels.map((name) => ({ name, order: orders[name], ptr: 0, reads: 0, hits: 0 }))

  const done = new Set()
  const inflight = new Set()
  const seenHashes = new Set()
  const hits = []
  const timeline = []
  let turn = 0
  let filesRead = 0
  let bytes = 0
  let skipped = 0
  let deduped = 0
  let firstHitAt = null
  let lastHitAt = null
  const start = performance.now()

  function advance(cursor) {
    while (cursor.ptr < cursor.order.length) {
      const index = cursor.order[cursor.ptr]
      if (!done.has(index) && !inflight.has(index)) return index
      cursor.ptr += 1
      skipped += 1
    }
    return null
  }

  function pick() {
    const active = cursors.filter((c) => c.ptr < c.order.length)
    if (!active.length) return null
    // 自适应：每通道至少读 20 个后再评估；命中率低于 1% 的通道降权，先让健康通道跑。
    const healthy = active.filter((c) => c.reads < 20 || c.hits / c.reads >= 0.01)
    const pool = healthy.length ? healthy : active
    for (let tries = 0; tries < pool.length * 2; tries += 1) {
      const cursor = pool[turn % pool.length]
      turn += 1
      if (cursor.ptr >= cursor.order.length) continue
      const index = advance(cursor)
      if (index !== null) {
        inflight.add(index)
        cursor.ptr += 1
        return { cursor, index }
      }
    }
    return null
  }

  async function worker() {
    while (done.size < files.length) {
      if (shouldStop?.()) return
      if (!complete && hits.length >= limit) return
      if (!complete && performance.now() - start > budgetMs) return
      const item = pick()
      if (!item) return
      const { cursor, index } = item
      const file = files[index]
      let text
      try {
        text = await fsp.readFile(file.abs, 'utf8')
      } catch {
        inflight.delete(index)
        done.add(index)
        continue
      }
      inflight.delete(index)
      done.add(index)
      filesRead += 1
      bytes += file.size
      cursor.reads += 1
      const hay = text.toLowerCase()
      let matched = 0
      for (const token of tokens) if (hay.includes(token)) matched += 1
      if (!matched) continue
      const hash = crypto.createHash('sha1').update(text).digest('hex')
      if (seenHashes.has(hash)) { deduped += 1; continue }
      seenHashes.add(hash)
      cursor.hits += 1
      const foundAt = performance.now() - start
      if (firstHitAt === null) firstHitAt = foundAt
      lastHitAt = foundAt
      const meta = frontmatter(text)
      timeline.push({ id: meta.id ?? file.rel, hash, at: foundAt })
      const hit = {
        id: meta.id ?? file.rel,
        title: meta.title ?? file.rel,
        summary: meta.summary ?? '',
        domain: meta.domain ?? '',
        type: meta.type ?? 'knowledge',
        path: file.rel,
        score: matched / tokens.length,
        source: 'deep',
        foundAt,
      }
      hits.push(hit)
      try { onHit?.(hit) } catch { /* 流式回调失败不影响扫描 */ }
    }
  }

  const workers = Array.from({ length: Math.max(1, plan.concurrency) }, () => worker())
  await Promise.all(workers)
  const scanEndedAt = performance.now() - start
  const coverage = files.length ? done.size / files.length : 1
  return {
    hits: hits.sort((a, b) => b.score - a.score).slice(0, Math.max(limit, complete ? hits.length : limit)),
    complete: done.size >= files.length,
    coverage,
    filesRead,
    bytes,
    elapsedMs: scanEndedAt,
    scanEndedAt,
    firstHitAt,
    lastHitAt,
    timeline,
    skipped,
    deduped,
    strategies: cursors.map((c) => c.name),
    plan,
  }
}
