import {test} from 'node:test'
import assert from 'node:assert/strict'
import {UndirectedGraph} from 'graphology'
import betweenness from 'graphology-metrics/centrality/betweenness.js'
import {branchFractions,locate} from '../src/model.ts'
import {endpoints,packedFractions,packedLayout} from '../src/packed.ts'

test('Component branch counts agree with Graphology for trees and disconnected forests',()=>{
  let seed=9
  const random=limit=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed%limit}
  for(let trial=0;trial<80;trial++){
    const n=1+trial*2,edges=[],roots=[1],g=new UndirectedGraph()
    g.addNode(1)
    for(let i=2;i<=n;i++){
      g.addNode(i)
      if(trial%3!==0&&random(7)===0){roots.push(i);continue}
      const parent=1+random(i-1)
      roots.push(roots[parent-1])
      edges.push([edges.length+1,parent,i,1])
      g.addEdge(parent,i)
    }
    const scores=branchFractions(n,edges,roots)
    const ref=betweenness(g,{normalized:true,getEdgeWeight:null})
    const compact=packedFractions(n,endpoints(edges))
    for(let i=0;i<n;i++)assert.ok(Math.abs(compact[i]-ref[i+1])<1e-12)
    for(let i=0;i<n;i++)assert.ok(Math.abs(scores[i]-ref[i+1])<1e-12)
    const coords=locate({n,roots,prim:{order:edges}})
    assert.equal(coords.length,n)
    for(const point of coords)assert.ok(point.every(Number.isFinite))
  }
})

test('Exact betweenness and finite coordinates on a 100,000-node chain without recursion',()=>{
  const n=100000,edges=Array.from({length:n-1},(_,i)=>[i+1,i+1,i+2,1])
  const roots=new Array(n).fill(1)
  const scores=branchFractions(n,edges,roots)
  const expected=49999*50000/((n-1)*(n-2)*.5)
  assert.equal(scores[0],0)
  assert.equal(scores[n-1],0)
  assert.equal(scores[49999],expected)
  assert.equal(scores[50000],expected)
  const coords=locate({n,roots,prim:{order:edges}})
  assert.equal(coords.filter(p=>p.every(Number.isFinite)).length,n)
})

test('A million-node path uses typed adjacency for import positions and exact centrality',()=>{
  const n=1000000,len=n-1
  const ids=new Uint32Array(len),a=new Int32Array(n),b=new Int32Array(n)
  for(let j=1;j<n;j++){ids[j-1]=j;a[j]=j;b[j]=j+1}
  const order={ids,length:len,pipes:{a,b,w:new Int32Array(n)}}
  const scores=packedFractions(n,endpoints(order))
  assert.equal(scores[0],0)
  assert.equal(scores[n-1],0)
  assert.equal(scores[499999],499999*500000/((n-1)*(n-2)*.5))
  const sites=packedLayout(n,order)
  assert.equal(sites.length,n)
  assert.equal(sites.coordinates.length,n*4)
  assert.ok(sites.coordinates.every(Number.isFinite))
})
