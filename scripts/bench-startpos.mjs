#!/usr/bin/env node
/**
 * 起点策略基准（按作者口径）：
 *   - 通道从不同“起点”开始，不是切文件；
 *   - 共享已找到的 path/hash，后来者跳过；
 *   - 主指标：最后一条“唯一命中内容”第一次出现的时刻（time-to-full-unique）；
 *   - 不是“所有通道跑完”的时间。
 *
 * 用法：
 *   node scripts/bench-startpos.mjs --count 5000 --hits 50 --distribution tail
 *   --distribution head|middle|tail|uniform
 *
 * 注意：命中集合是测试预知的（oracle）；真实运行没有 oracle 时，
 * “是否已经找全”需要全量覆盖或索引证明，不能凭感觉停。
 */
import fs from 'node:fs/promises'
import fsSync from 'node:fs'
import os from 'node:os'
import path from 'node:path'

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 ? process.argv[i + 1] : fallback
}
const count = Math.max(100, Number(arg('count', 5000)))
const hits = Math.max(1, Number(arg('hits', 50)))
const distribution = String(arg('distribution', 'tail'))
const concurrency = Math.max(1, Number(arg('concurrency', 4)))
const token = 'NEEDLE_START_7f2c'

const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'kb-startpos-'))
const positions = new Set()
if (distribution === 'tail') for (let i = 0; i < hits; i += 1) positions.add(count - hits + i)
else if (distribution === 'head') for (let i = 0; i < hits; i += 1) positions.add(i)
else if (distribution === 'middle') {
  const start = Math.floor((count - hits) / 2)
  for (let i = 0; i < hits; i += 1) positions.add(start + i)
} else {
  const step = Math.max(1, Math.floor(count / hits))
  for (let i = 0; i < hits; i += 1) positions.add(Math.min(count - 1, i * step))
}

const names = []
for (let i = 0; i < count; i += 1) {
  const name = `note-${String(i).padStart(6, '0')}.md`
  const body = `第 ${i} 个文件。${'填充内容。'.repeat(12)}${positions.has(i) ? `\n${token}\n` : ''}`
  await fs.writeFile(path.join(dir, name), body, 'utf8')
  names.push(name)
}
console.log(`造文件 ${count} 个，命中 ${positions.size} 个，分布 ${distribution}`)

const n = names.length

function forward() { return Array.from({ length: n }, (_, i) => i) }
function reverse() { return Array.from({ length: n }, (_, i) => n - 1 - i) }
function middle() {
  const out = []
  let left = Math.floor(n / 2)
  let right = left + 1
  out.push(left)
  while (out.length < n) {
    if (right < n) out.push(right++)
    if (left - 1 >= 0) out.push(--left)
  }
  return out
}
// 二分起点：中点 → 1/4、3/4 → 1/8、3/8、5/8、7/8 …，最后补未覆盖的索引
function binary() {
  const out = []
  const seen = new Set()
  const push = (index) => {
    if (index >= 0 && index < n && !seen.has(index)) { seen.add(index); out.push(index) }
  }
  push(Math.floor(n / 2))
  const levels = Math.ceil(Math.log2(n)) + 1
  for (let level = 2; level <= levels; level += 1) {
    const parts = 2 ** level
    for (let j = 0; j < parts; j += 2) push(Math.floor(((j + 1) * n) / parts))
  }
  for (let i = 0; i < n; i += 1) push(i)
  return out
}
function random() {
  const out = Array.from({ length: n }, (_, i) => i)
  let seed = 7
  const rand = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648 }
  for (let i = n - 1; i > 0; i -= 1) { const j = Math.floor(rand() * (i + 1)); [out[i], out[j]] = [out[j], out[i]] }
  return out
}

async function read(index) {
  const file = path.join(dir, names[index])
  const text = await fs.readFile(file, 'utf8')
  return { index, bytes: Buffer.byteLength(text), hit: text.includes(token) }
}

/**
 * 跑到“最后一条唯一命中”出现就停。
 * 共享 foundPaths：后来通道遇到已找到的 path 直接跳过（不读）。
 */
async function race(channelDefs) {
  const channels = channelDefs.map(([name, order]) => ({ name, order, ptr: 0, reads: 0, hits: 0, done: false }))
  const found = new Set()
  const start = performance.now()
  let firstAt = null
  let fullAt = null
  let bytes = 0
  let reads = 0
  let skipped = 0
  let turn = 0

  function next() {
    for (let tries = 0; tries < channels.length; tries += 1) {
      const ch = channels[turn % channels.length]
      turn += 1
      if (ch.ptr >= ch.order.length) { ch.done = true; continue }
      return { ch, index: ch.order[ch.ptr++] }
    }
    return null
  }

  async function worker() {
    while (found.size < positions.size) {
      const item = next()
      if (!item) return
      const { ch, index } = item
      if (positions.has(index) && found.has(names[index])) { skipped += 1; continue }
      const r = await read(index)
      reads += 1
      bytes += r.bytes
      ch.reads += 1
      if (r.hit) {
        found.add(names[index])
        ch.hits += 1
        if (firstAt === null) firstAt = performance.now() - start
        if (found.size === positions.size) {
          fullAt = performance.now() - start
          return
        }
      }
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()))
  return { ms: fullAt ?? performance.now() - start, firstAt, fullAt, reads, bytes, skipped, found: found.size }
}

const strategies = [
  ['正向', [['forward', forward()]]],
  ['倒序', [['reverse', reverse()]]],
  ['中间', [['middle', middle()]]],
  ['二分起点', [['binary', binary()]]],
  ['随机', [['random', random()]]],
  ['四通道合作', [['forward', forward()], ['reverse', reverse()], ['middle', middle()], ['random', random()]]],
]

console.log('')
console.log('| 策略 | 首条命中 | 最后一条唯一命中 | 读完文件 | 跳过重复命中 | 读字节 |')
console.log('|---|---|---|---|---|---|')
for (const [name, defs] of strategies) {
  const r = await race(defs)
  console.log(`| ${name} | ${r.firstAt?.toFixed(1) ?? '无'} ms | ${r.fullAt?.toFixed(1) ?? '未找全'} ms | ${r.reads} | ${r.skipped} | ${(r.bytes / 1024).toFixed(0)} KB |`)
}

await fs.rm(dir, { recursive: true, force: true })
