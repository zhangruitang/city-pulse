import * as T from 'three'
import type { Uniforms } from './network'

// All lighting follows world-space positions projected through the same camera.
// The soft-knee pyramid spreads luminous cores, not the overlaid HTML or text.
const vertexShader=/* glsl */`
varying vec2 v;
void main(){ v=uv;gl_Position=vec4(position.xy,0.,1.); }
`
const downsample=/* glsl */`
uniform sampler2D image;
uniform vec2 stepUV;
uniform float threshold;
varying vec2 v;
void main(){
  vec2 d=stepUV;
  vec3 c=(texture2D(image,v+d).rgb+texture2D(image,v-d).rgb+
          texture2D(image,v+d*vec2(-1.,1.)).rgb+texture2D(image,v+d*vec2(1.,-1.)).rgb)*.25;
  float l=dot(c,vec3(.28,.56,.16));
  float peak=max(c.x,max(c.y,c.z));
  float mask=smoothstep(.54,.94,l+.10*peak);
  gl_FragColor=vec4(mix(c,c*c*mask,threshold),1.);
}
`
const composite=/* glsl */`
uniform sampler2D image;
uniform sampler2D closeGlow;
uniform sampler2D midGlow;
uniform sampler2D wideGlow;
uniform sampler2D skyGlow;
uniform vec2 pixel;
uniform float aspect;
uniform float uTime;
uniform float uEvent;
uniform float uPhase;
uniform float uIntro;
uniform float uRecovered;
uniform vec2 impact;
uniform vec2 contact;
uniform vec2 watch;
uniform vec2 glimmer;
uniform vec3 uTint;
uniform float uJoining;
uniform float gain;
uniform float timeHover;
uniform float motion;
varying vec2 v;
float shine(vec2 p,float d) {
  float r=length(p);
  return exp(-r*23./d)*.31+exp(-r*106./d)*.82+
    .78*exp(-abs(p.x)*13./d-abs(p.y)*800.)+.56*exp(-abs(p.y)*62./d-abs(p.x)*1020.);
}
float gauss(float x,float k) {return exp(-x*x*k);}
float band(float start,float mid,float end,float t){
  return smoothstep(start,mid,t)*(1.-smoothstep(mid,end,t));
}
void main(){
  vec2 scale=vec2(aspect,1.);
  vec2 uv=v;
  float opening=1.-smoothstep(.01,.67,uIntro);
  float failure=band(.071,.153,.289,uPhase)*uEvent;
  float recovery=band(.696,.825,.986,uPhase)*uEvent*uRecovered;
  float drama=band(.028,.19,1.,uPhase)*uEvent;
  vec2 core=mix(impact,contact,smoothstep(.387,.69,uPhase)*uRecovered);
  float dist=length((uv-core)*scale);
  vec2 radial=(uv-core)/max(.001,dist);
  float outward=.55*clamp((uPhase-.793)*4.91,0.,1.);
  float ring=gauss(dist-outward,950.)*recovery;
  uv+=radial*(.0048*ring+.0015*failure*sin(dist*53.));
  vec3 col=texture2D(image,uv).rgb;
  vec3 nearLight=texture2D(closeGlow,uv).rgb;
  vec3 haze=texture2D(wideGlow,uv).rgb;
  vec3 light=nearLight*.12+texture2D(midGlow,uv).rgb*.22+haze*.32+texture2D(skyGlow,uv).rgb*.39;
  // Lens focus tightens around the break. Normal projection stays sharp.
  float defocus=clamp(.38*drama*smoothstep(.205,.69,dist)+opening*.38+motion*.061,0.,.68);
  if(defocus>.005) {
    vec2 off=pixel*(.55+defocus*2.1);
    vec3 softened=texture2D(image,uv+off).rgb+texture2D(image,uv-off).rgb+
        texture2D(image,uv+off*vec2(-1.,1.)).rgb+texture2D(image,uv+off*vec2(1.,-1.)).rgb;
    col=mix(col,softened*.25,defocus);
  }
  vec2 cursor=(uv-watch)*scale;
  float local=length(cursor);
  float peek=exp(-local*7.)*gain;
  float ready=1.-smoothstep(.0,.94,timeHover);
  float ripple=gauss(local-timeHover*.31,1450.)*ready;
  col*=1.-gain*.174*smoothstep(.05,.36,local);
  light*=1.+peek*1.3+drama*.07+recovery*.34+motion*.09;
  col=mix(col,vec3(dot(col,vec3(.27,.59,.14))),.14*drama*smoothstep(.19,.56,dist));
  col*=1.-drama*(.015+.30*smoothstep(.18,.61,dist));
  vec3 shineColor=mix(vec3(.13,.72,.98),vec3(1.,.45,.10),smoothstep(.05,.9,col.r-col.b+.49));
  vec3 halo=min(light*vec3(1.11,1.0,.95),vec3(.4));
  col+=halo*(1.-min(col,vec3(.95)))*.90;
  float y=dot(col,vec3(.25,.59,.16));
  col=mix(vec3(y),col,1.14);
  col+=shineColor*(.22*peek+.12*ripple*gain+.25*shine(cursor,.75)*gain);
  if(max(uTint.r,uTint.g)>.001){
    vec2 p=(uv-glimmer)*scale;
    float front=max(0.,(uJoining-.56)*.34);
    float echo=smoothstep(.58,.72,uJoining)*gauss(length(p)-front,3250.);
    col+=uTint*(shine(p,1.03)+echo*.24);
  }
  if(uEvent>.5) {
    vec2 cut=(uv-impact)*scale;
    vec2 joint=(uv-contact)*scale;
    float tHit=clamp((uPhase-.126)/.18,.0,1.);
    float shock=gauss(length(cut)-tHit*.23,2100.);
    col+=vec3(1.,.23,.048)*(shine(cut,1.13)*failure*1.78+failure*shock*.32+
      exp(-length(cut)*54.)*smoothstep(.091,.153,uPhase)*.46);
    col+=vec3(.12,1.,.68)*(shine(joint,1.21)*recovery*1.31+ring*.46+
      .24*shine(joint,.89)*smoothstep(.682,.824,uPhase)*uRecovered);
  }
  // Soft film shoulder preserves the hue of the bright spots.
  vec3 high=max(vec3(0.),col-.84);
  col=min(col,vec3(.84))+.18*(1.-exp(-high*6.));
  gl_FragColor=vec4(col,1.);
}
`
function target() {
  return new T.WebGLRenderTarget(1,1,{depthBuffer:false,stencilBuffer:false,generateMipmaps:false})
}
export class Optics {
  private main=target()
  private levels=Array.from({length:5},target)
  private pass=new T.Scene()
  private lens=new T.OrthographicCamera(-1,1,1,-1,.1,5)
  private down=new T.ShaderMaterial({
    vertexShader,fragmentShader:downsample,
    uniforms:{image:{value:this.main.texture},stepUV:{value:new T.Vector2()},threshold:{value:1}},
    depthWrite:false,depthTest:false
  })
  private film:T.ShaderMaterial
  private plane=new T.Mesh(new T.PlaneGeometry(2,2),this.down)
  constructor(u:Uniforms) {
    this.plane.frustumCulled=false
    this.pass.add(this.plane)
    this.film=new T.ShaderMaterial({
      vertexShader,fragmentShader:composite,depthWrite:false,depthTest:false,
      uniforms:{...u,image:{value:this.main.texture},
        closeGlow:{value:this.levels[1].texture},midGlow:{value:this.levels[2].texture},
        wideGlow:{value:this.levels[3].texture},skyGlow:{value:this.levels[4].texture},
        pixel:{value:new T.Vector2()},aspect:{value:1},impact:{value:new T.Vector2()},
        contact:{value:new T.Vector2()},watch:{value:new T.Vector2(-1,-1)},glimmer:{value:new T.Vector2()},
        gain:{value:0},timeHover:{value:1},motion:{value:0}
      }
    })
  }
  size(x:number,y:number,dpr:number) {
    // Resolve fine pipes with a higher resolution scene texture. Keep the
    // glow and film at output size. No MSAA framebuffer blit is needed on
    // drivers that intermittently reject the WebGL2 resolve operation.
    const scale=Math.max(1,Math.min(1.23/dpr,Math.sqrt(2380000/(x*y))))
    this.main.setSize(Math.round(x*scale),Math.round(y*scale))
    this.film.uniforms.pixel.value.set(1/x,1/y)
    this.film.uniforms.aspect.value=x/y
    for(const target of this.levels) {
      x=Math.max(2,Math.floor(x/2))
      y=Math.max(2,Math.floor(y/2))
      target.setSize(x,y)
    }
    return scale
  }
  draw(renderer:T.WebGLRenderer,scene:T.Scene,camera:T.Camera,u:Uniforms,moving:boolean) {
    const uniforms=this.film.uniforms
    const project=(p:T.Vector3,loc:T.Vector2)=>{
      const v=p.clone().project(camera)
      loc.set(.5+.5*v.x,.5+.5*v.y)
    }
    project(u.uOrigin.value,uniforms.impact.value)
    project(u.uTarget.value,uniforms.contact.value)
    project(u.uProbe.value,uniforms.watch.value)
    project(u.uGlimmer.value,uniforms.glimmer.value)
    uniforms.gain.value=u.uHighlight.value
    uniforms.timeHover.value=u.uProbeAge.value
    uniforms.motion.value=T.MathUtils.lerp(uniforms.motion.value,moving?1:0,.25)
    renderer.setRenderTarget(this.main)
    renderer.render(scene,camera)
    this.plane.material=this.down
    let from=this.main
    for (const to of this.levels){
      const s=this.down.uniforms
      s.image.value=from.texture
      const d=from===this.main?.55*from.width/(2*to.width):1.12
      s.stepUV.value.set(d/from.width,d/from.height)
      s.threshold.value=from===this.main?1:0
      renderer.setRenderTarget(to)
      renderer.render(this.pass,this.lens)
      from=to
    }
    this.plane.material=this.film
    renderer.setRenderTarget(null)
    renderer.render(this.pass,this.lens)
  }
  dispose(){
    for(const target of this.levels)target.dispose()
    this.main.dispose()
    this.plane.geometry.dispose()
    this.down.dispose()
    this.film.dispose()
  }
}
