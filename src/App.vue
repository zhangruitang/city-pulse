<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import {
  AudioLines, VolumeX, CircleHelp, Maximize, Minimize, Upload, ChevronDown, Check,
  Plus, Minus, LocateFixed, Box, Layers, Network, ChartNoAxesColumn, Unplug,
  SkipBack, SkipForward, StepBack, StepForward, Play, Pause, ListFilter,
  Orbit, X, RotateCcw, AlertTriangle, MousePointer2, Move3d, FileUp, Download,
  ArrowUpRight, Crosshair, MapPin, LoaderCircle, Route, Search, Scan, Projector,
  CircleDot, Mouse, Waypoints, TrendingUp, ChartSpline, Eye, EyeOff
} from '@lucide/vue'
import { scenes, fmt, idText, percent, timing, type Layer, type Mode } from './model'
import { browserEngine } from './engine'
import { useLab } from './useLab'
import { edgeAt,weightAt } from './packed'
import { sortingId } from './replay'
import ReplayCaption from './ReplayCaption.vue'
import WeightSequence from './WeightSequence.vue'
import GraphArrival from './GraphArrival.vue'
import UnionView from './UnionView.vue'
import FaultStrip from './FaultStrip.vue'
import { REPAIRED_AT } from './regions'

const {
  decision,prelude,detail,position,ticks,replayIndex,pending,toggleDetail,locateDecision,inspectRank,
  surface,compass,labels,fileInput,sceneId,title,plan,algorithm,mode,data,faults,event,groups,hubs,scores,limitedView,busy,
  computing,working,metricError,onlyArt,sound,fallback,still,intro,phase,playing,speed,
  hover,chosen,focus,message,loadError,popup,query,width,height,layers,flat,active,total,step,complete,
  existing,price,selectedCount,faultScene,headline,found,failureProgress,elapsed,
  notify,toggleMenu,unselect,open,reset,setAlgorithm,choose,centerHub,inspectEvent,switchMode,finishRepair,rupture,
  showIntro,skipIntro,scrub,nudge,togglePlay,camera,immersive,toggleAudio,toggleTour,flying,hiddenTools,lite
}=useLab()
const tabs=[{id:'plan',name:'管网规划',icon:Network},{id:'fault',name:'故障模拟',icon:Unplug},{id:'analysis',name:'算法分析',icon:ChartNoAxesColumn}] as const
const layerOptions:{id:Layer,name:string}[]=[
  {id:'context',name:'候选管道'}, {id:'beacons',name:'枢纽预警'},
  {id:'flow',name:'管内光流'}, {id:'base',name:'地形与微粒'}
]
const algorithms=['prim','kruskal'] as const
const rates=[.25,.5,1,2,4]
const activePlay=computed(()=>faultScene.value?failureProgress.value:playing.value)
const canTrace=computed(()=>mode.value==='plan'&&!faultScene.value&&!!plan.value?.m)
const unplayable=computed(()=>!total.value&&!detail.value&&!event.value)
const waveAction=computed(()=>decision.value??prelude.value)
const kruskalWave=computed(()=>!faultScene.value&&algorithm.value==='kruskal'&&mode.value==='plan'&&replayIndex.value)
const frontierWave=computed(()=>waveAction.value?.algorithm==='prim'&&waveAction.value)
const skippedPipe=computed(()=>decision.value?.algorithm==='kruskal'&&decision.value.blocked?decision.value.id:0)
const livePipe=computed(()=>{
  const v=decision.value
  if(v?.kind==='sort')return sortingId(v)
  if(!v?.id||skippedPipe.value)return 0
  return v.id
})
const signal=computed(()=>decision.value?.kind==='scan'&&decision.value.blocked?'visited':decision.value?.kind)
const scrubText=computed(()=>faultScene.value?Math.round(elapsed.value*100)+'% '+headline.value:
  (detail.value?'推演 '+Math.ceil(position.value)+' / '+ticks.value+' 项，':'')+step.value+' / '+total.value+' 条已选管道')
