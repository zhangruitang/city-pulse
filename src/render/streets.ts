import * as T from 'three'
import type {Uniforms} from './network'
import type {Cells} from './cells'
import {strip,type Arc} from './geometry'
import {STREET_LIMIT,ViewIndex} from './lod'
import {pipeFrag,pipeVert} from './pipes'
import {nodeFrag,nodeVert} from './nodes'
import {siteAt} from '../packed'

type Sample=NonNullable<ReturnType<ViewIndex['local']>>
function streamMesh(size:number,steps:number,fields:Record<string,number>,u:Uniforms,dots=false){
  const geometry=strip(steps,size)
  for(const [name,col] of Object.entries(fields)){
    geometry.setAttribute(name,new T.InstancedBufferAttribute(new Float32Array(size*col),col).setUsage(T.DynamicDrawUsage))
  }
  geometry.instanceCount=0
  const material=new T.ShaderMaterial({uniforms:u,defines:{LOCAL:1},
    vertexShader:dots?nodeVert:pipeVert,fragmentShader:dots?nodeFrag:pipeFrag,
    side:T.DoubleSide,transparent:true,depthWrite:false,depthTest:false})
  material.forceSinglePass=true
  const mesh=new T.Mesh(geometry,material)
  mesh.renderOrder=dots?4:2
  mesh.frustumCulled=false
  return mesh
}
function flush(g:T.InstancedBufferGeometry,count:number){
  g.instanceCount=count
  if(!count)return
  for(const [name,field] of Object.entries(g.attributes)){
    if(name==='position'||name==='iRegion'||name==='iWasHub')continue
    const a=field as T.InstancedBufferAttribute
    a.clearUpdateRanges()
    a.addUpdateRange(0,count*a.itemSize)
    a.needsUpdate=true
  }
}

// Two reusable sets of GPU attributes crossfade as the camera changes tiles.
// Only the incoming set is populated. Allocation is independent of camera speed.
class BufferSet {
  group=new T.Group()
  detail=new T.Vector4()
  private pipes
  private nodes
  private from=new Uint32Array(STREET_LIMIT)
  private ids=new Uint32Array(STREET_LIMIT*2)
  private touchPipes
  private touchDots
  constructor(u:Uniforms,cells:Cells){
    const shared={...u,uDetail:{value:this.detail}}
    this.pipes=streamMesh(STREET_LIMIT,3,{iA:4,iB:4,iC:4,iD:3,iData:4,iWeight:1},shared)
    this.nodes=streamMesh(STREET_LIMIT*2,1,{iPoint:4,iId:4,iWasHub:1},shared,true)
    this.touchPipes=cells.bind(this.pipes.geometry,this.from)
    this.touchDots=cells.bind(this.nodes.geometry,this.ids)
    this.group.add(this.pipes,this.nodes)
    this.group.visible=false
  }
  set(index:ViewIndex,s:Sample,arcs:Arc[],seen:Uint32Array,rev:number){
    this.detail.set(s.cx,s.cz,s.radius,0)
    this.group.visible=s.count>0
    const {iA,iB,iC,iD,iData,iWeight}=this.pipes.geometry.attributes
    const {iPoint,iId}=this.nodes.geometry.attributes
    let n=0
    const add=(id:number)=>{
      if(seen[id]===rev||index.mainNode(id))return
      seen[id]=rev
      const p=siteAt(index.view.points,id-1)
      iPoint.setXYZW(n,p[0],p[1],p[2],p[3])
      iId.setXYZW(n,id,index.side(id),index.first[id-1],0)
      this.ids[n++]=id
    }
    for(let i=0;i<s.count;i++){
      const a=arcs[i]=index.line(s.list[i],arcs[i])
      const e=a.pipe
      iA.setXYZW(i,a.a.x,a.a.y,a.a.z,a.rank)
      iB.setXYZW(i,a.b.x,a.b.y,a.b.z,e[0])
      iC.setXYZW(i,a.c.x,a.c.y,a.c.z,a.thickness)
      iD.setXYZ(i,a.d.x,a.d.y,a.d.z)
      iData.setXYZW(i,a.kind,a.tier,a.side,a.a.distanceTo(a.b))
      iWeight.setX(i,e[3])
      this.from[i]=e[1]
      add(e[1]);add(e[2])
    }
    flush(this.pipes.geometry,s.count)
    flush(this.nodes.geometry,n)
    this.touchPipes();this.touchDots()
  }
}

export class Streets {
  readonly group=new T.Group()
  private current:BufferSet
  private previous:BufferSet
  private rev=0
  private seen:Uint32Array
  private arcs:Arc[]=[]
  private fade=1
  constructor(private index:ViewIndex,cells:Cells,u:Uniforms){
    this.current=new BufferSet(u,cells)
    this.previous=new BufferSet(u,cells)
    this.seen=new Uint32Array(index.view.points.length+1)
    this.group.add(this.current.group,this.previous.group)
  }
  reset(){
    this.previous.group.visible=false
    this.current.group.visible=false
    this.fade=1
  }
  replace(s:Sample){
    const old=this.previous
    this.previous=this.current
    this.current=old
    this.current.set(this.index,s,this.arcs,this.seen,++this.rev)
    this.fade=0
    return this.arcs.slice(0,s.count)
  }
  update(dt:number,reduced:boolean){
    if(this.fade>=1)return
    this.fade=reduced?1:Math.min(1,this.fade+dt*6.5)
    const t=this.fade*this.fade*(3-2*this.fade)
    this.current.detail.w=t
    this.previous.detail.w=1-t
    if(t===1)this.previous.group.visible=false
  }
}
