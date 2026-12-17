import { createServer } from 'node:http'
import { stat } from 'node:fs/promises'
import { createReadStream } from 'node:fs'
import { extname, join, normalize } from 'node:path'
import { spawn } from 'node:child_process'
import { createApi, root, samplePath } from './api.mjs'

const dev = process.argv.includes('--dev')
const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript',
  '.woff2': 'font/woff2', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.csv': 'text/csv; charset=utf-8', '.json': 'application/json' }
const api = createApi()
const host = '127.0.0.1'
let vite
const server = createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
  const fail = code => { res.writeHead(code); res.end() }
  if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host || '') ||
      (req.headers.origin && req.headers.origin !== 'http://' + req.headers.host)) return fail(403)
  const path = req.url.split('?')[0]
  if (path.startsWith('/api/')) return api.handle(req, res, path)
  if (req.method !== 'GET' && req.method !== 'HEAD') return fail(405)
  const sample = /^\/samples\/([a-z]+)\.csv$/.exec(path)
  const geography=path==='/samples/aurora.f32'
  if (!sample && !geography && vite) return vite.middlewares(req, res)
  if (!/^\/[a-zA-Z0-9./_-]*$/.test(path) || path.includes('..')) return fail(404)
  const file = geography ? join(root,'data','aurora.f32') : sample ? samplePath(sample[1]) : normalize(join(root,'dist', path === '/' ? 'index.html' : path))
  if (!file) return fail(404)
  try {
    const info = await stat(file)
    if (!info.isFile()) return fail(404)
    res.setHeader('Content-Type', types[extname(file)] ?? 'application/octet-stream')
    res.setHeader('Content-Length', info.size)
    if (sample) res.setHeader('Content-Disposition', 'attachment; filename="' + sample[1] + '.csv"')
    if (req.method === 'HEAD') return res.end()
    createReadStream(file).on('error', () => res.destroy()).pipe(res)
  } catch { fail(404) }
})
if (dev) {
  const { createServer: createVite } = await import('vite')
  vite = await createVite({ server: { middlewareMode: true, hmr: { server } }, appType: 'spa' })
}
let port = Number(process.env.PORT ?? 5173)
let retries = process.env.PORT ? 0 : 9
server.on('error', err => {
  if (err.code === 'EADDRINUSE' && retries-- > 0) server.listen(++port, host)
  else { console.error(err.message); process.exit(1) }
})
server.on('listening', () => {
  const url = 'http://' + host + ':' + server.address().port + '/'
  console.log('\n  城脉  PULSE    ' + url + '\n  按 Ctrl+C 关闭本地服务。\n')
  if (process.argv.includes('--open') && process.platform === 'win32') {
    spawn('rundll32.exe', ['url.dll,FileProtocolHandler', url], { windowsHide: true, stdio: 'ignore' }).unref()
  }
})
function shutdown() { api.shutdown(); server.close(); process.exit() }
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
process.on('exit', api.shutdown)
server.listen(port, host)
