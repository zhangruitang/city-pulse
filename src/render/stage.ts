import * as T from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { gsap } from 'gsap'
import type { Edge, Frame, Illustration } from '../model'
import { atmosphere } from './field'
import { arc, arcAt, type Arc } from './geometry'
import { Network, clearGroup, makeUniforms, nodeAt } from './network'
import { drawFallback } from './fallback'
import { Optics } from './optics'
import { Tour } from './tour'
import { opening, smooth } from '../regions'
import { siteAt } from '../packed'
import { DecisionLights } from './decisions'
import {directCut,corridor,type Pose} from './cut'

type Hit = { edge:Edge, x:number, y:number } | null
const clamp=T.MathUtils.clamp

export class Stage {
  private renderer:T.WebGLRenderer|null=null
  private optics?:Optics
  private ctx:CanvasRenderingContext2D|null=null
  private scene=new T.Scene()
  private camera=new T.PerspectiveCamera(38,1,.5,1500)
  private u=makeUniforms()
  private decisions=new DecisionLights(this.u)
  private controls:OrbitControls
  private network:Network
  private environment:T.Group
  private parent:HTMLElement
  readonly canvas:HTMLCanvasElement
  private obs:ResizeObserver
  private motion:gsap.core.Tween|null=null
  private w=1
  private h=1
  private dpr=1
  private panel=0
  private offset={x:0}
  private autoFit=true
  private tour:Tour|null=null
  private lite=false
  private previousLayers=-1
  private xy=new T.Vector2(-200,-200)
  private press=new T.Vector2(-100,-100)
  private dragged=false
  private pointer=false
  private changed=true
  private lastHit:Hit=null
  private lastStep=-1
  private frame:Frame|null=null
  private stop=new AbortController()
  private focusSaved:Pose|null=null
  private direction:ReturnType<typeof directCut>|null=null
  private entrance:{from:T.Vector3,look:T.Vector3,home:T.Vector3,at:T.Vector3,restore:T.Vector3,centre:T.Vector3}|null=null
  private reduced=false
  private picking=false
  private probeTime=-30
  private pointerWorld=new T.Vector3()
  private lastTick=0
  onHover:(hit:Hit)=>void=()=>{}
  onTap:(hit:Hit)=>void=()=>{}
  onManual:()=>void=()=>{}
  onLoss:()=>void=()=>{}
  get available(){return !!this.renderer}
  get azimuth(){return this.controls.getAzimuthalAngle()}
  constructor(parent:HTMLElement, data:Illustration, reduced:boolean) {
    this.parent=parent
    this.reduced=reduced
    this.canvas=document.createElement('canvas')
    this.canvas.setAttribute('aria-label','三维管网，拖动旋转，滚轮缩放，点击已选管道查看详情')
    this.canvas.setAttribute('role','img')
    this.canvas.className='world'
    parent.replaceChildren(this.canvas)
    const options={alpha:false,antialias:false,powerPreference:'high-performance' as const}
    const gl=this.canvas.getContext('webgl2',options) as WebGL2RenderingContext|null
    if(gl) {
      this.renderer=new T.WebGLRenderer({canvas:this.canvas,context:gl,...options})
      this.renderer.setClearColor(0x04090e)
      this.optics=new Optics(this.u)
    } else this.ctx=this.canvas.getContext('2d')
    this.controls=new OrbitControls(this.camera,this.canvas)
    this.controls.enableDamping=!reduced
    this.controls.dampingFactor=.095
    this.controls.maxPolarAngle=Math.PI*.48
    this.controls.minPolarAngle=.045
    this.controls.minDistance=7
    this.controls.maxDistance=970
    this.controls.panSpeed=.68
    this.controls.zoomSpeed=.87
    this.controls.rotateSpeed=.54
    this.controls.screenSpacePanning=true
    this.controls.addEventListener('change',()=>{
      this.changed=true
    })
    this.controls.addEventListener('start',()=>{
      this.motion?.kill()
      this.focusSaved=null
      this.direction=null
      this.tour=null
      this.onManual()
      this.autoFit=false
    })
    const {quad,environment}=atmosphere(this.u)
    this.environment=environment
    this.network=new Network(data,this.u)
    this.scene.add(quad,environment,this.network.group,this.decisions.group)
    this.resize()
    this.home(false)
    if(this.renderer){
      this.renderer.compile(this.scene,this.camera)
      this.decisions.warm(this.renderer,this.camera)
    }
    this.obs=new ResizeObserver(()=>this.resize())
    this.obs.observe(this.parent)
    const opts={signal:this.stop.signal}
    this.canvas.addEventListener('pointerdown',e=>{
      this.press.set(e.clientX,e.clientY)
      this.dragged=!e.isPrimary||e.button!==0
      this.pointer=true
    },opts)
    this.canvas.addEventListener('pointermove',e=>{
      this.xy.set(e.clientX,e.clientY)
      if(this.pointer&&this.xy.distanceToSquared(this.press)>20) this.dragged=true
      this.picking=true
    },opts)
    this.canvas.addEventListener('pointerup',e=>{
      this.pointer=false
      if(this.dragged||!this.frame||!e.isPrimary||e.button!==0)return
      const touch=e.pointerType==='touch'
      this.onTap(this.hit(e.clientX,e.clientY,touch?15:9))
    },opts)
    const exit=()=>{
      this.pointer=false
      this.xy.set(-200,-200)
      this.picking=false
      this.lastHit=null
      this.onHover(null)
    }
    this.canvas.addEventListener('pointerleave',exit,opts)
    this.canvas.addEventListener('pointercancel',exit,opts)
    this.canvas.addEventListener('webglcontextlost',e=>{
      e.preventDefault()
      this.onLoss()
    },opts)
    this.canvas.addEventListener('webglcontextrestored',()=>{this.changed=true},opts)
  }

