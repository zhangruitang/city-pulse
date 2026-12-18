import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { prepareSource, sourceHash, digest } from './engine-source.mjs'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'


const windows = process.platform === 'win32'
const output = 'build/pulse-engine' + (windows ? '.exe' : '')
const key = createHash('sha256')
  .update(sourceHash('server/bridge.cpp')).update(readFileSync(import.meta.filename))
  .update(process.env.CXX || 'g++').update(process.arch).digest('hex')
const stamp='build/engine.sha256'
// Windows holds the EXE open while a tab has an active session. Front-end
// builds can safely reuse this exact binary when the C++ inputs are unchanged.
if (!process.argv.includes('--force') && existsSync(output) && existsSync(stamp) &&
    readFileSync(stamp,'utf8')===key+' '+digest(output)) {
  console.log('Reusing verified '+output)
  process.exit(0)
}
prepareSource()
const temp='build/engine-'+process.pid+(windows?'.exe':'')
const result = spawnSync(process.env.CXX || 'g++', [
  '-std=c++17', '-O2', '-Wall', '-Wextra', '-Ibuild', 'server/bridge.cpp',
  ...(windows ? ['-static'] : []), '-o', temp
], { stdio: 'inherit', windowsHide: true })
if (result.error) console.error(result.error.message)
if (result.status !== 0) process.exit(result.status ?? 1)
try {
  renameSync(temp,output)
} catch (err) {
  if(windows && ['EPERM','EACCES','EBUSY'].includes(err.code)){
    console.error('请先关闭正在运行的本地服务窗口，再编译新的 C++ 引擎。现有版本已保留。')
    process.exit(1)
  }
  throw err
}
writeFileSync(stamp,key+' '+digest(output))
console.log('Built ' + output)
