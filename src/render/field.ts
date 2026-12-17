import * as T from 'three'

const noise = /* glsl */`
float rand(vec2 p){
  vec3 a=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));
  a+=dot(a,a.yxz+33.33);
  return fract((a.x+a.y)*a.z);
}
float noise(vec2 uv){
  vec2 i=floor(uv),f=fract(uv);
  vec2 w=f*f*(3.-2.*f);
  return mix(mix(rand(i),rand(i+vec2(1,0)),w.x),
    mix(rand(i+vec2(0,1)),rand(i+vec2(1,1)),w.x),w.y);
}
`
export const skyVert=/* glsl */`
varying vec2 coord;
void main(){coord=uv;gl_Position=vec4(position.xy,1.,1.);}
`
export const skyFrag=noise+/* glsl */`
varying vec2 coord;
uniform float uTime;
void main(){
  vec2 p=coord;
  vec2 s=p*vec2(2.6,6.)+vec2(.005*uTime,.24*p.x);
  float mist=noise(s)*.46+noise(s*2.12)*.3+noise(s*4.32)*.16+noise(s*9.3)*.08;
  float horizon=.62+.116*sin(3.5*p.x+.08)-.043*p.x+.03*(mist-.5);
  float depth=p.y-horizon;
  float fog=exp(-abs(depth)*8.5);
  float light=exp(-length((p-vec2(.39,.759))*vec2(4.8,10.8)));
  float east=exp(-length((p-vec2(.86,.62))*vec2(3.9,5.9)));
  vec3 c=mix(vec3(.013,.047,.109),vec3(.066,.172,.285),p.y);
  vec3 air=mix(vec3(.87,.25,.215),vec3(.018,.44,.63),smoothstep(.08,.68,p.x));
  c+=air*(.25+mist)*fog*.70;
  c+=vec3(1.,.60,.22)*light*(.42+.48*mist);
  c+=vec3(.015,.29,.43)*east*(.3+.85*mist);
  c+=vec3(.043,.10,.15)*mist;
  c*=1.-smoothstep(.24,.61,p.y)*.34*exp(-pow(abs(p.x-.49)*2.,2.));
  c+=.015*(rand(gl_FragCoord.xy)-.5);
  gl_FragColor=vec4(c,1.);
}
`
const relief=/* glsl */`
float land(vec2 p){
  float winding=p.y-9.+.30*p.x+12.*sin(p.x*.063-.38)+4.*sin(p.x*.122);
  float hills=.34*sin(p.y*.057+p.x*.018)+.21*cos(p.x*.064-p.y*.022)+
    .24*sin(p.x*.041-p.y*.063+3.*sin(p.y*.03));
  return 3.4*hills+.7*sin(p.y*.11+p.x*.017)*cos(p.x*.089) - 4.4*exp(-.003*winding*winding);
}
`
export const fieldVert=relief+/* glsl */`
varying vec3 vWorld;
void main(){
  vec2 p=position.xy;
  vec3 v=vec3(p.x,land(p)-9.,p.y);
  vWorld=v;
  gl_Position=projectionMatrix*viewMatrix*vec4(v,1.);
}
`
export const fieldFrag=relief+noise+/* glsl */`
varying vec3 vWorld;
uniform float uIntro;
uniform vec3 uSort;
uniform float uIgnite;
uniform vec3 uSeed;
float ink(float x,float line){
  float dx=max(.0001,fwidth(x));
  return clamp(1.-abs(fract(x+.5)-.5)/dx,0.,1.)*min(1.,line/dx);
}
void main(){
  vec2 p=vWorld.xz;
  float r=length(p*vec2(.0077,.0116));
  float veil=(1.-smoothstep(.72,1.72,r))*smoothstep(.04,.78,uIntro);
  if(veil<.003)discard;
  float h=land(p)+.14*sin(p.x*.22+p.y*.19);
  float z=1.3*h+noise(p*.014)*1.7;
  float contour=ink(z,.14)*.27+ink(z*3.,.10)*.24+ink(z*.25,.076)*.18;
  float area=noise(p*.018)*.62+.16+noise(p*.041)*.22;
  float dither=rand(floor(p*2.));
  vec2 district=mat2(.891,.453,-.453,.891)*p;
  vec2 g=district/vec2(3.5,2.4);
  float streets=ink(g.x,.084)+ink(g.y,.08)+.5*ink(g.x*.2,.06);
  float cells=rand(floor(g));
  float tile=step(.23,cells)*step(.055,min(fract(g).x,fract(g).y));
  float urban=(streets*.20+.17*tile*cells)*(1.-smoothstep(.51,1.12,r))*smoothstep(.23,.73,area);
  float intensity=(contour*(.20+1.3*area*area)*(.79+.31*dither)+urban+.052*area)*veil;
  vec3 color=mix(vec3(.21,.54,.65),vec3(.07,.54,.81),area);
  color=mix(color,vec3(.98,.45,.26),.69*(1.-smoothstep(-91.,-28.,p.x+p.y*.48)));
  // A coherent sweep in terrain coordinates; the crest meets the actual
  // pipe and node buffers as it travels outwards from the first junction.
  bool seed=uIgnite>0.;
  float t=seed?uIgnite:uSort.x;
  if(t>0.&&t<1.){
    float reach=seed?length(p-uSeed.xz):length(p*vec2(.91,1.12));
    float front=reach-t*(seed?128.:154.);
    float echo=seed?reach-t*45.:front+29.;
    float crest=exp(-abs(front)*1.28)+.64*exp(-abs(echo)*1.45);
    float pool=exp(-abs(front)*.156)+.37*exp(-abs(echo)*.29);
    float envelope=veil*smoothstep(.0,.13,t)*(1.-smoothstep(.65,1.,t));
    vec3 tint=seed?vec3(.15,.97,.89):mix(vec3(.07,.7,1.),vec3(1.,.68,.19),smoothstep(.5,1.,t));
    color=mix(color,tint,clamp(.72*pool+.24*crest,0.,1.));
    intensity+=envelope*(.115*crest+.105*pool+contour*pool*.67);
  }
  gl_FragColor=vec4(color,intensity);
}
`
const dustVert=relief+/* glsl */`
uniform float uTime;
uniform float uIntro;
uniform float uHeight;
uniform float uDpr;
attribute vec4 aInfo;
varying vec4 tint;
void main(){
  vec3 p=position;
  float amount=aInfo.x;
  float key=aInfo.y, tier=aInfo.z;
  float drift=aInfo.w;
  float twinkle=.77+.23*sin(key*411.+uTime*(.28+key*.74));
  if(tier>1.5) {
    p.x+=sin(key*119.+uTime*.14)*drift;
    p.y+=cos(key*47.+uTime*.21)*drift;
  } else {
    p.y=land(p.xz)-8.88+tier;
  }
  vec4 v=viewMatrix*vec4(p,1.);
  gl_Position=projectionMatrix*v;
  float d=clamp(178./(-v.z),.55,2.2);
  float radius=amount*d;
  gl_PointSize=max(1.,uDpr*radius);
  vec3 color=mix(vec3(.29,.97,.88),vec3(.53,.78,1.),key);
  if(key>.72)color=vec3(1.,.56,.21);
  float a=tier>1.5?.84:.58;
  float fade=tier>1.5?1.:1.-smoothstep(.7,1.45,length(p.xz*vec2(.007,.011)));
  tint=vec4(color*twinkle,fade*a*smoothstep(.0,.68,uIntro)*min(1.,radius*radius));
}
`
const dustFrag=/* glsl */`
varying vec4 tint;
void main(){
  vec2 uv=gl_PointCoord*2.-1.;
  gl_FragColor=vec4(tint.rgb,tint.a*(1.-smoothstep(.0,1.,dot(uv,uv))));
}
`
export function atmosphere(u:Record<string,T.IUniform>) {
  let seed=1935
  function rand() {return (seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296}
  const quad=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
    uniforms:u,vertexShader:skyVert,fragmentShader:skyFrag,depthTest:false,depthWrite:false
  }))
  quad.frustumCulled=false
  quad.renderOrder=-10
  const surface=new T.Mesh(new T.PlaneGeometry(490,365,155,110),new T.ShaderMaterial({
    uniforms:u,vertexShader:fieldVert,fragmentShader:fieldFrag,transparent:true,
    side:T.DoubleSide,depthWrite:false,blending:T.AdditiveBlending
  }))
  surface.material.forceSinglePass=true
  surface.frustumCulled=false
  surface.renderOrder=-8
  const a:number[]=[],info:number[]=[]
  for(let i=0;i<33500;i++) {
    const x=rand()*330-165, z=rand()*220-110
    a.push(x,0,z)
    info.push(.46+Math.pow(rand(),5)*1.95,rand(),rand()*.35,0)
  }
  for(let i=0;i<1550;i++) {
    a.push(rand()*375-188,rand()*108-30,rand()*270-125)
    info.push(.65+Math.pow(rand(),6)*3.6,rand(),2,rand()*2.4)
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(a,3))
  g.setAttribute('aInfo',new T.Float32BufferAttribute(info,4))
  const dust=new T.Points(g,new T.ShaderMaterial({uniforms:u,vertexShader:dustVert,fragmentShader:dustFrag,
    depthWrite:false,transparent:true,blending:T.AdditiveBlending}))
  dust.renderOrder=-7
  dust.frustumCulled=false
  const environment=new T.Group()
  environment.add(surface,dust)
  return {quad, environment}
}
