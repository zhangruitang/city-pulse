import {edgeAt,tierAt,type Order} from '../packed'
import type {Illustration,Study,Edge} from '../model'
import {arc, type Arc} from './geometry'

const TILE=3, COLS=100, ROWS=80, LEVELS=32
export const STREET_LIMIT=11520
const cellX=(x:number)=>Math.min(COLS-1,Math.max(0,Math.floor(x/TILE)+COLS/2))
const cellZ=(z:number)=>Math.min(ROWS-1,Math.max(0,Math.floor(z/TILE)+ROWS/2))

// Equal costs alone are insufficient to reuse the drawing or centrality.
// Check membership by the actual input IDs of both orders once per study.
const equivalent=new WeakMap<Study,Uint32Array|null>()
export function ranksIfSame(study:Study){
  if(equivalent.has(study))return equivalent.get(study)!
  const result=match(study.prim.order,study.kruskal.order,study.m)
  equivalent.set(study,result)
  return result
}
function match(first:Order,second:Order,m:number){
  if(first.length!==second.length)return null
  const ranks=new Uint32Array(m+1)
  const packed=Array.isArray(second)?null:second.ids
  for(let i=0;i<second.length;i++)ranks[packed?packed[i]:(second as Edge[])[i][0]]=i+1
  const ids=Array.isArray(first)?null:first.ids
  for(let i=0;i<first.length;i++)if(!ranks[ids?ids[i]:(first as Edge[])[i][0]])return null
  return ranks
}

