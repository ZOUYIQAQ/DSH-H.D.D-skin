// fairy-dsh-skin · host half
// ---------------------------------------------------------------
// 只做两件事：
//   1. 从 DSH 的会话事件流里算出一个「它现在在干嘛」的状态
//      （idle / thinking / working / done / error）；
//   2. 把这个状态用 /fairy-skin/state.json 暴露给客户端半边。
//
// 设计约束（和 dsh-bridge 一致）：
//   · 不 import 任何 @deepseek-ai/* 包 —— DSH 升级换版本，这个文件照常能加载；
//   · 任何异常都吞掉 —— 皮肤坏了可以，绝不能影响 DSH 本体；
//   · 只读，不写任何文件，不碰凭据，不发起对外请求。
// ---------------------------------------------------------------
export const name = 'fairy-skin'

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROUTE_STATE = '/fairy-skin/state.json'
const ROUTE_HEALTH = '/fairy-skin/health'
const ROUTE_DEBUG = '/fairy-skin/debug'
const DEBUG_FILE = path.join(os.homedir(), '.dsh', 'fairy-skin-debug.log')

// 片头与台词语音：只按路径读文件，绝不内联 base64。
// 查找顺序：环境变量 → 插件目录/media（跟随安装副本）→ 源码仓库 absolute 路径（主人放片子的位置）。
const MEDIA_DIRS = [
  process.env.FAIRY_SKIN_MEDIA || '',
  path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'media'),
  'E:\\AI成图实践\\Fairy\\dsh-skin\\media',
].filter(Boolean)

const MEDIA_ROUTES = [
  // 2026-10-31 新开机片：原拨片 0–6.10s + 黑场大眼 + 0.5s 黑场（自带音轨）
  { path: '/fairy-skin/media/boot-bigeye.mp4', name: 'boot-bigeye.mp4', type: 'video/mp4' },
  { path: '/fairy-skin/media/boot-intro.mp4', name: 'boot-intro.mp4', type: 'video/mp4' },
  { path: '/fairy-skin/media/fairy-line.wav', name: 'fairy-line.wav', type: 'audio/wav' },
]

const DONE_HOLD_MS = 5000 // 一轮做完，眼睛「收一下」显示多久
const ERROR_HOLD_MS = 6500 // 出错后故障态保留多久
const IDLE_AFTER_MS = 120000 // 事件断了这么久还没收尾 ⇒ 当作没在干活

const s = {
  turnActive: false,
  toolPending: 0,
  toolName: '',
  errorUntil: 0,
  doneUntil: 0,
  lastEventAt: 0,
  lastReason: '',
  wk: '',
  cwd: '',
  wkKeys: '',
  turns: 0,
}

function now() {
  return Date.now()
}

function moodNow() {
  const t = now()
  if (t < s.errorUntil) return 'error'
  if (s.toolPending > 0) return 'working'
  if (s.turnActive) {
    if (s.lastEventAt > 0 && t - s.lastEventAt > IDLE_AFTER_MS) {
      s.turnActive = false
      return 'idle'
    }
    return 'thinking'
  }
  if (t < s.doneUntil) return 'done'
  return 'idle'
}

function isFailureReason(reason) {
  if (!reason) return false
  const kind = String(reason.kind || reason.type || reason || '').toLowerCase()
  return kind.indexOf('error') >= 0 || kind.indexOf('fail') >= 0 || kind.indexOf('abort') >= 0
}

