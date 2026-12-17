// Analytic cylinder impostors. A swept cubic centreline lives in world
// space. The fragment reconstructs the round normal across the projected tube,
// keeping the glass edge and a subpixel core visible at city-wide scales.
export const common = /* glsl */ `
uniform float uTime;
uniform float uAge;
uniform float uNodes;
uniform float uPipes;
uniform vec4 uReveal;
uniform vec3 uSeed;
uniform float uIgnite;
uniform vec4 uDetail;
uniform float uGuide;
uniform vec4 uCutLine;
uniform vec4 uAltLine;
uniform vec2 uCutMid;
uniform vec2 uAltMid;
uniform float uChosenAlt;
uniform vec4 uRoutes[8];
uniform vec2 uBends[8];
uniform int uRoutesN;
uniform float uViewRatio;
uniform float uEyeDepth;
uniform float uProgress;
uniform float uTotal;
uniform float uIntro;
uniform float uPhase;
uniform float uHover;
uniform float uFocus;
uniform float uHeight;
uniform float uFlow;
uniform float uBeacons;
uniform float uContext;
uniform float uDensity;
uniform vec3 uOrigin;
uniform vec3 uTarget;
uniform vec3 uProbe;
uniform float uProbeAge;
uniform float uHighlight;
uniform float uEvent;
uniform float uRecovered;
uniform float uJoining;
uniform float uRunning;
uniform float uExamining;
uniform vec3 uSort;
uniform float uSortId;
uniform vec3 uJoint;
float hash(float v){return fract(sin(v*63.713)*8743.34);}
float appear(vec3 p) {
  float d=clamp(length(p.xz*vec2(.008,.011)),0.,1.);
  return smoothstep(.1*d,.1*d+.09,uIntro);
}
float activation(float rank){
  return rank<-.5? 0. : smoothstep(rank,rank+.95,uProgress);
}
vec3 networkColor(float k,float tier,vec3 p){
  float basin=.7*sin(p.x*.044+p.z*.031)+.52*sin(p.z*.072-.55)+.24*(hash(k)-.5);
  vec3 cool=mix(vec3(.015,1.,.67),vec3(.018,.59,1.),smoothstep(-.84,.62,basin));
  vec3 rose=mix(vec3(1.,.21,.33),vec3(1.,.57,.115),smoothstep(-1.,.8,basin));
  float dawn=1.-smoothstep(-89.,-39.,p.x+p.z*.66+9.*sin(p.z*.08));
  vec3 color=mix(cool,rose,dawn*.91);
  if (tier>2.5) {
    float sun=smoothstep(-.93,.62,sin(.045*p.x+.03*p.z+1.2));
    color=mix(vec3(1.,.274,.119),vec3(1.,.68,.16),sun);
  }else if(tier>1.5)color=mix(color,vec3(.46,1.,.93),.23);
  return color;
}
float splitTime(float delay){
  float restore=uRecovered*smoothstep(.825,.983,uPhase);
  return uEvent*smoothstep(.168+.135*delay,.244+.135*delay,uPhase)*(1.-restore);
}
vec3 family(float k){
  if(k<1.5)return vec3(.045,.76,1.);
  if(k<2.5)return vec3(1.,.46,.065);
  if(k<3.5)return vec3(.575,.36,1.);
  if(k<4.5)return vec3(.065,1.,.61);
  return vec3(1.,.225,.48);
}
float zonePower(vec4 cell){
  return mix(step(.5,cell.y),step(.5,cell.x),smoothstep(.0,.36,uAge-cell.z));
}
float pulsePhase(vec4 cell,float side){
  return uTime*2.4+(side>.5&&uEvent>0.?side:cell.x)*2.0944;
}
vec3 zone(vec3 base,vec4 cell,float side){
  float blend=smoothstep(.0,.36,uAge-cell.z);
  vec3 a=cell.y<.5?base:mix(base,family(cell.y),.86);
  vec3 b=cell.x<.5?base:mix(base,family(cell.x),.86);
  vec3 col=mix(a,b,blend);
  float split=side>.5?splitTime(cell.w):0.;
  float whole=uEvent*step(.5,side)*(1.-smoothstep(.164,.315,uPhase));
  col=mix(col,vec3(.10,.93,.81),whole*.56);
  col=mix(col,family(side),split);
  float rhythm=cos(pulsePhase(cell,side))*.108*uFlow;
  return col*(1.+rhythm*max(zonePower(cell),split)+.18*sin(blend*3.14159));
}
vec3 sideColor(vec3 c,float s){
  return s<.5?c:mix(c,family(s),splitTime(.36));
}
float segmentDistance(vec2 p,vec4 ends){
  vec2 ab=ends.zw-ends.xy;
  return length(p-ends.xy-ab*clamp(dot(p-ends.xy,ab)/max(.00001,dot(ab,ab)),0.,1.));
}
// Only lighten the visual load in the corridor around the two projected arcs.
float clearSight(vec4 clip,float side){
  if(uGuide<.001)return 1.;
  vec2 p=clip.xy/max(clip.w,.001)*vec2(uViewRatio,1.);
  float d=min(segmentDistance(p,vec4(uCutLine.xy,uCutMid)),segmentDistance(p,vec4(uCutMid,uCutLine.zw)));
  if(uRecovered>.5){
    d=min(d,segmentDistance(p,vec4(uAltLine.xy,uAltMid)));
    d=min(d,segmentDistance(p,vec4(uAltMid,uAltLine.zw)));
  }
  // Give each of the eight projected alternatives a clear strip, without
  // turning down an entire component.
  for(int j=0;j<8;j++){
    if(j>=uRoutesN)break;
    float nearArc=min(segmentDistance(p,vec4(uRoutes[j].xy,uBends[j])),
                      segmentDistance(p,vec4(uBends[j],uRoutes[j].zw)));
    float visibility=smoothstep(.334,.445,uPhase)*(1.-smoothstep(.564,.68,uPhase));
    d=min(d,.013+nearArc*1.73+(1.-visibility)*.25);
  }
  float front=1.-smoothstep(.93,1.05,clip.w/max(1.,uEyeDepth));
  float mask=1.-smoothstep(.028,.25,d);
  float compare=smoothstep(.345,.438,uPhase)*(1.-smoothstep(.58,.705,uPhase));
  float field=(side>.5?.93:.31)*(1.-.38*compare);
  float focus=mix(field,.29-.20*front,mask);
  return mix(1.,focus,uGuide);
}
float detailFade(vec3 p){
  return uDetail.w*(1.-smoothstep(.66,1.12,length(p.xz-uDetail.xy)/max(1.,uDetail.z)));
}
float wave(vec3 p){
  if(uJoining>.56){
    float t=(uJoining-.56)/.44;
    return .73*smoothstep(.0,.22,t)*(1.-smoothstep(.75,1.,t))*
      exp(-abs(length(p-uJoint)-t*62.)*.15);
  }
  if(uIgnite>0.){
    float dist=length(p-uSeed);
    return (.42*exp(-abs(dist-uIgnite*128.)*.17)+.41*exp(-abs(dist-uIgnite*45.)*.27))
      *smoothstep(.0,.16,uIgnite)*(1.-smoothstep(.6,1.,uIgnite));
  }
  if(uSort.x>0.&&uSort.x<1.){
    float d=length(p.xz*vec2(.91,1.12));
    return .71*exp(-abs(d-uSort.x*154.)*.22)+.28*exp(-abs(d-uSort.x*154.+29.)*.28);
  }
  float d=length(p-uTarget);
  return uEvent*uRecovered*smoothstep(.76,.84,uPhase)*(1.-smoothstep(.93,1.,uPhase))*
    exp(-abs(d-(uPhase-.83)*885.)*.093);
}
float breathe(vec3 p) {
  float reach=length(p.xz)+.25*p.y;
  float amount=mod(uTime*29.,153.)-12.;
  float dist=length(p-uProbe);
  float trail=uHighlight*(.58*exp(-dist*.095)+
    1.28*uFlow*(1.-smoothstep(0.,1.4,uProbeAge))*(1.-smoothstep(.0,7.2,abs(dist-uProbeAge*34.))));
  return uFlow*(1.-uEvent*.72)*(1.-smoothstep(0.,12.,abs(reach-amount)))+trail;
}
`

