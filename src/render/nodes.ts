import { common } from './pipes'

export const nodeVert=common+/* glsl */`
attribute vec4 iRegion;
attribute float iWasHub;
attribute vec4 iPoint;
attribute vec4 iId;
varying vec4 vInfo;
varying vec4 vLevel;
varying vec2 vUv;
varying vec3 vColor;
void main(){
  vec3 p=iPoint.xyz;
  float tier=iPoint.w;
  float id=iId.x,side=iId.y;
  float onPath=activation(iId.z);
  float priority=mix(iWasHub,iId.w,smoothstep(.825,.973,uPhase))*step(uTotal,uProgress)*uBeacons;
  float intro=1.-smoothstep(.81,.94,uIntro);
  onPath=max(onPath,intro*.73);
  if(uIgnite>0.||uSort.x>0.)onPath=max(onPath,min(1.,wave(p)*1.26));
  float selected=step(abs(uFocus-id),.25);
  vec4 view=viewMatrix*vec4(p,1.);
  float px=-view.z*2./(uHeight*projectionMatrix[1][1]);
  float size=max((.07+tier*tier*.074)/px,.74+tier*.59)*uDensity;
  if(uNodes>14000.)size=min(size,mix(3.12,1.13,smoothstep(.18,31.,-view.z)));
  else if(uNodes>=32.)size=min(size,9.-2.5*uGuide);
  if(uNodes>=12.&&uNodes<32.)size*=1.84;
  if(uTotal<12.)size*=2.65;
  size*=mix(.59,1.,onPath);
  float brightness=clamp(1.25+view.z*.0016,.56,1.);
  float beacon=max(priority,selected);
  float core=max(size,beacon*(5.8+selected*1.5));
  float w=max(core*6.,beacon*32.);
  vec2 uv=vec2(position.x*2.-1.,position.y);
  view.xy+=uv*w*px;
  vUv=uv*w;
  vInfo=vec4(core,brightness,priority,onPath);
  float arrival=smoothstep(-.08,.018,uReveal.z-id/max(uNodes,1.))*smoothstep(.0,.03,uIntro);
  float clear=clearSight(projectionMatrix*viewMatrix*vec4(p,1.),side);
  #ifdef LOCAL
  clear*=detailFade(p);
  #endif
  vLevel=vec4(arrival*clear,selected,hash(id),tier);
  vec3 base=networkColor(id,tier,p);
  float crest=exp(-56.*abs(uIntro-id/max(uNodes,1.)*.122-.024));
  float join=sin(smoothstep(.0,.34,uAge-iRegion.z)*3.14159);
  vColor=zone(base,iRegion,side)+wave(p)+.53*breathe(p)+.86*crest+.38*join;
  gl_Position=projectionMatrix*view;
}
`
export const nodeFrag=common+/* glsl */`
varying vec4 vInfo;
varying vec4 vLevel;
varying vec2 vUv;
varying vec3 vColor;
float ring(float d,float r,float a) { return 1.-smoothstep(a*.22,a,abs(d-r)); }
void main(){
  float d=length(vUv),r=vInfo.x,q=d/r,onPath=vInfo.w;
  float hub=vInfo.z,focus=vLevel.y;
  float beacon=max(hub,focus);
  float edge=1.-smoothstep(r-.54,r+.54,d);
  float flicker=sin(vLevel.z*37.+uTime*2.3)*.07*uFlow;
  float shift=fract(uTime*.34+vLevel.z);
  float glow=exp(-q*.84)*(.64+flicker+.2*beacon);
  float outer=beacon*(.98*ring(d,r+5.2,1.18)+ring(d,r+6.+shift*16.,1.25)*(1.-shift)*.88*uFlow);
  float pin=beacon*exp(-abs(vUv.y)*1.45-abs(vUv.x)*.13)*.86;
  vec3 col=mix(vColor,vec3(1.,.69,.13),hub);
  col=mix(col,vec3(.5,1.,.7),focus);
  float z=sqrt(max(0.,1.-q*q));
  float metal=smoothstep(2.,6.,r);
  float spec=pow(max(.0,dot(vec3(vUv/r,z),vec3(-.32,.52,.79))),8.);
  vec3 lit=col*mix(1.,.3+.36*z,metal);
  lit+=vec3(.92,1.,1.)*(.93*pow(z,4.)+.53*spec+.2*(1.-metal));
  lit+=col*ring(q,.86,.14)*metal*.85;
  float opacity=clamp(edge+glow+outer+pin,.0,1.);
  vec3 c=lit*edge+col*(glow+outer+pin);
  float alpha=vInfo.y*vLevel.x*opacity*mix(.53,1.,onPath);
  if(alpha<.008) discard;
  gl_FragColor=vec4(c/max(.01,opacity),alpha);
}
`
// Vertical datum lines make the height field legible without modelling buildings.
export const lineVert=common+/* glsl */`
attribute vec4 aInfo;
varying vec4 vTint;
void main(){
  vec3 p=position;
  float onPath=activation(aInfo.y);
  vec3 c=networkColor(aInfo.z,1.,p);
  float height=aInfo.x;
  float a=(height*(.035+.12*onPath)+.03)*(1.-uGuide*.88);
  if(aInfo.w>0.&&uProgress>=uTotal&&uBeacons>.5) {
    c=vec3(1.,.60,.21);
    a=height*.56;
  }
  vTint=vec4(c,a*appear(p));
  gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
}
`
export const lineFrag=/* glsl */`
varying vec4 vTint;
void main(){gl_FragColor=vTint;}
`