const overlay=ref<HTMLElement>()
const searching=ref<HTMLInputElement>()
const smallSelection=computed(()=>{
  const ids=new Set<number>()
  if(plan.value&&plan.value.n<=8)for(let i=0;i<step.value;i++)ids.add(edgeAt(data.value,i)[0])
  return ids
})
const sampleBase=import.meta.env.BASE_URL+'samples/'
const generating=ref(false)
async function downloadLarge(){
  if(!browserEngine||generating.value)return
  generating.value=true
  try{
    const {generateCSV}=await browserEngine()
    saveCSV('极昼大陆',[await generateCSV()],'aurora.csv')
  }catch{notify('生成失败，请检查设备可用内存。')}
  finally{generating.value=false}
}
const titleLabel=computed(()=>sceneId.value==='upload'?'本地文件':'管网场景')
const over=computed(()=>!onlyArt.value&&intro.value===1&&plan.value)
const showHint=computed(()=>!playing.value&&hover.value&&!chosen.value&&!onlyArt.value&&!popup.value&&!busy.value&&!focus.value&&phase.value===1)
const overBar=ref<{x:number,index:number}|null>(null)
const dragOver=ref(false)
const importFile=(file?:File)=>{
  if(!file)return
  if(!/\.csv$/i.test(file.name)){loadError.value='请选择 .csv 文件。';return}
  void open('upload',file)
}
const samples=computed(()=>{
  const count=Math.min(Math.max(24,Math.floor((width.value-92)/4)),total.value)
  if(!count)return []
  const values=Array.from({length:count},(_,i)=>{
    let sum=0
    const start=Math.floor(i*total.value/count),end=Math.floor((i+1)*total.value/count)
    const list=data.value
    for(let k=start;k<end;k++)sum+=Math.abs(weightAt(list,k))
    return Math.sqrt(sum/Math.max(1,end-start))
  })
  const max=Math.max(1,...values)
  return values.map(v=>Math.round(v/max*15)+2)
})
const weightsPath=computed(()=>samples.value.map((h,i)=>'M'+(i+.5)+' 18v-'+h).join(''))
function pointBar(e:PointerEvent){
  if(!total.value||faultScene.value||detail.value||kruskalWave.value||frontierWave.value)return
  const rect=(e.currentTarget as HTMLElement).getBoundingClientRect()
  const fraction=Math.min(1,Math.max(0,(e.clientX-rect.left)/rect.width))
  overBar.value={x:Math.min(rect.width-80,Math.max(80,fraction*rect.width)),index:Math.min(Math.floor(fraction*total.value),total.value-1)}
}
function downloadCSV(name:string,lines:string[]){
  saveCSV(name,['\ufeff'+lines.join('\r\n')])
}
const output=ref('')
const written=ref(0)
const downloadName=(name:string)=>title.value+'-'+algorithm.value+'-'+name+'.csv'
// A download keeps its own snapshot, even if the viewer changes the scene.
// Split the large exports into tasks so input, painting and playback can run.
async function saveRows(name:string,head:string,n:number,row:(i:number)=>string){
  if(output.value)return
  const filename=downloadName(name)
  const chunks:BlobPart[]=['\ufeff'+head],encoder=new TextEncoder()
  const channel=new MessageChannel()
  output.value=name
  written.value=0
  try{
    for(let i=0;i<n;){
      const stop=Math.min(n,i+8192)
      let part=''
      while(i<stop)part+='\r\n'+row(i++)
      chunks.push(encoder.encode(part))
      if(i<n&&n>50000){
        written.value=Math.floor(100*i/n)
        await new Promise<void>(resume=>{
          channel.port1.onmessage=()=>resume()
          channel.port2.postMessage(0)
        })
      }
    }
    saveCSV(name,chunks,filename)
  }catch{
    notify('导出未完成，请稍后重试。')
  }finally{
    output.value=''
    channel.port1.close()
    channel.port2.close()
  }
}
function saveCSV(name:string,chunks:BlobPart[],filename=downloadName(name)){
  const file=new Blob(chunks,{type:'text/csv;charset=utf-8'})
  const a=document.createElement('a')
  a.href=URL.createObjectURL(file);a.download=filename;a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),10000)
}
function exportResult(){
  const list=data.value
  saveRows('选边','管道编号,起点,终点,权重',step.value,i=>edgeAt(list,i).join(','))
}
function exportMetrics(){
  if(!plan.value||!scores.value)return
  const roots=event.value?.roots??plan.value.roots
  const values=scores.value
  saveRows('完整方案节点','节点编号,片区代表编号,归一化介数中心性',roots.length,i=>[i+1,roots[i],values[i]].join(','))
}
function exportFaults(){
  downloadCSV('故障记录',['序号,断裂管道,原权重,可替代数,接替管道,替代权重,总权重,连通片区,换边耗时(微秒)',
    ...faults.value.map((f,i)=>[i+1,f.failed[0],f.failed[3],f.optionCount,f.replacement?.[0]??'',f.replacement?.[3]??'',f.weight,f.groups,f.micros].join(','))])
}
function menuOutside(e:PointerEvent){
  if(popup.value&&!['help','import','search'].includes(popup.value)&&!(e.target as Element).closest('[data-menu]'))popup.value=''
}
const hubValue=computed(()=>hubs.value.find(h=>h.id===focus.value))
const pane=ref<'rank'|'sets'|'records'>('rank')
const focusBefore=ref<HTMLElement|null>(null)
watch(popup,async(value,prev)=>{
  if(['help','import','search'].includes(value)){
    focusBefore.value=document.activeElement as HTMLElement
    await nextTick()
    if(value==='search')searching.value?.focus()
    else overlay.value?.querySelector('button')?.focus()
  }else if(['help','import','search'].includes(prev))focusBefore.value?.focus()
})
function trap(e:KeyboardEvent){
  if(e.key!=='Tab'||!overlay.value)return
  const all=[...overlay.value.querySelectorAll<HTMLElement>('button:not(:disabled),input:not([hidden]),a[href]')]
  if(e.shiftKey&&document.activeElement===all[0]){e.preventDefault();all.at(-1)?.focus()}
  else if(!e.shiftKey&&document.activeElement===all.at(-1)){e.preventDefault();all[0]?.focus()}
}
function moveMode(m:Mode){ switchMode(m);pane.value='rank' }
</script>

