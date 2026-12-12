/**
 * 备份 HTTP：只导入本工具格式（manifest + 哈希），并支持导出下载。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { initHome } from '../src/config.mjs'
import { createBackup, listBackups } from '../src/backup.mjs'
import { startServer } from '../src/server.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))

test('备份导入/导出：合法包可上传下载，普通 zip 被拒绝', async () => {
  const home = fs.mkdtempSync(path.join(here, '.tmp-backup-http-'))
  initHome(home)
  const original = createBackup(home)
  const started = startServer({ home, port: 0, host: '127.0.0.1' })
  await started.ready
  const port = started.server.address().port
  const base = `http://127.0.0.1:${port}`
  try {
    const listed = listBackups(home).find((item) => item.name === path.basename(original.path))
    assert.equal(listed?.createdAt, original.createdAt)

    const download = await fetch(`${base}/api/backups/download?name=${encodeURIComponent(path.basename(original.path))}`)
    assert.equal(download.status, 200)
    assert.equal(download.headers.get('content-type'), 'application/zip')
    const downloaded = Buffer.from(await download.arrayBuffer())
    assert.equal(downloaded.equals(fs.readFileSync(original.path)), true)

    const zip = fs.readFileSync(original.path)
    const upload = await fetch(`${base}/api/backups/upload`, {
      method: 'POST',
      headers: { origin: 'http://127.0.0.1:7788', 'content-type': 'application/zip' },
      body: zip,
    })
    const imported = await upload.json()
    assert.equal(upload.status, 200, JSON.stringify(imported))
    assert.equal(imported.ok, true)
    assert.equal(imported.data.name.startsWith('import-'), true)
    const importedItem = listBackups(home).find((item) => item.name === imported.data.name)
    assert.equal(importedItem?.createdAt, original.createdAt)

    const invalid = await fetch(`${base}/api/backups/upload`, {
      method: 'POST',
      headers: { origin: 'http://127.0.0.1:7788', 'content-type': 'application/zip' },
      body: Buffer.from('not a zip'),
    })
    assert.equal(invalid.status, 400)
    const failed = await invalid.json()
    assert.match(failed.error, /不是有效的备份包/)
  } finally {
    await new Promise((resolve) => started.server.close(resolve))
    try { fs.rmSync(home, { recursive: true, force: true }) } catch { /* ignore */ }
  }
})
