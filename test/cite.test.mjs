import test from 'node:test'
import assert from 'node:assert/strict'

import { citationFooter, citationType, panelBlockUrl } from '../src/cite.mjs'

test('引用：面板深链带 block id，经验/反例标签不混', () => {
  assert.equal(panelBlockUrl('http://127.0.0.1:7788/', 'k1'), 'http://127.0.0.1:7788/?block=k1')
  assert.equal(panelBlockUrl('/dsh-kb/block', 'k1'), '/dsh-kb/block?id=k1')
  assert.equal(citationType({ type: 'knowledge' }), '知识')
  assert.equal(citationType({ type: 'experience', status: 'candidate' }), '经验')
  assert.equal(citationType({ type: 'experience', status: 'refuted' }), '反例')
})

test('引用块：最多 3 条，带可点击链接；空结果不生成', () => {
  const rows = [
    { id: 'k1', title: '甲', type: 'knowledge' },
    { id: 'k2', title: '乙', type: 'experience', status: 'refuted' },
    { id: 'k3', title: '丙', type: 'knowledge' },
    { id: 'k4', title: '丁', type: 'knowledge' },
  ]
  const text = citationFooter(rows, 'http://127.0.0.1:7788')
  assert.match(text, /\[1\] 知识｜甲｜id k1/)
  assert.match(text, /\[2\] 反例｜乙｜id k2/)
  assert.match(text, /block=k2/)
  assert.equal((text.match(/\[打开\]/g) ?? []).length, 3)
  assert.match(text, /还有 1 条未列出/)
  assert.equal(citationFooter([], 'http://127.0.0.1:7788'), '')
})