<template>
<main id="top" :data-signal="signal" :data-preparation="prelude?.algorithm" :class="{art:onlyArt,clean:onlyArt&&hiddenTools,entering:intro<1,analyzing:mode==='analysis',breaking:mode==='fault',tracing:canTrace}" @pointerdown.capture="menuOutside">
  <section class="hero hero--product" data-enter style="--h:1">
    <div ref="surface" class="surface" aria-label="管网三维视图"></div>
    <div class="shade"></div>
    <div class="wrap">
      <header v-show="!onlyArt&&intro===1" class="head">
        <a class="skip" href="#transport">跳到回放控制</a>
        <button class="identity" title="重播开场" aria-label="城脉 · 重播开场" @click="showIntro">
          <img src="/pulse.svg" alt="" width="35" height="35"><span>城脉</span><b>PULSE</b>
        </button>
        <nav aria-label="演示模式">
          <button v-for="tab in tabs" :key="tab.id" :class="{selected:mode===tab.id}" :aria-pressed="mode===tab.id" @click="moveMode(tab.id)">
            <component :is="tab.icon" :size="17"/>{{ tab.name }}
          </button>
        </nav>
        <div class="actions">
          <button class="import" title="导入 CSV" aria-label="导入 CSV" @click="toggleMenu('import')"><Upload :size="16"/><span>导入 CSV</span></button>
          <i class="sep"></i>
          <button class="icon" :class="{lit:sound}" :aria-label="sound?'关闭声音':'开启声音'" :title="sound?'关闭声音 (M)':'开启声音 (M)'" @click="toggleAudio"><AudioLines v-if="sound"/><VolumeX v-else/></button>
          <button class="icon help" title="操作指南 (H)" aria-label="操作指南" @click="toggleMenu('help')"><CircleHelp/></button>
          <button class="icon" title="沉浸模式 (F)" aria-label="沉浸模式" @click="immersive"><Maximize/></button>
        </div>
      </header>
      <div v-if="busy||!plan" class="loader" role="status">
        <template v-if="busy"><LoaderCircle class="spin"/>正在读取管网</template>
        <template v-else><AlertTriangle/>{{loadError}}<button class="primary" @click="open('bay')">重新连接</button></template>
      </div>
      <template v-if="over">
        <div ref="labels" class="labels" v-show="!popup&&!chosen">
          <template v-if="plan!.n<=8&&(!event||phase>=1)">
            <div v-for="id in plan!.n" :key="id" :data-node="id" class="node-caption"
              :class="{lit:decision&&(decision.kind==='start'||decision.kind==='scan')&&decision.node===id}"><span>{{id}}</span></div>
          </template>
          <template v-if="!event&&plan!.n<=8">
            <div v-for="e of plan!.context.slice(0,12)" :key="'line'+e[0]" :data-edge="e[0]" class="pipe-caption"
              v-show="skippedPipe!==e[0]&&!faults.some(f=>f.failed[0]===e[0])&&(layers.context&&e[1]!==e[2]||livePipe===e[0]||smallSelection.has(e[0]))">
              <span :class="{lit:livePipe===e[0],dim:!smallSelection.has(e[0])}"><b>#{{e[0]}}</b>权重 {{e[3]}}</span>
            </div>
          </template>
          <div v-else-if="livePipe&&decision" data-active class="pipe-caption active-line" :data-edge="livePipe">
            <span class="lit"><b>#{{livePipe}}</b>权重 {{fmt(decision.index.w[livePipe])}}</span>
          </div>
        </div>
        <div class="scene-pick" data-menu>
          <div class="captionline"><span class="light"></span>{{working?'计算中':headline}}<span class="type">{{(event&&phase<REPAIRED_AT?plan!.n-selectedCount:groups)>1?'最小生成森林':'最小生成树'}}</span></div>
          <h1><button class="scene-toggle" :aria-label="titleLabel+' · '+title" :aria-expanded="popup==='scenes'" @click="toggleMenu('scenes')">
            <span>{{title}}</span><ChevronDown :size="19"/>
          </button></h1>
          <div class="meta"><span><strong>{{fmt(plan!.n)}}</strong> 节点</span><i></i><span><strong>{{fmt(plan!.m)}}</strong> 候选管道</span></div>
          <p class="sampling" v-if="limitedView">{{plan!.n>14000?'缩放查看局部细节':'视图抽样显示'}} · 全量计算</p>
          <Transition><div v-if="popup==='scenes'" class="menu scene-list">
            <p class="eyebrow">切换数据集</p>
            <button v-for="s in scenes" :key="s.id" @click="open(s.id)" :class="{current:s.id===sceneId}">
              <span>{{s.title}} <small>{{s.desc}}</small></span><b>{{fmt(s.n)}} 节点<small>{{fmt(s.m)}} 管道</small></b>
            </button>
            <button @click="toggleMenu('import')"><FileUp :size="16"/>导入本地 CSV</button>
          </div></Transition>
        </div>
        <div v-if="mode!=='analysis'" class="summary">
          <div><label>总建设成本</label><strong>{{fmt(price)}}</strong></div>
          <i></i>
          <div><label>连通片区</label><strong>{{fmt(plan!.n-selectedCount)}}</strong></div>
        </div>
        <div class="tools" data-menu>
          <div class="compass" aria-hidden="true">
            <svg viewBox="0 0 64 64">
              <circle cx="32" cy="32" r="23" fill="none" stroke="currentColor" stroke-dasharray="1 3.014"/>
              <circle cx="32" cy="32" r="19" fill="none" stroke="currentColor" stroke-opacity=".35"/>
              <g ref="compass" style="transform-origin:32px 32px"><path d="M32 15 L37 33 L32 30 L27 33Z" fill="var(--mint)"/><path d="M32 48 L37 34 L32 31 L27 34Z" fill="#54727b"/></g>
            </svg>
          </div>
          <div class="toolrow">
            <button class="icon" :class="{lit:flat}" @click="camera('flat')" :title="flat?'透视视角':'俯视视角'" aria-label="切换俯视视角"><Box/></button>
            <button class="icon" @click="camera('home')" title="回到全景 (0)" aria-label="回到全景"><LocateFixed/></button>
            <i></i>
            <button class="icon" @click="camera('closer')" title="放大" aria-label="放大"><Plus/></button>
            <button class="icon" @click="camera('farther')" title="缩小" aria-label="缩小"><Minus/></button>
            <i></i>
            <button class="icon" @click="toggleMenu('layers')" title="图层设置" aria-label="图层设置" :aria-expanded="popup==='layers'"><Layers/></button>
          </div>
          <Transition><div v-if="popup==='layers'" class="menu layers">
            <p class="eyebrow">视图设置</p>
            <button v-for="l of layerOptions" :key="l.id" @click="layers[l.id]=!layers[l.id]" :aria-pressed="layers[l.id]">
              {{l.name}}<i class="switch" :class="{on:layers[l.id]}"></i>
            </button>
            <button @click="still=!still" :aria-pressed="still">静止环境动效<i class="switch" :class="{on:still}"></i></button>
            <button v-if="!fallback" @click="lite=!lite" :aria-pressed="lite" title="降低绘制分辨率并关闭镜头光晕">流畅优先<i class="switch" :class="{on:lite}"></i></button>
          </div></Transition>
        </div>
        <div class="base-info">
          <div class="key">
            <span v-if="layers.context"><i class="pipe faint"></i>候选管道</span>
            <span><i class="pipe"></i>已选管道</span>
            <span v-if="layers.beacons&&!waveAction&&phase>=REPAIRED_AT" class="hub-key"><i class="important"></i>枢纽节点</span>
            <span v-if="frontierWave" class="decision-key"><i class="signal-dash"></i>堆中候选</span>
            <span v-if="kruskalWave" class="decision-key"><ChartNoAxesColumn :size="15"/>边权序列</span>
            <span v-if="event"><i class="pipe broken"></i>故障</span>
            <span v-if="event?.replacement"><i class="pipe new"></i>替代</span>
          </div>
          <div class="trace-tools">
            <div class="gesture"><Move3d :size="15"/>拖动旋转<i></i><Mouse :size="14"/>滚轮缩放</div>
            <button v-if="canTrace" class="trace-toggle" aria-label="逐项推演" aria-keyshortcuts="D" :aria-pressed="detail"
              :disabled="!replayIndex||busy" :title="pending?'正在读取全部候选边':!replayIndex?'完整候选数据不可用':'逐项推演 (D) · 用左右方向键查看每次判断'" @click="toggleDetail">
              <LoaderCircle v-if="pending" class="spin" :size="15"/><Scan v-else :size="16"/>逐项推演<i class="switch" :class="{on:detail}"></i>
            </button>
          </div>
        </div>
        <div v-if="showHint&&hover" class="pointer-tag" :style="{left:Math.min(hover.x+16,width-202)+'px',top:Math.max(80,hover.y-68)+'px'}">
          <strong>管道 #{{idText(hover.edge[0])}}</strong><span>{{hover.edge[1]}} — {{hover.edge[2]}} <b>权重 {{hover.edge[3]}}</b></span>
          <small v-if="mode==='fault'">点击模拟断裂</small>
        </div>
        <Transition>
          <div v-if="chosen||hubValue" class="inspect panel">
            <button class="icon close" aria-label="取消选择" @click="unselect"><X/></button>
            <template v-if="chosen">
              <p class="eyebrow">已选管道</p>
              <h2>#{{idText(chosen[0])}}</h2>
              <div class="metricline"><span>端点</span><b>{{chosen[1]}} — {{chosen[2]}}</b></div>
              <div class="metricline"><span>权重</span><b>{{fmt(chosen[3])}}</b></div>
              <div class="pair">
                <button class="secondary" aria-label="聚焦管道" title="聚焦管道" @click="choose(chosen,true)"><Crosshair :size="17"/></button>
                <button class="primary" @click="rupture(chosen)"><Unplug :size="16"/>模拟断裂</button>
              </div>
            </template>
            <template v-else-if="hubValue">
              <p class="eyebrow amber">枢纽节点</p><h2>#{{idText(focus)}}</h2>
              <div class="metricline"><span>介数中心性</span><b>{{percent(hubValue.score)}}</b></div>
              <div class="metricline"><span>片区代表节点</span><b>{{(event?.roots??plan!.roots)[focus-1]}}</b></div>
            </template>
          </div>
        </Transition>
        <div v-if="mode==='fault'&&!chosen" class="fault-info" :class="{settled:event}">
          <template v-if="!event"><MousePointer2 :size="16"/>{{total?'点击一条已选管道，模拟断裂':'当前片区没有可断开的管道'}}</template>
          <template v-else>
            <FaultStrip :event="event" :phase="phase" @locate="inspectEvent"/>
            <button class="secondary" @click="moveMode('analysis');pane='records'" :disabled="working">故障记录</button>
          </template>
        </div>
        <div v-if="fallback" class="compat">兼容绘制</div>
        <div v-if="event&&mode==='plan'" class="fault-info">
          已发生 {{faults.length}} 次断裂<button class="secondary" @click="moveMode('fault')">查看故障</button>
        </div>
        <ReplayCaption v-if="decision" :study="plan!" :action="decision" :playing="playing" :position="position" :ticks="ticks" @locate="locateDecision"/>
        <div v-else-if="!playing&&!event&&mode!=='fault'&&!chosen&&!complete&&step>0&&existing" class="live-step">
          <span class="mint">第 {{fmt(step)}} 步</span><i></i>管道 #{{existing[0]}}
          <span>{{existing[1]}} — {{existing[2]}}</span>
          <span>权重 {{existing[3]}}</span>
          <button v-if="!playing" class="icon" title="聚焦当前管道" aria-label="聚焦当前管道" @click="choose(existing,true)"><Crosshair :size="15"/></button>
        </div>
        <aside v-if="mode==='analysis'" class="analysis panel">
          <button class="icon close" aria-label="关闭分析" @click="moveMode('plan')"><X/></button>
          <h2>算法分析</h2>
          <p class="subline">初始规划 · {{fmt(plan!.n)}} 个节点</p>
          <table>
            <thead><tr><th></th><th>Prim</th><th>Kruskal</th></tr></thead>
            <tbody>
              <tr><td>选边数</td><td v-for="key of algorithms" :key="key">{{fmt(plan![key].order.length)}}</td></tr>
              <tr><td>总权重</td><td v-for="key of algorithms" :key="key">{{fmt(plan![key].weight)}}</td></tr>
              <tr><td>计算耗时</td><td v-for="key of algorithms" :key="key">{{timing(plan![key].micros)}}</td></tr>
              <tr><td>辅助空间估算</td><td v-for="key of algorithms" :key="key">{{(plan![key].bytes/1024).toFixed(2)}} KiB</td></tr>
            </tbody>
          </table>
          <p class="checkline"><Check :size="15"/>两种算法的选边数与总权重一致</p>
          <div class="subtabs">
            <button :class="{selected:pane==='rank'}" @click="pane='rank'">枢纽预警</button>
            <button :class="{selected:pane==='sets'}" @click="pane='sets'">并查集</button>
            <button :class="{selected:pane==='records'}" @click="pane='records'">故障记录 {{faults.length}}</button>
          </div>
          <div v-if="pane==='rank'">
            <div class="export-line">
              <p class="subline">完整方案 · 介数中心性</p>
              <button title="导出所有节点、片区和介数中心性" :disabled="!scores||!!output" @click="exportMetrics"><Download :size="14"/>{{output==='完整方案节点'?written+'%':'节点表'}}</button>
            </div>
            <p v-if="!hubs.length" class="empty">{{computing?'正在计算枢纽节点…':metricError?'枢纽分析未完成':'没有路径经过中间节点'}}</p>
            <button v-for="(h,i) in hubs.slice(0,5)" :key="h.id" class="hub-row" :class="{current:h.id===focus}" @click="centerHub(h.id)">
              <b>{{i+1}}</b><span>#{{idText(h.id)}}</span><i><em :style="{width:percent(h.score)}"></em></i><strong>{{percent(h.score)}}</strong><ArrowUpRight :size="14"/>
            </button>
          </div>
          <UnionView v-else-if="pane==='sets'" :study="plan!" :index="replayIndex" :damaged="!!event" @intro="showIntro" @inspect="inspectRank"/>
          <div v-else>
            <div v-if="!event" class="empty">尚未模拟断管</div>
            <div v-else class="export-line">
              <p class="subline">按断裂时间倒序排列</p>
              <button @click="exportFaults"><Download :size="14"/>故障表</button>
            </div>
            <article v-for="(record,i) in [...faults].reverse()" :key="record.rev" class="record">
              <p>第 {{faults.length-i}} 次 · #{{record.failed[0]}} 断裂 <b>{{record.replacement?'#'+record.replacement[0]+' 接替':'无法重连'}}</b></p>
              <small>断口两侧 {{fmt(record.sideCounts[0])}} + {{fmt(record.sideCounts[1])}} 节点　{{fmt(record.optionCount)}} 条可替代</small>
              <small>换边耗时 {{timing(record.micros)}}　总权重 {{fmt(record.weight)}}　{{record.groups}} 个片区</small>
            </article>
          </div>
          <button class="secondary wide" :disabled="!!output" @click="exportResult"><Download :size="16"/>{{output==='选边'?'正在导出 '+written+'%':'导出当前 '+fmt(step)+' 条选边'}}</button>
        </aside>
        <div id="transport" class="transport" tabindex="-1">
          <div class="track" @pointermove="pointBar" @pointerleave="overBar=null">
            <WeightSequence v-if="kruskalWave" :index="kruskalWave" :action="waveAction" :step="step" :playing="playing"/>
            <WeightSequence v-else-if="frontierWave" :index="frontierWave.index" :action="frontierWave" :step="step" :playing="playing"
              :style="{opacity:prelude?Math.min(1, (1-(prelude.lead??0))*8):1}"/>
            <svg v-if="!kruskalWave&&!faultScene&&samples.length" preserveAspectRatio="none" :viewBox="'0 0 '+samples.length+' 18'" class="weights" :style="frontierWave?{opacity:Math.max(.12,((prelude?.lead??0)-.86)*3.7)}:undefined">
              <path :d="weightsPath" :style="samples.length<24?{vectorEffect:'non-scaling-stroke',strokeWidth:'6px'}:undefined"/>
            </svg>
            <div class="rail"><i :style="{width:100*elapsed+'%'}"></i><b :style="{left:100*elapsed+'%'}"></b></div>
            <input id="scrubber" type="range" min="0" max="1" :step="faultScene?.001:1/Math.max(1,detail?ticks:total)" :value="elapsed" aria-label="回放进度" :aria-valuetext="scrubText" :disabled="busy||unplayable" @input="scrub(+($event.target as HTMLInputElement).value)">
            <span v-if="overBar&&!playing&&!detail&&!faultScene&&!popup&&!kruskalWave&&!frontierWave&&overBar.index<data.length" class="scrub-info" :style="{left:overBar.x+'px'}">第 {{fmt(overBar.index+1)}} 步 · 权重 {{weightAt(data,overBar.index)}}</span>
          </div>
          <div class="deck">
            <div class="algorithms" v-if="!faultScene">
              <button v-for="a in algorithms" :key="a" :class="{active:algorithm===a}" :aria-pressed="algorithm===a" @click="setAlgorithm(a)">
                <Waypoints v-if="a==='prim'" :size="16"/><Route v-else :size="16"/>{{a==='prim'?'Prim':'Kruskal'}}
              </button>
            </div>
            <button v-else class="secondary fault-replay" :disabled="working" @click="phase<1?finishRepair():reset()">
              <RotateCcw v-if="phase>=1" :size="15"/>{{phase<1?'跳至结果':'恢复原方案'}}
            </button>
            <div class="player">
              <button class="icon edge" @click="scrub(0)" title="回到起点" aria-label="回到起点"><SkipBack/></button>
              <button class="icon" @click="nudge(-1)" :title="detail?'上一项判断 (←)':'上一步 (←)'" aria-label="上一步"><StepBack/></button>
              <button class="play" :aria-label="activePlay?'暂停':faultScene?'回放故障':'播放规划'" :title="activePlay?'暂停 (空格)':'播放 (空格)'" @click="togglePlay" :disabled="working||unplayable">
                <Pause v-if="activePlay" fill="currentColor"/><Play v-else fill="currentColor"/>
              </button>
              <button class="icon" @click="nudge(1)" :title="detail?'下一项判断 (→)':'下一步 (→)'" aria-label="下一步"><StepForward/></button>
              <button class="icon edge" @click="scrub(1)" title="跳至终点" aria-label="跳至终点"><SkipForward/></button>
              <div class="rate" data-menu>
                <button class="speed" aria-label="播放速度" :aria-expanded="popup==='speed'" @click="toggleMenu('speed')">{{speed}}× <ChevronDown :size="13"/></button>
                <Transition><div v-if="popup==='speed'" class="menu rate-menu">
                  <button v-for="r in rates" :key="r" :class="{current:r===speed}" @click="speed=r;popup=''">{{r}}×<Check v-if="r===speed" :size="14"/></button>
                </div></Transition>
              </div>
            </div>
            <div class="steps">
              <label v-if="faultScene" for="scrubber">故障回放　{{Math.round(elapsed*100)}}%</label>
              <template v-else><label for="scrubber">已选管道</label><strong>{{fmt(step)}}</strong><b>/ {{fmt(total)}}</b></template>
              <button class="icon" aria-label="查看选边列表" title="查看选边列表" @click="toggleMenu('search')"><ListFilter/></button>
            </div>
          </div>
        </div>
      </template>
    </div>
    <div v-if="onlyArt&&intro===1" class="screen-tools">
      <button v-if="phase===1" class="fly" :class="{lit:flying}" :aria-pressed="flying" @click="toggleTour">
        <Orbit :size="17"/>{{flying?'暂停巡航':'自动巡航'}}
      </button>
      <button v-else class="fly" @click="togglePlay"><Pause v-if="failureProgress" :size="16"/><Play v-else :size="16"/>{{failureProgress?'暂停回放':'继续回放'}}</button>
      <button class="icon" :class="{lit:sound}" :aria-label="sound?'关闭声音':'开启声音'" @click="toggleAudio"><AudioLines v-if="sound"/><VolumeX v-else/></button>
      <button class="icon" aria-label="退出沉浸模式" title="退出沉浸模式 (Esc)" @click="immersive"><Minimize/></button>
    </div>
    <GraphArrival v-if="intro<1&&plan" :study="plan" :title="title" :phase="intro" @skip="skipIntro"/>
  </section>
  <Transition>
    <div v-if="['import','help','search'].includes(popup)" class="curtain" @click.self="popup=''">
      <section ref="overlay" @keydown="trap" class="dialog panel" role="dialog" aria-modal="true" :aria-label="popup==='import'?'导入管网':popup==='help'?'操作指南':'选边列表'">
        <button class="icon close" aria-label="关闭窗口" @click="popup=''"><X/></button>
        <template v-if="popup==='import'">
          <h2>导入管网</h2>
          <p>{{browserEngine?'CSV 只在当前浏览器内读取，不会上传。':'文件由本机的 C++ 引擎读取，处理后清理临时副本。'}}</p>
          <input type="file" ref="fileInput" accept=".csv,text/csv" hidden @change="importFile(fileInput?.files?.[0])">
          <button class="drop" :class="{dragOver}" @click="fileInput?.click()" @dragover.prevent="dragOver=true" @dragleave.prevent="dragOver=false" @drop.prevent="dragOver=false;importFile($event.dataTransfer?.files?.[0])" :disabled="busy">
            <FileUp :size="29"/><b>{{busy?'正在读取…':'选择或拖入 CSV 文件'}}</b><span>最多 100 万节点、300 万条管道、96 MiB</span>
          </button>
          <p v-if="loadError" class="error" role="alert">{{loadError}}</p>
          <p>首行写节点数、管道数。之后每行写起点、终点、整数权重，用英文逗号分隔。编号从 1 开始，无表头。</p>
          <div class="examples">
            <a class="secondary" download :href="sampleBase+'tiny.csv'"><Download :size="16"/>四点样例</a>
            <a class="secondary" download :href="sampleBase+'classic.csv'"><Download :size="16"/>五节点双环</a>
            <a class="secondary" download :href="sampleBase+'bay.csv'"><Download :size="16"/>江湾新区</a>
            <button v-if="browserEngine" class="secondary" :disabled="generating" @click="downloadLarge" title="极昼大陆 · 100 万节点，300 万条管道"><Download :size="16"/>{{generating?'生成中…':'百万节点 · 47 MiB'}}</button>
            <a v-else class="secondary" download :href="sampleBase+'aurora.csv'" title="极昼大陆 · 100 万节点，300 万条管道"><Download :size="16"/>百万节点 · 47 MiB</a>
          </div>
        </template>
        <template v-if="popup==='help'">
          <h2>操作指南</h2>
          <p>左键拖动旋转，右键拖动平移，滚轮缩放。触屏可用两指平移或缩放。</p>
          <ul>
            <li><b>开场</b>切换场景时，节点落下，候选管道展开，并查集按输入顺序合并片区。点击左上角「城脉」可重播。</li>
            <li><b>管网规划</b>按空格开始。Prim 从起点收集邻边，Kruskal 按边权排序，随后匀速铺设。金色光环标记重要枢纽。</li>
            <li><b>逐项推演</b>按 D 开关，用 ← → 查看每次判断。金光指向最轻可用边，短促的红光表示成环跳过。</li>
            <li><b>故障模拟</b>点击已选管道，青色和橙色沿两侧扩散。虚线展示成本最低的前 8 条跨区候选，绿光标出接替管道。</li>
            <li><b>算法分析</b>查看枢纽排名、故障记录与算法耗时。在「并查集」中回看代表节点的查找和路径压缩。</li>
            <li><b>沉浸模式</b>按 F 隐藏面板，镜头环绕枢纽巡航。拖动可接管，按空格暂停或继续巡航。</li>
          </ul>
          <div class="shortcuts">
            <div v-for="(v,k) of {'空格':'播放或暂停','←  →':'逐步回放','D':'逐项推演','0':'全景','F':'沉浸模式','M':'声音','H':'操作指南','Esc':'退出当前操作'}" :key="k"><kbd>{{k}}</kbd>{{v}}</div>
          </div>
          <button class="secondary wide" @click="showIntro"><Projector :size="17"/>重播开场</button>
        </template>
        <template v-if="popup==='search'">
          <h2>已选管道</h2>
          <div class="search"><Search :size="17"/><input v-model="query" ref="searching" placeholder="查找管道或节点编号" aria-label="管道或节点编号"></div>
          <p>当前选中 {{fmt(step)}} 条，最多列出 50 条匹配结果。</p>
          <div class="edge-row table-title"><span>管道</span><span>起点 — 终点</span><span>权重</span></div>
          <div class="results">
            <button v-for="e of found" :key="e[0]" class="edge-row" @click="choose(e,true)"><span>#{{idText(e[0])}}</span><span>{{e[1]}} — {{e[2]}}</span><span>{{e[3]}}</span></button>
            <div v-if="!found.length" class="empty">暂无匹配的已选管道</div>
          </div>
          <button class="secondary wide" :disabled="!!output" @click="exportResult"><Download :size="16"/>{{output==='选边'?'正在导出 '+written+'%':'导出当前选边'}}</button>
        </template>
      </section>
    </div>
  </Transition>
  <Transition><div v-if="message" role="status" class="toast">{{message}}</div></Transition>
</main>
</template>
