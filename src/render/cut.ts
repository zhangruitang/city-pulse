import * as T from 'three'
import {arcAt,type Arc} from './geometry'
import {smooth} from '../regions'
import type {Uniforms} from './network'

export type FaultLines={source:Arc,repair:Arc|null,options:Arc[]}
export type Pose={pos:T.Vector3,target:T.Vector3}
type Shot={at:T.Vector3,d:number}
type Basis={forward:T.Vector3,right:T.Vector3,up:T.Vector3}
const {clamp,lerp}=T.MathUtils
const samples=(a:Arc)=>[a.a,arcAt(a,.25),arcAt(a,.5),arcAt(a,.75),a.b]
function basis(yaw:number,elevation:number):Basis{
  const forward=new T.Vector3(Math.sin(yaw)*Math.cos(elevation),Math.sin(elevation),Math.cos(yaw)*Math.cos(elevation))
  const right=new T.Vector3(Math.cos(yaw),0,-Math.sin(yaw))
  return {forward,right,up:forward.clone().cross(right)}
}
function span(points:T.Vector3[]){
  const bounds=new T.Box3().setFromPoints(points)
  return bounds.getSize(new T.Vector3()).length()
}

// Fit each projected endpoint and handle along the optical axis. Reserve
// header, transport and right-hand controls in portrait as well as landscape.
function frame(points:T.Vector3[],axes:Basis,fx:number,fy:number,min:number):Shot{
  const at=new T.Box3().setFromPoints(points).getCenter(new T.Vector3())
  const delta=new T.Vector3()
  let left=Infinity,right=-Infinity,bottom=Infinity,top=-Infinity
  for(const p of points){
    delta.subVectors(p,at)
    const x=delta.dot(axes.right),y=delta.dot(axes.up),z=delta.dot(axes.forward)
    left=Math.min(left,x-fx*z);right=Math.max(right,x+fx*z)
    bottom=Math.min(bottom,y-fy*z);top=Math.max(top,y+fy*z)
  }
  at.addScaledVector(axes.right,(right+left)*.5).addScaledVector(axes.up,(top+bottom)*.5)
  const d=Math.max(min,(right-left)/fx*.5,(top-bottom)/fy*.5)
  return {at,d:Math.min(940,d)}
}

function obstruction(line:T.Vector3[],points:T.Vector3[],axes:Basis,distance:number){
  // A projected screen-space capsule in front of each half of the curve.
  const dis=new T.Vector3(),end=new T.Vector3(),pad=Math.max(.015,distance*.023)
  let result=0
  for(let i=0;i<4;i+=2){
    const start=line[i]
    end.subVectors(line[i+2],start)
    const x=end.dot(axes.right),y=end.dot(axes.up),z=end.dot(axes.forward)
    const len=Math.max(.000001,x*x+y*y)
    for(const p of points){
      dis.subVectors(p,start)
      const u=dis.dot(axes.right),v=dis.dot(axes.up)
      const t=clamp((u*x+v*y)/len,0,1)
      const r=(u-t*x)**2+(v-t*y)**2
      if(r>pad*pad)continue
      const depth=dis.dot(axes.forward)-z*t
      result+=(depth>0?1:.21)*(1-r/(pad*pad))
    }
  }
  return result
}

