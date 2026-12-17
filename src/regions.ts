import type {Study,Illustration,Frame} from './model'
import type {Ids} from './packed'
import {endpoints} from './packed.ts'

export const INTRO_SECONDS=6.2
export const CUT_SECONDS=6.8
export const CUT_AT=.18
export const REPAIRED_AT=.83
export const smooth=(x:number,a:number,b:number)=>{
  const t=Math.max(0,Math.min(1,(x-a)/(b-a)))
  return t*t*(3-2*t)
}

// Pick timestamps by successful merge rank and display the actual input
// offset of that merge. At the tail include every remaining redundant edge.
export function opening(study:Study,t:number) {
  const {n,m,initialJoins:trace}=study
  const build=smooth(t,.13,.43),merge=smooth(t,.43,.82)
  const count=trace.length/3
  const p=merge*(count+(count ? Math.max(1,Math.round(.04*count)):1))
  const rank=Math.min(count,Math.floor(p))
  const a=rank?trace[rank*3-3]:0,b=rank<count?trace[rank*3]:m
  const fraction=rank<count?p-rank:(p-rank)/Math.max(1,Math.round(.04*count))
  const examined=Math.min(m,a+Math.floor((b-a)*fraction))
  return {rank,examined,groups:n-rank,pipes:Math.floor(build*m),nodes:Math.floor(smooth(t,0,.13)*n),
    finish:smooth(t,.82,.978),build,merge}
}

// A former root can become a child just once. Follow recorded parent changes
// up to an arbitrary point in the film. This is a read-only time index, not a
// second spanning-tree calculation. It works for seeks in both directions.
export class Labels {
  private when:Uint32Array
  private next:Uint32Array
  private entered:Uint32Array
  constructor(n:number,trace:Ids){
    const when=this.when=new Uint32Array(n+1)
    const next=this.next=new Uint32Array(n+1)
    const entered=this.entered=new Uint32Array(n+1)
    for(let i=0,k=1;i<trace.length;i+=3,k++){
      const child=trace[i+1],parent=trace[i+2]
      when[child]=k;next[child]=parent
      if(!entered[child])entered[child]=k
      if(!entered[parent])entered[parent]=k
    }
  }
  root(v:number,rank:number){
    while(this.when[v]&&this.when[v]<=rank)v=this.next[v]
    return v
  }
  visible(id:number,rank:number){return this.entered[id]>0&&this.entered[id]<=rank}
}

type Traces={input:Labels,plan:Labels}
const cache=new WeakMap<Study,Traces>()
export function labels(study:Study){
  let pair=cache.get(study)
  if(!pair){
    pair={input:new Labels(study.n,study.initialJoins),plan:new Labels(study.n,study.sortedJoins)}
    cache.set(study,pair)
  }
  return pair
}

// Relative travel times inside each half of the already cut forest. The
// burst moves along retained pipes and can't jump across a geometric crossing.
function travel(view:Illustration){
  const {event,edges,points}=view
  if(!event)return null
  const n=points.length
  const ends=endpoints(edges)
  const count=ends.length-(event.replacement?2:0)
  const start=new Uint32Array(n+1)
  for(let k=0;k<count;k++)start[ends[k]+1]++
  for(let i=0;i<n;i++)start[i+1]+=start[i]
  const cursor=start.slice(),to=new Uint32Array(count),queue=new Uint32Array(n)
  for(let k=0;k<count;k++)to[cursor[ends[k]]++]=ends[k^1]
  const d=new Float32Array(n).fill(-1)
  for(const root of [event.failed[1]-1,event.failed[2]-1]){
    let tail=1
    queue[0]=root;d[root]=0
    for(let j=0;j<tail;j++){
      const u=queue[j]
      for(let k=start[u];k<start[u+1];k++){
        const v=to[k]
        if(d[v]!==-1)continue
        queue[tail++]=v;d[v]=d[u]+1
      }
    }
    const max=Math.max(1,d[queue[tail-1]])
    for(let i=0;i<tail;i++)d[queue[i]]/=max
  }
  return d
}

export const palette=['#84dbea','#2cdfff','#ffa53e','#b59bff','#4cf5bc','#ff82ac']
export class Regions {
  private trace:Traces
  private arrival:Float32Array|null
  private home:Uint8Array
  private original:Uint8Array
  private view:Illustration
  private current:Labels|null=null
  private prefix=0
  private before=-1
  private mode=-1
  private terminal=false
  readonly groups:number
  constructor(view:Illustration){
    this.view=view
    const study=view.study
    this.trace=labels(study)
    this.arrival=travel(view)
    const n=study.n
    this.groups=study.groups
    const family=(roots:Ids,count:number)=>{
      const home=new Uint8Array(n+1)
      if(count<=1)return home
      const keys=new Uint8Array(n+1)
      const colors=[2,1,3,4,5]
      let i=0
      for(let id=1;id<=n;id++){
        const root=roots[id-1]
        if(!keys[root])keys[root]=colors[i++%5]
        home[id]=keys[root]
      }
      return home
    }
    this.original=family(study.roots,study.groups)
    this.home=view.event&&view.event.groups>study.groups?family(view.clusters,view.event.groups):this.original
  }
  setPlan(view:Illustration){this.view=view}
  delay(id:number){return this.arrival?.[id-1]??0}
  advance(f:Frame) {
    const intro=f.intro<.855
    const kruskal=!intro&&this.view.algorithm==='kruskal'&&!this.view.event&&f.progress<this.view.edges.length
    const mode=intro?1:kruskal?2:0
    const prefix=intro?opening(this.view.study,f.intro).rank:kruskal?Math.floor(f.progress):0
    if(this.before===prefix&&this.mode===mode)return false
    this.mode=mode;this.before=prefix
    this.current=intro?this.trace.input:kruskal?this.trace.plan:null
    this.prefix=prefix
    this.terminal=intro&&prefix===this.view.study.n-this.groups
    return true
  }
  color(v:number){
    if(!this.current)return this.home[v]
    if(this.terminal&&this.groups>1)return this.original[v]
    if(!this.current.visible(v,this.prefix))return 0
    const root=this.current.root(v,this.prefix)
    return 1+(Math.imul(root,2654435761)>>>17)%5
  }
}
