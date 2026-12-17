// Reproduce the two large inputs from the report. All timings in milliseconds.
// Run in a second terminal with a production server already started.
import {performance} from 'node:perf_hooks'
import {Readable} from 'node:stream'
import {createReadStream,mkdirSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {cpus} from 'node:os'
import {rows} from './fixture.mjs'
import {decodeStudy} from '../src/packed.ts'
import assert from 'node:assert/strict'

const base=process.env.PULSE_URL||'http://127.0.0.1:5173/'
const runs=Number(process.argv[2]||5)
assert.ok(Number.isInteger(runs)&&runs>0&&runs<=25,'Choose 1 to 25 rounds')
const sources=[
  {file:'fixture',stream:()=>Readable.from(rows()),n:100000,m:1000000,cost:99999,id:50000,alt:149998,after:100000},
  {file:'aurora',stream:()=>createReadStream(process.env.PULSE_LARGE_FIXTURE||'data/aurora.csv'),n:1000000,m:3000000,cost:12819620,id:1306941,alt:2650216,after:12819625}
]
const report={time:new Date().toISOString(),cpu:cpus()[0].model,node:process.version,runs,results:[]}
async function request(op,body){
  const r=await fetch(base+'api/'+op,{method:'POST',body,duplex:'half'})
  if(!r.ok)throw Error(op+' '+r.status+' '+await r.text())
  return op==='packet'?r.arrayBuffer():r.json()
}
const median=values=>{
  const a=values.slice().sort((a,b)=>a-b)
  return +((a[(a.length-1)>>1]+a[a.length>>1])/2).toFixed(3)
}
for(const src of sources){
  const hash=createHash('sha256')
  let bytes=0
  for await(const block of src.stream()){bytes+=block.length;hash.update(block)}
  const result={file:src.file,bytes,sha256:hash.digest('hex'),timings:[]}
  for(let i=0;i<runs;i++){
    const start=performance.now()
    const p=await request('open/upload',src.stream())
    const {n,m,sid,groups,prim,kruskal}=p
    try{
      if(p.packed)decodeStudy(p,await request('packet',JSON.stringify({sid})))
      const loadMs=performance.now()-start
      assert.deepEqual([n,m,groups,prim.weight,kruskal.weight],[src.n,src.m,1,src.cost,src.cost])
      assert.equal(prim.order.length,n-1)
      assert.equal(kruskal.order.length,n-1)
      const t=performance.now()
      const f=await request('break',JSON.stringify({id:src.id,algorithm:'prim',sid,rev:0}))
      const breakMs=performance.now()-t
      assert.deepEqual([f.failed[0],f.replacement[0],f.weight,f.groups],[src.id,src.alt,src.after,1])
      result.bytesPrim=prim.bytes;result.bytesKruskal=kruskal.bytes
      result.timings.push({prim:prim.micros/1000,kruskal:kruskal.micros/1000,swap:f.micros/1000,
        uploadAndRead:+loadMs.toFixed(2),requestBreak:+breakMs.toFixed(2)})
    }finally{await request('close',JSON.stringify({sid}))}
  }
  result.median=Object.fromEntries(Object.keys(result.timings[0]).map(k=>[k,median(result.timings.map(r=>r[k]))]))
  report.results.push(result); console.log(src.file,result)
}
mkdirSync('.qa',{recursive:true})
writeFileSync('.qa/benchmark.json',JSON.stringify(report,null,2)+'\n')
console.log('Reproducible local report saved under .qa/benchmark.json')
