#!/usr/bin/env node
/**
 * 企业级压力测试：大量文件 + 深层目录 + 四种命中分布。
 *
 * 主指标：最后一条唯一命中出现的时刻（time-to-full-unique），不是扫完时间。
 *
 * 用法：
 *   node scripts/bench-enterprise.mjs --count 50000
 *   node scripts/bench-enterprise.mjs --count 50000 --clean
 *
 * 语料根固定在工作区 F:\大项目开发\_stress_kb_20261129，
 * 不会使用 $HOME，也不会删除该目录以外的路径。
 */
import fs from 'node:fs/promises'
import path from 'node:path'
import { deepScan } from '../src/deepscan.mjs'

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 ? process.argv[i + 1] : fallback
}
const count = Math.max(1000, Number(arg('count', 50000)))
const hits = 20
const ROOT = 'F:\\大项目开发\\_stress_kb_20261129'
const MARKER = '_stress_kb_'
const clean = process.argv.includes('--clean')

if (!path.resolve(ROOT).includes(MARKER)) throw new Error('拒绝：语料根不在预期路径')
if (clean) {
  await fs.rm(ROOT, { recursive: true, force: true })
  console.log(`已清理 ${ROOT}`)
  process.exit(0)
}

const tokens = {
  head: 'HIT_HEAD_9f31',
  tail: 'HIT_TAIL_9f31',
  middle: 'HIT_MIDDLE_9f31',
  uniform: 'HIT_UNIFORM_9f31',
}
const positions = {
  head: new Set(Array.from({ length: hits }, (_, i) => i)),
  tail: new Set(Array.from({ length: hits }, (_, i) => count - hits + i)),
  middle: new Set(Array.from({ length: hits }, (_, i) => Math.floor(count / 2) + i)),
  uniform: new Set(Array.from({ length: hits }, (_, i) => Math.min(count - 1, i * Math.floor(count / hits)))),
}

console.log(`造语料：${count} 个文件，深层目录，4 种命中分布，每类 ${hits} 条`)
const t0 = performance.now()
let created = 0
async function create(i) {
  const bucket = `d${String(Math.floor(i / 1000)).padStart(3, '0')}`
  const dir = path.join(ROOT, 'blocks', '企业', '压力', 'knowledge', bucket)
  const name = `note-${String(i).padStart(7, '0')}.md`
  const found = []
  for (const [key, set] of Object.entries(positions)) if (set.has(i)) found.push(tokens[key])
  const body = [
    '---',
    `id: stress-${i}`,
    `title: 企业语料 ${i}`,
    `domain: 企业/压力`,
    'type: knowledge',
    '---',
    '',
    `第 ${i} 个文件。${'填充内容。'.repeat(8)}`,
    ...found,
    '',
  ].join('\n')
  await fs.mkdir(dir, { recursive: true })
  await fs.writeFile(path.join(dir, name), body, 'utf8')
  created += 1
  if (created % 5000 === 0) console.log(`  ${created}/${count}`)
}
for (let i = 0; i < count; i += 64) {
  await Promise.all(Array.from({ length: Math.min(64, count - i) }, (_, j) => create(i + j)))
}
console.log(`语料完成：${((performance.now() - t0) / 1000).toFixed(1)}s`)

const rows = []
async function run(label, token, mode, concurrency) {
  const r = await deepScan(ROOT, token, { mode, limit: hits, budgetMs: 120000, complete: false, concurrency })
  rows.push({
    label,
    ms: r.elapsedMs,
    reads: r.filesRead,
    coverage: r.coverage,
    deduped: r.deduped,
    skipped: r.skipped,
    strategies: r.strategies.join('+'),
    plan: r.plan,
  })
  console.log(`  ${label}: ${r.elapsedMs.toFixed(1)}ms, 读 ${r.filesRead}, 覆盖 ${(r.coverage * 100).toFixed(1)}%`)
}

console.log('\n== 单通道 / 自动合作（auto 并发） ==')
for (const key of Object.keys(tokens)) {
  for (const mode of ['auto', 'forward', 'reverse', 'middle', 'binary']) {
    await run(`${key}/${mode}`, tokens[key], mode)
  }
}

console.log('\n== 自动合作并发扩展（均匀 + 尾部） ==')
for (const key of ['uniform', 'tail']) {
  for (const concurrency of [1, 2, 4, 8]) {
    await run(`${key}/auto-c${concurrency}`, tokens[key], 'auto', concurrency)
  }
}

console.log('\n| 场景 | 最后唯一命中 | 读完文件 | 覆盖 | 策略 | 计划 |')
console.log('|---|---|---|---|---|---|')
for (const r of rows) {
  console.log(`| ${r.label} | ${r.ms.toFixed(1)} ms | ${r.reads} | ${(r.coverage * 100).toFixed(1)}% | ${r.strategies} | 并发 ${r.plan.concurrency} |`)
}
console.log(`\n语料保留在 ${ROOT}；要清理：node scripts/bench-enterprise.mjs --clean`)
