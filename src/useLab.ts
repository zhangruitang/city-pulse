import { computed, nextTick, onMounted, onUnmounted, reactive, ref, shallowRef, watch } from 'vue'
import { edgeAt,endpoints,weightAt,receiveStudy,replaceEdge,searchEdges,type Order,type Sites } from './packed'
import { api, locate, scenes, classic, type Edge, type Study, type Algorithm, type Incident, type FaultLog,
  type Mode, type Layer, type Illustration, type Hub } from './model'
import { Stage } from './render/stage'
import { ranksIfSame } from './render/lod'
import { Score } from './sound'
import { useReplay } from './useReplay'
import { CUT_SECONDS,CUT_AT,REPAIRED_AT,INTRO_SECONDS } from './regions'
import { componentWave,edgeOf, type Action } from './replay'

type Popup = 'scenes' | 'speed' | 'layers' | 'help' | 'import' | 'camera' | 'search' | ''
const clamp = (v:number,a=0,b=1)=>Math.min(b,Math.max(a,v))
export function useLab() {
  const surface=ref<HTMLElement>()
  const compass=ref<SVGGElement>()
  const labels=ref<HTMLElement>()
  const fileInput=ref<HTMLInputElement>()
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches
  const sceneId=ref('bay'), title=ref('江湾新区')
  const plan=shallowRef<Study|null>(null)
  const points=shallowRef<Sites>([])
  const algorithm=ref<Algorithm>('prim')
  const mode=ref<Mode>('plan')
  const data=shallowRef<Order>([])
  // Keep per-node arrays only for the incident currently being replayed.
  const faults=shallowRef<FaultLog[]>([])
  const event=shallowRef<Incident|null>(null)
  const broken=computed(()=>new Set(faults.value.map(f=>f.failed[0])))
  const groups=computed(()=>event.value?.groups??plan.value?.groups??0)
  const hubs=shallowRef<Hub[]>([])
  const scores=shallowRef<Float64Array|null>(null)
  const limitedView=computed(()=>!!plan.value&&(plan.value.m>18000||plan.value.n>2400&&plan.value.m>5000||plan.value.n>14000))
  const busy=ref(true), computing=ref(false), working=ref(false), metricError=ref(false)
  const onlyArt=ref(false), sound=ref(false), fallback=ref(false), still=ref(reduced)
  const flying=ref(false), lite=ref(false), hiddenTools=ref(false)
  const intro=ref(1), phase=ref(1), progress=ref(0), playing=ref(false), speed=ref(1)
  const replay=useReplay(algorithm,progress,playing)
  const {detail,position,ticks,pending,index:replayIndex}=replay
  const hover=shallowRef<{edge:Edge,x:number,y:number}|null>(null)
  const chosen=shallowRef<Edge|null>(null), focus=ref(0)
  const message=ref(''), loadError=ref(''), popup=ref<Popup>(''), query=ref('')
  const width=ref(window.innerWidth),height=ref(window.innerHeight)
  const layers=reactive<Record<Layer,boolean>>({base:true,context:true,beacons:true,flow:!reduced})
  const flat=ref(false)
  const active=computed(()=>plan.value?.[algorithm.value])
  const total=computed(()=>data.value.length)
  const step=computed(()=>Math.floor(progress.value))
  const complete=computed(()=>step.value===total.value&&(!detail.value||position.value>=ticks.value))
  const decision=computed(()=>!event.value&&mode.value==='plan'&&!chosen.value&&intro.value===1?replay.decision.value:null)
  const prelude=computed(()=>!event.value&&!chosen.value&&intro.value===1?replay.prelude.value:null)
  const buildCost=computed(()=>{
    const list=data.value,weights=new Float64Array(list.length+1)
    for(let i=0;i<list.length;i++)weights[i+1]=weights[i]+weightAt(list,i)
    return weights
  })
  const existing=computed(()=>step.value?edgeAt(data.value,step.value-1):null)
  const price=computed(()=>event.value && phase.value<REPAIRED_AT ?
    event.value.weight-(phase.value<CUT_AT ? (event.value.replacement?.[3]??0)-event.value.failed[3] : event.value.replacement?.[3]??0)
    :buildCost.value[step.value]??0)
  const selectedCount=computed(()=>{
    if(!event.value||phase.value>=REPAIRED_AT)return step.value
    return total.value-(event.value.replacement?1:0)+(phase.value<CUT_AT?1:0)
  })
  const faultScene=computed(()=>!!event.value)
  const moving=computed(()=>faultScene.value?phase.value<1:playing.value)
  const headline=computed(()=>{
    const ev=event.value
    if(faultScene.value&&ev) {
      if(phase.value<.09)return '定位管道'
      if(phase.value<CUT_AT)return '管道断裂'
      if(phase.value<.38)return '识别断口两侧'
      if(!ev.replacement)return '无法重连'
      if(phase.value<.56)return '比较替代管道'
      if(phase.value<.70)return '选出最低成本管道'
      if(phase.value<REPAIRED_AT)return '接入替代管道'
      return '已恢复连通'
    }
    if(working.value)return '计算中'
    if(playing.value&&replay.lead.value<1&&pending.value)return '读取候选管道'
    if(playing.value&&prelude.value)return algorithm.value==='prim'?'起点邻边入堆':'候选边排序'
    if(playing.value)return '正在规划'
    if(!complete.value) return step.value||position.value>0?'已暂停':'待播放'
    if(mode.value==='fault')return '选择管道'
    return '规划完成'
  })
  const found=computed(()=>searchEdges(data.value,step.value,query.value))
  const failureProgress=ref(false)
  const elapsed=computed(()=>faultScene.value?phase.value:detail.value&&ticks.value?position.value/ticks.value:total.value?progress.value/total.value:0)
  const panelInset=computed(()=>mode.value==='analysis'&&!onlyArt.value&&width.value>890?Math.min(386,width.value*.31):0)
  const score=new Score()
  let stage:Stage|undefined, worker:Worker|undefined
  let clock=0, last=0, raf=0, lastDraw=0, keepAlive=0, messageTimer=0, toolsTimer=0, rev=0
  let alive=true
  let justStepped:Action|null=null,stepTime=0
  let rejected:Action|null=null,flashStart=0
  let brokenNetwork=false
  function notify(text:string) {
    message.value=text
    clearTimeout(messageTimer)
    messageTimer=window.setTimeout(()=>message.value='',4100)
  }
  function toggleMenu(next:Popup) {
    skipIntro()
    if(['scenes','help','import'].includes(next))playing.value=false
    if(next==='search'){
      if (phase.value<1) finishRepair()
      playing.value=false
      progress.value=step.value
    }
    popup.value=popup.value===next?'':next
    hover.value=null
    if(popup.value==='search')query.value=''
    if(popup.value==='import')loadError.value=''
  }
  function view():Illustration {
    const study=plan.value!
    return {
      study,edges:data.value,points:points.value,hubs:hubs.value,event:event.value,broken:broken.value,
      history:faults.value.map(f=>f.failed),
      clusters:event.value?.roots??study.roots,algorithm:algorithm.value,context:study.context
    }
  }
  function updateScene() {
    if(!surface.value||!plan.value)return
    if(!stage){
      stage=new Stage(surface.value,view(),reduced)
      fallback.value=!stage.available
      stage.onHover=hit=>{hover.value=hit}
      stage.onManual=()=>{
        flying.value=false
        flat.value=false
        wakeTools()
      }
      stage.onTap=hit=>{
        if(intro.value<1){skipIntro();return}
        if(popup.value){popup.value='';return}
        if(onlyArt.value || working.value || phase.value<1)return
        if(!hit){unselect();return}
        if(mode.value==='fault')void rupture(hit.edge)
        else choose(hit.edge)
      }
      stage.onLoss=()=>notify('图形设备暂时失去连接，正在等待恢复。')
    }else stage.update(view())
    stage.setInset(panelInset.value)
    lastDraw=0
  }
  function assess() {
    worker?.terminate()
    metricError.value=false
    hubs.value=[]
    scores.value=null
    computing.value=!!data.value.length
    updateScene()
    if(!computing.value){scores.value=new Float64Array(plan.value!.n);return}
    const current=worker=new Worker(new URL('./metrics.worker.ts',import.meta.url),{type:'module'})
    current.onmessage=e=>{
      if(!alive||worker!==current)return
      hubs.value=e.data.hubs
      scores.value=e.data.scores
      computing.value=false
      current.terminate()
      stage?.update(view())
    }
    current.onerror=()=>{
      computing.value=false
      metricError.value=true
      current.terminate()
    }
    const n=plan.value!.n
    if(n>2500){
      const ends=endpoints(data.value)
      current.postMessage({n,ends},[ends.buffer])
    }else current.postMessage({n,edges:data.value})
  }
  function release(sid:string|undefined) {
    if (sid) navigator.sendBeacon('/api/close',JSON.stringify({sid}))
  }
  function unselect(){
    chosen.value=null;hover.value=null;focus.value=0
  }
  function restartStudy(){
    replay.clear()
    faults.value=[]
    event.value=null
    phase.value=1
    popup.value=''
    playing.value=failureProgress.value=false
    unselect()
    data.value=plan.value![algorithm.value].order
    progress.value=total.value
    assess()
  }
  async function open(source:string,file?:File) {
    if(busy.value&&plan.value)return
    if(intro.value<1)skipIntro()
    if(working.value)return
    busy.value=true
    loadError.value=''
    if(!file)popup.value=''
    try {
      const study=await api<Study>('open/'+source,file)
      if(!alive){ release(study.sid);return }
      try{await receiveStudy(study,source)}catch(e){release(study.sid);throw e}
      if(!alive){release(study.sid);return}
      const locations=locate(study)
      release(plan.value?.sid)
      plan.value=study
      replay.prepare(study,source,file)
      points.value=locations
      rev=study.rev
      brokenNetwork=false
      sceneId.value=source
      title.value=file?.name.replace(/\.csv$/i,'')||[...scenes,classic].find(s=>s.id===source)?.title||'导入管网'
      mode.value='plan'
      flat.value=false
      restartStudy()
      if(!reduced)showIntro()
    }catch(err){
      loadError.value=err instanceof Error?err.message:'数据读取失败，请检查本机服务。'
      if(!file&&plan.value)notify(loadError.value)
    }finally{
      busy.value=false
      if(fileInput.value)fileInput.value.value=''
    }
  }
  async function reset() {
    if(!plan.value||working.value)return false
    if(faults.value.length||brokenNetwork){
      working.value=true
      try {
        rev=(await api<{rev:number}>('reset',{sid:plan.value.sid,rev})).rev
        brokenNetwork=false
      } catch (err) {
        notify((err as Error).message)
        return false
      }finally {working.value=false}
    }
    restartStudy()
    stage?.unfocus()
    return true
  }
  async function setAlgorithm(a:Algorithm){
    skipIntro()
    if(working.value||busy.value||!plan.value||algorithm.value===a)return
    if(event.value){notify('请先恢复原方案，再切换算法。');return}
    const wasPlaying=playing.value,wasDetail=detail.value
    const stepNow=step.value
    algorithm.value=a
    if(ranksIfSame(plan.value)){
      unselect()
      popup.value=''
      replay.clear()
      data.value=plan.value[a].order
      updateScene()
    }else restartStudy()
    detail.value=wasDetail
    replay.gotoStep(wasDetail||wasPlaying?0:stepNow)
    playing.value=wasPlaying
  }
  function choose(edge:Edge,center=false) {
    if(failureProgress.value)return
    playing.value=false
    progress.value=step.value
    popup.value=''
    unselect()
    chosen.value=edge
    score.step(edge[0])
    if(center)stage?.focusEdge(edge)
  }
  function centerHub(id:number){
    if(phase.value<1)return
    if(mode.value==='analysis'&&width.value<=890)switchMode('plan')
    playing.value=false
    replay.clear()
    progress.value=total.value
    unselect();popup.value=''
    focus.value=id
    layers.beacons=true
    stage?.focusNode(id)
    score.step(id)
  }
  function inspectEvent(which:'source'|'target') {
    const ev=event.value
    if(!ev)return
    finishRepair()
    const e=which==='source'?ev.failed:ev.replacement
    if(e)stage?.focusEdge(e)
  }
  function switchMode(next:Mode) {
    if(!plan.value||busy.value||working.value)return
    skipIntro()
    if(phase.value<1)finishRepair()
    playing.value=false
    progress.value=step.value
    popup.value=''
    unselect()
    if(next!=='plan'&&detail.value){
      detail.value=false
      replay.gotoStep(step.value)
    }
    if(next==='fault'){
      replay.clear()
      progress.value=total.value
    }
    if(next==='analysis'&&event.value)progress.value=total.value
    mode.value=next
  }
  function finishRepair() {
    phase.value=1
    failureProgress.value=false
    stage?.unfocus()
  }
  async function rupture(e:Edge){
    if(working.value||!plan.value||busy.value||phase.value<1)return
    if(!complete.value)progress.value=total.value
    switchMode('fault')
    working.value=true
    try {
      const ev=await api<Incident>('break',{sid:plan.value.sid,rev,id:e[0],algorithm:algorithm.value})
      rev=ev.rev
      data.value=replaceEdge(data.value,e[0],ev.replacement)
      progress.value=total.value
      event.value=ev
      const { failed, replacement, optionCount, sideCounts, weight, groups, micros, rev:version }=ev
      faults.value=[...faults.value,{failed,replacement,optionCount,sideCounts,weight,groups,micros,rev:version}]
      phase.value=reduced?1:0
      failureProgress.value=!reduced
      assess()
      if(!reduced)stage?.focusEdge(e,true)
      score.fault()
    } catch(err) {
      brokenNetwork=true
      notify((err as Error).message)
    } finally {working.value=false}
  }
  function showIntro() {
    popup.value=''
    if(!plan.value || working.value)return
    if(onlyArt.value)immersive()
    hover.value=null
    intro.value=0
    last=0
    stage?.intro()
    score.chord()
  }
  function skipIntro(){
    if(intro.value<1){
      intro.value=1
      stage?.endIntro()
    }
  }
  function seek(stepValue:number) {
    unselect()
    skipIntro()
    playing.value=false
    if(mode.value==='fault')switchMode('plan')
    replay.gotoStep(clamp(Math.round(stepValue),0,total.value))
  }
  function scrub(fraction:number) {
    if(faultScene.value){
      failureProgress.value=false
      if(phase.value>=1&&fraction<1&&event.value){
        stopTour(false)
        stage?.focusEdge(event.value.failed,true)
      }
      phase.value=clamp(fraction)
      if(phase.value===1)stage?.unfocus()
    }else if(detail.value){
      playing.value=false
      unselect()
      replay.move(Math.round(fraction*ticks.value))
    }else seek(fraction*total.value)
  }
  function nudge(direction:number) {
    if(faultScene.value) scrub(phase.value+.10*direction)
    else if(detail.value){
      playing.value=false
      unselect()
      const animate=direction>0&&position.value<ticks.value&&Number.isInteger(position.value)&&!still.value&&!reduced
      replay.nudge(direction)
      justStepped=animate?decision.value:null
      stepTime=0
    }
    else seek(step.value+direction)
  }
  function toggleDetail(){
    if(busy.value||working.value||!replayIndex.value||event.value||mode.value!=='plan'||onlyArt.value)return
    skipIntro()
    unselect()
    popup.value=''
    replay.toggleDetail()
  }
  function locateDecision(){
    const current=decision.value
    if(!current)return
    playing.value=false
    const {index,id,kind,node}=current
    if(kind==='start'||kind==='scan')stage?.focusNode(node)
    else if(id)stage?.focusEdge([id,index.a[id],index.b[id],index.w[id]])
  }
  async function inspectRank(rank:number){
    if(!replayIndex.value||event.value||!rank||working.value)return
    switchMode('plan')
    await setAlgorithm('kruskal')
    if(!detail.value)toggleDetail()
    replay.move(2*rank)
    await nextTick()
    locateDecision()
  }
  function togglePlay(){
    skipIntro()
    popup.value=''
    if(busy.value||working.value)return
    unselect()
    if(faultScene.value) {
      if(phase.value>=1){
        stopTour(false)
        phase.value=0
        stage?.focusEdge(event.value!.failed,true)
        score.fault()
      }
      failureProgress.value=!failureProgress.value
    }else {
      if(!total.value&&!detail.value)return
      if(mode.value==='fault')switchMode('plan')
      if(complete.value)replay.gotoStep(0)
      playing.value=!playing.value
    }
  }
  function camera(action:'closer'|'farther'|'home'|'flat'){
    skipIntro()
    stopTour(false)
    if(action==='home') {stage?.home();flat.value=false;unselect()}
    else if(action==='flat') {
      if(flat.value)stage?.home()
      else stage?.overhead()
      flat.value=!flat.value
    }else stage?.zoom(action==='closer'?.70:1.43)
  }
  function wakeTools(){
    if(!onlyArt.value)return
    hiddenTools.value=false
    clearTimeout(toolsTimer)
    toolsTimer=window.setTimeout(()=>hiddenTools.value=true,3100)
  }
  function toggleTour(){
    if(phase.value<1||!onlyArt.value)return
    wakeTools()
    flying.value=!flying.value
    stage?.fly(flying.value)
  }
  function stopTour(restore=true){
    flying.value=false
    stage?.endTour(restore)
  }
  function immersive(){
    if(!plan.value||busy.value||working.value)return
    skipIntro()
    popup.value=''
    unselect()
    onlyArt.value=!onlyArt.value
    if(onlyArt.value) {
      wakeTools()
      if(!still.value&&!reduced&&phase.value>=1)toggleTour()
    }else{
      clearTimeout(toolsTimer)
      stopTour()
    }
  }
  function toggleAudio(){try { sound.value=score.toggle() }catch{notify('当前浏览器不支持音频播放。')}}
  function positionLabels() {
    if(!labels.value||!stage||!plan.value)return
    for (const el of labels.value.children as unknown as HTMLElement[]) {
      const id=Number(el.dataset.node)
      const edge=Number(el.dataset.edge)
      const item=el.dataset.active!==undefined&&replayIndex.value?edgeOf(replayIndex.value,edge):
        edge?plan.value.context.find(e=>e[0]===edge):null
      const floating=el.dataset.active!==undefined
      const anchor=item ? stage.edgeScreen(item,floating) : id>0&&id<=plan.value.n?stage.nodeScreen(id):null
      const narrow=width.value<680
      if(anchor&&id>0&&narrow){
        const lift=height.value<736&&anchor.y>height.value-295
        if(lift!==el.classList.contains('lift'))el.classList.toggle('lift',lift)
      }
      const margin=el.dataset.active!==undefined?70:25
      const hide=!anchor || !anchor.visible || anchor.x<margin || anchor.x>width.value-panelInset.value-margin ||
        anchor.y < (narrow?177:116) || anchor.y>height.value-(narrow?165:145)
      if(floating&&anchor&&item&&!hide){
        const a=stage.nodeScreen(item[1]),b=stage.nodeScreen(item[2])
        const vertical=Math.abs(a.y-b.y)>Math.abs(a.x-b.x)*.45
        const dir=vertical?anchor.x<width.value*.52?'right':'left':'above'
        if(el.dataset.side!==dir)el.dataset.side=dir
      }
      el.style.visibility=hide?'hidden':'visible'
      if(!hide)el.style.transform='translate3d('+anchor.x.toFixed(1)+'px,'+anchor.y.toFixed(1)+'px,0)'
    }
  }
  function frame(now:number){
    raf=requestAnimationFrame(frame)
    const dt=last?Math.min((now-last)*.001,.30):0
    last=now
    if(!stage||!alive||document.hidden)return
    const opening=intro.value<1
    if(opening){
      intro.value=clamp(intro.value+dt/INTRO_SECONDS)
      if(intro.value===1)stage.endIntro()
    }
    if(!still.value)clock+=dt
    if(!opening&&playing.value){
      const before=step.value
      replay.advance(dt*speed.value,total.value)
      if(step.value!==before)score.step(step.value)
      if(complete.value){playing.value=false;score.chord()}
    }
    if(!opening&&failureProgress.value) {
      const before=phase.value
      phase.value=clamp(before+dt*speed.value/CUT_SECONDS)
      if(before<REPAIRED_AT&&phase.value>=REPAIRED_AT){
        if(event.value?.replacement)score.chord()
      }
      if(phase.value>=1)finishRepair()
    }
    if(fallback.value&&now-lastDraw<39)return
    lastDraw=now
    const e=opening?null:chosen.value??(!playing.value&&!onlyArt.value&&!popup.value?hover.value?.edge:undefined)
    let light=decision.value??prelude.value
    // A rejection flashes once, even when a single step leaves the clock paused.
    if(light?.kind==='skip'){
      if(rejected?.index!==light.index||rejected.id!==light.id){
        rejected={...light,part:1}
        flashStart=now
      }
      const part=(now-flashStart)/380
      light=part<1&&!reduced?{...light,part}:rejected
    }else rejected=null
    if(justStepped&&justStepped===light&&!still.value){
      const span=light.kind==='sort'?.85:light.kind==='merge'?.56:.44
      stepTime+=dt
      if(stepTime<span)light={...light,part:stepTime/span}
      else justStepped=null
    }else justStepped=null
    const ignition=!opening&&!light&&!event.value&&playing.value&&algorithm.value==='prim'&&replayIndex.value&&!reduced?
      componentWave(replayIndex.value,progress.value):null
    stage.render({time:clock,delta:dt,art:onlyArt.value,ignition,playing:!opening&&playing.value,progress:progress.value,decision:light,phase:phase.value,intro:intro.value,
      layers,hover:e?.[0]??0,hub:opening?0:focus.value,idle:still.value},e??null)
    positionLabels()
    if(compass.value)compass.value.style.transform='rotate('+stage.azimuth+'rad)'
  }
  function resize() {width.value=window.innerWidth;height.value=window.innerHeight}
  function key(e:KeyboardEvent) {
    if(intro.value<1){
      if(['Escape',' ','Enter'].includes(e.key)){e.preventDefault();skipIntro()}
      return
    }
    if(e.key==='Escape'){
      if(popup.value)popup.value=''
      else if(onlyArt.value)immersive()
      else if(chosen.value||focus.value)unselect()
      else if(mode.value!=='plan')switchMode('plan')
      return
    }
    if(e.ctrlKey||e.metaKey||e.altKey||popup.value||busy.value||working.value)return
    if(e.target instanceof HTMLInputElement&&e.target.type!=='range'||e.target instanceof HTMLSelectElement)return
    if(e.key===' '){
      if (e.target instanceof HTMLButtonElement && e.target.matches(':focus-visible'))return
      e.preventDefault()
      if(onlyArt.value&&phase.value===1&&!playing.value)toggleTour()
      else togglePlay()
    }else if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
      e.preventDefault();nudge(e.key==='ArrowLeft'?-1:1)
      if(e.target instanceof HTMLButtonElement)document.getElementById('transport')?.focus({preventScroll:true})
    }else if(e.key.toLowerCase()==='d'&&!e.repeat)toggleDetail()
    else if(e.key.toLowerCase()==='f')immersive()
    else if(e.key.toLowerCase()==='m')toggleAudio()
    else if(e.key==='0')camera('home')
    else if(e.key==='?'||e.key.toLowerCase()==='h')toggleMenu('help')
  }
  function visibility(){last=0;score.visible(!document.hidden)}
  function leave(e:PageTransitionEvent){ if(!e.persisted)release(plan.value?.sid) }
  watch(panelInset,value=>stage?.setInset(value))
  watch(lite,value=>stage?.quality(value))
  onMounted(()=>{
    window.addEventListener('keydown',key)
    window.addEventListener('pointermove',wakeTools)
    window.addEventListener('pointerdown',wakeTools)
    window.addEventListener('resize',resize)
    document.addEventListener('visibilitychange',visibility)
    window.addEventListener('pagehide',leave)
    keepAlive=window.setInterval(()=>{
      if(plan.value&&!document.hidden)void api('keep',{sid:plan.value.sid}).catch(()=>{})
    },180000)
    raf=requestAnimationFrame(frame)
    const queryString=new URLSearchParams(location.search)
    const scene=[...scenes,classic].find(s=>s.id===queryString.get('scene'))?.id??'bay'
    if(queryString.get('algorithm')==='kruskal')algorithm.value='kruskal'
    void open(scene).then(()=>{
      if(queryString.get('detail')!=='1')return
      const study=plan.value
      if(replayIndex.value)replay.toggleDetail()
      else if(pending.value){
        const stop=watch(pending,active=>{
          if(!active&&study===plan.value&&replayIndex.value&&!playing.value)replay.toggleDetail()
          stop()
        })
      }
    })
  })
  onUnmounted(()=>{
    alive=false
    release(plan.value?.sid)
    cancelAnimationFrame(raf)
    clearInterval(keepAlive);clearTimeout(messageTimer);clearTimeout(toolsTimer)
    window.removeEventListener('keydown',key)
    window.removeEventListener('pointermove',wakeTools)
    window.removeEventListener('pointerdown',wakeTools)
    window.removeEventListener('resize',resize)
    document.removeEventListener('visibilitychange',visibility)
    window.removeEventListener('pagehide',leave)
    score.dispose();worker?.terminate();stage?.dispose()
  })
  return {
    decision,prelude,detail,position,ticks,replayIndex,pending,toggleDetail,locateDecision,inspectRank,
    surface,compass,labels,fileInput,sceneId,title,plan,algorithm,mode,data,faults,event,groups,hubs,scores,limitedView,busy,
    computing,working,metricError,onlyArt,sound,fallback,still,intro,phase,progress,playing,speed,
    hover,chosen,focus,message,loadError,popup,query,width,height,layers,flat,active,total,step,complete,
    existing,price,selectedCount,faultScene,moving,headline,found,failureProgress,elapsed,panelInset,
    notify,toggleMenu,unselect,open,reset,setAlgorithm,choose,centerHub,inspectEvent,switchMode,finishRepair,rupture,
    showIntro,skipIntro,seek,scrub,nudge,togglePlay,camera,immersive,toggleAudio,toggleTour,flying,hiddenTools,lite
  }
}
