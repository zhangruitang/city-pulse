import * as T from 'three'
import type { Edge, Illustration, Site } from '../model'
import { arc, arcAt, conduits, strip, stream, type Arc } from './geometry'
import {ViewIndex} from './lod'
import {Streets} from './streets'
import type {FaultLines} from './cut'
import {portLights} from './ports'
import {siteAt} from '../packed'
import {Cells,pools} from './cells'
import type {Frame} from '../model'
import { lineFrag, lineVert, nodeFrag, nodeVert } from './nodes'
import { pipeFrag, pipeVert } from './pipes'
import { signals } from './signals'

export function makeUniforms(){
  return {
    uAge:{value:0},uReveal:{value:new T.Vector4(1,1,0,0)},uPipes:{value:0},uNodes:{value:0},
    uSeed:{value:new T.Vector3()},uIgnite:{value:0},uCheck:{value:0},
    uCutLine:{value:new T.Vector4()},uAltLine:{value:new T.Vector4()},uViewRatio:{value:1},
    uCutMid:{value:new T.Vector2()},uAltMid:{value:new T.Vector2()},uChosenAlt:{value:0},
    uRoutes:{value:Array.from({length:8},()=>new T.Vector4())},
    uBends:{value:Array.from({length:8},()=>new T.Vector2())},uRoutesN:{value:0},
    uEyeDepth:{value:1},uSplit:{value:0},uGuide:{value:0},uDetail:{value:new T.Vector4()},
    uTime:{value:0},uProgress:{value:0},uTotal:{value:0},uIntro:{value:1},
    uPhase:{value:1},uHover:{value:0},uFocus:{value:0},uHeight:{value:800},
    uDpr:{value:1},uFlow:{value:1},uEvent:{value:0},uRecovered:{value:0},uContext:{value:1},
    uDensity:{value:1},uBeacons:{value:1},uOrigin:{value:new T.Vector3()},uTarget:{value:new T.Vector3()},
    uProbe:{value:new T.Vector3()},uProbeAge:{value:1},uHighlight:{value:0},
    uSort:{value:new T.Vector3(-1,0,1)},uJoint:{value:new T.Vector3()},uJoining:{value:0},uRunning:{value:0},
    uExamining:{value:0},uGlimmer:{value:new T.Vector3()},uTint:{value:new T.Vector3()},uSortId:{value:0}
  }
}
export type Uniforms=ReturnType<typeof makeUniforms>
export function clearGroup(g:T.Object3D) {
  const groups:T.Group[]=[]
  g.traverse(obj=>{
    if (obj instanceof T.Group) groups.push(obj)
    if (obj instanceof T.Mesh || obj instanceof T.Points || obj instanceof T.Line) {
      obj.geometry.dispose()
      obj.material.dispose()
    }
  })
  for (const child of groups) child.clear()
  g.clear()
}
export function nodeAt(p:Site) { return new T.Vector3(p[0],p[1],p[2]) }

function material(uniforms:Uniforms,vertexShader:string,fragmentShader:string,add=false){
  const mat=new T.ShaderMaterial({
    uniforms, vertexShader,fragmentShader,side:T.DoubleSide,transparent:true,
    depthTest:false,depthWrite:false,blending:add?T.AdditiveBlending:T.NormalBlending
  })
  mat.forceSinglePass=true
  return mat
}
function object(g:T.BufferGeometry,mat:T.ShaderMaterial,order:number){
  const m=new T.Mesh(g,mat)
  m.frustumCulled=false
  m.renderOrder=order
  return m
}

