import {edgeAt} from './packed.ts'
import type { Algorithm, Edge, Study } from './model'

// An index for looking up the decisions that preceded each C++ result.
// It never builds a tree, changes the selected order or decides a tie.
export type ReplayInput = Pick<Study,'n'|'m'|'prim'|'kruskal'|'context'>
export type Pipes = { a:Int32Array, b:Int32Array, w:Int32Array }
export const retainedLimit=12
export const historyWidth=(size:number)=>size>100000?5:retainedLimit
export type ReplayIndex = Pipes & {
  ranked:Uint32Array, acceptedAt:Uint32Array,
  source:Uint32Array, arrival:Uint32Array, offset:Uint32Array, adjacency:Uint32Array,
  eligible:Uint32Array, previous:Uint32Array, retained:Uint32Array, inherited:Uint8Array,
  restarts:Uint32Array, primId:Uint32Array, scanStart:Uint32Array, terminalEnd:Uint32Array, terminalNode:Uint32Array
}
function pipes(m:number):Pipes {
  return {a:new Int32Array(m+1),b:new Int32Array(m+1),w:new Int32Array(m+1)}
}

// Small graphs already arrive in full. For a sampled upload, read the user's
// validated File locally in the worker. Never infer candidates from the view.
export async function fullInput(file:Blob,n:number,m:number):Promise<Pipes> {
  const table=pipes(m)
  const columns=[table.a,table.b,table.w]
  const stream=file.stream().getReader()
  let id=0,num=0,sign=1,field=-2,hasDigit=false
  function emit(){
    if(!hasDigit)return
    const value=sign*num
    if(field<0){
      if(value!==(field===-2?n:m))throw Error('规模不一致')
    }else{
      if(field===0)id++
      columns[field][id]=value
    }
    field=field===2?0:field+1
    sign=1;num=0;hasDigit=false
  }
  try {
    for(;;){
      const {done,value}=await stream.read()
      if(done)break
      for(let i=0;i<value.length;i++){
        const v=value[i]
        if(v>=48&&v<=57){hasDigit=true;num=num*10+(v-48)}
        else if(v===45)sign=-1
        else emit()
      }
    }
    emit()
  }finally{stream.releaseLock()}
  if(id!==m||field!==0)throw Error('候选边数据不完整')
  return table
}

export function edgeOf(p:Pipes,id:number,from=0):Edge {
  return from===p.b[id]?[id,p.b[id],p.a[id],p.w[id]]:[id,p.a[id],p.b[id],p.w[id]]
}