function onSessionEvent(event) {
  try {
    if (!event || typeof event.type !== 'string') return
    const type = event.type
    const data = event.data || {}
    s.lastEventAt = now()

    if (type === 'turn/start') {
      s.turnActive = true
      s.toolPending = 0
      s.doneUntil = 0
      s.turns += 1
      return
    }
    if (type === 'tool/call') {
      s.turnActive = true
      s.toolPending = Math.min(s.toolPending + 1, 8)
      s.toolName = typeof data.name === 'string' ? data.name : ''
      return
    }
    if (type === 'tool/result') {
      s.toolPending = Math.max(0, s.toolPending - 1)
      const failed =
        data.error !== undefined ||
        (data.message && typeof data.message === 'object' && data.message.isError === true)
      if (failed) s.errorUntil = now() + ERROR_HOLD_MS
      return
    }
    if (type === 'assistant/message') {
      s.turnActive = true
      return
    }
    if (type === 'turn/end') {
      s.turnActive = false
      s.toolPending = 0
      const reason = data.reason
      s.lastReason = reason
        ? String((reason && typeof reason === 'object' ? reason.kind || reason.type : reason) || '')
        : ''
      if (isFailureReason(data.reason)) s.errorUntil = now() + ERROR_HOLD_MS
      else s.doneUntil = now() + DONE_HOLD_MS
      return
    }
  } catch {
    // 单条事件解析失败：丢
  }
}

function subscribe(ctx, event, handler) {
  try {
    ctx.on(event, handler)
  } catch {
    // 这个 DSH 版本没有该事件：跳过
  }
}

// 当前会话属于哪个工作区：拿会话对象上的现成字段，拿不到就留空（客户端会自己找）
function noteSessionWorkspace(session) {
  try {
    if (!session || typeof session !== 'object') return
    const str = (v) => (typeof v === 'string' ? v : v && typeof v === 'object' && typeof v.id === 'string' ? v.id : v && typeof v === 'object' && typeof v.path === 'string' ? v.path : '')
    const wk = str(session.workspaceId) || str(session.workspace) || str(session.workspaceKey) || ''
    const cwd = str(session.cwd) || str(session.rootDir) || str(session.dir) || str(session.meta && session.meta.cwd) || str(session.meta && session.meta.workspace) || ''
    if (wk) s.wk = wk
    if (cwd) s.cwd = cwd
    if (!s.wkKeys) {
      try {
        s.wkKeys = Object.keys(session).slice(0, 28).join(',')
      } catch {}
    }
  } catch {}
}

function statePayload() {
  return {
    mood: moodNow(),
    wk: s.wk || '',
    cwd: s.cwd || '',
    wkKeys: s.wkKeys || '',
    turnActive: s.turnActive,
    tool: s.toolName,
    reason: s.lastReason,
    turns: s.turns,
    ts: now(),
    v: 1,
  }
}

function json(res, status, body) {
  try {
    const text = JSON.stringify(body)
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Length': Buffer.byteLength(text),
    })
    res.end(text)
  } catch {
    try {
      res.destroy()
    } catch {}
  }
}

// 只允许直接挂在这两个 URL 上的固定文件名；文件名本身再过一层白名单，防目录穿越。
function findMedia(name) {
  if (!/^[a-z0-9][a-z0-9._-]{0,80}$/i.test(name)) return null
  for (const dir of MEDIA_DIRS) {
    try {
      const file = path.join(dir, name)
      const stat = fs.statSync(file)
      if (stat.isFile()) return { file, stat }
    } catch {
      // 这个候选目录没有该文件：继续找下一个
    }
  }
  return null
}

function serveMedia(req, res, spec) {
  const hit = findMedia(spec.name)
  if (!hit) {
    json(res, 404, { ok: false, error: 'media-missing', name: spec.name, dirs: MEDIA_DIRS })
    return
  }
  const file = hit.file
  const stat = hit.stat
  const etag = 'W/"' + stat.size.toString(16) + '-' + Math.round(stat.mtimeMs).toString(16) + '"'
  const headers = {
    'Content-Type': spec.type,
    'Cache-Control': 'no-cache',
    'Accept-Ranges': 'bytes',
    ETag: etag,
    'Last-Modified': stat.mtime.toUTCString(),
  }
  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304, { ETag: etag, 'Cache-Control': 'no-cache' })
    res.end()
    return
  }
  const total = stat.size
  let start = 0
  let end = total - 1
  let status = 200
  const range = String(req.headers.range || '').trim()
  const m = /^bytes=(\d*)-(\d*)$/.exec(range)
  if (range && !m) {
    res.writeHead(416, { 'Content-Range': 'bytes */' + total })
    res.end()
    return
  }
  if (m) {
    if (m[1] === '' && m[2] === '') {
      res.writeHead(416, { 'Content-Range': 'bytes */' + total })
      res.end()
      return
    }
    if (m[1] === '') {
      const suffix = Number(m[2])
      start = Math.max(0, total - suffix)
    } else {
      start = Number(m[1])
      if (m[2] !== '') end = Math.min(total - 1, Number(m[2]))
    }
    if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= total) {
      res.writeHead(416, { 'Content-Range': 'bytes */' + total })
      res.end()
      return
    }
    status = 206
    headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + total
  }
  headers['Content-Length'] = end - start + 1
  res.writeHead(status, headers)
  if (req.method === 'HEAD') {
    res.end()
    return
  }
  const stream = fs.createReadStream(file, { start, end })
  stream.on('error', () => {
    try {
      res.destroy()
    } catch {}
  })
  res.on('close', () => {
    try {
      stream.destroy()
    } catch {}
  })
  stream.pipe(res)
}

