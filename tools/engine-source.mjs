import {readFileSync, mkdirSync, writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'
process.chdir(fileURLToPath(new URL('..', import.meta.url)))

// Keep the original console program byte-for-byte. Only the generated header has larger arrays.
const source = readFileSync('cpp/CityPipe.cpp')
let utf8
try {
  utf8 = new TextDecoder('utf-8', { fatal: true }).decode(source)
} catch {
  utf8 = new TextDecoder('gb18030', { fatal: true }).decode(source)
}
for(const [name,old,next] of [['MAX_NODE_COUNT',100000,1000000],['MAX_PIPE_COUNT',1000000,3000000]]){
  const line='const int '+name+' = '+old+';'
  if(utf8.split(line).length!==2)throw Error('容量声明已改变，需核对源文件 '+name)
  utf8=utf8.replace(line,'const int '+name+' = '+next+';')
}

export function prepareSource() {
  mkdirSync('build',{recursive:true})
  writeFileSync('build/CityPipe.inc',utf8)
}

export function sourceHash(adapter) {
  const hash=createHash('sha256')
  // A Windows checkout can use CRLF. The prebuilt module also works in an LF checkout.
  for (const file of [utf8,readFileSync('cpp/study.hpp','utf8'),readFileSync(adapter,'utf8')])
    hash.update(file.replace(/\r\n/g,'\n')).update('\0')
  return hash.digest('hex')
}
export const digest=file=>createHash('sha256').update(readFileSync(file)).digest('hex')
