import {siteAt} from '../packed'
import * as T from 'three'
import type { Illustration } from '../model'
import type { Uniforms } from './network'
import { strip, stream } from './geometry'
import { common } from './pipes'

// A caustic pool and a beacon share a single instanced sprite per junction.
// Their locations and appearance are driven by the return order of the engine.
const signalVertex=common+/* glsl */`
attribute vec4 iP;
attribute vec4 iState;
varying vec2 uvLocal;
varying vec4 vStyle;
varying vec3 vLight;
void main(){
  vec3 p=iP.xyz;
  float tier=iP.w;
  float key=iState.z;
  float energy=breathe(p)+wave(p)*1.25;
  float hub=iState.y*step(uTotal,uProgress)*uBeacons*(1.-uEvent+uEvent*smoothstep(.825,.947,uPhase));
  float fresh=(1.-smoothstep(1.,min(14.,2.+uTotal*.019),uProgress-iState.x))*(1.-step(uTotal,uProgress));
  float lit=activation(iState.x)*appear(p)*(1.-.79*uGuide);
  vec4 eye=viewMatrix*vec4(p,1.);
  vec2 corner=vec2(position.x*2.-1.,position.y);
  float size=tier>2.5?44.:21.;
  size=clamp(size*211./(-eye.z),size*.5,size*1.75)*uDensity;
  float extent=max(size,hub*85.);
  float px=-2.*eye.z/(uHeight*projectionMatrix[1][1]);
  vec2 delta=corner*extent;
  if(hub>.0)delta.y+=extent*.48;
  eye.xy+=delta*px;
  uvLocal=delta/size;
  vLight=sideColor(networkColor(key,tier,p),iState.w);
  vStyle=vec4(lit,hub,energy+fresh,tier);
  gl_Position=projectionMatrix*eye;
}
`

const signalFragment=common+/* glsl */`
varying vec2 uvLocal;
varying vec4 vStyle;
varying vec3 vLight;
void main(){
  float light=vStyle.x,hub=vStyle.y,pulse=vStyle.z,tier=vStyle.w;
  vec2 q=uvLocal;
  float r=length(q);
  float pool=pow(max(0.,1.-r),3.);
  float spec=exp(-abs(q.y)*100.-abs(q.x)*4.6);
  float flare=exp(-abs(q.y)*42.-abs(q.x)*7.7);
  vec3 col=vLight;
  float power=.075+.12*step(2.5,tier)+pulse*.29;
  float shade=power*(pool+spec*1.25+flare*.4);
  if(hub>.01) {
    col=vec3(1.,.59,.125);
    float shaft=exp(-abs(q.x)*22.-abs(q.y)*1.56);
    float fine=exp(-abs(q.x)*95.-abs(q.y)*.94);
    float cutoff=smoothstep(-.6,.03,q.y)*(1.-smoothstep(.3,1.46,q.y));
    shade+=cutoff*(.53*shaft+.72*fine)+.13*pool+.75*spec;
  }
  if(shade<.003)discard;
  gl_FragColor=vec4(col,light*shade);
}
`

export function signals(view:Illustration,first:Int32Array,u:Uniforms){
  const elite=new Set(view.hubs.slice(0,5).map(h=>h.id))
  const a:number[]=[],states:number[]=[]
  const show=(i:number)=>{
    const point=siteAt(view.points,i)
    const hub=elite.has(i+1)?1:0
    if((point[3]<2||view.points.length>3600)&&!hub)return
    a.push(...point)
    states.push(first[i],hub,i+1,view.event?Number(view.event.sides[i]):0)
  }
  if(view.points.length>3600){for(const id of elite)show(id-1)}
  else for(let i=0;i<view.points.length;i++)show(i)
  const g=strip(1,states.length/4)
  stream(g,'iP',a)
  stream(g,'iState',states)
  const mat=new T.ShaderMaterial({uniforms:u,vertexShader:signalVertex,fragmentShader:signalFragment,
    depthWrite:false,depthTest:false,blending:T.AdditiveBlending,transparent:true,side:T.DoubleSide})
  mat.forceSinglePass=true
  const m=new T.Mesh(g,mat)
  m.frustumCulled=false
  m.renderOrder=5
  return m
}
