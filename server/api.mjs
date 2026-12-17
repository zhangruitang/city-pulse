import { randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import { createWriteStream } from 'node:fs'
import { access, copyFile, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'

export const root = fileURLToPath(new URL('../', import.meta.url))
const engine = join(root, 'build', process.platform === 'win32' ? 'pulse-engine.exe' : 'pulse-engine')
const presets = new Set(['bay', 'ridge', 'islands', 'tiny', 'loops','classic','aurora'])
const message = {
  NOT_ACTIVE: '这条管道不在当前方案中，请重新选择。',
  RESET_REQUIRED: '请先恢复原方案，再切换算法。'
}
function problem(code, msg) { return Object.assign(new Error(msg), { status: code }) }
function response(res, status, json) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(json))
}

function openChild(cwd) {
  const child = spawn(engine, [], { cwd, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] })
  const reader = createInterface({ input: child.stdout, crlfDelay: Infinity })
  let pending, dead = false
  const terminate = (reason) => {
    dead = true
    pending?.reject(reason ?? problem(410, '计算会话已结束，请重新加载数据。'))
    if (child.exitCode == null) child.kill()
  }
  const query = (cmd) => new Promise((resolve, reject) => {
    if (dead) return reject(problem(410, '会话已过期，请重新打开数据。'))
    if (pending) return reject(problem(409, '上一次操作还在计算中。'))
    const timeout = setTimeout(() => terminate(problem(504, '计算超时，请检查数据规模。')), 90000)
    const finish = fn => value => { clearTimeout(timeout); pending = undefined; fn(value) }
    pending = { resolve: finish(resolve), reject: finish(reject) }
    if (cmd) child.stdin.write(cmd + '\n')
  })
  reader.on('line', line => {
    if (!pending) return
    try {
      const data = JSON.parse(line)
      if (data.error) pending.reject(problem(409, message[data.error] || '计算失败。'))
      else pending.resolve(data)
    } catch { terminate(problem(500, '无法读取算法返回的数据。')) }
  })
  child.on('error', () => terminate(problem(500, '无法启动 C++ 引擎，请先构建项目。')))
  child.stdin.on('error', () => terminate())
  child.on('close', code => {
    if (code === 2) terminate(problem(422, 'CSV 格式有误。首行填写节点数,管道数，后续每行填写起点,终点,整数权重。请核对行数、编号范围和分隔符。'))
    else if (code === 3) terminate(problem(500, '两种规划的边数或权重校验未通过。'))
    else terminate()
  })
  return { query, terminate, get dead() { return dead }, rev: 0, busy: false, touched: Date.now() }
}

async function streamUpload(req, dest) {
  const limit = 96 * 1024 * 1024
  const tooBig = problem(413, '文件超过 96 MiB，请精简为纯数字 CSV。')
  if (Number(req.headers['content-length']) > limit) throw tooBig
  let size = 0
  const restrict = new Transform({ transform(data, encoding, cb) {
    size += data.length
    cb(size > limit ? tooBig : null, data)
  } })
  await pipeline(req, restrict, createWriteStream(dest, { flags: 'wx' }))
}

async function readBody(req) {
  let size = 0
  const buffers = []
  for await (const block of req) {
    if ((size += block.length) > 2048) throw problem(413, '请求过大。')
    buffers.push(block)
  }
  try {
    const data = JSON.parse(Buffer.concat(buffers).toString('utf8'))
    if (data && typeof data === 'object') return data
  } catch { /* reject below */ }
  throw problem(400, '无效请求。')
}

