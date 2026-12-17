<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { clamp, frontier, sortingId, type Action, type ReplayIndex } from './replay'

const props=defineProps<{index:ReplayIndex,action:Action|null,step:number,playing:boolean}>()
const target=ref<HTMLCanvasElement>()
const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches
const size=ref(0)
let h=0
let ctx:CanvasRenderingContext2D|null
let observer:ResizeObserver
let motion=0

// Follow the identity of each bar through the permutation. On large inputs
// these are quantiles of the full order, never an independently sorted subset.
const columns=computed(()=>{
  const {ranked,w,acceptedAt}=props.index
  const n=ranked.length, count=Math.min(n,Math.max(2,Math.floor(size.value/4)))
  const min=w[ranked[0]],max=w[ranked[n-1]]
  const bars=Array.from({length:count},(_,slot)=>{
    const rank=Math.round(slot*(n-1)/Math.max(1,count-1))
    const id=ranked[rank],weight=w[id]
    let lo=0,hi=acceptedAt.length
    while(lo<hi){
      const mid=(lo+hi)>>>1
      if(acceptedAt[mid]<rank)lo=mid+1
      else hi=mid
    }
    return {rank,slot,id,weight,level:max===min?.54:Math.sqrt((weight-min)/(max-min)),input:0,taken:acceptedAt[lo]===rank}
  })
  bars.slice().sort((a,b)=>a.id-b.id).forEach((v,i)=>v.input=i)
  return bars
})
const sequence=computed(()=>{
  const {action,index:{ranked,w}}=props
  if(action?.algorithm==='prim'){
    const ids=frontier(action)
    const short=ids.length<=12?'，'+ids.map(id=>'#'+id+' 权重 '+w[id]).join('，'):''
    return '最小堆的有效候选，共 '+action.pool+' 条'+(ids.length?short:'')
  }
  if(!ranked.length)return '暂无候选管道'
  const initial=action?.kind==='sort'&&action.part===0
  const head=initial?'按输入顺序':'按边权升序'
  if(ranked.length>12)return head+'，共 '+ranked.length+' 条候选管道'
  const ids=Array.from(ranked, (id,i)=>initial?i+1:id)
  return head+'，'+ids.map(id=>'#'+id+' 权重 '+w[id]).join('，')
})
// The first light enters locally in Prim. Preserve identity as new candidates
// arrive. At a visit, drain the pipes which now end inside the tree.
function drawPrim(c:CanvasRenderingContext2D,v:Action,width:number){
  const {index:p,kind,id}=v
  const phase=reduce?1:v.part
  const ids=frontier(v,Math.floor(width/6))
  const counting=kind==='scan'&&!v.blocked
  const compare=kind==='compare'||kind==='grow'
  const low=p.w[p.ranked[0]],high=p.w[p.ranked[p.ranked.length-1]]
  const t=phase*phase*(3-2*phase)
  const span=Math.max(1,ids.length-(counting?1-t:0)+(v.pool>ids.length?1:0))
  const step=Math.min(width*.17,width/(span+.5))
  const gap=Math.max(1.2,Math.min(9,step*.53))
  const left=width*.5-(span-1)*step*.5
  c.clearRect(0,0,width,h)
  if(v.pool>ids.length){
    const tail=left+step*(ids.length-.7)
    c.fillStyle='#69bcd9'
    for(let j=0;j<5;j++){
      c.globalAlpha=.56-j*.09
      c.fillRect(tail+step*.13*j,h-7,Math.max(1,gap*.22),5)
    }
  }
  for(let j=0;j<ids.length;j++){
    const edge=ids[j],selected=compare&&edge===id,entering=counting&&edge===id
    const level=high===low?.55:Math.sqrt((p.w[edge]-low)/(high-low))
    const strength=(entering?t:1)*(selected&&kind==='grow'?1-t:1)
    const x=left+step*j
    const height=(6+level*(h-10))*strength
    const top=h-2-height
    const faded=kind==='grow'&&edge!==id&&(p.a[edge]===p.a[id]||p.a[edge]===p.b[id]||
      p.b[edge]===p.a[id]||p.b[edge]===p.b[id])&&
      Math.max(p.arrival[p.a[edge]],p.arrival[p.b[edge]])===v.k+1
    const color=selected?'#ffcc71':entering?'#9bfff3':faded?'#aac8d4':'#52daff'
    if(selected||entering){
      const glow=c.createLinearGradient(x-28,0,x+28,0)
      glow.addColorStop(0,color+'00');glow.addColorStop(.5,color+'99');glow.addColorStop(1,color+'00')
      c.globalAlpha=strength*.68;c.fillStyle=glow;c.fillRect(x-28,1,56,h-3)
    }
    c.fillStyle=color
    c.globalAlpha=selected||entering?strength:faded?.56*(1-t):.58
    c.fillRect(x-gap*.5,top,gap,height)
    c.fillStyle=selected||entering?'#fffbe6':color
    c.globalAlpha=Math.min(1,c.globalAlpha*1.48)
    c.fillRect(x-gap*.5,top,gap,Math.min(height,1.7))
    if(kind==='compare'&&!selected&&!reduce){
      c.globalAlpha=Math.sin(Math.PI*t)*.74
      c.fillStyle='#fbd783'
      c.fillRect(x+(left+step*ids.indexOf(id)-x)*t-gap*.22,top+(h-5-top)*t,gap*.44,1.8)
    }
  }
  c.globalAlpha=1
}
function draw(time?:number){
  const c=ctx,width=size.value,bars=columns.value
  if(!c||!width||!bars.length)return
  const {action:v,step,index:{acceptedAt,ranked}}=props
  if(v?.algorithm==='prim'){drawPrim(c,v,width);return}
  const {length:n}=ranked
  const sort=v?.kind==='sort'
  const progress=time??(sort?(reduce&&v.part>0?1:v.part):1)
  const scanning=v?.pos??(step?acceptedAt[step-1]+1:0)
  const active=v?.pos?scanning-1:-1
  const spacing=width/bars.length
  const smallSet=n<=48&&spacing>=10
  const done=step>0&&step===acceptedAt.length
  const bw=Math.max(1.3,Math.min(spacing*.46,smallSet&&spacing>60?8:10))
  const base=h-2
  const color=v?.kind==='skip'?'#ff9579':v?.kind==='merge'?'#75ffe0':'#ffe3a4'
  const xNow=width*(active+.5)/n
  const sorted=progress>=1
  c.clearRect(0,0,width,h)
  if(active>=0){
    const halo=c.createLinearGradient(xNow-26,0,xNow+26,0)
    halo.addColorStop(0,color+'00');halo.addColorStop(.5,color+'46');halo.addColorStop(1,color+'00')
    c.fillStyle=halo
    c.fillRect(xNow-26,2,52,base-2)
  }
  const sorting=sortingId(v,progress)
  const place=(b:typeof bars[number])=>{
    const slot=b.slot/Math.max(1,bars.length-1)
    const part=clamp((progress-.08-.26*slot)/.57)
    const t=part*part*(3-2*part)
    const x=spacing*(.5+b.input+(b.slot-b.input)*t)
    return {t,x,slot}
  }
  const small=smallSet?bars.map(place):null
  for(const b of bars){
    const {t,x,slot}=small?.[b.slot]??place(b)
    const move=Math.sin(Math.PI*t)
    const height=Math.round(4+(h-10)*b.level+move*2)
    const current=b.rank===active||b.id===sorting
    const passed=b.rank<scanning&&sorted
    const tint=current?sorting?'#b5fffb':color:passed?b.taken?'#7bf8d6':'#ffa88b':!sorted?
      slot<.36?'#78ffde':slot<.72?'#75ccff':'#ffd294':'#89c6df'
    const pulse=sort&&Math.abs(slot-progress)<.04
    if(smallSet&&move>.01&&b.input!==b.slot){
      const end=x-Math.sign(b.slot-b.input)*move*Math.min(80,spacing*.36)
      const y=base-height*.6
      const trail=c.createLinearGradient(x,y,end,y)
      trail.addColorStop(0,tint);trail.addColorStop(1,tint+'00')
      c.globalAlpha=move*.62;c.fillStyle=trail;c.fillRect(x,y,end-x,1.35)
    }
    c.fillStyle=tint
    const unused=done&&b.rank>=scanning
    c.globalAlpha=unused?.14:current||pulse?1:passed?.72:!sorted?.51+.48*move:.46
    c.fillRect(x-bw*.5,base-height,bw,height)
    c.globalAlpha=unused?.23:current?1:.77
    c.fillRect(x-bw*.5,base-height,bw,1.4)
  }
  c.globalAlpha=1
  if(done&&scanning<n&&active<0){
    c.fillStyle='#83ffd4';c.fillRect(width*scanning/n-1,2,2,base-2)
  }
  if(active>=0){
    c.fillStyle=color
    c.fillRect(xNow-1,2,2,base-2)
    c.fillStyle='#fff'
    c.fillRect(xNow-1.5,2,3,3)
  }
}
function measure(){
  const el=target.value!
  const ratio=Math.min(2,window.devicePixelRatio||1)
  size.value=el.clientWidth
  h=el.clientHeight
  el.width=Math.round(size.value*ratio);el.height=Math.round(h*ratio)
  ctx=el.getContext('2d')
  ctx?.setTransform(ratio,0,0,ratio,0,0)
  draw()
}
watch(()=>[props.action,props.index,props.step] as const,([v],[old])=>{
  cancelAnimationFrame(motion)
  if(!reduce&&!props.playing&&v?.kind==='sort'&&v.part===1&&old?.kind==='sort'&&old.part===0){
    const start=performance.now()
    const update=(stamp:number)=>{
      const t=clamp((stamp-start)/850)
      draw(t)
      if(t<1)motion=requestAnimationFrame(update)
    }
    motion=requestAnimationFrame(update)
  }else draw()
},{flush:'post'})
onMounted(()=>{
  measure()
  observer=new ResizeObserver(measure)
  observer.observe(target.value!)
})
onUnmounted(()=>{observer.disconnect();cancelAnimationFrame(motion)})
</script>

<template>
  <canvas :class="action?.algorithm==='prim'?'frontier-wave':'order-wave'" ref="target" role="img" :aria-label="sequence"></canvas>
</template>

<style scoped>
.frontier-wave,.order-wave {position:absolute;left:0;bottom:18px;width:100%;height:28px;pointer-events:none}
@media (max-height:820px),(max-width:640px) { .frontier-wave,.order-wave {height:24px} }
@media (max-height:650px) { .frontier-wave,.order-wave {height:22px} }
</style>
