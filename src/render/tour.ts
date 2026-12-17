import { MathUtils, Spherical, Vector3 } from 'three'
import {edgeAt,siteAt} from '../packed'
import type { Illustration } from '../model'

// A closed, continuous 3D path. Fractional time can be paused and restored.
// An orbit goes from the current overview, down through a hub, and back.
export class Tour {
  private time=0
  private phase=new Spherical()
  private bearing=new Spherical()
  private hub:Vector3
  private neighbour:Vector3
  private zoom:number
  readonly start:Vector3
  readonly centre:Vector3
  playing=true
  constructor(position:Vector3,centre:Vector3,view:Illustration,aspect:number) {
    this.start=position.clone()
    this.centre=centre.clone()
    this.bearing.setFromVector3(this.start.clone().sub(centre))
    const first=view.hubs[0]?.id??(view.edges.length?edgeAt(view.edges,Math.floor(view.edges.length*.36))[1]:1)
    const world=(id:number)=>new Vector3().fromArray(siteAt(view.points,id-1))
    this.hub=world(first)
    const alternate=view.hubs.slice(1).map(h=>world(h.id)).find(p=>p.distanceTo(this.hub)>14)
    this.neighbour=alternate??this.hub
    const compact=view.points.length<16
    this.zoom=Math.max(compact?128:68,Math.min(compact?225:119,110/Math.max(.7,aspect)))
    if(aspect<.84)this.zoom*=1.45
  }
  advance(dt:number,pos:Vector3,aim:Vector3) {
    if(this.playing)this.time=(this.time+dt)%44
    const a=this.time*Math.PI/22
    const push=(1-Math.cos(a))*.5
    const b=this.bearing
    const theta=b.theta+a-.40*Math.sin(a)
    // Tilt gently downward when far above the terrain. The low pass sits
    // above the relief so that even deep valleys stay in the frustum.
    const polar=MathUtils.lerp(b.phi,1.23+.065*Math.sin(2*a),push)
    const radius=MathUtils.lerp(b.radius,this.zoom,push)
    aim.copy(this.hub).lerp(this.neighbour,.36+.36*Math.sin(a)).lerp(this.centre,1-push)
    pos.setFromSpherical(this.phase.set(radius,polar,theta)).add(aim)
  }
}