// An isolated, single-command engine per tab. The original program's global arrays
// are never shared between concurrent imports. Nothing is persisted after close.
export function createApi() {
  const jobs = new Map()
  const inflight = new Set()
  let imports = 0
  const close = sid => { jobs.get(sid)?.terminate(); jobs.delete(sid) }
  const expire = () => {
    for (const [id, job] of jobs) {
      if (job.dead || (!job.busy && Date.now() - job.touched > 60 * 60 * 1000)) close(id)
    }
  }
  const timer = setInterval(expire, 60000)
  timer.unref()
  async function load(name, req, res) {
    if (name !== 'upload' && !presets.has(name)) throw problem(404, '找不到该数据集。')
    expire()
    if (imports >= 3 || imports + jobs.size >= 8) throw problem(429, '当前打开的数据集过多，请关闭其他演示标签页再试。')
    imports++
    let dir, job
    try {
      await access(engine)
      dir = await mkdtemp(join(tmpdir(), 'pulse-'))
      const dest = join(dir, 'graph.csv')
      if (name === 'upload') await streamUpload(req, dest)
      else await copyFile(join(root, 'data', name + '.csv'), dest)
      job = openChild(dir)
      inflight.add(job)
      const plan = await job.query()
      if(plan.packed){
        job.packet=await readFile(join(dir,'study.bin'))
        const expected=4*(8*(plan.n-plan.groups)+plan.n+3*(plan.m+1))
        if(job.packet.byteLength!==expected)throw problem(500,'管网索引不完整。')
      }
      const locations = presets.has(name)&&name!=='aurora' ? JSON.parse(await readFile(join(root, 'data', name + '.json'), 'utf8')) : null
      if (res.destroyed) return job.terminate()
      const sid = randomUUID()
      jobs.set(sid, job)
      response(res, 200, { ...plan, locations, sid, rev: 0 })
    } catch (err) {
      job?.terminate()
      throw err
    } finally {
      imports--
      inflight.delete(job)
      // Only the just-created file and this invocation's unique directory.
      if (dir) {
        await rm(join(dir, 'graph.csv'), { force: true }).catch(() => {})
        await rm(join(dir,'study.bin'), { force: true }).catch(() => {})
        const { rmdir } = await import('node:fs/promises')
        await rmdir(dir).catch(() => {})
      }
    }
  }
  async function handle(req, res, path) {
    try {
      if (req.method !== 'POST') throw problem(405, '该操作需要 POST 请求。')
      if (path.startsWith('/api/open/')) return await load(path.slice(10), req, res)
      const { sid, rev, id, algorithm } = await readBody(req)
      const job = jobs.get(sid)
      if (path === '/api/close') { close(sid); return response(res, 200, {}) }
      if (!job || job.dead) throw problem(410, '计算会话已结束，请重新打开数据集。')
      job.touched = Date.now()
      if(path==='/api/packet'){
        const packet=job.packet
        if(!packet)throw problem(404,'此会话没有待接收的大图索引。')
        res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':packet.byteLength,'Cache-Control':'no-store'})
        res.end(packet,()=>{job.packet=null})
        return
      }
      if (path === '/api/keep') return response(res, 200, {})
      if (job.busy || rev !== job.rev) throw problem(409, '方案已更新，请勿重复操作。')
      let cmd
      if (path === '/api/reset') cmd = 'R'
      else if (path === '/api/break' && ['prim', 'kruskal'].includes(algorithm) && Number.isInteger(id) && id > 0 && id <= 3000000)
        cmd = 'B ' + (algorithm === 'prim' ? 'P' : 'K') + ' ' + id
      else throw problem(400, '请检查管道编号和算法名称。')
      job.busy = true
      try {
        const value = await job.query(cmd)
        response(res, 200, { ...value, rev: ++job.rev })
      } finally { job.busy = false }
    } catch (err) {
      if (!err.status) console.error(err.message)
      if (!res.destroyed && !res.headersSent) response(res, err.status || 500, {
        error: err.status ? err.message : '无法读取数据或启动计算引擎，请检查项目是否完整。'
      })
    }
  }
  return {
    handle,
    shutdown() {
      clearInterval(timer)
      inflight.forEach(job => job.terminate())
      for (const id of jobs.keys()) close(id)
    }
  }
}

export const samplePath = name => presets.has(name) ? resolve(root, 'data', name + '.csv') : null
