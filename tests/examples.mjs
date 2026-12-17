// Check the exact results cited in the demo materials against a live server.
import assert from 'node:assert/strict'
import {branchFractions} from '../src/model.ts'
import {decodeStudy,edgeAt,endpoints,packedFractions} from '../src/packed.ts'
import {indexReplay} from '../src/replay.ts'
const base=process.env.PULSE_URL || 'http://127.0.0.1:5173/'
async function run(route,body={}){
  const r=await fetch(base+'api/'+route,{method:'POST',body:JSON.stringify(body)})
  const result=await r.json()
  assert.equal(r.status,200,result.error)
  return result
}
const cases={tiny:[2,5,4],loops:[1],islands:[],bay:[13428],ridge:[],aurora:[1306941],classic:[]}
const expected={tiny:[4,5,1,6],loops:[24,38,2,295],islands:[450,2700,3,15376],
  bay:[1200,14400,1,32621],ridge:[30000,180000,1,256568],aurora:[1000000,3000000,1,12819620],
  classic:[5,6,1,12]}
for(const [name,cuts] of Object.entries(cases)){
  const graph=await run('open/'+name)
  const {n,m,groups,sid,prim,kruskal}=graph
  try{
    assert.deepEqual([n,m,groups,prim.weight],expected[name])
    if(graph.packed){
      const packet=await fetch(base+'api/packet',{method:'POST',body:JSON.stringify({sid})})
      assert.ok(packet.ok)
      decodeStudy(graph,await packet.arrayBuffer())
    }
    const ranks=n>2500?packedFractions(n,endpoints(prim.order)):branchFractions(n,prim.order,graph.roots)
    const hubs=[]
    for(let i=0;i<ranks.length;i++){
      const value=ranks[i]
      if(value<=0||hubs.length===5&&hubs[4][1]>=value)continue
      hubs.push([i+1,value])
      hubs.sort((a,b)=>b[1]-a[1])
      if(hubs.length>5)hubs.pop()
    }
    for(const hub of hubs)hub[1]=+(hub[1]*100).toFixed(2)
    assert.equal(prim.weight,kruskal.weight)
    assert.equal(n-groups,prim.order.length)
    console.log(name,{n,m,groups,edges:prim.order.length,weight:prim.weight,hubs,firstP:edgeAt(prim.order,0),firstK:edgeAt(kruskal.order,0),primMs:prim.micros/1000,kruskalMs:kruskal.micros/1000,bytes:[prim.bytes,kruskal.bytes]})
    if(name==='aurora'){
      const inspected=indexReplay(graph).acceptedAt.at(-1)+1
      console.log('Inspected',inspected,'untouched',m-inspected)
      assert.deepEqual(hubs[0],[10,61.22])
      assert.equal(inspected,2949662)
    }
    let rev=0
    if(name==='loops'){
      assert.deepEqual(graph.sortedPath,{at:11,chain:[5,2,3]})
      assert.equal(indexReplay(graph).acceptedAt.at(-1)+1,32)
    }
    if(name==='tiny'){
      assert.deepEqual(prim.order.map(e=>e[0]),[1,2,3])
      assert.deepEqual(kruskal.order.map(e=>e[0]),[2,3,1])
    }
    if(name==='classic'){
      assert.equal(prim.weight,12)
      assert.deepEqual(prim.order.map(e=>e[0]),[5,3,6,2])
      assert.deepEqual(kruskal.order.map(e=>e[0]),[5,2,3,6])
    }
    if(name==='bay'){
      assert.equal(prim.weight,32621)
      assert.deepEqual(hubs[0],[12,64.34])
    }
    for(const id of cuts){
      const f=await run('break',{id,algorithm:'prim',sid,rev})
      const {failed,replacement,optionCount,weight,groups}=f
      console.log({failed,replacement,optionCount,weight,groups,sides:f.sideCounts,rerouteMs:f.micros/1000})
      if(name==='aurora')assert.deepEqual([replacement[0],f.sideCounts,optionCount,weight,groups],[2650216,[300,999700],18,12819625,1])
      if(name==='loops')assert.deepEqual([replacement,f.sideCounts,optionCount,weight,groups],[[5,6,7,13],[7,5],5,305,2])
      if(name==='bay'){
        assert.deepEqual(f.sideCounts,[535,665])
        assert.deepEqual([failed[3],replacement[0],replacement[3],optionCount,weight,groups],[19,4534,26,855,32628,1])
      }else if(name==='tiny'){
        assert.deepEqual([weight,groups],[[9,1],[15,1],[5,2]][rev])
      }
      rev=f.rev
    }
  }finally{await run('close',{sid})}
}
