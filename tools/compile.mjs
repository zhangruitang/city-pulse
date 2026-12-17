import { existsSync, readFileSync, mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

process.chdir(fileURLToPath(new URL('..', import.meta.url)))
mkdirSync('build', { recursive: true })
// Preserve the original console source byte for byte (it was saved as GBK).
const source = readFileSync('cpp/CityPipe.cpp')
let utf8
try {
  utf8 = new TextDecoder('utf-8', { fatal: true }).decode(source)
} catch {
  utf8 = new TextDecoder('gb18030', { fatal: true }).decode(source)
}
const windows = process.platform === 'win32'
const output = 'build/pulse-engine' + (windows ? '.exe' : '')
const key = createHash('sha256')
  .update(source).update(readFileSync('server/bridge.cpp')).update(readFileSync(import.meta.filename))
  .update(process.env.CXX || 'g++').update(process.arch).digest('hex')
const stamp='build/engine.sha256'
// Windows holds the EXE open while a tab has an active session. Front-end
// builds can safely reuse this exact binary when the C++ inputs are unchanged.
const digest = file => createHash('sha256').update(readFileSync(file)).digest('hex')
if (!process.argv.includes('--force') && existsSync(output) && existsSync(stamp) &&
    readFileSync(stamp,'utf8')===key+' '+digest(output)) {
  console.log('Reusing verified '+output)
  process.exit(0)
}
// Expand storage in the desktop adapter only. Refuse to build if the two
// declarations in the original console source ever move or change.
for(const [name,old,next] of [['MAX_NODE_COUNT',100000,1000000],['MAX_PIPE_COUNT',1000000,3000000]]){
  const line='const int '+name+' = '+old+';'
  if(utf8.split(line).length!==2)throw Error('容量声明已改变，需核对源文件 '+name)
  utf8=utf8.replace(line,'const int '+name+' = '+next+';')
}
writeFileSync('build/CityPipe.inc', utf8)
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