export const pipeVert = common + /* glsl */ `
attribute vec4 iRegion;
attribute vec4 iA;
attribute vec4 iB;
attribute vec4 iC;
attribute vec3 iD;
attribute vec4 iData;
attribute float iWeight;
varying float vOrderGlow;
varying vec3 vColor;
varying vec4 vStyle;
varying vec4 vShape;
varying vec4 vFx;
varying vec2 vLight;
void main(){
  float kind=iData.x, tier=iData.y, id=iB.w;
  float hot=step(abs(uHover-id),.25);
  float show=activation(iA.w);
  if(kind==0.&&show<=0.&&uContext>.5)kind=1.;
  if(kind==4.&&uIntro<.90)kind=1.;
  bool candidate=kind==1.;
  float t=position.x;
  vec3 cp=mix(iC.xyz,iD,t);
  vec3 start=mix(mix(iA.xyz,iC.xyz,t),cp,t);
  vec3 end=mix(cp,mix(iD,iB.xyz,t),t);
  vec3 tangent=end-start;
  vec3 point=mix(start,end,t);
  float coverage=appear(point);
  if(kind==2.)coverage*=uEvent;
  if(kind==3.){
    float lag=hash(id)*.042;
    float reveal=smoothstep(.354+lag,.451+lag,uPhase);
    float choice=step(abs(id-uChosenAlt),.25);
    coverage*=reveal*uEvent*mix(1.-smoothstep(.55,.685,uPhase),1.-smoothstep(.687,.818,uPhase),choice);
  }
  if (kind==4.) coverage*=smoothstep(.68,.738,uPhase)*uEvent;
  #ifdef LOCAL
  coverage*=detailFade(point);
  #endif
  if(kind<=1.)coverage*=clearSight(projectionMatrix*viewMatrix*vec4(point,1.),iData.z);
  if(kind==0.&&show<=0.){
    gl_Position=vec4(2.,2.,2.,1.);
    return;
  }
  vec3 sight=normalize(cameraPosition-point);
  vec3 right=normalize(cross(tangent,sight)+vec3(1e-6));
  vec4 center=viewMatrix*vec4(point,1.);
  float px=max(.00001,-2.*center.z/(uHeight*projectionMatrix[1][1]));
  float fog=smoothstep(-95.,55.,cameraPosition.z+center.z);
  float nearFactor=clamp((190.+center.z)/165.,0.,1.);
  float radius=max(iC.w/px, .72 + .10*tier);
  if(uNodes>14000.){
    float far=smoothstep(.9,44.,-center.z);
    radius=min(11.,radius);
    radius=max(radius,mix(1.65,.73,far));
  }
  radius*=uDensity;
  vOrderGlow=0.;
  if(candidate){
    radius=(uNodes<32.?1.37:.82)*max(.73,uDensity);
    if(uIntro<.94){
      float ordinal=id/max(1.,uPipes);
      float live=smoothstep(-.105,.0,uReveal.x-ordinal-.086*t+.086);
      coverage*=live*smoothstep(.126,.165,uIntro);
      vOrderGlow=.57*exp(-abs(uReveal.x-ordinal-.086*t+.082)*42.)*(1.-step(.43,uIntro));
      float pulse=exp(-abs(uReveal.y-ordinal)*max(16.,.35*sqrt(uPipes)));
      vOrderGlow+=.92*pulse*step(.43,uIntro)*(1.-smoothstep(.8,.85,uIntro));
      radius+=vOrderGlow*(uNodes<32.?2.:.5);
    }else if(uIgnite>0.){
      vOrderGlow=wave(point)*1.43;
      radius+=vOrderGlow*(uNodes<32.?1.9:.79);
    }else if(uSort.x>0.&&uSort.x<1.){
      float slot=sqrt(clamp((iWeight-uSort.y)/max(1.,uSort.z-uSort.y),0.,1.));
      float band=abs(uSort.x*1.27-.135-slot);
      vOrderGlow=uSortId>0.?step(abs(uSortId-id),.25):1.-smoothstep(.0,.135,band);
      vOrderGlow=max(vOrderGlow,.86*wave(point));
      radius+=vOrderGlow*(uNodes<32.?1.4:.62);
    }
  }
  if(kind==3.){
    vOrderGlow=step(abs(id-uChosenAlt),.25)*smoothstep(.538,.608,uPhase);
    radius=(uNodes<32.?2.56:2.77)+vOrderGlow*1.16;
  }
  if(kind==4.)radius=clamp(radius*(uTotal<=10.?1.06:1.5),3.2,8.5);
  if(kind==2.)radius=clamp(radius*(uTotal<=10.?.72:1.2),3.,7.6);
  radius+=hot*1.3;
  float halfWidth=(candidate?(uNodes<32.?3.2:1.2):kind==3.?3.5:5.9)*radius+.35;
  vec3 wPos=point+right*position.y*halfWidth*px;
  vec3 color=zone(networkColor(id,tier,point),iRegion,iData.z);
  float depth=clamp(1.26+center.z*.00165,.58,1.);
  vColor=color;
  vStyle=vec4(kind,tier,hot,coverage);
  float scaleLength=kind==3.?iData.w/max(.001,px):iData.w;
  vShape=vec4(t,position.y*halfWidth/radius,radius,scaleLength);
  vFx=vec4(show,hash(id),depth,wave(point)+.47*breathe(point));
  if(kind==0.&&uRunning>.5){
    vFx.w+=.64*(1.-smoothstep(0.,max(3.,uTotal*.023),uProgress-iA.w));
  }
  if(kind==0.&&iData.z>.5){
    float reach=abs(uPhase-.2-.135*iRegion.w);
    vFx.w+=.35*exp(-reach*81.)*uEvent;
  }
  vLight=vec2(dot(right,normalize(vec3(-.55,1.,.15))),nearFactor);
  gl_Position=projectionMatrix*viewMatrix*vec4(wPos,1.);
}
`
export const pipeFrag = common + /* glsl */ `
varying float vOrderGlow;
varying vec3 vColor;
varying vec4 vStyle;
varying vec4 vShape;
varying vec4 vFx;
varying vec2 vLight;
void main(){
  float t=vShape.x,x=abs(vShape.y),radius=vShape.z,len=vShape.w;
  float kind=floor(vStyle.x+.5),tier=vStyle.y,hot=vStyle.z,alpha=vStyle.w;
  float show=vFx.x,k=vFx.y,depth=vFx.z;
  float edge=.46/max(.6,radius);
  if (kind==1.) {
    float center=1.-smoothstep(.08,1.20,x);
    if(uNodes<32.)center+=.24*exp(-1.01*x);
    vec3 cold=mix(vec3(.18,.41,.56),vec3(.62,.84,1.),k);
    float tone=(.052+.078*k)*(1.-.38*uExamining);
    if(uNodes<32.){
      cold=mix(vec3(.37,.68,.83),vec3(.63,.88,1.),k);
      tone=(.52+.19*k)*(1.-.19*uExamining);
    }
    tone*=1.-.81*uGuide;
    if(uIntro<.94){
      cold=mix(cold,vColor,.82);
      tone*=1.+(uNodes<32.?.32:1.48)*smoothstep(.38,.57,uIntro)*(1.-smoothstep(.82,.94,uIntro));
    }
    vec3 glint=mix(vec3(.29,1.,.80),vec3(.31,.65,1.),smoothstep(.11,.7,uSort.x));
    glint=mix(glint,vec3(1.,.64,.20),smoothstep(.69,.94,uSort.x));
    cold=mix(cold,glint,clamp(vOrderGlow,0.,1.));
    gl_FragColor=vec4(cold,alpha*center*(tone+vOrderGlow*(uNodes<32.?.82:uNodes>1600.?.37:.43))*depth*uDensity);
    return;
  }
  if(kind==3.) {
    float dash=fract(t*clamp(len*.079,2.85,29.)-uTime*.87*uFlow);
    float ink=smoothstep(.03,.12,dash)*(1.-smoothstep(.55,.69,dash));
    float core=1.-smoothstep(.32,1.13,x);
    float crest=exp(-abs(t-smoothstep(.55,.689,uPhase))*12.)*vOrderGlow;
    vec3 shade=mix(vec3(1.,.89,.61),vec3(.36,1.,.49),vOrderGlow);
    vec3 light=shade*1.16+.63*crest;
    float edge=1.-smoothstep(1.19,1.96,x);
    vec3 veil=vec3(.018,.048,.086)+shade*.36*exp(-x*.53);
    gl_FragColor=vec4(mix(veil,light,core),alpha*(.27*exp(-x)+edge)*(.24+.82*ink+vOrderGlow*.14));
    return;
  }
  vec3 c=vColor;
  float entrance=0.;
  if(kind==0.) {
    float band=min(.12,1.6/max(len,.1));
    float w=show*(1.+band);
    alpha*=1.-smoothstep(w-band,w,t);
    entrance=(1.-step(.999,show))*smoothstep(w-band*3.,w,t);
  }
  if(kind==4.) {
    float grow=smoothstep(.69,.83,uPhase);
    float d=1.-abs(t-.5)*2.;
    alpha*=1.-smoothstep(grow*1.1-.10,grow*1.1,d);
    c=mix(vec3(.17,1.,.24),vec3(.13,1.,.34),smoothstep(.82,1.,uPhase));
    entrance=.57*(1.-smoothstep(.83,.92,uPhase));
  }
  if (kind==2.) {
    float split=smoothstep(.118,.196,uPhase);
    float gap=(.07+.11*min(1.,6./max(len,.1)))*split;
    alpha*=1.-smoothstep(-.01,.01,gap-abs(t-.5));
    float marks=smoothstep(.38,.54,fract(t*clamp(len*.69,5.,31.)));
    alpha*=mix(.95,.46+.48*marks,split)*(1.-.52*smoothstep(.56,.83,uPhase));
    c=mix(c,vec3(1.,.039,.015),smoothstep(.08,.152,uPhase));
    entrance=.5*smoothstep(.085,.133,uPhase)*(1.-smoothstep(.16,.235,uPhase));
  }
  float head=fract(t*(.43+len*.016)-uTime*(.37+k*.14)+k*12.);
  float pulse=(pow(head,10.)*.85+pow(head,54.)*1.35)*uFlow;
  float wavelet=.5+.5*cos((t*len*.68-uTime*2.4+k*62.83));
  float width=1.-smoothstep(1.-edge,1.+edge,x);
  float z=sqrt(max(0.,1.-x*x));
  float fres=pow(1.-z,1.15);
  float liquid=1.-smoothstep(.08,.53+edge*.45,x);
  float spec=pow(max(0.,vShape.y*vLight.x+.64*z),16.);
  spec=min(1.,spec)+.37*pow(max(.0,1.-abs(vShape.y+.65)),14.);
  float collar=1.-smoothstep(.13,.24,min(t,1.-t)*len);
  float f=hot+.9*vFx.w+entrance;
  if(kind==4.)f=hot+min(.24,f*.42);
  float strength=(tier>2.5?.97:tier>1.5?.81:.57)+k*.17;
  vec3 tube=c*(.28+.66*fres+.39*pulse)*strength;
  tube+=c*liquid*(.44+.16*wavelet*uFlow+.7*pulse);
  tube+=vec3(.86,.95,1.)*(.74*spec+.35*pow(liquid,4.)*(tier*.39+1.4*pulse)+.13*fres);
  float close=smoothstep(3.,12.,radius);
  float hardware=collar*smoothstep(2.,5.,radius);
  float coupling=1.-smoothstep(.08,.13,abs(.5-fract(t*len*.19)));
  float groove=smoothstep(.62,.90,x);
  float ridge=pow(max(.0,1.-abs(x-.76)),18.);
  tube=mix(tube,tube*(.55+.45*liquid)+ridge*vec3(.70,.86,.91)+
    .18*groove*c+.39*pow(z,11.)*c+.20*spec,close);
  hardware=max(hardware,close*coupling*groove*.77);
  tube=mix(tube,vec3(.13,.21,.24)+vec3(.67,.79,.82)*(spec+.32*fres)+.35*ridge,.83*hardware);
  tube+=vec3(.95,1.,.97)*f;
  float halo=exp(-x*.68)*(.16+.154*tier+.32*pulse+f*.64);
  vec3 energy=c*halo;
  float trans=width*min(1.,.84+.07*tier+.26*pulse+f);
  float outAlpha=max(trans,halo*.74);
  if(alpha<.002)discard;
  gl_FragColor=vec4((tube*trans+energy)/max(.001,outAlpha),min(1.,alpha*depth*outAlpha));
}
`
