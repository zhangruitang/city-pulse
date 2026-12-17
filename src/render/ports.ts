import * as T from 'three'
import type {Uniforms} from './network'
import type {FaultLines} from './cut'
import {stream,strip} from './geometry'

// Endpoint glows are always projected from actual junctions. Their halo is
// quiet on unselected options and follows the successful pipe into service.
const vert=/* glsl */`
attribute vec4 iAnchor;
attribute vec2 iState;
uniform float uHeight;
uniform float uPhase;
uniform float uEvent;
uniform float uTime;
uniform float uFlow;
varying vec2 coord;
varying vec4 vTone;
void main(){
  bool broken=iAnchor.w<0.;
  float selected=max(0.,iAnchor.w);
  float emphasis=selected*smoothstep(.535,.612,uPhase);
  float start=broken?smoothstep(.092,.144,uPhase):smoothstep(.346+iState.x,.456+iState.x,uPhase);
  float end=broken?1.-smoothstep(.344,.559,uPhase):mix(1.-smoothstep(.545,.672,uPhase),1.-smoothstep(.808,.944,uPhase),selected);
  float strength=uEvent*start*end;
  float alive=.89+.11*uFlow*cos(uTime*4.7+iState.y*2.);
  float pixels=(broken?19.:18.+7.*emphasis)*clamp(uHeight/770.,.77,1.09);
  coord=vec2(position.x*2.-1.,position.y);
  vec3 color=broken?vec3(1.,.14,.049):mix(vec3(1.,.84,.42),vec3(.35,1.,.51),emphasis);
  vTone=vec4(color,strength*alive);
  vec4 p=viewMatrix*vec4(iAnchor.xyz,1.);
  p.xy+=coord*pixels*(-2.*p.z/(uHeight*projectionMatrix[1][1]));
  gl_Position=projectionMatrix*p;
}`
const frag=/* glsl */`
varying vec2 coord;
varying vec4 vTone;
void main(){
  float d=length(coord);
  if(d>1.||vTone.a<.001)discard;
  float dotLight=1.-smoothstep(.065,.205,d);
  float halo=exp(-d*4.3);
  float rim=1.-smoothstep(.01,.078,abs(d-.306));
  vec3 light=vTone.rgb*(.92*rim+.72*halo)+dotLight*vec3(1.,1.,.93);
  gl_FragColor=vec4(light,vTone.a*min(1.,.84*rim+dotLight+1.24*halo));
}`
export function portLights(lines:FaultLines,u:Uniforms){
  const pos:number[]=[],meta:number[]=[]
  const taken=new Set<number>()
  for(const [i,a] of [lines.source,...lines.options].entries()){
    for(const [node,p] of [[a.pipe[1],a.a],[a.pipe[2],a.b]] as const){
      if(i&&taken.has(node))continue
      if(i)taken.add(node)
      pos.push(p.x,p.y,p.z,i?Number(a.pipe[0]===lines.repair?.pipe[0]):-1)
      meta.push(i*.004,i)
    }
  }
  const geom=strip(1,pos.length/4)
  stream(geom,'iAnchor',pos)
  stream(geom,'iState',meta,2)
  const mat=new T.ShaderMaterial({uniforms:u,vertexShader:vert,fragmentShader:frag,depthWrite:false,
    depthTest:false,transparent:true,side:T.DoubleSide})
  mat.forceSinglePass=true
  const mesh=new T.Mesh(geom,mat)
  mesh.renderOrder=11
  mesh.frustumCulled=false
  return mesh
}