export function indexReplay(input:ReplayInput,full?:Pipes):ReplayIndex {
  const {n,m,context,prim,kruskal}=input
  const size=prim.order.length
  if(!Array.isArray(prim.order))full=prim.order.pipes
  if(!full && context.length!==m)throw Error('缺少完整候选边')
  const t=full??pipes(m)
  const {a,b,w}=t
  if(!full)for(const e of context){
    const id=e[0]
    a[id]=e[1];b[id]=e[2];w[id]=e[3]
  }
  // Kruskal: assign positions to the actual C++ selections. Everything
  // examined between two such positions was rejected. The suffix is unexamined.
  const ranked=new Uint32Array(m)
  const offset=new Uint32Array(n+2)
  for(let id=1;id<=m;id++){
    ranked[id-1]=id
    offset[a[id]+1]++;offset[b[id]+1]++
  }
  if(m>100000 && m<4194304){
    // An exact key: 31 signed magnitude bits and 22 bits for the input ID.
    // Native numeric sort avoids millions of JS callbacks on the worker.
    const keys=new Float64Array(m)
    for(let i=0;i<m;i++)keys[i]=w[i+1]*4194304+i+1
    keys.sort()
    for(let i=0;i<m;i++)ranked[i]=keys[i]&4194303
  }else ranked.sort((x,y)=>w[x]-w[y]||x-y)
  const acceptedAt=new Uint32Array(size)
  let k=0
  const ids=Array.isArray(kruskal.order)?null:kruskal.order.ids
  for(let i=0;i<m&&k<size;i++){
    if(ranked[i]===(ids?ids[k]:edgeAt(kruskal.order,k)[0]))acceptedAt[k++]=i
  }
  if(k!==size)throw Error('排序与选边序列不一致')

  // Prim: adjacency is prepended by addDirectedEdge, hence reverse file order.
  for(let i=1;i<offset.length;i++)offset[i]+=offset[i-1]
  const cursor=offset.slice(),adjacency=new Uint32Array(2*m)
  for(let id=m;id>0;id--){
    adjacency[cursor[a[id]]++]=id
    adjacency[cursor[b[id]]++]=id
  }
  const source=new Uint32Array(size),arrival=new Uint32Array(n+1).fill(size+1)
  const primId=new Uint32Array(size)
  const restarts=new Uint32Array(Math.max(0,n-size-1))
  let last=0,components=0
  for(let i=0;i<size;i++){
    const [id,x,y]=edgeAt(prim.order,i)
    primId[i]=id
    if(arrival[x]>i&&arrival[y]>i){
      // New component: the console starts it at its smallest vertex.
      if(i>0)restarts[components++]=i
      last=Math.min(x,y)
      arrival[last]=i
    }
    source[i]=last
    last=arrival[x]<=i?y:x
    arrival[last]=i+1
  }

  // The cut changes only at a visit. Keep exact counts and small, stable
  // samples for the overlay, even when hundreds of thousands of edges cross it.
  const eligible=new Uint32Array(2*m),previous=new Uint32Array(size)
  const width=historyWidth(size)
  const retained=new Uint32Array(size*width),inherited=new Uint8Array(size)
  const active=new Uint32Array(m+1),slot=new Uint32Array(m+1)
  let count=0
  for(let i=0;i<size;i++){
    const v=source[i],start=offset[v],end=offset[v+1]
    if(i&&a[primId[i-1]]!==v&&b[primId[i-1]]!==v)count=0
    for(let j=start;j<end;j++){
      const id=adjacency[j],pos=slot[id]
      if(!pos)continue
      const tail=active[count--]
      active[pos]=tail;slot[tail]=pos;slot[id]=0
    }
    previous[i]=count
    const selected=primId[i]
    inherited[i]=Number(slot[selected]>0)
    const cap=Math.min(count,width)
    for(let j=0;j<cap;j++)retained[i*width+j]=active[1+Math.floor(j*count/cap)]
    for(let j=start;j<end;j++){
      const id=adjacency[j]
      if(arrival[a[id]===v?b[id]:a[id]]>i){
        active[++count]=id
        slot[id]=count
      }
      eligible[j]=count
    }
    if(!slot[selected])throw Error('缺少当前选边')
  }
  // Each component still has a final visit after its last accepted edge.
  // These scans (including self-loops on singleton components) do not
  // generate a choice. Keep them on the detailed clock, in C++ visit order.
  const scanStart=new Uint32Array(size)
  const terminalEnd=new Uint32Array(n-size),terminalNode=new Uint32Array(n-size)
  const degree=(v:number)=>offset[v+1]-offset[v]
  let clock=0,next=0,tail=0
  for(let root=1;root<=n;root++){
    if(arrival[root]<=size&&root!==source[next])continue
    let v=root
    while(next<size&&v===source[next]){
      scanStart[next]=clock
      clock+=degree(v)+2
      const chosen=primId[next++],x=a[chosen],y=b[chosen]
      v=arrival[x]===next?x:y
    }
    clock+=degree(v)
    terminalEnd[tail]=clock
    terminalNode[tail++]=v
  }
  if(next!==size||clock!==2*m+2*size||tail!==n-size)throw Error('邻接表遍历次数不一致')
  return {...t,ranked,acceptedAt,source,arrival,offset,adjacency,eligible,previous,retained,inherited,primId,
    restarts:restarts.subarray(0,components),
    scanStart,terminalEnd,terminalNode}
}

// Keep fractional progress so the renderer can grow one pipe continuously.
// The same rate applies at every point, independent of the decision index.
export function advancePlan(progress:number,seconds:number,total:number){
  const span=Math.min(32,Math.max(5,3.2+total*.015))
  return Math.min(total,progress+seconds*total/span)
}

