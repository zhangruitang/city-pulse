import * as T from 'three'
import {Regions} from '../regions'
import {siteAt} from '../packed'
import type {Frame,Illustration} from '../model'
import type {Uniforms} from './network'
import {strip,stream} from './geometry'
import {common} from './pipes'

type Binding={ids:ArrayLike<number>,geometry:T.InstancedBufferGeometry,attribute:T.InstancedBufferAttribute,fresh:boolean}
export class Cells{
  readonly labels:Regions
  private bindings=new Set<Binding>()
  private fresh=false
  private time=0
  constructor(view:Illustration){
    this.labels=new Regions(view)
  }
  bind(g:T.InstancedBufferGeometry,ids:ArrayLike<number>){
    const attribute=new T.InstancedBufferAttribute(new Float32Array(ids.length*4),4).setUsage(T.DynamicDrawUsage)
    const b={ids,geometry:g,attribute,fresh:true}
    this.bindings.add(b)
    g.setAttribute('iRegion',attribute)
    g.addEventListener('dispose',()=>this.bindings.delete(b))
    this.fresh=true
    return ()=>{b.fresh=true;this.fresh=true}
  }
  sync(f:Frame,u:Uniforms,reduced:boolean){
    this.time+=f.delta
    u.uAge.value=this.time
    const change=this.labels.advance(f)
    if(!change&&!this.fresh)return
    for(const b of this.bindings){
      if(!b.fresh&&!change)continue
      const data=b.attribute.array
      let dirty=b.fresh
      for(let i=0;i<b.geometry.instanceCount;i++){
        const key=b.ids[i],color=this.labels.color(key),p=i*4
        if(!b.fresh&&data[p]===color)continue
        data[p+1]=b.fresh||reduced?color:data[p]
        data[p]=color
        data[p+2]=this.time-(b.fresh||reduced?1:0)
        data[p+3]=this.labels.delay(key)
        dirty=true
      }
      b.fresh=false
      if(dirty)b.attribute.needsUpdate=true
    }
    this.fresh=false
  }
}

// Small projected pools on the terrain. Sparse per-site sampling keeps the
// contours of each island open instead of filling a bounding rectangle.
const vertex=common+/* glsl */`
attribute vec4 iPoint;
attribute vec4 iDetails;
attribute vec4 iRegion;
varying vec2 coord;
varying vec4 light;
void main(){
  vec3 p=iPoint.xyz;
  float side=iDetails.y;
  float split=splitTime(iRegion.w);
  float connected=max(activation(iDetails.z),1.-step(.86,uIntro));
  float tint=max(zonePower(iRegion),step(.5,side)*split);
  float brightness=max(tint*.76,step(.5,side)*split)*(.08+.92*connected);
  float zoom=clamp(length(cameraPosition-p)/107.,.023,1.);
  float strength=brightness*iDetails.w*(.85+.16*cos(pulsePhase(iRegion,side)))*appear(p)*(.52+.48*zoom);
  coord=vec2(position.x*2.-1.,position.y);
  light=vec4(zone(vec3(.04,.35,.48),iRegion,side),strength);
  vec3 point=vec3(p.x,p.y*.53-5.,p.z)+vec3(coord.x,0.,coord.y)*iPoint.w*zoom;
  gl_Position=projectionMatrix*viewMatrix*vec4(point,1.);
}
`
const fragment=/* glsl */`
varying vec2 coord;
varying vec4 light;
void main(){
  float shape=dot(coord,coord);
  if(shape>=1.||light.a<.001)discard;
  gl_FragColor=vec4(light.rgb,light.a*pow(1.-shape,3.));
}
`
export function pools(view:Illustration,cells:Cells,first:Int32Array,sites:number[],u:Uniforms){
  const ids=[],data=[],pos=[]
  const stride=Math.max(1,Math.ceil(sites.length/950))
  const small=view.points.length<=28
  for(let j=0;j<sites.length;j+=stride){
    const id=sites[j]
    const [x,y,z,level]=siteAt(view.points,id-1)
    ids.push(id)
    pos.push(x,y,z,small?31:10+level*1.7)
    data.push(id,view.event?Number(view.event.sides[id-1]):0,first[id-1],small?.32:sites.length<700?.13:.059)
  }
  const g=strip(1,ids.length)
  stream(g,'iPoint',pos)
  stream(g,'iDetails',data)
  cells.bind(g,ids)
  const m=new T.ShaderMaterial({uniforms:u,vertexShader:vertex,fragmentShader:fragment,depthWrite:false,
    depthTest:false,transparent:true,blending:T.AdditiveBlending,side:T.DoubleSide})
  m.forceSinglePass=true
  const mesh=new T.Mesh(g,m)
  mesh.frustumCulled=false;mesh.renderOrder=-3
  return mesh
}
