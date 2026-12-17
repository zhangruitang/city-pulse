import {tierAt} from '../packed'
import {arcAt,type Arc} from './geometry'
import {opening,palette,smooth,CUT_AT,REPAIRED_AT} from '../regions'
import type { Stage } from './stage'
import type { Network } from './network'
import type { Frame } from '../model'

// Use the same camera, documented edge order, partition keys and fault clock
// if WebGL 2 cannot be created. No separate solver or synthetic repair.
export function drawFallback(ctx:CanvasRenderingContext2D,stage:Stage,net:Network,f:Frame,w:number,h:number,dpr:number) {
  ctx.setTransform(dpr,0,0,dpr,0,0)
  const bg=ctx.createRadialGradient(w*.53,h*.35,10,w*.53,h*.35,Math.max(w,h)*.68)
  bg.addColorStop(0,'#113656')
  bg.addColorStop(.54,'#091e36')
  bg.addColorStop(1,'#040d1d')
  ctx.fillStyle=bg
  ctx.fillRect(0,0,w,h)
  const {points,hubs,study,event}=net.view
  const arrival=f.intro<1?opening(study,f.intro):null
  const phase=f.phase
  const split=!!event&&!arrival&&phase>=CUT_AT&&(!event.replacement||phase<REPAIRED_AT)
  const contrast=!!event&&!arrival&&phase>.1&&phase<.91
  const labels=net.cells.labels
  const position=f.progress*(arrival?.finish??1)
  const small=points.length<=32
  const upper=Math.floor(position)
  const side=(id:number)=>split?Number(event!.sides[id-1]):0
  const shade=(id:number,otherwise:string)=>{
    const key=side(id)||labels.color(id)
    return key?palette[key]:otherwise
  }
  function stroke(a:Arc,color:string,size:number,strength:number,low=0,high=1){
    const p=stage.project(a.a),q=stage.project(a.b)
    if(!p.visible||!q.visible||Math.max(p.x,q.x)<-45||Math.min(p.x,q.x)>w+45||
      Math.max(p.y,q.y)<-45||Math.min(p.y,q.y)>h+45)return
    ctx.strokeStyle=color;ctx.lineWidth=size;ctx.globalAlpha=strength
    ctx.beginPath()
    if(low===0&&high===1){
      const c=stage.project(a.c),d=stage.project(a.d)
      ctx.moveTo(p.x,p.y);ctx.bezierCurveTo(c.x,c.y,d.x,d.y,q.x,q.y)
    }else{
      for(let k=0;k<=18;k++){
        const u=stage.project(arcAt(a,low+(high-low)*k/18))
        if(k)ctx.lineTo(u.x,u.y)
        else ctx.moveTo(u.x,u.y)
      }
    }
    ctx.stroke()
  }
  ctx.lineCap='round'
  const decision=f.decision
  if(f.layers.context||arrival){
    const sweep=decision?.kind==='sort'?decision.part:-1
    const index=decision?.index
    const first=index?index.w[index.ranked[0]]:0
    const delta=index?Math.max(1,index.w[index.ranked.at(-1)!]-first):1
    const candidate=(a:Arc)=>{
      if(arrival&&a.pipe[0]>arrival.pipes)return
      const flash=sweep>=0&&sweep<1&&Math.abs(Math.sqrt(Math.max(0,(a.pipe[3]-first)/delta))-sweep)<.066
      const active=!!arrival&&arrival.examined>=a.pipe[0]
      const tint=flash?'#72ffed':active?shade(a.pipe[1],'#8db4d4'):'#8bc3eb'
      stroke(a,tint,flash?2:small?1.5:.8,contrast?.04:flash?.91:small?.58:active?.36:.16)
    }
    for(let i=0;i<net.backdrop.length;i+=Math.max(1,Math.ceil(net.backdrop.length/4100)))candidate(net.backdrop[i])
    for(const a of net.active)if(a.rank>=upper)candidate(a)
    if(arrival)for(const a of net.openingEdges)candidate(a)
  }
  const illuminated=!!f.decision||arrival&&arrival.merge>0
  for(const a of net.active){
    if(a.kind!==0||a.rank>=position)continue
    const focused=a.pipe[0]===f.hover
    const color=focused?'#f1ffff':shade(a.pipe[1],a.tier===3?'#ffb353':a.a.x>0?'#40cfff':'#5bf3c6')
    const part=Math.min(1,position-a.rank)
    const size=focused?4.3:small?3.1:a.tier===3?2.4:a.tier===2?1.6:1.03
    const strength=contrast?(a.side?.60:.22):illuminated?.86:.98
    if(small||a.tier===3)stroke(a,color,size*3.3,strength*.114,0,part)
    stroke(a,color,size,strength,0,part)
    if(f.layers.flow&&a.tier>1&&part===1&&!contrast&&points.length<15000){
      const v=stage.project(arcAt(a,(f.time*.36+a.rank*.11)%1))
      ctx.globalAlpha=.8;ctx.fillStyle='#dffefa'
      ctx.beginPath();ctx.arc(v.x,v.y,1.65,0,Math.PI*2);ctx.fill()
    }
  }
  ctx.globalAlpha=1
  if(net.extraArc)stroke(net.extraArc,'#c0fff3',4,1)
  if(f.ignition||decision?.lead){
    const p=stage.nodeScreen(f.ignition?.node??decision!.node)
    const t=f.ignition?.part??decision!.lead!
    if(p.visible){
      ctx.strokeStyle='#70ffe8';ctx.globalAlpha=.73*(1-t)
      ctx.lineWidth=1.7
      ctx.beginPath();ctx.arc(p.x,p.y,10+97*t,0,Math.PI*2);ctx.stroke()
    }
  }
  const marked=new Set(hubs.slice(0,5).map(h=>h.id))
  for(const id of net.stationIds){
    if(arrival&&id>arrival.nodes)continue
    const p=stage.nodeScreen(id)
    if(!p.visible||p.x<0||p.x>w||p.y<0||p.y>h)continue
    const beacon=f.layers.beacons&&!f.decision&&!arrival&&phase>=REPAIRED_AT&&marked.has(id)&&upper>=net.view.edges.length
    ctx.fillStyle=beacon?'#ffcc52':shade(id,'#b3e6f7')
    ctx.globalAlpha=contrast?.47:1
    const radius=beacon?5:small?4:Math.min(2.4,.52+tierAt(points,id-1)*.58)
    ctx.beginPath();ctx.arc(p.x,p.y,radius,0,Math.PI*2);ctx.fill()
    if(beacon) {
      ctx.strokeStyle='#ffba4f';ctx.lineWidth=1.4
      ctx.beginPath();ctx.arc(p.x,p.y,10,0,Math.PI*2);ctx.stroke()
    }
  }
  if(event&&!arrival&&net.faultLines){
    const {source,repair,options}=net.faultLines
    if(phase<.1)stroke(source,'#79fadd',3.4,1)
    else{
      const gap=.13*smooth(phase,.11,.19)
      stroke(source,'#ff543c',4.1,.93,0,.5-gap)
      stroke(source,'#ff543c',4.1,.93,.5+gap)
    }
    if(phase>=.365&&phase<.82){
      ctx.setLineDash([6,5]);ctx.lineDashOffset=f.layers.flow?-12*f.time:0
      for(let i=options.length-1;i>=0;i--){
        const a=options[i]
        const win=repair?.pipe[0]===a.pipe[0]
        const alpha=1-smooth(phase,win?.696:.56,win?.82:.675)
        const color=win&&phase>.555?'#7fffad':'#fff1b7'
        stroke(a,'#092031',5,alpha)
        stroke(a,color,win&&phase>.55?3.3:2.2,alpha)
      }
      ctx.setLineDash([])
    }
    if(repair&&phase>=.69){
      const part=.5*smooth(phase,.69,REPAIRED_AT)
      stroke(repair,'#4dff9c',5,1,0,part)
      stroke(repair,'#4dff9c',5,1,1-part)
    }
  }
  ctx.globalAlpha=1
}
