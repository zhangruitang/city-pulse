import type {Edge,Site,Study} from './model'
import type {Pipes} from './replay'

export type PackedOrder={ids:Uint32Array,pipes:Pipes,length:number}
export type Order=Edge[]|PackedOrder
export type Sites=Site[]|{coordinates:Float32Array,length:number}
export type Ids=number[]|Uint32Array

export function siteAt(list:Sites,i:number):Site{
  if(Array.isArray(list))return list[i]
  const p=list.coordinates,k=4*i
  return [p[k],p[k+1],p[k+2],p[k+3]]
}
export function tierAt(list:Sites,i:number){
  return Array.isArray(list)?list[i][3]:list.coordinates[4*i+3]
}
export function edgeAt(list:Order,i:number):Edge {
  if(Array.isArray(list))return list[i]
  const id=list.ids[i],{a,b,w}=list.pipes
  return [id,a[id],b[id],w[id]]
}
export function weightAt(list:Order,i:number){
  return Array.isArray(list)?list[i][3]:list.pipes.w[list.ids[i]]
}
// Search the packed columns in place. Materialise only the rows to be drawn.
// Exact pipe matches take priority over substring and endpoint matches.
export function searchEdges(list:Order,visible:number,query:string,limit=50):Edge[]{
  const term=query.trim().replace(/^#/,'')
  const n=Math.min(list.length,visible),result:Edge[]=[]
  if(!/^\d*$/.test(term)||!n||limit<1)return result
  const target=Number(term)
  if(!Number.isSafeInteger(target))return result
  const simple=Array.isArray(list)
  const exact=target&&target<=3000000?(simple?list.findIndex(e=>e[0]===target):list.ids.subarray(0,n).indexOf(target)):-1
  if(exact>=0&&exact<n)result.push(edgeAt(list,exact))
  const factor=10**term.length,min=factor/10
  for(let i=0;i<n&&result.length<limit;i++){
    if(i===exact)continue
    const id=simple?list[i][0]:list.ids[i]
    let match=!term||(simple?list[i][1]===target||list[i][2]===target:list.pipes.a[id]===target||list.pipes.b[id]===target)
    for(let v=id;!match&&v>=min;v=Math.floor(v/10))match=v%factor===target
    if(match)result.push(edgeAt(list,i))
  }
  return result
}
export function replaceEdge(list:Order,failed:number,replacement:Edge|null):Order{
  if(Array.isArray(list)){
    const copy=list.filter(e=>e[0]!==failed)
    if(replacement)copy.push(replacement)
    return copy
  }
  const index=list.ids.indexOf(failed)
  if(index<0)throw Error('当前方案中找不到断管')
  const length=list.length-Number(!replacement)
  const ids=new Uint32Array(length)
  ids.set(list.ids.subarray(0,index))
  ids.set(list.ids.subarray(index+1),index)
  if(replacement)ids[length-1]=replacement[0]
  return {ids,pipes:list.pipes,length}
}

// The binary stream is private to the browser session. Signed weights share
// one buffer with 1-based unsigned IDs. Never materialise a list of 3M rows.
export function decodeStudy(study:Study,packet:ArrayBuffer,positions?:ArrayBuffer){
  const n=study.n, m=study.m, size=n-study.groups
  if(packet.byteLength!==4*(8*size+n+3*(m+1)) || positions&&positions.byteLength!==16*n)
    throw Error('本机传输的管网数据不完整')
  let offset=0
  function column(count:number){
    const values=new Uint32Array(packet,offset,count)
    offset+=count*4
    return values
  }
  const prim=column(size),kruskal=column(size)
  study.roots=column(n)
  study.initialJoins=column(3*size)
  study.sortedJoins=column(3*size)
  const pipes:Pipes={
    a:new Int32Array(packet,offset,m+1),
    b:new Int32Array(packet,offset+4*(m+1),m+1),
    w:new Int32Array(packet,offset+8*(m+1),m+1)
  }
  study.prim.order={ids:prim,pipes,length:size}
  study.kruskal.order={ids:kruskal,pipes,length:size}
  if(positions)study.locations={coordinates:new Float32Array(positions),length:n}
}
export async function receiveStudy(study:Study,scene:string){
  if(!study.packed)return
  const get=async(url:string,init?:RequestInit)=>{
    const r=await fetch(url,init)
    if(!r.ok)throw Error('未能载入完整管网，请重新选择场景')
    return r.arrayBuffer()
  }
  const [packet,xyz]=await Promise.all([
    get('/api/packet',{method:'POST',body:JSON.stringify({sid:study.sid})}),
    scene==='aurora'?get('/samples/aurora.f32'):undefined
  ])
  decodeStudy(study,packet,xyz)
}

// Compact adjacency for layout and centrality of the ALREADY selected
// forest. CSR avoids a million child arrays and recursion on very long paths.
export function endpoints(order:Order){
  const ends=new Uint32Array(order.length*2)
  for(let i=0;i<order.length;i++){
    if(Array.isArray(order)){
      ends[2*i]=order[i][1]-1;ends[2*i+1]=order[i][2]-1
    }else{
      const id=order.ids[i]
      ends[2*i]=order.pipes.a[id]-1;ends[2*i+1]=order.pipes.b[id]-1
    }
  }
  return ends
}

function forest(n:number,ends:Uint32Array){
  const offset=new Uint32Array(n+1)
  for(const u of ends)offset[u+1]++
  for(let i=1;i<=n;i++)offset[i]+=offset[i-1]
  const cursor=offset.slice(),neighbors=new Uint32Array(ends.length)
  for(let i=0;i<ends.length;i++)neighbors[cursor[ends[i]]++]=ends[i^1]
  const parent=new Int32Array(n).fill(-2),order=new Uint32Array(n)
  const size=new Uint32Array(n).fill(1)
  let length=0
  for(let i=0;i<n;i++){
    if(parent[i]!==-2)continue
    let head=length
    order[length++]=i;parent[i]=-1
    for(;head<length;head++){
      const u=order[head]
      for(let k=offset[u];k<offset[u+1];k++){
        const v=neighbors[k]
        if(parent[v]===-2){parent[v]=u;order[length++]=v}
      }
    }
  }
  for(let j=n-1;j>=0;j--){
    const u=order[j]
    if(parent[u]!==-1)size[parent[u]]+=size[u]
  }
  return {size,order,parent,offset,neighbors}
}

export function packedFractions(n:number,ends:Uint32Array){
  const scores=new Float64Array(n)
  if(n<=2)return scores
  const {size,order,parent,offset,neighbors}=forest(n,ends)
  const pairs=(n-1)*(n-2)/2
  let total=0
  for(const u of order){
    if(parent[u]===-1)total=size[u]
    let seen=total-size[u],through=0
    for(let k=offset[u];k<offset[u+1];k++){
      const child=neighbors[k]
      if(child===parent[u])continue
      through+=size[child]*seen
      seen+=size[child]
    }
    scores[u]=through/pairs
  }
  return scores
}

// CSV imports have no geography. Allocate an angular sector per subtree,
// with depth coiled gently for long paths and independent islands in a grid.
export function packedLayout(n:number,edges:Order):Sites{
  const {size,order,parent,offset}=forest(n,endpoints(edges))
  const count=n-edges.length,cols=count===1?1:Math.ceil(Math.sqrt(count*1.45)),rows=Math.ceil(count/cols)
  const depth=new Uint32Array(n),max=new Uint32Array(n),begin=new Uint32Array(n)
  const coordinates=new Float32Array(4*n)
  let root=0
  for(const u of order){
    if(parent[u]===-1){root=u;continue}
    const p=parent[u]
    depth[u]=depth[p]+1
    max[root]=Math.max(max[root],depth[u])
    begin[u]=begin[p]+1;begin[p]+=size[u]
  }
  let block=-1,ox=0,oz=0
  for(const u of order){
    if(parent[u]===-1){
      root=u;block++
      ox=((block%cols+.5)/cols-.5)*205
      oz=((Math.floor(block/cols)+.5)/rows-.5)*126
    }
    const t=depth[u]/Math.max(1,max[root])
    const a=(begin[u]+1-.5*size[u])/size[root]*2*Math.PI+block*1.4+t*Math.min(100,.3+max[root]/250)
    const r=Math.pow(t,.65)
    coordinates[4*u]=ox+Math.cos(a)*r*98/cols
    coordinates[4*u+1]=Math.sin(a*3+t*8)*Math.min(7,28/rows)+1.5
    coordinates[4*u+2]=oz+Math.sin(a)*r*59/rows
    coordinates[4*u+3]=offset[u+1]-offset[u]>3?2:1
  }
  return {coordinates,length:n}
}