// Score the shot once, never search angles on the animation hot path.
export function directCut(lines:FaultLines,active:Arc[],start:Pose,camera:T.PerspectiveCamera,
                            width:number,height:number,n:number){
  const a=samples(lines.source),b=lines.repair?samples(lines.repair):a
  const routes=lines.options.flatMap(samples)
  const tiny=n<=8,far=n>14000,small=n<=32
  const from=start.pos.clone().sub(start.target),initial=from.length()
  const yaw=Math.atan2(from.x,from.z),el=Math.asin(from.y/initial)
  const slope=Math.tan(camera.fov*Math.PI/360)
  const centre=.5-(camera.view?.offsetY??0)/height
  const above=height<=520?height*.29:width<=640?Math.min(246,height*.341):Math.min(244,height*.32)
  const below=height<=520?height*.32:width<=640?Math.min(273,height*.34):Math.min(270,height*.31)
  const vertical=clamp(Math.min(centre-above/height,1-centre-below/height)*2,.17,.50)
  const fx=slope*width/height*(width<640?.66:.76),fy=slope*vertical
  const nearby:T.Vector3[]=[]
  const nearRadius=Math.max(far?2.4:18,span(a)*2,span(b)*2)
  for(const edge of active){
    if(edge.kind===4)continue
    const p=edge.a
    if(p.distanceToSquared(a[2])>nearRadius**2&&p.distanceToSquared(b[2])>nearRadius**2)continue
    nearby.push(p,arcAt(edge,.5))
    if(nearby.length>=1300)break
  }
  const near=(pts:T.Vector3[])=>Math.max(tiny?Math.min(initial*.83,202):small?58:far?.58:21,span(pts)*(small?1.42:3.2))
  const minSource=near(a),minRepair=near(b)
  const compare=[...a,...b,...routes]
  const overlap=a[2].clone().sub(b[2])
  const ratio=(p:T.Vector3,axis:T.Vector3)=>Math.sqrt(Math.max(0,1-p.clone().normalize().dot(axis)**2))
  let best=-Infinity,axis=basis(yaw,el),startShot={at:a[2],d:initial},endShot={at:b[2],d:initial}
  for(const offset of [0,.32,-.32,.67,-.67,1.08,-1.08,1.49,-1.49]){
    for(const pitch of [clamp(el,.45,1.26),.73,1.03,1.31]){
      const local=basis(yaw+offset,pitch)
      const fitA=frame(a,local,fx,fy,minSource)
      const fitB=frame(b,local,fx,fy,minRepair)
      const hidden=obstruction(a,nearby,local,fitA.d)+obstruction(b,nearby,local,fitB.d)
      const openness=ratio(a[4].clone().sub(a[0]),local.forward)+ratio(b[4].clone().sub(b[0]),local.forward)
      const whole=frame(compare,local,fx,fy,Math.max(minSource,minRepair))
      const scatter=whole.d/Math.max(minSource,minRepair)
      const clarity=2.6*openness+.92*ratio(overlap,local.forward)-.7*Math.log1p(hidden)-1.34*Math.log(scatter)
      const score=clarity-(small?1.45:.59)*Math.abs(offset)-.49*Math.abs(pitch-el)
      if(score>best){best=score;axis=local;startShot=fitA;endShot=fitB}
    }
  }
  // The comparison frame contains all eight rendered arcs. The following
  // close-up is independent of the farthest alternative.
  const wide=frame(compare,axis,fx,fy,Math.max(startShot.d,endShot.d)*1.07)
  if(tiny||!lines.repair){
    if(tiny)startShot=endShot=wide
    else endShot=wide
  }
  const pose=(t:number,eye:T.Vector3,look:T.Vector3)=>{
    const pan=smooth(t,.234,.394),toWinner=smooth(t,.568,.737)
    const hold=smooth(t,0,.203)*(1-smooth(t,.835,1))
    look.lerpVectors(startShot.at,wide.at,pan).lerp(endShot.at,toWinner)
    const d=lerp(lerp(startShot.d,wide.d,pan),endShot.d,toWinner)
    // Centre earlier on a deep zoom so the small street never shoots past.
    const lock=d<initial?1-(1-hold)**1.76:hold**1.52
    look.lerp(start.target,1-lock)
    eye.copy(from).normalize().lerp(axis.forward,hold).normalize()
      .multiplyScalar(lerp(initial,d,hold)).add(look)
  }
  return {pose,wide,startShot,endShot}
}

// Same camera and clip coordinates as the vertex shader. The foreground
// attenuator bends at the real midpoint, even after manual camera movement.
export function corridor(lines:FaultLines,camera:T.Camera,u:Uniforms,aspect:number){
  const v=new T.Vector3()
  let depth=0
  function line(a:Arc,ends:T.Vector4,mid:T.Vector2){
    v.copy(a.a).project(camera)
    ends.x=v.x*aspect;ends.y=v.y
    v.copy(a.b).project(camera)
    ends.z=v.x*aspect;ends.w=v.y
    arcAt(a,.5,v).applyMatrix4(camera.matrixWorldInverse)
    depth=Math.max(depth,-v.z)
    v.applyMatrix4(camera.projectionMatrix)
    mid.set(v.x*aspect,v.y)
  }
  line(lines.source,u.uCutLine.value,u.uCutMid.value)
  if(lines.repair)line(lines.repair,u.uAltLine.value,u.uAltMid.value)
  const comparing=u.uPhase.value>=.33&&u.uPhase.value<.69
  u.uRoutesN.value=comparing?lines.options.length:0
  if(comparing)lines.options.forEach((a,i)=>line(a,u.uRoutes.value[i],u.uBends.value[i]))
  u.uEyeDepth.value=depth
}
