import test from 'node:test'
import assert from 'node:assert/strict'
import net from 'node:net'

import { startServer } from '../src/server.mjs'

test('端口被占用：ready 拒绝，不把进程打崩', async () => {
  const blocker = net.createServer()
  await new Promise((resolve) => blocker.listen(0, '127.0.0.1', resolve))
  const port = blocker.address().port
  const started = startServer({ home: process.cwd(), port, host: '127.0.0.1' })
  try {
    await assert.rejects(started.ready, /EADDRINUSE/)
  } finally {
    await new Promise((resolve) => blocker.close(resolve))
  }
})