export class Network {
  group=new T.Group()
  stations=new T.Group()
  context=new T.Group()
  private streets:Streets|null=null
  private overlay=new T.Group()
  private openingLayer=new T.Group()
  openingEdges:Arc[]=[]
  extraArc:Arc|null=null
  stationIds:number[]=[]
  faultLines:FaultLines|null=null
  chosen:Arc[]=[]
  active:Arc[]=[]
  backdrop:Arc[]=[]
  byId=new Map<number,Arc>()
  private extra=0
  private index!:ViewIndex
  cells!:Cells
  private priority:Arc[]=[]
  private detail:Arc[]=[]
  private lastLocal=-1
  private accumulated=0
  private previousHubs=new Set<number>()
  private regionPools?:T.Mesh
  private u:Uniforms
  constructor(public view:Illustration,u:Uniforms){
    this.u=u
    this.rebuild(view)
  }
  private pipes(arcs:Arc[],segments:number,order:number,add=false,local=false){
    const geometry=conduits(arcs,segments)
    this.cells.bind(geometry,arcs.map(a=>a.pipe[1]))
    const m=material(this.u,pipeVert,pipeFrag,add)
    if(local)m.defines={LOCAL:1}
    return object(geometry,m,order)
  }
  // With verified identical pipe IDs, change only the order attributes.
  // The underlying mesh, GPU programs and node scores stay live.
  private reorder(view:Illustration){
    if(!this.index?.changeOrder(view))return false
    this.view=view
    this.cells.labels.setPlan(view)
    this.streets?.reset()
    this.lastLocal=-1
    for(const a of this.detail)this.byId.delete(a.pipe[0])
    this.detail=[]
    this.active=this.index.base
    this.chosen=this.active
    const first=this.index.first
    this.group.traverse(obj=>{
      if(!(obj instanceof T.Mesh||obj instanceof T.Line)||obj.parent===this.context)return
      const attr=obj.geometry.attributes
      if(attr.iA&&attr.iB&&obj.parent===this.group){
        for(let i=0;i<this.index.base.length;i++)attr.iA.setW(i,this.index.base[i].rank)
        attr.iA.needsUpdate=true
      }
      const mode=(field:T.BufferAttribute,from:number,to:number)=>{
        if(!field)return
        for(let i=0;i<field.count;i++)field.setComponent(i,to,first[field.getComponent(i,from)-1])
        field.needsUpdate=true
      }
      if(obj.parent===this.stations){
        mode(attr.iId,0,2)
        mode(attr.aInfo,2,1)
        mode(attr.iState,2,0)
      }
      mode(attr.iDetails,0,2)
    })
    this.showExtra(null)
    return true
  }
  rebuild(view:Illustration) {
    if(this.reorder(view))return
    if(view.event&&this.view.event!==view.event)this.previousHubs=new Set(this.view.hubs.map(h=>h.id))
    if(!view.event)this.previousHubs.clear()
    clearGroup(this.group)
    this.group.add(this.stations,this.context,this.overlay,this.openingLayer)
    this.openingEdges=[];this.extraArc=null
    this.streets=null
    this.extra=0;this.lastLocal=-1
    this.view=view
    this.cells=new Cells(view)
    const {edges,event,points,study}=view
    const idx=this.index=new ViewIndex(view)
    if(idx.large){
      this.streets=new Streets(idx,this.cells,this.u)
      this.group.add(this.streets.group)
    }
    this.detail=[];this.priority=[]
    this.active=idx.base;this.backdrop=idx.background
    this.byId=new Map(this.active.map(a=>[a.pipe[0],a]))
    const u=this.u
    u.uDetail.value.set(0,0,0,0)
    u.uTotal.value=edges.length
    u.uPipes.value=study.m
    u.uNodes.value=study.n
    u.uEvent.value=event?1:0
    u.uRecovered.value=event?.replacement?1:0
    u.uChosenAlt.value=event?.replacement?.[0]??0
    u.uRoutesN.value=0
    this.faultLines=null
    if(event){
      // An opening replay revisits the unbroken input even after several
      // failures, without resetting the live C++ session.
      const waiting=event.options.filter(e=>e[0]!==event.replacement?.[0])
      this.openingEdges=[...view.history,...waiting].map(e=>arc(points,e,0,1))
      this.openingLayer.add(this.pipes(this.openingEdges,12,0,true))
      const failed=arc(points,event.failed,0,2)
      this.priority.push(failed)
      const winner=event.replacement?this.byId.get(event.replacement[0]):undefined
      arcAt(failed,.5,u.uOrigin.value)
      if(winner)arcAt(winner,.5,u.uTarget.value)
      else u.uTarget.value.copy(u.uOrigin.value)
      // Always include the actual winner among the dashed candidates, even
      // when it was not part of the sampled background.
      const candidates=event.options.slice(0,8).map(e=>winner?.pipe[0]===e[0]?{...winner,kind:3}:arc(points,e,0,3))
      this.faultLines={source:failed,repair:winner??null,options:candidates}
      this.priority.push(...candidates)
      this.group.add(portLights(this.faultLines,u))
      if(candidates.length){
        // Paint the winner last so crossings with a dashed alternative stay legible.
        this.group.add(this.pipes(candidates.slice().reverse(),36,8))
      }
      this.group.add(this.pipes([failed],48,9))
      if(winner)this.group.add(this.pipes([winner],48,10))
    }
    this.chosen=this.active.concat(this.priority)
    this.context.add(this.pipes(idx.background,points.length<100?24:points.length<2000?5:2,0,true))
    this.group.add(this.pipes(idx.base.filter(a=>a.kind!==4),points.length<120?56:points.length<1600?16:points.length>4200?3:8,2))
    this.regionPools=pools(view,this.cells,idx.first,idx.nodeIds,u)
    this.group.add(this.regionPools)
    this.updateHubs(view)
  }
  showExtra(edge: Edge|null) {
    if (!edge && !this.extra || edge?.[0]===this.extra) return
    this.extra=edge?.[0]??0
    clearGroup(this.overlay)
    this.extraArc=null
    if(edge && !this.byId.has(edge[0])){
      this.extraArc=arc(this.view.points,edge,0,0)
      this.overlay.add(this.pipes([this.extraArc],20,6))
    }
  }
  private dots(ids:number[],hubs:Set<number>,local=false){
    const points4:number[]=[],meta:number[]=[],before:number[]=[]
    for(const id of ids){
      const i=id-1
      points4.push(...siteAt(this.view.points,i))
      meta.push(id,this.index.side(id),this.index.first[i],hubs.has(id)?1:0)
      before.push(this.previousHubs.has(id)?1:0)
    }
    const g=strip(1,ids.length)
    stream(g,'iPoint',points4)
    stream(g,'iId',meta)
    stream(g,'iWasHub',before,1)
    this.cells.bind(g,ids)
    const m=material(this.u,nodeVert,nodeFrag)
    if(local)m.defines={LOCAL:1}
    return object(g,m,4)
  }
  updateHubs(view:Illustration) {
    clearGroup(this.stations)
    this.view=view
    const {points,hubs}=view
    const markers=new Set(hubs.slice(0,5).map(h=>h.id))
    const vertices:number[]=[],attrs:number[]=[]
    const ids=this.stationIds=Array.from(new Set([...this.index.nodeIds,...markers,...this.previousHubs]))
    for(const id of ids){
      const i=id-1
      const hub=markers.has(id)
      const p=siteAt(points,i), tier=p[3]
      if(points.length<2600&&(tier>1||i%4===0)||hub) {
        vertices.push(p[0],-10,p[2],p[0],p[1],p[2])
        attrs.push(0,this.index.first[i],id,hub?1:0,1,this.index.first[i],id,hub?1:0)
      }
    }
    this.stations.add(this.dots(ids,markers))
    const verticals=new T.BufferGeometry()
    verticals.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
    verticals.setAttribute('aInfo',new T.Float32BufferAttribute(attrs,4))
    const lines=new T.LineSegments(verticals,material(this.u,lineVert,lineFrag,true))
    lines.frustumCulled=false
    lines.renderOrder=1
    this.stations.add(lines)
    this.stations.add(signals(view,this.index.first,this.u))
  }
  update(f:Frame,target:T.Vector3,distance:number,reduced:boolean){
    this.openingLayer.visible=f.intro<.94
    this.accumulated+=f.delta
    if(this.streets&&this.accumulated-this.lastLocal>.16){
      this.lastLocal=this.accumulated
      const local=this.index.local(target.x,target.z,distance)
      if(local){
        for(const a of this.detail)this.byId.delete(a.pipe[0])
        this.detail=this.streets.replace(local)
        for(const a of this.detail)this.byId.set(a.pipe[0],a)
        this.active=this.index.base.concat(this.detail)
        this.chosen=this.active.concat(this.priority)
      }
    }
    this.streets?.update(f.delta,reduced||f.idle)
    this.cells.sync(f,this.u,reduced||f.idle)
    if(this.regionPools)this.regionPools.visible=this.cells.labels.groups>1||!!this.view.event||f.intro<1||this.view.algorithm==='kruskal'&&f.progress<this.view.edges.length
  }
}
