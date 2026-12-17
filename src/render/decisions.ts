import * as T from 'three'
import type {Frame} from '../model'
import {siteAt,type Sites} from '../packed'
import {beginsComponent,clamp,edgeOf,historyWidth,sortingId,type Action} from '../replay'
import {arc,arcAt,strip,type Arc} from './geometry'
import type { Network, Uniforms } from './network'
import type { Stage } from './stage'

// Compact batches in the same 3D coordinates and on the same cubic paths as
// the base network. The active edge is included even if the backdrop is sampled.
const OLD=0, OPEN=1, SCAN=2, VISITED=3, MINIMUM=4, GROW=5, TEST=6, CYCLE=7, MERGE=8
const CAP=48
type Ray={id:number, from:number, kind:number, t:number, opacity:number, strength:number}
type Ink={curve:Arc,kind:number,t:number,opacity:number,strength:number}
type Pin={point:T.Vector3,kind:number,t:number,size:number}
const tones=['#62cee9','#5ce6ff','#befaff','#b7c9df','#ffda89','#fff1bd','#a7e9ff','#ff392d','#81ffe0']

function rays(v:Action,t:number) {
  const {index:p,k,id,kind,pos}=v
  const results:Ray[]=[]
  if(kind==='sort')return results
  if(v.algorithm==='kruskal'){
    const opacity=kind==='skip'?T.MathUtils.smoothstep(t,-.08,.2)*(1-T.MathUtils.smoothstep(t,.2,1)):1
    results.push({id,from:0,kind:kind==='check'?TEST:kind==='skip'?CYCLE:MERGE,t,opacity,strength:1})
    return results
  }
  const src=v.node,base=p.offset[src],winner=p.primId[k]
  if(src!==p.source[k]){
    if(kind==='scan')results.push({id,from:src,kind:VISITED,t,opacity:1,strength:1})
    return results
  }
  const comparing=kind==='compare'||kind==='grow'
  const fade=kind==='grow'?.46*(1-t):kind==='compare'?1-.54*t:1
  const low=p.w[winner]
  const power=(i:number)=>1/(1+Math.max(0,p.w[i]-low)/Math.max(1,Math.abs(low)*.55))
  const width=historyWidth(p.source.length)
  const prior=Math.min(p.previous[k],width)
  let hasWinner=false
  const keep=(candidate:number)=>{
    if(comparing&&candidate===winner)return
    const a=p.a[candidate],b=p.b[candidate]
    results.push({id:candidate,from:p.arrival[a]<p.arrival[b]?a:b,kind:OLD,t:1,opacity:fade,strength:power(candidate)})
    if(candidate===winner)hasWinner=true
  }
  for(let j=0;j<prior;j++)keep(p.retained[k*width+j])
  // Only draw a bounded trail on very high degree vertices.
  const finished=pos-Number(kind==='scan')
  for(let j=Math.max(0,finished-26);j<finished;j++){
    const candidate=p.adjacency[base+j]
    if(comparing&&candidate===winner)continue
    if(p.arrival[p.a[candidate]===src?p.b[candidate]:p.a[candidate]]<=k)continue
    const trail=kind==='scan'?clamp((finished-j-1+t)/3):1
    results.push({id:candidate,from:src,kind:OPEN,t:trail,opacity:fade,strength:power(candidate)})
    if(candidate===winner)hasWinner=true
  }
  if(!comparing&&p.inherited[k]&&!hasWinner)keep(winner)
  if(kind==='scan'){
    results.push({id,from:src,kind:v.blocked?VISITED:SCAN,t,opacity:1,strength:1})
  }else if(comparing){
    const from=p.arrival[p.a[id]]<p.arrival[p.b[id]]?p.a[id]:p.b[id]
    results.push({id,from,kind:kind==='grow'?GROW:MINIMUM,t,opacity:1,strength:1})
  }
  return results
}

