// Run after npm run build. Only files in these lists can enter the archives.
import { existsSync, readFileSync, readdirSync, writeFileSync, mkdirSync, renameSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { zipSync, unzipSync } from 'fflate'

process.chdir(fileURLToPath(new URL('..',import.meta.url)))
if (process.platform!=='win32' || process.arch!=='x64') throw new Error('请在 Windows x64 上打包。')
const read = file=>readFileSync(file)
const sha = buffer=>createHash('sha256').update(buffer).digest('hex')
const tree = folder=>readdirSync(folder,{withFileTypes:true}).flatMap(entry=>{
  const file=folder+'/'+entry.name
  return entry.isDirectory()?tree(file):entry.isFile()?[file]:[]
})
function zip(name,files) {
  const entries=Object.fromEntries(Object.entries(files).map(([path,bytes])=>[name+'/'+path,bytes]))
  const data=zipSync(entries,{level:6})
  const copy=unzipSync(data)
  for(const [path,bytes] of Object.entries(entries)) {
    if(!copy[path]||sha(copy[path])!==sha(bytes))throw new Error('压缩内容校验未通过 '+path)
  }
  const dest='release/'+name+'.zip'
  writeFileSync(dest+'.tmp',data)
  renameSync(dest+'.tmp',dest)
  console.log(dest,'·',Object.keys(files).length,'files ·',(data.length/1048576).toFixed(2),'MiB')
  return sha(data)+'  '+name+'.zip'
}
function licenses(){
  const contents=[]
  const {packages}=JSON.parse(read('package-lock.json'))
  for(const [folder,meta] of Object.entries(packages)) {
    if(!folder||meta.dev||!existsSync(folder))continue
    const file=readdirSync(folder).find(n=>/^licen[sc]e(\.md|\.txt)?$/i.test(n))
    const notice=folder==='node_modules/gsap'?'Copyright (c) 2008-2026, GreenSock. All rights reserved.':file?read(folder+'/'+file).toString('utf8'):''
    contents.push(folder.slice(13)+'  '+meta.version+'  '+(meta.license||'')+'\n'+notice)
  }
  return Buffer.from(contents.join('\n\n---------------------------------------\n\n'))
}
mkdirSync('build',{recursive:true})
const licenseFile='build/node-'+process.version+'-LICENSE.txt'
if(!existsSync(licenseFile)){
  const url='https://raw.githubusercontent.com/nodejs/node/'+process.version+'/LICENSE'
  const res=await fetch(url)
  if(!res.ok)throw new Error('无法下载 '+url)
  writeFileSync(licenseFile,await res.text())
}
if(!read(licenseFile).toString().includes('Node.js is licensed'))throw new Error('请核对运行环境许可文件')
mkdirSync('release',{recursive:true})
const common=['启动城脉.cmd','使用说明.txt',...tree('data')]
const from=paths=>Object.fromEntries(paths.map(path=>[path,read(path)]))
const portable={
  ...from([...common,'server/api.mjs','server/start.mjs','build/pulse-engine.exe',...tree('dist')]),
  'runtime/node.exe':read(process.execPath),'runtime/LICENSE.txt':read(licenseFile),'THIRD-PARTY.txt':licenses()
}
const source=from([...common,'cpp/CityPipe.cpp','cpp/study.hpp','README.md','.gitattributes','package.json','package-lock.json','index.html',
  '.gitignore','tsconfig.json','vite.config.ts',...['src','tools','tests','server','public','web','docs'].flatMap(d=>existsSync(d)?tree(d):[])])
const sums=[zip('PULSE',portable),zip('PULSE-Source',source)]
writeFileSync('release/SHA256SUMS.txt',sums.join('\r\n')+'\r\n')
console.log('Verified all archived files · Node',process.version)
