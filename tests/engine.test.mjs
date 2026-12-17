import { before, after, test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { createInterface } from 'node:readline'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import {decodeStudy,edgeAt,replaceEdge,weightAt,searchEdges} from '../src/packed.ts'
import {opening,labels,Regions} from '../src/regions.ts'
import {scenes} from '../src/model.ts'
import {advancePlan,componentWave,previewAt,frontier,beginsComponent,indexReplay,timeline,frameAt,fullInput,retainedLimit} from '../src/replay.ts'

const root=fileURLToPath(new URL('../',import.meta.url))
let url,server
const sessions=new Set()
before(async ()=>{
  server=spawn(process.execPath,['server/start.mjs'],{cwd:root,env:{...process.env,PORT:'0'},windowsHide:true,stdio:['ignore','pipe','inherit']})
  for await(const line of createInterface({input:server.stdout})){
    const local=line.match(/http:\/\/127\.0\.0\.1:\d+\//)
    if(local){url=local[0];break}
  }
  assert.ok(url)
})
after(async ()=>{
  for (const sid of sessions) await request('close',{sid})
  if(server && server.exitCode===null){
    const exit=once(server,'close')
    server.kill()
    await exit
  }
})

async function request(op,body={},status=200) {
  const r=await fetch(url+'api/'+op,{method:'POST',body:typeof body==='string'?body:JSON.stringify(body)})
  const result=await r.json()
  assert.equal(r.status,status,result.error??op)
  if(result.sid)sessions.add(result.sid)
  if(op==='close')sessions.delete(body.sid)
  return result
}
const cut=(sid,id,rev,algorithm='prim',status=200)=>request('break',{sid,id,rev,algorithm},status)

function verifyDecisions(p){
  const index=indexReplay(p)
  const first=timeline(index,'prim'),second=timeline(index,'kruskal')
  const visited=new Set()
  for(const [k,edge] of p.prim.order.entries()){
    const source=index.source[k]
    visited.add(source)
    const scan=p.context.flatMap(e=>[e[1],e[2]].filter(v=>v===source).map(()=>e)).reverse()
    const open=p.context.filter(e=>visited.has(e[1])!==visited.has(e[2]))
    assert.equal(open.reduce((low,e)=>Math.min(low,e[3]),Infinity),edge[3])
    assert.ok(open.some(e=>e[0]===edge[0]))
    for(let j=0;j<Math.min(retainedLimit,index.previous[k]);j++){
      const e=p.context[index.retained[k*retainedLimit+j]-1]
      assert.notEqual(visited.has(e[1]),visited.has(e[2]))
      assert.ok(e[1]!==source&&e[2]!==source)
    }
    {
      let i=index.scanStart[k]
      for(const e of scan){
        const s=frameAt(first,++i)
        assert.deepEqual([s.kind,s.accepted,s.id,s.blocked],['scan',k,e[0],visited.has(e[1])&&visited.has(e[2])])
      }
    }
    const choice=frameAt(first,first.ticks[k+1]-1)
    assert.deepEqual([choice.kind,choice.pool,choice.id,choice.accepted],['compare',open.length,edge[0],k])
    assert.equal(frameAt(first,first.ticks[k+1]).accepted,k+1)
    visited.add(edge[1]);visited.add(edge[2])
  }
  // At the last vertex of each component, even if all neighbours are
  // already visited, each directed adjacency record must appear once.
  assert.equal(first.endTicks,2*p.m+2*p.prim.order.length)
  const scans=Array.from({length:p.n+1},()=>[])
  for(let i=1;i<=first.endTicks;i++){
    const v=frameAt(first,i)
    if(v.kind==='scan'){
      scans[v.node].push(v.id)
      if(v.node!==index.source[v.k])assert.ok(v.blocked)
    }
  }
  const expected=Array.from({length:p.n+1},()=>[])
  for(const [id,a,b] of p.context.slice().reverse()){
    expected[a].push(id);expected[b].push(id)
  }
  assert.deepEqual(scans,expected)
  const pieces=Array.from({length:p.n+1},(_,i)=>i)
  let used=0
  for(let t=2;t<second.ticks.at(-1);t+=2){
    const check=frameAt(second,t),result=frameAt(second,t+1)
    const [id,a,b]=p.context[check.id-1]
    const blocked=pieces[a]===pieces[b]
    assert.deepEqual([check.kind,check.pos,check.accepted],['check',t/2,used])
    if(!blocked){
      assert.equal(id,p.kruskal.order[used++][0])
      const from=pieces[b],to=pieces[a]
      for(let j=1;j<pieces.length;j++)if(pieces[j]===from)pieces[j]=to
    }
    assert.deepEqual([result.kind,result.id,result.accepted,result.pool],[blocked?'skip':'merge',id,used,t/2-used])
  }
  assert.equal(used,p.n-p.groups)
  return index
}
test('Replay retains earlier Prim candidates, skips a Kruskal cycle and stops before the suffix',async()=>{
  const p=await request('open/classic')
  const index=verifyDecisions(p)
  assert.deepEqual([...index.primId],[5,3,6,2])
  assert.deepEqual([...index.ranked],[5,2,3,1,6,4])
  assert.deepEqual([...index.acceptedAt],[0,1,2,4])
  assert.equal(index.inherited[1],1)
  assert.deepEqual([...index.source],[1,2,3,4])
  const clock=timeline(index,'prim')
  assert.equal(clock.endTicks,20)
  assert.deepEqual([19,20].map(t=>frameAt(clock,t).node),[5,5])
  await request('close',{sid:p.sid})
})
test('Replay respects components, parallel edges, equal and signed weights, loops and streamed input',async()=>{
  const csv='\ufeff 8,9\r\n2,1,2\r\n3,2,+5\r\n3,1,5\r\n6,5,-7\r\n5,6,-7\r\n5,5,-11\r\n6,8,0\r\n5,8,3\r\n3,3,0'
  const p=await request('open/upload',csv)
  const a=verifyDecisions(p)
  const b=indexReplay({...p,context:[]},await fullInput(new Blob([csv]),p.n,p.m))
  assert.deepEqual(a,b)
  await request('close',{sid:p.sid})
})

test('The console source is unchanged', async()=>{
  const original=await readFile(new URL('../cpp/CityPipe.cpp',import.meta.url))
  assert.equal(createHash('sha256').update(original).digest('hex'),'8e0038733ca93a84723e30322320c404e3cff3f952fa3581436e9fb567c6e817')
})
test('Self-loop-only inputs show every inspection while accepting zero pipes',async()=>{
  const p=await request('open/upload','4,3\n3,3,-5\n1,1,4\n1,1,4\n')
  const table=indexReplay(p)
  assert.equal(table.source.length,0)
  const prim=timeline(table,'prim'),kruskal=timeline(table,'kruskal')
  assert.deepEqual([prim.endTicks,kruskal.endTicks],[6,7])
  assert.equal(frameAt(prim,0).node,1)
  assert.deepEqual(Array.from({length:6},(_,j)=>frameAt(prim,j+1).id),[3,3,2,2,1,1])
  for(const i of [1,2,3]){
    const step=frameAt(kruskal,2*i+1)
    assert.deepEqual([step.kind,step.id,step.accepted,step.pool],['skip',i,0,i])
  }
  await request('close',{sid:p.sid})
})
test('Both clocks keep every accepted prefix in sync, including the end of disconnected components',async()=>{
  for(const name of ['classic','loops','bay','ridge','islands']){
    const p=await request('open/'+name)
    const file=p.context.length===p.m?null:new Blob([await readFile(new URL('../data/'+name+'.csv',import.meta.url))])
    const lookup=indexReplay(p,file?await fullInput(file,p.n,p.m):undefined)
    for(const algorithm of ['prim','kruskal']){
      const track=timeline(lookup,algorithm)
      const plan=p[algorithm].order
      const rate=advancePlan(0,1,plan.length)
      const span=Math.min(32,Math.max(5,3.2+plan.length*.015))
      assert.equal(rate,plan.length/span)
      for(let k=1;k<=plan.length;k++){
        const at=k/rate
        const normal=advancePlan(0,at,plan.length)
        assert.ok(Math.abs(normal-k)<1e-8)
        assert.equal(Math.floor(advancePlan(0,at-1e-6,plan.length)),k-1)
        assert.ok(Math.abs(advancePlan(k-1,.5/rate,plan.length)-(k-.5))<1e-8)
        const fine=frameAt(track,track.ticks[k])
        assert.deepEqual([fine.id,fine.accepted],[plan[k-1][0],k])
        assert.equal(frameAt(track,track.ticks[k]-.01).accepted,k-1)
      }
      assert.equal(advancePlan(0,span+1,plan.length),plan.length)
      assert.equal(frameAt(track,track.endTicks).accepted,plan.length)
    }
    await request('close',{sid:p.sid})
  }
})
test('Prim and Kruskal agree on the sample bay; selected sets form acyclic forests',async()=>{
  const p=await request('open/bay')
  assert.deepEqual([p.n,p.m,p.groups,p.prim.order.length,p.kruskal.order.length],[1200,14400,1,1199,1199])
  assert.equal(p.prim.weight,p.kruskal.weight)
  assert.equal(p.locations.length,p.n)
  for(const result of [p.prim,p.kruskal]){
    assert.equal(result.order.reduce((s,e)=>s+e[3],0),result.weight)
    const labels=Array.from({length:p.n},(_,i)=>i)
    for(const [id,a,b] of result.order){
      assert.deepEqual(p.context[id-1],[id,a,b,p.context[id-1][3]])
      const u=labels[a-1],v=labels[b-1]
      assert.notEqual(u,v)
      for(let j=0;j<p.n;j++)if(labels[j]===v)labels[j]=u
    }
  }
  const first=p.prim.order[0]
  const incident=await cut(p.sid,first[0],0)
  const alternatives=p.context.filter(([id,a,b])=>id!==first[0]&&incident.sides[a-1]!==incident.sides[b-1])
  assert.equal(incident.optionCount,alternatives.length)
  assert.equal(incident.replacement[3],Math.min(...alternatives.map(e=>e[3])))
  assert.equal(incident.weight,p.prim.weight-first[3]+incident.replacement[3])
  await request('close',{sid:p.sid})
})

test('Four nodes: cumulative failures, no repair, invalid pipe, reset and stale requests',async()=>{
  const p=await request('open/tiny')
  const {sid}=p
  assert.deepEqual([p.prim.weight,p.kruskal.weight],[6,6])
  assert.deepEqual(p.prim.order.map(e=>e[0]),[1,2,3])
  assert.deepEqual(p.kruskal.order.map(e=>e[0]),[2,3,1])
  await cut(sid,5,0,'kruskal',409)
  await cut(sid,4,0,'prim',409)
  const a=await cut(sid,2,0)
  assert.deepEqual(a.replacement,[5,1,3,4])
  assert.equal(a.weight,9)
  assert.equal(a.optionCount,2)
  assert.equal(a.groups,1)
  assert.equal(a.sides,'1122')
  await cut(sid,5,0,'prim',409)
  await cut(sid,5,1,'kruskal',409)
  const b=await cut(sid,5,1)
  assert.deepEqual([b.replacement[0],b.weight],[4,15])
  const c=await cut(sid,4,2)
  assert.deepEqual([c.replacement,c.weight,c.optionCount,c.groups],[null,5,0,2])
  const reset=await request('reset',{sid,rev:3})
  const d=await cut(sid,2,reset.rev,'kruskal')
  assert.deepEqual([d.weight,d.replacement[0]],[9,5])
  await request('close',{sid})
  await cut(sid,2,d.rev,'kruskal',410)
})
test('Disconnected input retains isolated nodes and never joins unrelated regions', async()=>{
  const p=await request('open/upload','\ufeff7,5\r\n1,2,1\r\n2,3,2\r\n1,3,3\r\n4,5,8\r\n6,6,-1\r\n')
  assert.deepEqual([p.groups,p.prim.weight,p.kruskal.weight,p.prim.order.length],[4,11,11,3])
  const a=await cut(p.sid,2,0)
  assert.deepEqual([a.groups,a.replacement[0],a.weight,a.sides],[4,3,12,'1120000'])
  const b=await cut(p.sid,4,1)
  assert.deepEqual([b.groups,b.replacement,b.weight],[5,null,4])
  await request('close',{sid:p.sid})
})
test('Duplicate edges, negative weights, equal-cost replacements, 64-bit totals',async()=>{
  const p=await request('open/upload','5,6\n1,2,-2\n1,2,-2\n2,3,2000000000\n3,4,2000000000\n4,5,7\n1,1,-3')
  assert.equal(p.prim.weight,4000000005)
  const a=await cut(p.sid,1,0,'kruskal')
  assert.deepEqual([a.replacement[0],a.weight],[2,4000000005])
  await request('close',{sid:p.sid})
  const q=await request('open/upload','1,0\n')
  assert.deepEqual([q.n,q.m,q.prim.weight,q.groups],[1,0,0,1])
  await request('close',{sid:q.sid})
})
test('Parallel tabs and racing double clicks are isolated',async()=>{
  const [a,b]=await Promise.all([request('open/tiny'),request('open/tiny')])
  const rs=await Promise.all([1,2].map(()=>fetch(url+'api/break',{method:'POST',body:JSON.stringify({sid:a.sid,algorithm:'prim',rev:0,id:2})})))
  assert.deepEqual(rs.map(r=>r.status).sort(),[200,409])
  assert.equal((await cut(b.sid,2,0)).weight,9)
  await request('close',{sid:a.sid})
  await request('close',{sid:b.sid})
})
test('Malformed CSV, extra rows and invalid commands are rejected',async()=>{
  for(const invalid of ['1,2\n','1000001,0','n,m\n1,2,3','1,3000001','3,1\n2,4,3\n','2,0\n1,1,1','2,1\n1,2,5.5']){
    await request('open/upload',invalid,422)
  }
  await request('open/unknown','',404)
  const r=await fetch(url+'api/open/tiny',{method:'POST',headers:{Origin:'http://external.example'}})
  assert.equal(r.status,403)
  const p=await request('open/tiny')
  await cut(p.sid,-1,0,'prim',400)
  await cut(p.sid,1,0,'other',400)
  await request('close',{sid:p.sid})
})

test('Every cumulative swap matches an independent replan of the surviving input (test only)',async()=>{
  let seed=1216
  const rnd=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n}
  for(let trial=0;trial<10;trial++){
    const n=10+trial*2,selected=trial%2?'prim':'kruskal'
    const edges=Array.from({length:n*3},()=>[rnd(n)+1,rnd(n)+1,rnd(32)-8])
    const broken=new Set()
    const csv=()=>{
      const survivors=edges.filter((_,i)=>!broken.has(i+1))
      return [n+','+survivors.length,...survivors.map(e=>e.join(','))].join('\n')
    }
    const p=await request('open/upload',csv())
    verifyDecisions(p)
    let live=p[selected].order
    for(let j=0;j<6&&live.length;j++){
      const id=live[rnd(live.length)][0]
      broken.add(id)
      const step=await cut(p.sid,id,j,selected)
      const reference=await request('open/upload',csv())
      assert.deepEqual([step.weight,step.groups],[reference.prim.weight,reference.groups])
      live=live.filter(e=>e[0]!==id)
      if(step.replacement)live.push(step.replacement)
      assert.ok(live.every(e=>!broken.has(e[0])))
      assert.equal(live.length,n-step.groups)
      assert.equal(live.reduce((v,e)=>v+e[3],0),step.weight)
      await request('close',{sid:reference.sid})
    }
    await request('close',{sid:p.sid})
  }
})

test('Six presets increase in both dimensions. Two districts show path compression and have no bridge pipes',async()=>{
  assert.deepEqual(scenes.map(s=>[s.n,s.m]),[[4,5],[24,38],[450,2700],[1200,14400],[30000,180000],[1000000,3000000]])
  const pair=await request('open/loops')
  assert.deepEqual([pair.n,pair.m,pair.groups,pair.prim.weight,pair.kruskal.weight],[24,38,2,295,295])
  assert.deepEqual(pair.roots.slice(0,12),Array(12).fill(pair.roots[0]))
  assert.deepEqual(pair.roots.slice(12),Array(12).fill(pair.roots[12]))
  assert.notEqual(pair.roots[0],pair.roots[12])
  assert.ok(pair.context.every(([,a,b])=>(a<=12)===(b<=12)))
  assert.deepEqual(pair.sortedPath,{at:11,chain:[5,2,3]})
  const index=indexReplay(pair)
  const check=frameAt(timeline(index,'kruskal'),2*pair.sortedPath.at)
  assert.deepEqual([check.id,check.kind,check.k],[4,'check',10])
  assert.equal(labels(pair).plan.root(5,check.k),3)
  const ids=order=>order.map(e=>e[0]).sort((a,b)=>a-b)
  assert.deepEqual(ids(pair.prim.order),ids(pair.kruskal.order))
  let rev=0
  for(const [id,a,b,w] of pair.prim.order){
    const failed=await cut(pair.sid,id,rev)
    assert.equal(failed.groups,2,'single cut must be repairable for pipe #'+id)
    assert.ok(failed.optionCount>0&&failed.replacement)
    const [,u,v,newWeight]=failed.replacement
    assert.equal(a<=12,u<=12)
    assert.equal(b<=12,v<=12)
    assert.equal(failed.sideCounts[0]+failed.sideCounts[1],12)
    assert.equal(failed.weight,295-w+newWeight)
    rev=(await request('reset',{sid:pair.sid,rev:failed.rev})).rev
  }
  await request('close',{sid:pair.sid})
})
test('Opening and Kruskal membership follow separate recorded unions in either seek direction',async()=>{
  for(const scene of ['tiny','loops','classic','islands','bay']){
    const p=await request('open/'+scene)
    const index=indexReplay(p)
    const tracks=labels(p)
    const kruskal=timeline(index,'kruskal')
    const prim=timeline(index,'prim')
    const pre=previewAt(prim,.96)
    assert.equal(pre.kind,'compare')
    assert.equal(pre.node,index.source[0])
    assert.equal(pre.id,p.prim.order[0][0])
    assert.ok(frontier(pre).includes(pre.id))
    assert.equal(previewAt(kruskal,.5).kind,'sort')
    assert.equal(previewAt(prim,1),null)
    assert.equal(previewAt(kruskal,1),null)
    assert.equal(p.initialJoins.length,p.sortedJoins.length)
    assert.equal(p.initialJoins.length,3*(p.n-p.groups))
    let restarts=0
    for(let k=0;k<index.source.length;k++){
      const v=frameAt(prim,prim.ticks[k+1]-1)
      if(beginsComponent(v))restarts++
      assert.ok(frontier(v).includes(v.id))
      const [id,a,b]=p.kruskal.order[k]
      assert.equal(p.sortedJoins[3*k],id)
      assert.notEqual(tracks.plan.root(a,k),tracks.plan.root(b,k))
      assert.equal(tracks.plan.root(a,k+1),tracks.plan.root(b,k+1))
    }
    assert.equal(restarts,p.groups)
    assert.equal(index.restarts.length,p.groups-1)
    assert.equal(componentWave(index,0),null)
    for(const k of index.restarts){
      assert.equal(componentWave(index,k-.1),null)
      assert.deepEqual(componentWave(index,k),{node:index.source[k],part:0})
      assert.ok(componentWave(index,k+.1).part>0)
    }
    assert.equal(componentWave(index,index.source.length),null)
    for(const t of [0,.1,.2,.3,.45,.65,.78,.86,1,.8,.57,0]){
      const s=opening(p,t)
      let count=0
      while(3*count<p.initialJoins.length&&p.initialJoins[3*count]<=s.examined)count++
      assert.equal(s.rank,count)
      assert.equal(p.n-count,s.groups)
      const unique=new Set()
      for(let id=1;id<=p.n;id++)unique.add(tracks.input.root(id,count))
      assert.equal(unique.size,s.groups)
      if(t===1)assert.deepEqual([s.nodes,s.pipes,s.examined,s.groups],[p.n,p.m,p.m,p.groups])
    }
    if(scene==='bay'){
      const e=await cut(p.sid,13428,0)
      assert.deepEqual([e.sideCounts,e.replacement,e.optionCount,e.weight],[[535,665],e.options[0],855,32628])
      assert.equal(e.replacement[0],4534)
      assert.ok(e.options.every((edge,i)=>i===0||e.options[i-1][3]<edge[3]||
        e.options[i-1][3]===edge[3]&&e.options[i-1][0]<edge[0]))
      const r=new Regions({study:p,points:p.locations,edges:replaceEdge(p.prim.order,13428,e.replacement),
        event:e,clusters:e.roots,algorithm:'prim'})
      assert.equal(r.delay(e.failed[1]),0)
      assert.equal(r.delay(e.failed[2]),0)
      for(let i=1;i<=p.n;i++)assert.ok(r.delay(i)>=0&&r.delay(i)<=1)
    }
    await request('close',{sid:p.sid})
  }
})

test('Search ranks exact visible pipes first, supports padded IDs and enforces the result limit',()=>{
  const items=[[15,1,5,3],[150,4,3,6],[302,7,15,4],[5,3,2,2]]
  const find=(term,visible=4,limit=50)=>searchEdges(items,visible,term,limit).map(e=>e[0])
  assert.deepEqual(find('#0005'),[5,15])
  assert.deepEqual(find('5',4,2),[5,15])
  assert.deepEqual(find('5',3),[15,150])
  assert.deepEqual(find('15'),[15,150,302])
  assert.deepEqual(find(''),[15,150,302,5])
  assert.deepEqual(find('管道'),[])
})

test('Full 1M-node / 3M-pipe preset streams both orders, every weight, all joins and a real repair',async()=>{
  const p=await request('open/aurora')
  try{
    assert.deepEqual([p.n,p.m,p.packed,p.groups],[1000000,3000000,1,1])
    const r=await fetch(url+'api/packet',{method:'POST',body:JSON.stringify({sid:p.sid})})
    assert.equal(r.status,200)
    const coords=await (await fetch(url+'samples/aurora.f32')).arrayBuffer()
    const packet=await r.arrayBuffer()
    assert.throws(()=>decodeStudy(p,new ArrayBuffer(4),coords),/不完整/)
    decodeStudy(p,packet,coords)
    assert.equal(p.locations.length,1000000)
    assert.equal(p.initialJoins.length,2999997)
    assert.equal(p.sortedJoins.length,2999997)
    await request('packet',{sid:p.sid},404)
    const {a,b,w}=p.prim.order.pipes
    assert.equal(w.length,3000001)
    for(const plan of [p.prim,p.kruskal]){
      assert.equal(plan.order.length,999999)
      let sum=0
      const seen=new Uint8Array(p.m+1)
      for(let i=0;i<plan.order.length;i++){
        const id=plan.order.ids[i]
        assert.ok(id>0&&id<=p.m&&!seen[id])
        seen[id]=1
        sum+=weightAt(plan.order,i)
        if(plan===p.kruskal)assert.equal(p.sortedJoins[3*i],id)
      }
      assert.equal(sum,12819620)
      assert.equal(sum,plan.weight)
    }
    assert.equal(searchEdges(p.prim.order,999999,'#1306941')[0][0],1306941)
    assert.equal(searchEdges(p.prim.order,999999,'3300940').length,0)
    const index=indexReplay(p)
    for(const k of ['prim','kruskal']){
      const t=timeline(index,k)
      for(const i of [0,1000,543210,999998]){
        const item=frameAt(t,t.ticks[i+1])
        assert.deepEqual([item.id,item.accepted],[edgeAt(p[k].order,i)[0],i+1])
      }
    }
    const fault=await cut(p.sid,1306941,0)
    assert.deepEqual([fault.sideCounts,fault.optionCount,fault.weight],[[300,999700],18,12819625])
    assert.deepEqual(fault.replacement,[2650216,1001,1004,13])
    let best=Infinity,count=0
    for(let id=1;id<=p.m;id++)if(id!==1306941&&fault.sides[a[id]-1]!==fault.sides[b[id]-1]){
      count++;best=Math.min(best,w[id])
    }
    assert.equal(fault.optionCount,count)
    assert.equal(best,fault.replacement[3])
    const renewed=replaceEdge(p.prim.order,1306941,fault.replacement)
    assert.equal(renewed.ids.indexOf(1306941),-1)
    assert.equal(renewed.ids.at(-1),2650216)
    assert.equal(p.prim.order.ids.includes(1306941),true)
  } finally{await request('close',{sid:p.sid})}
})
