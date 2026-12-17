import { BufferAttribute, InstancedBufferAttribute, InstancedBufferGeometry, Vector3 } from 'three'
import type { Site, Edge } from '../model'
import {siteAt, type Sites} from '../packed'

export interface Arc {
  pipe: Edge
  a: Vector3
  b: Vector3
  c: Vector3
  d: Vector3
  tier: number
  thickness: number
  kind: number
  side: number
  rank: number
}
export function arcAt(a:Arc, t:number, result=new Vector3()) {
  const s=1-t
  return result.copy(a.a).multiplyScalar(s*s*s).addScaledVector(a.c,3*s*s*t)
    .addScaledVector(a.d,3*t*t*s).addScaledVector(a.b,t*t*t)
}
// Choose the neighbouring main with the most continuous tangent at a junction.
// Curve handles are a display property, independent of algorithm and edge direction.
function handle(points:Site[],p:Vector3,q:Vector3,len:number) {
  const dir=q.clone().sub(p).normalize()
  const other=new Vector3(),best=new Vector3()
  let high=.24
  for(const v of points) {
    if(v[3]!==3)continue
    other.set(v[0],v[1],v[2]).sub(p)
    const distance=other.length()
    if(!distance||distance>22)continue
    const score=-other.normalize().dot(dir)-.016*distance
    if(score>high) {best.copy(other);high=score}
  }
  return dir.sub(best).normalize().multiplyScalar(len*.36).add(p)
}
export function arc(points:Sites, pipe:Edge, rank:number, kind:number, side=0, out?:Arc):Arc {
  const [id,from,to] = pipe
  const p=siteAt(points,from-1), q=siteAt(points,to-1)
  const a=(out?.a??new Vector3()).set(p[0],p[1],p[2]), b=(out?.b??new Vector3()).set(q[0],q[1],q[2])
  const len=a.distanceTo(b), tier=Math.min(p[3],q[3])
  let c=(out?.c??new Vector3()).lerpVectors(a,b,.5)
  const backdrop=kind===1&&points.length>16
  const bow=(Math.sin(id*72.435)*.65+.35*Math.cos(id*10))*(backdrop?.085:.14)*(from>to?-1:1)
  c.x+=(b.z-a.z)*bow
  c.z-=(b.x-a.x)*bow
  const bridge = tier===3 ? .115 : .098
  c.y+=Math.min(14,len*(bridge + .07*Math.sin(id*6.3)))+(kind===3?Math.min(4.4,len*.32):0)
  if (backdrop) c.y-=Math.min(len*.12,3)
  let d=(out?.d??new Vector3()).lerpVectors(b,c,2/3)
  c.lerp(a,1/3)
  if(from===to) {
    // Give a self-loop a visible silhouette only while it is inspected.
    const r=points.length<16?26:8
    c.set(a.x-r,a.y+r*.7,a.z-r)
    d.set(a.x+r,a.y+r*.7,a.z-r)
  }else if(Array.isArray(points)&&tier===3&&points.length>30&&points.length<=2000&&kind!==1&&len<=26) {
    c=handle(points,a,b,len)
    d=handle(points,b,a,len)
  }
  const thickness=(tier===3?.45:tier===2?.20:.104)*(points.length<=16?4.7:points.length<=30?2.35:points.length<500?1.21:points.length>14000?Math.min(1,.36*len):1)
  if(out){
    out.pipe=pipe;out.thickness=thickness;out.kind=kind;out.rank=rank;out.tier=tier;out.side=side
    return out
  }
  return {pipe,a,b,c,d,thickness,kind,rank,tier,side}
}

export function strip(steps:number,count:number) {
  const geometry=new InstancedBufferGeometry()
  const positions:number[] = [], order:number[]=[]
  for (let i=0;i<=steps;i++) {
    const f=i/steps
    positions.push(f,-1,0,f,1,0)
    const k=i*2
    if(i)order.push(k-2,k-1,k,k,k-1,k+1)
  }
  geometry.setAttribute('position',new BufferAttribute(new Float32Array(positions),3))
  geometry.setIndex(order)
  geometry.instanceCount=count
  return geometry
}

export function stream(g:InstancedBufferGeometry, name:string,values:number[],width=4){
  g.setAttribute(name,new InstancedBufferAttribute(new Float32Array(values),width))
}

export function conduits(arcs:Arc[],seg:number){
  const g=strip(seg,arcs.length)
  const from:number[]=[], to:number[]=[], mid:number[]=[], next:number[]=[], attr:number[]=[]
  for (const a of arcs) {
    from.push(a.a.x,a.a.y,a.a.z,a.rank)
    to.push(a.b.x,a.b.y,a.b.z,a.pipe[0])
    mid.push(a.c.x,a.c.y,a.c.z,a.thickness)
    next.push(a.d.x,a.d.y,a.d.z)
    attr.push(a.kind,a.tier,a.side,a.a.distanceTo(a.b))
  }
  stream(g,'iA',from)
  stream(g,'iB',to)
  stream(g,'iC',mid)
  stream(g,'iD',next,3)
  stream(g,'iData',attr)
  stream(g,'iWeight',arcs.map(a=>a.pipe[3]),1)
  return g
}
