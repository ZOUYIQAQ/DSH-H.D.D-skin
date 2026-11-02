// fairy-dsh-skin · 开机片只读服务
// 给渲染层 <video> 提供 media/boot-bigeye.mp4（file:// 媒体被 Electron 拦）。
// 只读、Range、CORS、仅绑定 127.0.0.1；不写任何文件、不碰凭证。
//
// 为什么还要它：宿主侧的 /fairy-skin/media/* 路由由 lib/index.js 注册，
// 换 host 代码要重启引擎；这个 9336 服务让「换片」不需要重启宿主。
// 客户端先试宿主路由，404 再回落到这里。

import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const CANDIDATES = [
  process.env.FAIRY_BOOT_MEDIA || '',
  path.join(HERE, '..', 'media', 'boot-bigeye.mp4'),
  'E:\\AI成图实践\\Fairy\\dsh-skin\\media\\boot-bigeye.mp4',
].filter(Boolean)

const PORT = Number(process.env.FAIRY_BOOT_PORT || 9336)
const HOST = '127.0.0.1'

let FILE = ''
let stat = null
for (const candidate of CANDIDATES) {
  try {
    const s = fs.statSync(candidate)
    if (s.isFile() && s.size > 0) {
      FILE = candidate
      stat = s
      break
    }
  } catch {
    /* try next */
  }
}
if (!FILE) {
  console.error('[fairy-boot] boot-bigeye.mp4 not found; tried:')
  CANDIDATES.forEach((c) => console.error('  ' + c))
  process.exit(1)
}

function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Range')
  res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges')
}

function serve(req, res) {
  cors(res)
  // 每次请求都重新 stat：换片不需要重启这个服务
  let st = stat
  try {
    const next = fs.statSync(FILE)
    if (next.size > 0) st = next
  } catch {
    /* 保留启动时那份 */
  }
  res.setHeader('Accept-Ranges', 'bytes')
  res.setHeader('Content-Type', 'video/mp4')
  res.setHeader('Cache-Control', 'no-store')

  if (req.method === 'OPTIONS') {
    res.writeHead(204)
    res.end()
    return
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD, OPTIONS' })
    res.end()
    return
  }

  const range = req.headers.range
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(String(range).trim())
    if (!match) {
      res.writeHead(416, { 'Content-Range': 'bytes */' + st.size })
      res.end()
      return
    }
    let start = match[1] === '' ? null : Number(match[1])
    let end = match[2] === '' ? null : Number(match[2])
    if (start === null && end === null) {
      res.writeHead(416, { 'Content-Range': 'bytes */' + st.size })
      res.end()
      return
    }
    if (start === null) {
      start = Math.max(0, st.size - end)
      end = st.size - 1
    } else if (end === null || end >= st.size) {
      end = st.size - 1
    }
    if (start > end || start >= st.size) {
      res.writeHead(416, { 'Content-Range': 'bytes */' + st.size })
      res.end()
      return
    }
    res.writeHead(206, {
      'Content-Range': 'bytes ' + start + '-' + end + '/' + st.size,
      'Content-Length': end - start + 1,
    })
    if (req.method === 'HEAD') {
      res.end()
      return
    }
    fs.createReadStream(FILE, { start, end }).pipe(res)
    return
  }

  res.writeHead(200, { 'Content-Length': st.size })
  if (req.method === 'HEAD') {
    res.end()
    return
  }
  fs.createReadStream(FILE).pipe(res)
}

const server = http.createServer((req, res) => {
  try {
    const url = new URL(req.url || '/', 'http://' + HOST)
    if (url.pathname === '/health') {
      cors(res)
      let size = stat.size
      try {
        size = fs.statSync(FILE).size
      } catch {
        /* keep */
      }
      const body = JSON.stringify({ ok: true, file: path.basename(FILE), size, ts: Date.now() })
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'Content-Length': Buffer.byteLength(body),
      })
      res.end(body)
      return
    }
    if (url.pathname === '/boot.mp4') {
      serve(req, res)
      return
    }
    cors(res)
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
    res.end('not found')
  } catch {
    try {
      res.writeHead(500)
      res.end()
    } catch {}
  }
})

server.on('error', (error) => {
  if (error && error.code === 'EADDRINUSE') {
    console.log('[fairy-boot] already listening on ' + HOST + ':' + PORT)
    process.exit(0)
  }
  console.error('[fairy-boot] ' + String((error && error.message) || error))
  process.exit(1)
})

server.listen(PORT, HOST, () => {
  console.log('[fairy-boot] http://' + HOST + ':' + PORT + '/boot.mp4')
  console.log('[fairy-boot] file=' + FILE + '  size=' + stat.size)
})
