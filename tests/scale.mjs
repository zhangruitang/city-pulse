// Run against a local server with: node tests/scale.mjs
// A chain of unit-cost pipes plus two-hop and longer alternatives.
import assert from 'node:assert/strict'
import {Readable} from 'node:stream'
import {performance} from 'node:perf_hooks'
const url=process.env.PULSE_URL || 'http://127.0.0.1:5173/'
import {n,m,rows} from './fixture.mjs'
async function command(op,body){
  const res=await fetch(url+'api/'+op,{method:'POST',body:JSON.stringify(body)})
  const parsed=await res.json()
  assert.equal(res.status,200,parsed.error)
  return parsed
}
const start=performance.now()
const response=await fetch(url+'api/open/upload',{method:'POST',body:Readable.from(rows()),duplex:'half'})
const result=await response.json()
assert.equal(response.status,200,result.error)
const {sid,prim,kruskal,groups,context}=result
try{
  const total=performance.now()-start
  assert.equal(result.m,m)
  assert.equal(result.n,n)
  assert.equal(groups,1)
  for(const plan of [prim,kruskal]){
    assert.equal(plan.order.length,n-1)
    assert.equal(plan.weight,n-1)
  }
  assert.equal(context.length,18000)
  const moment=performance.now()
  const cut=await command('break',{id:50000,rev:0,algorithm:'kruskal',sid})
  assert.equal(cut.weight,n)
  assert.equal(cut.groups,1)
  assert.equal(cut.replacement[3],2)
  assert.equal(cut.sides.length,n)
  console.table({
    Prim:{edges:prim.order.length,weight:prim.weight,milliseconds:prim.micros/1000,estimatedBytes:prim.bytes},
    Kruskal:{edges:kruskal.order.length,weight:kruskal.weight,milliseconds:kruskal.micros/1000,estimatedBytes:kruskal.bytes},
    Reroute:{edges:n-1,weight:cut.weight,milliseconds:cut.micros/1000}
  })
  console.log('PASS. Local end-to-end load '+Math.round(total)+' ms. Reroute '+Math.round(performance.now()-moment)+' ms.')
}finally { await command('close',{sid}) }