const rayVert=/* glsl */`
uniform float uHeight;
attribute vec4 iA;
attribute vec4 iB;
attribute vec4 iC;
attribute vec4 iD;
varying vec4 vState;
varying vec4 vShape;
void main(){
  float t=position.x,kind=iA.w;
  vec3 mid=mix(iC.xyz,iD.xyz,t);
  vec3 a=mix(mix(iA.xyz,iC.xyz,t),mid,t);
  vec3 b=mix(mid,mix(iD.xyz,iB.xyz,t),t);
  vec3 p=mix(a,b,t);
  vec3 face=normalize(cross(b-a,cameraPosition-p)+vec3(.00001));
  vec4 eye=viewMatrix*vec4(p,1.);
  float px=max(.000001,-2.*eye.z/(uHeight*projectionMatrix[1][1]));
  float large=smoothstep(20.,110.,length(iB.xyz-iA.xyz));
  float radius=kind<1.5?1.55:kind<3.5?2.10:2.56;
  radius*=mix(.87,1.35,large);
  radius*=mix(.86,1.,smoothstep(440.,800.,uHeight));
  float extent=radius*(kind<1.5?4.:6.);
  vec3 world=p+face*position.y*extent*px;
  vShape=vec4(t,position.y*extent/radius,length(iB.xyz-iA.xyz),radius);
  vState=vec4(kind,iB.w,iC.w,iD.w);
  gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
}`
const rayFrag=/* glsl */`
uniform float uTime;
uniform float uFlow;
varying vec4 vState;
varying vec4 vShape;
float packet(float x,float width){return exp(-x*x/(width*width));}
void main(){
  float kind=floor(vState.x+.5),phase=vState.y,opacity=vState.z,strength=vState.w;
  float t=vShape.x,r=abs(vShape.y),len=vShape.z;
  float inner=1.-smoothstep(.16,.92,r);
  float hot=packet(r,.39);
  float haze=exp(-1.15*r);
  float dash=fract(t*clamp(len*.36,2.65,39.)-.7*uTime*uFlow);
  float ink=smoothstep(.05,.16,dash)*(1.-smoothstep(.61,.76,dash));
  float front=phase*1.05;
  float meet=1.-abs(2.*t-1.);
  float spot=0.;
  vec3 c=vec3(.12,.76,1.);
  if(kind<1.5){
    float old=1.-step(.5,kind);
    float glow=mix(.45,.85,strength)*(1.-.25*old);
    spot=(1.-phase)*packet(1.-t,.22);
    opacity*=glow*(.05+.95*ink)+.38*spot;
    c=mix(vec3(.10,.56,1.),vec3(.23,.98,1.),strength);
  }else if(kind<3.5){
    bool back=kind>2.5;
    spot=packet(t-front,.11);
    opacity*=1.-smoothstep(front,front+.08,t);
    opacity*=.16+.77*ink+.32*spot;
    if(back){
      c=vec3(.54,.71,.86);
      opacity*=.8-.42*phase;
    }
  }else if(kind<5.5){
    c=mix(vec3(1.,.52,.045),vec3(1.,.79,.29),.12+.54*phase);
    if(kind<4.5){
      spot=packet(t-phase,.18);
      opacity*=.45+phase*.45;
    }else{
      spot=packet(t-front,.12);
      float grow=1.-smoothstep(front,front+.05,t);
      opacity*=.2*ink+.86*grow;
    }
  }else if(kind<6.5){
    spot=packet(meet-front,.22);
    opacity*=.19+.35*ink+.64*(1.-smoothstep(front,front+.15,meet));
  }else if(kind<7.5){
    float center=packet(t-.5,.28);
    vec3 glow=vec3(1.,.022,.008)*(.55*hot+.68*inner+(1.+center)*haze);
    gl_FragColor=vec4(glow,opacity*(.48+.52*center));
    return;
  }else{
    c=vec3(.22,1.,.75);
    spot=packet(meet-phase*1.43,.19)+.5*packet(meet-1.,.17)*packet(phase-.72,.12);
    opacity*=.34+.67*(1.-smoothstep(1.45*phase,1.45*phase+.08,meet));
  }
  vec3 light=c*(inner*.81+haze*(.60+.9*spot))+vec3(.98,1.,1.)*(hot*.60+spot*(hot+.52*haze));
  gl_FragColor=vec4(light,opacity);
}`
const pinVert=/* glsl */`
uniform float uHeight;
attribute vec4 iPoint;
attribute vec4 iPin;
varying vec2 vDelta;
varying vec2 vState;
void main(){
  vec4 p=viewMatrix*vec4(iPoint.xyz,1.);
  vec2 u=vec2(position.x*2.-1.,position.y);
  vDelta=u;
  vState=iPin.xy;
  p.xy+=u*iPoint.w*clamp(uHeight/750.,.71,1.12)*(-2.*p.z/(uHeight*projectionMatrix[1][1]));
  gl_Position=projectionMatrix*p;
}`
const pinFrag=/* glsl */`
varying vec2 vDelta;
varying vec2 vState;
float line(float delta,float width){return 1.-smoothstep(width*.32,width,abs(delta));}
void main(){
  vec2 p=vDelta;
  float kind=floor(vState.x+.5),t=vState.y,d=length(p);
  vec3 c=kind==8.?vec3(.14,1.,.74):
    kind==4.||kind==5.?vec3(1.,.73,.24):vec3(.13,.82,1.);
  float core=exp(-d*17.);
  float flare=exp(-abs(p.y)*92.-abs(p.x)*5.);
  float rim=line(d-.24,.024)*.56;
  float wave=line(d-(.21+t*.67),.027)*(1.-t)*.83;
  if(kind==2.){
    float theta=fract(atan(p.y,p.x)/6.2831853+.5);
    rim+=line(d-.39,.024)*(.94-.67*step(t,theta));
    rim+=line(d-.46,.041)*line(fract(theta*16.)-.5,.07)*.76;
    wave*=.61;
  }
  float shade=(1.-smoothstep(.49,1.,d));
  vec3 glow=c*(rim+wave+exp(-d*5.1)*.68)+vec3(.86,1.,1.)*(core*2.2+flare*.42);
  float alpha=clamp(max(max(glow.r,glow.g),glow.b)*.49,.0001,.92);
  gl_FragColor=vec4(glow/alpha,alpha*shade);
}`
function batch(u:Uniforms,vert:string,frag:string,fields:string[],segments:number,max:number,rank:number){
  const g=strip(segments,max)
  for(const name of fields)g.setAttribute(name,new T.InstancedBufferAttribute(new Float32Array(max*4),4).setUsage(T.DynamicDrawUsage))
  const mat=new T.ShaderMaterial({uniforms:u,vertexShader:vert,fragmentShader:frag,depthTest:false,
    depthWrite:false,blending:T.AdditiveBlending,side:T.DoubleSide,transparent:true})
  mat.forceSinglePass=true
  const mesh=new T.Mesh(g,mat)
  mesh.frustumCulled=false;mesh.renderOrder=rank
  return mesh
}
export class DecisionLights {
  readonly group=new T.Group()
  private beams
  private points
  private ink:Ink[]=[]
  private pins:Pin[]=[]
  private cache=new Map<number,Arc>()
  private sites?:Sites
  private prev:Action|null=null
  constructor(private u:Uniforms){
    this.beams=batch(u,rayVert,rayFrag,['iA','iB','iC','iD'],36,CAP,6)
    this.points=batch(u,pinVert,pinFrag,['iPoint','iPin'],1,5,7)
    this.points.material.blending=T.NormalBlending
    this.group.add(this.beams,this.points)
    this.group.visible=false
  }
  warm(renderer:T.WebGLRenderer,camera:T.Camera){
    // First-use GPU pipelines are created while the data loader is still up.
    // Zero-area, zero-opacity instances don't introduce any visible markers.
    this.beams.geometry.instanceCount=this.points.geometry.instanceCount=1
    this.group.visible=true
    const target=new T.WebGLRenderTarget(4,4,{depthBuffer:false})
    const old=renderer.getRenderTarget()
    try{renderer.setRenderTarget(target);renderer.render(this.group,camera)}
    finally{
      renderer.setRenderTarget(old)
      target.dispose()
      this.group.visible=false
    }
  }
  update(f:Frame,net:Network,reduced:boolean){
    const v=f.decision
    const u=this.u
    if(this.prev===v&&this.sites===net.view.points)return
    this.prev=v
    if(this.sites!==net.view.points){
      this.sites=net.view.points;this.cache.clear()
    }
    const sites=this.sites
    this.ink=[];this.pins=[]
    this.group.visible=false
    u.uSort.value.x=-1
    u.uJoining.value=0
    u.uIgnite.value=0
    u.uTint.value.setScalar(0)
    u.uExamining.value=v?1:0
    if(!v)return
    const {index:p,kind,node}=v
    const phase=reduced?1:v.part
    if(!reduced&&beginsComponent(v)&&p.source[v.k]===node){
      const point=siteAt(sites,node-1)
      u.uSeed.value.set(point[0],point[1],point[2])
      u.uIgnite.value=v.lead??(kind==='scan'?clamp((v.pos-1+phase)/Math.min(2,p.offset[node+1]-p.offset[node])):0)
    }
    if(kind==='sort'){
      u.uSort.value.set(phase,p.w[p.ranked[0]],p.w[p.ranked[p.ranked.length-1]])
      u.uSortId.value=sortingId(v,phase)
      return
    }
    if(kind==='skip'&&phase>=1)return
    const layers=rays(v,phase)
    for(const r of layers){
      const edge=edgeOf(p,r.id,r.from)
      const kind=net.byId.has(r.id)?0:1
      const key=(2*r.id+kind)*(edge[1]===p.a[r.id]?1:-1)
      let curve=this.cache.get(key)
      if(!curve){
        if(this.cache.size>640)this.cache.clear()
        curve=arc(sites,edge,0,kind)
        this.cache.set(key,curve)
      }
      this.ink.push({...r,curve})
    }
    const pin=(point:T.Vector3,kind:number,t:number,size:number)=>this.pins.push({point,kind,t,size})
    if(kind==='start'||kind==='scan'){
      const pos=siteAt(sites,node-1)
      const start=new T.Vector3(pos[0],pos[1],pos[2])
      const count=p.offset[node+1]-p.offset[node]
      pin(start,SCAN,kind==='start'?0:(v.pos-1+phase)/count,48)
      const birth=u.uIgnite.value
      if(birth>0&&birth<1)pin(start,OPEN,birth,90+54*birth)
      const latest=this.ink.at(-1)
      if(latest&&kind==='scan'&&!v.blocked){
        const tip=arcAt(latest.curve,phase)
        pin(tip,OPEN,phase,17)
        u.uGlimmer.value.copy(tip)
        u.uTint.value.set(.045,.32,.52).multiplyScalar(Math.sin(phase*Math.PI))
      }
    }else {
      const line=this.ink.at(-1)!
      const {curve}=line
      if(kind==='skip'){
        arcAt(curve,.5,u.uGlimmer.value)
        u.uTint.value.set(1,.025,.01).multiplyScalar(.64*line.opacity)
      }else if(kind==='grow'){
        const tip=arcAt(curve,phase)
        pin(tip,GROW,phase,30)
        u.uGlimmer.value.copy(tip)
        u.uTint.value.set(1,.57,.16).multiplyScalar(.95*Math.sin(phase*Math.PI))
        pin(curve.b,OPEN,phase,23)
      }else{
        pin(curve.a,line.kind,phase,32);pin(curve.b,line.kind,phase,32)
        if(kind==='merge'){
          arcAt(curve,.5,u.uJoint.value)
          u.uGlimmer.value.copy(u.uJoint.value)
          u.uTint.value.set(.13,1,.74).multiplyScalar(Math.exp(-((phase-.72)**2)/.016))
          u.uJoining.value=reduced?0:phase
          pin(u.uJoint.value,MERGE,clamp((phase-.58)*2.5),48)
        }
      }
    }
    this.group.visible=true
    if(!this.ink.length&&!this.pins.length)return
    const g=this.beams.geometry
    g.instanceCount=this.ink.length
    this.ink.forEach(({curve:{a,b,c,d},kind,t,opacity,strength},i)=>{
      g.attributes.iA.setXYZW(i,a.x,a.y,a.z,kind)
      g.attributes.iB.setXYZW(i,b.x,b.y,b.z,t)
      g.attributes.iC.setXYZW(i,c.x,c.y,c.z,opacity)
      g.attributes.iD.setXYZW(i,d.x,d.y,d.z,strength)
    })
    const dots=this.points.geometry
    dots.instanceCount=this.pins.length
    this.pins.forEach(({point,kind,t,size},i)=>{
      dots.attributes.iPoint.setXYZW(i,point.x,point.y,point.z,size)
      dots.attributes.iPin.setXYZW(i,kind,t,0,0)
    })
    for(const name of ['iA','iB','iC','iD'])g.attributes[name].needsUpdate=true
    dots.attributes.iPoint.needsUpdate=true;dots.attributes.iPin.needsUpdate=true
  }
  flat(ctx:CanvasRenderingContext2D,stage:Stage){
    ctx.save()
    ctx.lineCap='round'
    const cursor=new T.Vector3()
    for(const {curve,kind,t,opacity,strength} of this.ink){
      const a=stage.project(curve.a),b=stage.project(curve.b),c=stage.project(curve.c),d=stage.project(curve.d)
      ctx.lineWidth=kind<2?1.35:3
      ctx.strokeStyle=tones[kind]
      ctx.shadowColor=tones[kind]
      ctx.shadowBlur=kind<2?3:11
      ctx.globalAlpha=opacity*(.25+strength*.75)
      ctx.setLineDash(kind<4?[5,5]:[])
      const strokeTo=(start:number,end:number)=>{
        ctx.beginPath()
        for(let j=0;j<=20;j++){
          const p=stage.project(arcAt(curve,start+(end-start)*j/20,cursor))
          if(j===0)ctx.moveTo(p.x,p.y)
          else ctx.lineTo(p.x,p.y)
        }
        ctx.stroke()
        const tip=stage.project(arcAt(curve,end,cursor))
        ctx.fillStyle='white';ctx.beginPath();ctx.arc(tip.x,tip.y,3.2,0,Math.PI*2);ctx.fill()
      }
      if(kind===SCAN||kind===VISITED||kind===GROW)strokeTo(0,t)
      else if(kind===TEST||kind===MERGE){
        const d=clamp(t*(kind===MERGE?1.45:1))*.5
        strokeTo(0,d);strokeTo(1,1-d)
      }else{
        ctx.beginPath();ctx.moveTo(a.x,a.y)
        ctx.bezierCurveTo(c.x,c.y,d.x,d.y,b.x,b.y);ctx.stroke()
      }
    }
    ctx.globalAlpha=1;ctx.setLineDash([]);ctx.lineWidth=2
    for(const {point,kind,size} of this.pins){
      const {x,y}=stage.project(point)
      ctx.strokeStyle=ctx.shadowColor=tones[kind]
      ctx.beginPath();ctx.arc(x,y,size*.31,0,Math.PI*2)
      ctx.stroke()
    }
    ctx.restore()
  }
}