  private dimensions() {
    const local=this.network.view.points.length>14000
    this.controls.minDistance=local?.38:7
    this.camera.near=local?.015:.3
    const usable=Math.max(160,this.w-this.panel)
    const aspect=usable/this.h
    // A narrow analysis pane leaves a squarer viewport. Keep the urban
    // skyline in landscape until there is room for a diagonal composition.
    const portrait=aspect<.795
    const top=this.network.view.points.length<8
    const angle=portrait?(top?1.09:.97):(top?.065:-.32)
    const elevation=portrait?1.06:(top?.84:.603+.20*(1-T.MathUtils.smoothstep(aspect,.85,1.48)))
    this.camera.fov=portrait||top?38:44
    this.camera.updateProjectionMatrix()
    const short=this.h<=520
    const inset=this.w<=640&&this.h<=720
    const distance=portrait||top ? Math.max(short?244:206, (portrait?(inset?293:276):370)/aspect) :
      Math.max(short?181:162,322/aspect)
    const target=new T.Vector3(top||portrait?0:-9,top?-3:2,portrait?1:7.8)
    const eye=new T.Vector3(Math.sin(angle)*Math.cos(elevation),Math.sin(elevation),Math.cos(angle)*Math.cos(elevation))
    const fit=top&&portrait&&this.w<=640?Math.max(1,this.w*.74/Math.max(160,this.h-465)):1
    const pos=eye.multiplyScalar(distance*(top?.88:1)*fit).add(target)
    return {target,pos}
  }
  private resize(force=false){
    const initial=this.w===1,oldAspect=this.w/this.h
    if(!initial&&!force&&this.w===this.parent.clientWidth&&this.h===this.parent.clientHeight)return
    this.w=Math.max(1,this.parent.clientWidth)
    this.h=Math.max(1,this.parent.clientHeight)
    this.dpr=this.lite?Math.min(1.15,(window.devicePixelRatio||1)*.8,Math.sqrt(970000/(this.w*this.h))):
      Math.min(2,window.devicePixelRatio||1,Math.sqrt(3350000/(this.w*this.h)))
    this.u.uHeight.value=this.h
    this.u.uDpr.value=this.dpr
    if(this.renderer){
      // Invalidate cached framebuffer bindings before reallocating the glow chain.
      this.renderer.resetState()
      this.renderer.setPixelRatio(this.dpr)
      this.renderer.setSize(this.w,this.h,false)
      if(this.optics&&!this.lite){
        this.u.uDpr.value=this.dpr*this.optics.size(this.canvas.width,this.canvas.height,this.dpr)
      }
    }else{
      this.canvas.width=Math.round(this.w*this.dpr)
      this.canvas.height=Math.round(this.h*this.dpr)
    }
    this.camera.aspect=this.w/this.h
    this.adjustOffset()
    if(this.focusSaved&&this.network.faultLines)this.direction=directCut(this.network.faultLines,this.network.active,
      this.focusSaved,this.camera,this.w,this.h,this.network.view.points.length)
    if(!initial && !this.tour && !this.focusSaved && (this.autoFit || (oldAspect<.93)!==(this.w/this.h<.93))) this.home(false)
    this.changed=true
  }
  private adjustOffset(){
    const compact=this.w<=640&&this.w/this.h<.795&&this.network.view.points.length<8
    const shift=compact?clamp(45/this.h,.025,.071):this.w<=640&&this.h<740?-.012:.025
    this.camera.setViewOffset(this.w,this.h,this.offset.x+(compact?this.w*.028:0),this.h*shift,this.w,this.h)
    this.camera.updateProjectionMatrix()
  }
  setInset(right:number){
    if(right===this.panel)return
    this.panel=right
    gsap.to(this.offset,{x:right*.5,overwrite:true,duration:this.reduced?0:.55,ease:'power3.out',onUpdate:()=>{
      this.adjustOffset()
      this.changed=true
    }})
    if(!this.tour)this.home(true)
  }
  update(view:Illustration) {
    const before=this.network.view
    if(before.points!==view.points || before.edges!==view.edges || before.event!==view.event || before.algorithm!==view.algorithm){
      this.network.rebuild(view)
      if(before.points!==view.points){this.adjustOffset();this.home(false)}
    }else this.network.updateHubs(view)
    this.changed=true
  }
  private move(pos:T.Vector3,target:T.Vector3,seconds:number){
    this.motion?.kill()
    const start=this.camera.position.clone()
    const base=this.controls.target.clone()
    const old=this.controls.enableDamping
    this.controls.enableDamping=false
    this.controls.update()
    this.controls.enableDamping=old
    const state={t:0}
    const update=()=>{
      this.camera.position.lerpVectors(start,pos,state.t)
      this.controls.target.lerpVectors(base,target,state.t)
      this.controls.update()
      this.changed=true
    }
    if(this.reduced||!seconds){state.t=1; update(); return}
    this.motion=gsap.to(state,{t:1,duration:seconds,ease:'power3.inOut',onUpdate:update})
  }
  home(smooth=true) {
    this.focusSaved=null
    this.direction=null
    this.autoFit=true
    const {pos,target}=this.dimensions()
    this.move(pos,target,smooth?.8:0)
  }
  quality(lite:boolean) {
    this.lite=lite
    this.resize(true)
  }
  fly(play:boolean) {
    if(play&&!this.tour) {
      this.motion?.kill()
      this.tour=new Tour(this.camera.position,this.controls.target,this.network.view,this.w/this.h)
      this.canvas.style.cursor='grab'
      this.onHover(null)
    }
    if(this.tour)this.tour.playing=play
  }
  endTour(restore=true) {
    const route=this.tour
    this.tour=null
    if(route&&restore)this.move(route.start,route.centre,1.14)
  }
  intro(){
    this.motion?.kill()
    const {pos:home,target:at}=this.dimensions()
    const around=(this.w/this.h<.8?.22:.49)
    const from=home.clone().sub(at).applyAxisAngle(new T.Vector3(0,1,0),around)
    from.y*=.71
    from.multiplyScalar(.79).add(at)
    const look=at.clone().add(new T.Vector3(2,0,-3))
    this.entrance={from,look,home,at,restore:this.camera.position.clone(),centre:this.controls.target.clone()}
    this.controls.enabled=false
    this.changed=true
  }
  private openingShot(t:number){
    const state=this.entrance
    if(!state)return
    const {from,look,home,at,restore,centre}=state
    const p=this.reduced?1:1-Math.pow(1-smooth(Math.pow(t,.77),0,.90),1.3)
    const back=this.reduced?0:smooth(t,.82,1)
    this.controls.target.lerpVectors(look,at,p).lerp(centre,back)
    this.camera.position.lerpVectors(from,home,p).lerp(restore,back)
  }
  endIntro(){
    const state=this.entrance
    if(!state)return
    this.entrance=null
    this.controls.enabled=true
    if(this.autoFit&&!this.focusSaved)this.home(false)
    else this.move(state.restore,state.centre,0)
  }
  overhead(){
    this.autoFit=false
    const {target,pos}=this.dimensions()
    const direction=pos.sub(target)
    const angle=(this.w-this.panel)/this.h<.795?Math.PI/2:0
    const goal=new T.Vector3(Math.sin(angle)*.055,1,.055*Math.cos(angle)).setLength(Math.max(254,direction.length()))
    this.move(goal.add(target),target,.86)
  }
  zoom(k:number) {
    this.autoFit=false
    const origin=this.controls.target.clone()
    const v=this.camera.position.clone().sub(origin)
    v.setLength(clamp(v.length()*k,this.controls.minDistance,this.controls.maxDistance))
    this.move(v.add(origin),origin,.38)
  }
  focusNode(id:number){
    if(id<1||id>this.network.view.points.length)return
    const p=siteAt(this.network.view.points,id-1)
    this.focus(nodeAt(p),false)
  }
  private focus(p:T.Vector3,temporary:boolean) {
    this.autoFit=false
    if(this.network.view.points.length<14) {
      // Keep both ends and the alternative route legible in teaching examples.
      const {pos,target}=this.dimensions()
      const centre=target.clone().lerp(p,.11)
      this.move(pos.sub(target).multiplyScalar(.978).add(centre),centre,.58)
      return
    }
    if(temporary)this.focusSaved={pos:this.camera.position.clone(),target:this.controls.target.clone()}
    const dir=this.camera.position.clone().sub(this.controls.target)
    const target=temporary?this.controls.target.clone().lerp(p,.86):p
    const len=this.network.view.points.length>14000?Math.min(24,Math.max(.95,dir.length()*.56)):
      temporary?Math.max(35,dir.length()*.57):Math.min(100,Math.max(42,dir.length()*.50))
    this.move(dir.setLength(len).add(target),target,temporary?.88:.74)
  }
  focusEdge(e:Edge,temporary=false){
    const lines=this.network.faultLines
    if(temporary&&lines){
      this.motion?.kill()
      this.focusSaved={pos:this.camera.position.clone(),target:this.controls.target.clone()}
      this.direction=directCut(lines,this.network.active,this.focusSaved,this.camera,this.w,this.h,this.network.view.points.length)
      return
    }
    const line=lines?.source.pipe[0]===e[0]?lines.source:this.network.byId.get(e[0])??arc(this.network.view.points,e,0,0)
    const p=arcAt(line,.5)
    if(this.network.view.points.length<=8){this.focus(p,false);return}
    this.autoFit=false
    const dir=this.camera.position.clone().sub(this.controls.target)
    const many=this.network.view.points.length>14000
    const min=many?.88:32
    const scale=Math.max(3.2,3.1/this.camera.aspect)
    const distance=Math.max(min,line.a.distanceTo(line.b)*scale)
    this.move(dir.setLength(Math.min(distance,890)).add(p),p,.80)
  }
  private cutShot(t:number) {
    if(!this.focusSaved||!this.direction||this.reduced)return
    this.direction.pose(t,this.camera.position,this.controls.target)
  }
  unfocus() {
    if(!this.focusSaved)return
    if(this.camera.position.distanceToSquared(this.focusSaved.pos)>.0001)
      this.move(this.focusSaved.pos,this.focusSaved.target,.76)
    this.direction=null
    this.focusSaved=null
  }
  project(p:T.Vector3) {
    const v=p.clone().project(this.camera)
    return {x:(.5+v.x*.5)*this.w,y:(.5-v.y*.5)*this.h,visible:Math.abs(v.z)<1}
  }
  nodeScreen(id:number) {
    return this.project(nodeAt(siteAt(this.network.view.points,id-1)))
  }
  edgeScreen(e:Edge,candidate=false) {
    return this.project(arcAt(this.network.byId.get(e[0])??arc(this.network.view.points,e,0,candidate?1:0),.5))
  }
  private hit(x:number,y:number,tolerance:number):Hit {
    const f=this.frame
    if(!f||f.intro<.92 || f.phase<.99) return null
    let best=tolerance*tolerance, found:Arc|undefined, nearestT=.5
    const p=new T.Vector3()
    const n=this.network.active.length
    for(const a of this.network.active) {
      if(a.rank>=Math.floor(f.progress)) continue
      const count=n>4500?1:n>600?4:12
      let ax=0,ay=0
      for(let k=0;k<=count;k++){
        arcAt(a,k/count,p).project(this.camera)
        if(Math.abs(p.z)>1)break
        const bx=(.5+p.x*.5)*this.w, by=(.5-p.y*.5)*this.h
        if(k>0) {
          const dx=bx-ax,dy=by-ay
          const t=clamp(((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy+.0001),0,1)
          const d=(x-ax-t*dx)**2+(y-ay-t*dy)**2
          if(d<best){best=d;found=a;nearestT=(k-1+t)/count}
        }
        ax=bx;ay=by
      }
    }
    if(found)arcAt(found,nearestT,this.pointerWorld)
    return found ? {edge:found.pipe,x,y} : null
  }
  render(f:Frame,extra:Edge|null) {
    const now=performance.now()/1000
    const dt=Math.min(.11,now-this.lastTick)
    this.lastTick=now
    if(f.intro<1)this.openingShot(f.intro)
    else if(f.phase<1)this.cutShot(f.phase)
    else if(this.tour)this.tour.advance(Math.min(.3,f.delta),this.camera.position,this.controls.target)
    this.controls.update()
    const prev=this.frame
    this.frame=f
    const u=this.u
    const keys=Number(f.layers.base)+2*Number(f.layers.context)+4*Number(f.layers.beacons)+8*Number(f.layers.flow)
    if(f.idle&&prev&&prev.idle&&f.playing===prev.playing&&!this.picking&&!this.changed&&
      f.progress===prev.progress&&f.phase===prev.phase&&f.intro===prev.intro&&f.decision===prev.decision&&
      f.hover===prev.hover&&f.hub===prev.hub&&this.previousLayers===keys&&
      Math.abs(Number(Boolean(f.hover||f.hub))-u.uHighlight.value)<.002&&now-this.probeTime>1.5)return
    this.previousLayers=keys
    if (!f.art&&!f.playing&&(prev?.playing||this.picking||this.changed||Math.floor(f.progress)!==this.lastStep) && !this.pointer && this.xy.x>=0) {
      const hit=this.hit(this.xy.x,this.xy.y,8)
      this.canvas.style.cursor=hit?'pointer':'grab'
      if(hit||this.lastHit)this.onHover(hit)
      this.lastHit=hit
      this.picking=false
    }
    this.lastStep=Math.floor(f.progress)
    if(f.hover!==u.uHover.value || f.hub!==u.uFocus.value) {
      this.network.showExtra(extra)
      if(f.hover||f.hub) {
        this.probeTime=now
        if(f.hub)u.uProbe.value.copy(nodeAt(siteAt(this.network.view.points,f.hub-1)))
        else if(this.lastHit?.edge[0]===f.hover)u.uProbe.value.copy(this.pointerWorld)
        else if(extra)arcAt(arc(this.network.view.points,extra,0,0),.5,u.uProbe.value)
      }
    }
    if(f.hover&&this.lastHit?.edge[0]===f.hover)u.uProbe.value.lerp(this.pointerWorld,.41)
    u.uHighlight.value=T.MathUtils.damp(u.uHighlight.value,f.hover||f.hub?1:0,10,dt)
    u.uProbeAge.value=this.reduced?5:Math.min(3,now-this.probeTime)
    u.uTime.value=f.time
    const curtain=f.intro<1?opening(this.network.view.study,f.intro):null
    const m=this.network.view.study.m||1
    u.uReveal.value.set(curtain?.build??1,(curtain?.examined??m)/m,smooth(f.intro,0,.13),0)
    u.uProgress.value=curtain?curtain.finish*f.progress:f.progress
    u.uEvent.value=this.network.view.event?smooth(f.intro,.902,.988):0
    u.uGuide.value=u.uEvent.value*smooth(f.phase,.065,.197)*(1-smooth(f.phase,.856,.985))
    u.uPhase.value=f.phase
    u.uViewRatio.value=this.w/this.h
    if(u.uGuide.value>0&&this.network.faultLines){
      this.camera.updateMatrixWorld()
      corridor(this.network.faultLines,this.camera,u,u.uViewRatio.value)
    }
    u.uRunning.value=f.playing&&!f.decision&&!this.reduced?1:0
    u.uIntro.value=f.intro
    u.uHover.value=f.hover
    u.uFocus.value=f.hub
    u.uFlow.value=f.layers.flow?1:0
    u.uContext.value=f.layers.context||curtain?1:0
    u.uBeacons.value=f.layers.beacons&&!f.decision?smooth(f.intro,.94,1)*(1-smooth(f.phase,.04,.14)+smooth(f.phase,.831,.972)):0
    this.network.update(f,this.controls.target,this.camera.position.distanceTo(this.controls.target),this.reduced)
    this.decisions.update(f,this.network,this.reduced)
    if(!f.decision){
      u.uIgnite.value=f.ignition?.part??0
      if(f.ignition){
        const p=siteAt(this.network.view.points,f.ignition.node-1)
        u.uSeed.value.set(p[0],p[1],p[2])
      }
    }
    const n=this.network.view.points.length
    const screenScale=n<100?1:clamp(Math.min(this.w*1.47,this.h)/800,.60,1)
    u.uDensity.value=(n>4000?.57:n>2000?.8:1)*(.33+.67*screenScale)
    this.environment.visible=f.layers.base
    this.network.context.visible=!!u.uContext.value
    if(this.renderer&&this.optics&&!this.lite)this.optics.draw(this.renderer,this.scene,this.camera,u,this.changed)
    else if(this.renderer)this.renderer.render(this.scene,this.camera)
    else if(this.ctx){
      drawFallback(this.ctx,this,this.network,f,this.w,this.h,this.dpr)
      this.decisions.flat(this.ctx,this)
    }
    this.changed=false
  }
  dispose(){
    this.stop.abort()
    this.motion?.kill()
    gsap.killTweensOf(this.offset)
    this.obs.disconnect()
    this.controls.dispose()
    this.optics?.dispose()
    clearGroup(this.scene)
    this.renderer?.dispose()
    this.canvas.remove()
  }
}