// The start of a new nontrivial Prim component on the ordinary clock is a
// visual cue only. It cannot affect either elapsed time or the selection.
export function componentWave(p:ReplayIndex,progress:number){
  const starts=p.restarts
  if(!starts.length||progress<starts[0])return null
  let low=0,high=starts.length-1
  while(low<high){
    const mid=(low+high+1)>>>1
    if(starts[mid]>progress)high=mid-1
    else low=mid
  }
  const k=starts[low]
  const span=Math.min(advancePlan(0,.94,p.source.length),(starts[low+1]??p.source.length)-k)
  const part=(progress-k)/Math.max(.01,span)
  return part<1?{node:p.source[k],part}:null
}

export type Timeline={
  index:ReplayIndex, algorithm:Algorithm, ticks:Uint32Array, endTicks:number
}
export function timeline(index:ReplayIndex,algorithm:Algorithm):Timeline {
  const isPrim=algorithm==='prim'
  const {source,offset,acceptedAt}=index
  const n=source.length
  const ticks=new Uint32Array(n+1)
  if(!isPrim)ticks[0]=1
  for(let i=0;i<n;i++){
    ticks[i+1]=isPrim?index.scanStart[i]+offset[source[i]+1]-offset[source[i]]+2:1+2*(acceptedAt[i]+1)
  }
  const endTicks=isPrim?index.terminalEnd.at(-1)!:n?ticks[n]:1+2*index.ranked.length
  return {index,algorithm,ticks,endTicks}
}

export type Moment = 'sort'|'start'|'scan'|'compare'|'check'|'skip'|'merge'|'grow'
export interface Action {
  lead?:number        // normal playback, one brief preparation before growth
  kind:Moment
  k:number             // zero-based target selection
  part:number          // phase within the current action
  id:number
  pos:number           // number of inspected neighbours / current rank (one-based)
  accepted:number      // number of completed edges
  node:number          // current Prim visit, 0 for Kruskal
  pool:number          // eligible frontier size / count rejected
  blocked:boolean
  index:ReplayIndex
  algorithm:Algorithm
}
export const clamp=(x:number)=>Math.min(1,Math.max(0,x))
export function sortingId(action:Action|null,part=action?.part??0){
  if(!action||action.kind!=='sort'||part<=0||part>=1)return 0
  const ids=action.index.ranked
  return ids.length<=12?ids[Math.floor(part*ids.length)]:0
}
function firstAtLeast(values:Uint32Array,point:number) {
  let lo=0,hi=values.length-1
  while(lo<hi){
    const mid=(lo+hi)>>>1
    if(values[mid]<point)lo=mid+1
    else hi=mid
  }
  return lo
}

