import {spawnSync} from 'node:child_process'
import {readFileSync, renameSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {digest, prepareSource, sourceHash} from './engine-source.mjs'

const adapter='web/bridge.cpp'
const wasm='web/citypipe.wasm'
const stamp='web/engine.sha256'
const hash=sourceHash(adapter)
const symbols=['reserve_csv','study','change','response_data','response_size','packet_data','packet_size','release_packet']

if (process.argv.includes('--check')) {
  if (readFileSync(stamp,'utf8').trim()!==hash+' '+digest(wasm))
    throw Error('C++ 源码或引擎已变更，请先运行 npm run engine:web')
  console.log('Verified '+wasm)
} else {
  prepareSource()
  const output='build/citypipe-'+process.pid+'.wasm'
  const binary=process.platform==='win32'?'wasm32-wasip1-clang++.exe':'wasm32-wasip1-clang++'
  const compiler=process.env.WASI_SDK_PATH?join(process.env.WASI_SDK_PATH,'bin',binary):binary
  const args=['--target=wasm32-wasip1','-mexec-model=reactor','-O3','-Wl,--strip-all',
    ...symbols.map(x=>'-Wl,--export='+x),'-std=c++17','-fno-exceptions',
    '-Wno-unqualified-std-cast-call','-Ibuild',adapter,'-o',output]
  const result=spawnSync(compiler,args,{stdio:'inherit',windowsHide:true})
  if(result.error)throw result.error
  if(result.status!==0)process.exit(result.status??1)
  // Check the actual interface and a small repair before replacing a working module.
  const {createEngine}=await import('../src/web/wasm.ts')
  const engine=await createEngine(readFileSync(output))
  const {study}=engine.open(Uint8Array.from(readFileSync('data/tiny.csv')).buffer)
  if(study.prim.weight!==6||study.kruskal.weight!==6||engine.change(1,2).replacement?.[0]!==5)
    throw Error('四点样例校验失败')
  renameSync(output,wasm)
  writeFileSync(stamp,hash+' '+digest(wasm)+'\n')
  console.log('Built '+wasm)
}
