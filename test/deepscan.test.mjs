import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { initHome } from '../src/config.mjs'
import { binaryOrder, deepScan, planDeepScan } from '../src/deepscan.mjs'

function tempHome() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-deep-'))
  initHome(dir)
  return dir
}

function writeNotes(home, count, hitIndexes) {
  const dir = path.join(home, 'blocks', '测试', '深扫', 'knowledge', 'aa')
  fs.mkdirSync(dir, { recursive: true })
  for (let i = 0; i < count; i += 1) {
    const hit = hitIndexes.includes(i) ? '\n深海探针\n' : ''
    fs.writeFileSync(path.join(dir, `n-${String(i).padStart(4, '0')}.md`), `第 ${i} 个文件。${hit}`, 'utf8')
  }
}

test('planDeepScan：小库单通道；大库自动多通道', () => {
  const small = planDeepScan(Array.from({ length: 10 }, () => ({ size: 100 })))
  assert.equal(small.channels.length, 1)
  assert.equal(small.channels[0], 'forward')
  assert.equal(small.concurrency, 1)

  const big = planDeepScan(Array.from({ length: 2000 }, () => ({ size: 100 })))
  assert.deepEqual(big.channels, ['forward', 'reverse', 'middle', 'binary'])
  assert.ok(big.concurrency >= 1)
})

test('binaryOrder：覆盖全部下标、不重复，起点是中点', () => {
  const order = binaryOrder(100)
  assert.equal(order.length, 100)
  assert.equal(new Set(order).size, 100)
  assert.equal(order[0], 50)
  assert.deepEqual([...order].sort((a, b) => a - b), Array.from({ length: 100 }, (_, i) => i))
})

test('deepScan：强制 binary 模式只走 binary，仍能找到尾部命中', async () => {
  const home = tempHome()
  try {
    writeNotes(home, 60, [55, 56])
    const result = await deepScan(home, '深海探针', { mode: 'binary', complete: true, limit: 10 })
    assert.deepEqual(result.strategies, ['binary'])
    assert.equal(result.hits.length, 2)
    assert.equal(result.plan.channels[0], 'binary')
  } finally {
    fs.rmSync(home, { recursive: true, force: true })
  }
})

test('deepScan：自动模式小库单通道；并发去重不重复读同一文件', async () => {
  const home = tempHome()
  try {
    writeNotes(home, 60, [0, 30, 59])
    const result = await deepScan(home, '深海探针', { mode: 'auto', complete: true, limit: 10, concurrency: 4 })
    assert.deepEqual(result.strategies, ['forward'])
    assert.equal(result.filesRead, 60)
    assert.equal(result.hits.length, 3)
    assert.equal(result.complete, true)
    assert.equal(result.plan.concurrency, 4)
  } finally {
    fs.rmSync(home, { recursive: true, force: true })
  }
})

test('complete 模式忽略预算，必须扫完', async () => {
  const home = tempHome()
  try {
    writeNotes(home, 40, [39])
    const result = await deepScan(home, '深海探针', { mode: 'auto', complete: true, limit: 10, budgetMs: 1 })
    assert.equal(result.complete, true)
    assert.equal(result.coverage, 1)
    assert.equal(result.filesRead, 40)
  } finally {
    fs.rmSync(home, { recursive: true, force: true })
  }
})

test('命中时间戳：全量扫完时 lastHitAt 就是最后一条唯一投入', async () => {
  const home = tempHome()
  try {
    writeNotes(home, 80, [0, 40, 79])
    const result = await deepScan(home, '深海探针', { mode: 'auto', complete: true, limit: 10 })
    assert.equal(result.complete, true)
    assert.equal(result.timeline.length, 3)
    assert.equal(result.hits.length, 3)
    assert.equal(result.lastHitAt, Math.max(...result.timeline.map((x) => x.at)))
    assert.ok(result.scanEndedAt >= result.lastHitAt)
    for (const hit of result.hits) assert.ok(Number.isFinite(hit.foundAt))
  } finally {
    fs.rmSync(home, { recursive: true, force: true })
  }
})

test('提前停：lastHitAt 只能证明“最后一条已投入”，不能当完整时间', async () => {
  const home = tempHome()
  try {
    writeNotes(home, 100, [0, 99])
    const result = await deepScan(home, '深海探针', { mode: 'auto', complete: false, limit: 1 })
    assert.equal(result.complete, false)
    assert.ok(result.coverage < 1)
    assert.equal(result.timeline.length, 1)
    assert.ok(result.lastHitAt < result.scanEndedAt)
  } finally {
    fs.rmSync(home, { recursive: true, force: true })
  }
})

test('重复内容只记一次投入时间', async () => {
  const home = tempHome()
  try {
    writeNotes(home, 10, [2])
    const dir = path.join(home, 'blocks', '测试', '深扫', 'knowledge', 'aa')
    fs.copyFileSync(path.join(dir, 'n-0002.md'), path.join(dir, 'dup-of-2.md'))
    const result = await deepScan(home, '深海探针', { mode: 'auto', complete: true, limit: 10 })
    assert.equal(result.timeline.length, 1)
    assert.equal(result.hits.length, 1)
    assert.ok(result.deduped >= 1)
  } finally {
    fs.rmSync(home, { recursive: true, force: true })
  }
})