// Main routes stay visible at every zoom. Index the remaining selected
// segments by midpoint so nearby streets can be fetched without re-planning.
export class ViewIndex {
  first:Int32Array
  private firstP:Int32Array
  private firstK:Int32Array|null
  private reference:Order
  private ranksK:Uint32Array|null
  private initialRank:number[]=[]
  readonly background:Arc[]=[]
  readonly base:Arc[]=[]
  readonly nodeIds:number[]=[]
  readonly side:(id:number)=>number
  private reversed:Uint8Array
  private offset=new Uint32Array(0)
  private ranks=new Uint32Array(0)
  private selection=new Uint32Array(STREET_LIMIT)
  private shown:Uint8Array
  private key=''
  readonly large:boolean
  constructor(public view:Illustration){
    const {study,points,algorithm,context,event}=view
    const ranks=this.ranksK=event?null:ranksIfSame(study)
    const edges=this.reference=ranks?study.prim.order:view.edges
    const n=points.length
    this.large=n>14000
    const first=this.firstP=new Int32Array(n).fill(-1)
    const second=this.firstK=ranks?new Int32Array(n).fill(-1):null
    this.first=second&&algorithm==='kruskal'?second:first
    this.side=event?(id:number)=>event.sides.charCodeAt(id-1)-48:()=>0
    const excluded=new Uint8Array(study.m+1),station=this.shown=new Uint8Array(n)
    const flipped=this.reversed=new Uint8Array(edges.length)
    const keys=new Uint32Array(this.large?edges.length:0)
    const offsets=this.offset=new Uint32Array(this.large?COLS*ROWS*LEVELS+1:0)
    const continent=study.packed&&study.locations!=null
    const stride=Math.max(1,Math.ceil(edges.length/11520))
    const little=event&&Math.min(...event.sideCounts)<=5000?event.sideCounts.indexOf(Math.min(...event.sideCounts))+1:0
    const mark=(v:number)=>{if(!station[v-1]){station[v-1]=1;this.nodeIds.push(v)}}
    for(const id of view.broken)excluded[id]=1
    for(let i=0;i<edges.length;i++){
      let id:number,a:number,b:number
      if(Array.isArray(edges))[id,a,b]=edges[i]
      else{id=edges.ids[i];a=edges.pipes.a[id];b=edges.pipes.b[id]}
      excluded[id]=1
      if(ranks&&second){
        const rank=ranks[id]-1
        if(second[a-1]<0||second[a-1]>rank)second[a-1]=rank
        if(second[b-1]<0||second[b-1]>rank)second[b-1]=rank
      }
      if((ranks||algorithm==='prim')&&first[a-1]<0&&(first[b-1]>=0||b<a))flipped[i]=1
      if(first[a-1]<0)first[a-1]=i
      if(first[b-1]<0)first[b-1]=i
      const spine=continent?Math.max(a,b)<=15000:
        study.locations&&(Math.max(a,b)<=10500||tierAt(points,a-1)>1&&tierAt(points,b-1)>1)
      const draw=this.large&&study.locations?spine:!this.large||i%stride===0
      if(draw||i===edges.length-1||little&&this.side(a)===little){
        this.base.push(this.line(i));this.initialRank.push(i)
        if(this.large){mark(a);mark(b)}
      }else{
        let x:number,z:number
        if(Array.isArray(points)){
          x=(points[a-1][0]+points[b-1][0])*.5
          z=(points[a-1][2]+points[b-1][2])*.5
        }else{
          const p=points.coordinates
          x=(p[a*4-4]+p[b*4-4])*.5
          z=(p[a*4-2]+p[b*4-2])*.5
        }
        const cell=cellX(x)+COLS*cellZ(z)
        // Stable counting sort within a tile. Coarser levels keep the larger
        // branches of the generated hierarchy. Imports use a stable ID hash.
        const level=study.locations?Math.min(LEVELS-1,Math.floor(Math.sqrt(Math.max(a,b)/n)*LEVELS)):
          Math.imul(id,0x9e3779b1)>>>27
        const key=cell*LEVELS+level+1
        keys[i]=key;offsets[key]++
      }
    }
    if(this.large){
      for(let i=1;i<offsets.length;i++)offsets[i]+=offsets[i-1]
      const cursor=offsets.slice(),ranks=this.ranks=new Uint32Array(offsets[offsets.length-1])
      for(let i=0;i<keys.length;i++)if(keys[i])ranks[cursor[keys[i]-1]++]=i
    }
    if(!this.large||edges.length<n*.79){
      const every=Math.max(1,Math.ceil(n/12000))
      for(let i=0;i<n;i+=every)mark(i+1)
    }
    if(event){
      for(const e of [event.failed,...event.options]){
        excluded[e[0]]=1
        mark(e[1]);mark(e[2])
      }
    }
    // At continental scale the regular stride is dominated by tiny streets.
    // Preserve visible long-distance candidates in addition to that sample.
    const add=(e:Edge)=>{
      if(excluded[e[0]]||e[1]===e[2])return
      excluded[e[0]]=1
      this.background.push(arc(points,e,0,1))
    }
    if(continent&&!Array.isArray(edges)){
      const {a,b,w}=edges.pipes
      for(let i=1;i<=study.m;i++){
        if(a[i]<=1000&&b[i]<=1000)add([i,a[i],b[i],w[i]])
      }
    }
    const step=n>2400?Math.max(1,Math.ceil(context.length/5000)):1
    for(let i=0;i<context.length;i+=step)add(context[i])
  }
  changeOrder(view:Illustration){
    if(!this.ranksK||!this.firstK||view.event||view.study!==this.view.study)return false
    this.view=view
    const kruskal=view.algorithm==='kruskal'
    this.first=kruskal?this.firstK:this.firstP
    for(let i=0;i<this.base.length;i++){
      const a=this.base[i]
      a.rank=kruskal?this.ranksK[a.pipe[0]]-1:this.initialRank[i]
    }
    this.key=''
    return true
  }
  mainNode(id:number){return !!this.shown[id-1]}
  line(i:number,out?:Arc){
    const {points,event,algorithm}=this.view
    const [id,x,y,w]=edgeAt(this.reference,i)
    const rank=this.ranksK&&algorithm==='kruskal'?this.ranksK[id]-1:i
    const pipe:Edge=this.reversed[i]?[id,y,x,w]:[id,x,y,w]
    return arc(points,pipe,rank,event?.replacement?.[0]===id?4:0,this.side(x),out)
  }
  // Quantise only the re-indexing boundary. A continuous weight in the
  // shader fades in the additional instances and removes the cut at the rim.
  local(x:number,z:number,distance:number){
    if(!this.large)return
    const level=distance>153?0:distance>88?1:distance>45?2:distance>23?3:distance>11?4:
      distance>5?5:distance>2.6?6:distance>1.2?7:8
    const radius=[0,100,57,32,17,8.8,4.6,2.4,1.35][level]
    const stride=Math.max(.35,radius*.24)
    const cx=Math.round(x/stride)*stride,cz=Math.round(z/stride)*stride
    const key=level?[cx,cz,level].join('/'):'overview'
    if(this.key===key)return
    this.key=key
    const list=this.selection
    if(!level)return {list,count:0,radius,cx,cz}
    const pad=radius*1.12
    const left=cellX(cx-pad),right=cellX(cx+pad),top=cellZ(cz-pad),bottom=cellZ(cz+pad)
    const starts=this.offset
    let total=0
    for(let row=top;row<=bottom;row++){
      total+=starts[(row*COLS+right+1)*LEVELS]-starts[(row*COLS+left)*LEVELS]
    }
    const share=Math.min(1,STREET_LIMIT/Math.max(1,total))
    let count=0,passed=0
    for(let row=top;row<=bottom;row++)for(let x=left;x<=right;x++){
      const k=(row*COLS+x)*LEVELS
      const first=starts[k],length=starts[k+LEVELS]-first
      passed+=length
      const take=Math.min(length,Math.round(passed*share)-count)
      for(let j=0;j<take;j++)list[count++]=this.ranks[first+j]
    }
    return {list,count,radius,cx,cz}
  }
}