function registerRoutes(ctx) {
  const webServer = ctx.webServer || (typeof ctx.get === 'function' ? ctx.get('webServer') : null)
  if (!webServer || typeof webServer.register !== 'function') return
  const routes = [
    {
      kind: 'exact',
      path: ROUTE_STATE,
      handler: (req, res) => {
        try {
          if (req.method !== 'GET' && req.method !== 'HEAD') {
            res.writeHead(405, { Allow: 'GET, HEAD' })
            res.end()
            return
          }
          json(res, 200, statePayload())
        } catch {
          try {
            res.writeHead(500)
            res.end()
          } catch {}
        }
      },
    },
    {
      kind: 'exact',
      path: ROUTE_HEALTH,
      handler: (req, res) => {
        json(res, 200, { ok: true, name, ...statePayload() })
      },
    },
    {
      // 客户端把 DOM 探针结果发过来，落盘给开发侧读（只本机、只追加）
      kind: 'exact',
      path: ROUTE_DEBUG,
      handler: (req, res) => {
        try {
          const url = new URL(req.url || '/', 'http://127.0.0.1')
          const data = url.searchParams.get('d') || ''
          if (data.length > 0 && data.length < 200000) {
            try {
              fs.mkdirSync(path.dirname(DEBUG_FILE), { recursive: true })
              fs.appendFileSync(DEBUG_FILE, new Date().toISOString() + ' ' + data + '\n')
            } catch {}
          }
          json(res, 200, { ok: true })
        } catch {
          try {
            res.writeHead(500)
            res.end()
          } catch {}
        }
      },
    },
  ]
  for (const spec of MEDIA_ROUTES) {
    routes.push({
      kind: 'exact',
      path: spec.path,
      handler: (req, res) => {
        try {
          if (req.method !== 'GET' && req.method !== 'HEAD') {
            res.writeHead(405, { Allow: 'GET, HEAD' })
            res.end()
            return
          }
          serveMedia(req, res, spec)
        } catch {
          try {
            res.writeHead(500)
            res.end()
          } catch {}
        }
      },
    })
  }
  for (const route of routes) {
    try {
      const dispose = webServer.register(route)
      if (typeof dispose === 'function') {
        try {
          ctx.effect(() => () => dispose())
        } catch {}
      }
    } catch (error) {
      try {
        console.warn('[fairy-skin] route ' + route.path + ' 注册失败：' + String((error && error.message) || error))
      } catch {}
    }
  }
}

export function apply(ctx) {
  try {
    subscribe(ctx, 'session/event', (session, event) => {
      noteSessionWorkspace(session)
      onSessionEvent(event)
    })
    subscribe(ctx, 'session/disposed', () => {
      s.turnActive = false
      s.toolPending = 0
    })
  } catch {
    // 事件订阅失败也继续：至少 health 路由能看见插件活着
  }
  try {
    ctx.inject(['webServer'], (wctx) => registerRoutes(wctx))
  } catch {
    try {
      registerRoutes(ctx)
    } catch {}
  }
}