export function frameAt(track:Timeline,position:number):Action {
  const {index,algorithm}=track
  const {source,offset,eligible,adjacency,acceptedAt,ranked,previous,primId}=index
  const axis=track.ticks
  const at=Math.min(track.endTicks,Math.max(0,position))
  // A graph containing only self-loops still has real scans and rejections,
  // even though neither algorithm can accept a pipe.
  if(!source.length&&algorithm==='kruskal'){
    const base={k:0,node:0,index,algorithm,accepted:0,blocked:false}
    if(at<=1)return {...base,kind:'sort',part:at,id:0,pos:0,pool:0}
    const pos=Math.ceil((at-1)/2),phase=at-2*pos+1
    return {...base,kind:phase<=1?'check':'skip',part:phase<=1?phase:phase-1,id:ranked[pos-1],pos,
      pool:pos-Number(phase<=1),blocked:true}
  }
  const k=Math.max(0,firstAtLeast(axis,at)-1)
  const fullScan=algorithm==='prim'
  const startTime=fullScan?index.scanStart[k]:axis[k]
  if(fullScan&&(!source.length||(at<=startTime&&startTime>axis[k])||at>axis[axis.length-1])){
    const e=firstAtLeast(index.terminalEnd,at||1)
    const node=index.terminalNode[e],begin=offset[node]
    const swept=at+offset[node+1]-begin-index.terminalEnd[e]
    const pos=Math.ceil(swept)
    const accepted=at>axis[axis.length-1]?source.length:k
    return {k:accepted,index,algorithm,accepted,blocked:true,node,kind:pos?'scan':'start',part:pos?swept-pos+1:0,
      id:pos?adjacency[begin+pos-1]:0,pos,pool:0}
  }
  const span=axis[k+1]-startTime
  const u=clamp((at-startTime)/span)
  const accepted=k+Number(u>=1)
  const base={k,index,algorithm,accepted,blocked:false,node:algorithm==='prim'?source[k]:0}
  if(algorithm==='prim'){
    const origin=source[k],start=offset[origin],end=offset[origin+1],degree=end-start
    const winner=primId[k]
    const pool=eligible[end-1]
    if(at===0)return {...base,kind:'start',part:0,pos:0,id:0,pool:previous[k]}
    const sweep=at-startTime
    if(sweep<=degree){
      const pos=Math.max(1,Math.min(degree,Math.ceil(sweep)))
      const j=start+pos-1
      const id=adjacency[j]
      const blocked=eligible[j]===(pos===1?previous[k]:eligible[j-1])
      return {...base,kind:'scan',part:clamp(sweep-pos+1),id,pos,pool:eligible[j],blocked}
    }
    if(sweep<=degree+1)return {...base,kind:'compare',part:clamp(sweep-degree),id:winner,pos:degree,pool}
    return {...base,kind:'grow',part:clamp(sweep-degree-1),id:winner,pos:degree,pool}
  }
  if(at<=axis[0])return {...base,kind:'sort',part:at/axis[0],pos:0,id:0,pool:0}
  const first=k?acceptedAt[k-1]+1:0
  const final=acceptedAt[k]
  const local=at-axis[k]
  const rank=first+Math.ceil(local/2)-1
  const stage=local-2*(rank-first)
  const checking=stage<=1
  const part=checking?stage:stage-1
  const blocked=rank!==final
  const kind=checking?'check':blocked?'skip':'merge'
  return {...base,kind,part:clamp(part),id:ranked[rank],pos:rank+1,pool:rank-k+Number(kind==='skip'),blocked}
}

// Normal playback has a single prelude. After this the clock is exclusively
// the accepted-edge clock, even on a new island. No invisible slow steps.
export const prepSeconds=(algorithm:Algorithm)=>algorithm==='prim'?1.72:2.04
export function previewAt(track:Timeline,lead:number):Action|null {
  if(lead>=1)return null
  if(track.algorithm==='kruskal')return frameAt(track,lead)
  const p=track.index
  if(!p.source.length)return null
  const node=p.source[0],degree=p.offset[node+1]-p.offset[node]
  const sweep=clamp((lead-.09)/.62)*degree+clamp((lead-.71)/.29)
  const v=frameAt(track,p.scanStart[0]+Math.max(.000001,sweep))
  if(lead<.09)return {...v,kind:'start',id:0,part:0,pos:0,pool:0,blocked:false,lead}
  return {...v,lead}
}

export function beginsComponent(v:Action){
  if(v.algorithm!=='prim'||!v.node)return false
  const p=v.index
  if(!v.k)return true
  const previous=p.primId[v.k-1]
  return p.a[previous]!==v.node&&p.b[previous]!==v.node
}

// Bounded display of the active frontier, with the real C++ minimum retained
// at comparison. These are valid candidates, not the heap's internal layout.
export function frontier(v:Action,limit=140){
  const p=v.index,k=v.k,from=v.node
  const elected=v.kind==='compare'||v.kind==='grow'
  const ids:number[]=[]
  if(!from||p.source[k]!==from)return ids
  const winner=p.primId[k]
  const width=historyWidth(p.source.length)
  for(let j=0;j<Math.min(width,p.previous[k]);++j)ids.push(p.retained[k*width+j])
  const base=p.offset[from]
  for(let j=Math.max(0,v.pos-limit);j<v.pos;j++){
    const id=p.adjacency[base+j]
    if(p.arrival[p.a[id]===from?p.b[id]:p.a[id]]>k)ids.push(id)
  }
  if((elected||p.inherited[k])&&!ids.includes(winner))ids.unshift(winner)
  return ids
}
