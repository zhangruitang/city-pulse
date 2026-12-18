import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {createEngine} from '../src/web/wasm.ts'
import {decodeStudy} from '../src/packed.ts'
import {frameAt,indexReplay,timeline} from '../src/replay.ts'
import {aurora} from '../tools/terrain.mjs'

const wasm=readFileSync('web/citypipe.wasm')
const csv=name=>Uint8Array.from(readFileSync('data/'+name+'.csv')).buffer
const bytes=text=>new TextEncoder().encode(text).buffer
const sha=buffer=>createHash('sha256').update(new Uint8Array(buffer)).digest('hex')

test('Browser engine replays the four-node example and resets accumulated failures',async()=>{
  const engine=await createEngine(wasm)
  const {study:s}=engine.open(csv('tiny'))
  assert.deepEqual(s.prim.order.map(e=>e[0]),[1,2,3])
  assert.deepEqual(s.kruskal.order.map(e=>e[0]),[2,3,1])
  assert.equal(s.prim.weight,6)
  assert.throws(()=>engine.change(1,5),/当前方案/)
  for(const [id,next,cost,groups] of [[2,5,9,1],[5,4,15,1],[4,null,5,2]]){
    const event=engine.change(1,id)
    assert.deepEqual([event.replacement?.[0]??null,event.weight,event.groups],[next,cost,groups])
  }
  assert.throws(()=>engine.change(2,1),/恢复原方案/)
  assert.equal(engine.change(0,0).reset,true)
  assert.equal(engine.change(2,2).weight,9)
})

test('Browser and native plans meet the same sample expectations',async()=>{
  for(const [scene,n,m,groups,weight] of [
    ['classic',5,6,1,12],['loops',24,38,2,295],['islands',450,2700,3,15376],
    ['bay',1200,14400,1,32621],['ridge',30000,180000,1,256568]
  ]){
    const engine=await createEngine(wasm)
    const {study:s}=engine.open(csv(scene))
    assert.deepEqual([s.n,s.m,s.groups],[n,m,groups])
    for(const plan of [s.prim,s.kruskal])assert.deepEqual([plan.weight,plan.order.length],[weight,n-groups])
    if(scene==='classic'){
      const index=indexReplay(s)
      const step=frameAt(timeline(index,'kruskal'),9)
      assert.deepEqual([step.kind,step.id,step.accepted],['skip',1,3])
      assert.deepEqual([frameAt(timeline(index,'prim'),8).id,index.inherited[1]],[3,1])
    }
    if(scene==='loops')assert.deepEqual(s.sortedPath,{at:11,chain:[5,2,3]})
    if(scene==='bay'){
      const e=engine.change(1,13428)
      assert.deepEqual([e.sideCounts,e.optionCount,e.failed[3],e.replacement[0],e.replacement[3],e.weight],
                       [[535,665],855,19,4534,26,32628])
    }
  }
})

test('Browser import rejects malformed records and accepts isolated vertices and signed parallel edges',async()=>{
  for(const text of ['','4,1\n1,8,6','1,1\n','2,0\n1,2,3','2,1\n1,2,2147483648']){
    const e=await createEngine(wasm)
    assert.throws(()=>e.open(bytes(text)),/CSV/)
  }
  const engine=await createEngine(wasm)
  const {study:s}=engine.open(bytes('\ufeff6,6\r\n1,2,-2\r\n1,2,-2\r\n2,3,2000000000\r\n3,4,2000000000\r\n4,5,7\r\n1,1,-3'))
  assert.deepEqual([s.prim.weight,s.kruskal.weight,s.groups],[4000000005,4000000005,2])
  const e=engine.change(2,1)
  assert.deepEqual([e.replacement[0],e.weight],[2,4000000005])
})

test('Generated Aurora matches both repository files, includes every pipe and supports repairs',async()=>{
  const {csv,positions}=aurora()
  const input=await csv.arrayBuffer()
  assert.equal(sha(input),sha(readFileSync('data/aurora.csv')))
  assert.equal(sha(positions),sha(readFileSync('data/aurora.f32')))
  const engine=await createEngine(wasm)
  const {study:s,packet}=engine.open(input)
  decodeStudy(s,packet,positions)
  assert.deepEqual([s.n,s.m,s.groups],[1000000,3000000,1])
  for(const plan of [s.prim,s.kruskal]){
    assert.deepEqual([plan.weight,plan.order.length],[12819620,999999])
    assert.equal(plan.order.pipes.w.length,3000001)
  }
  const e=engine.change(1,1306941)
  assert.deepEqual([e.sideCounts,e.optionCount,e.replacement[0],e.weight],[[300,999700],18,2650216,12819625])
})
