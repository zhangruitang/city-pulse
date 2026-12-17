import { computed, onUnmounted, ref, shallowRef, type Ref } from 'vue'
import { frameAt, indexReplay, timeline, advancePlan, previewAt, prepSeconds, type ReplayIndex, type Action } from './replay'
import type { Algorithm, Study } from './model'

export function useReplay(algorithm:Ref<Algorithm>,progress:Ref<number>,playing:Ref<boolean>) {
  const index=shallowRef<ReplayIndex|null>(null)
  const detail=ref(false),pending=ref(false)
  const position=ref(0),lead=ref(1)
  const track=computed(()=>index.value?timeline(index.value,algorithm.value):null)
  const decision=shallowRef<Action|null>(null)
  const prelude=computed(()=>!detail.value&&lead.value<1&&track.value?previewAt(track.value,lead.value):null)
  const ticks=computed(()=>track.value?.endTicks??0)
  let worker:Worker|undefined
  function prepare(study:Study,scene:string,file?:File) {
    worker?.terminate()
    worker=undefined
    index.value=null
    pending.value=false
    if(!study.m)return
    try{
      if(study.context.length===study.m){
        index.value=indexReplay(study)
      }else{
        const current=worker=new Worker(new URL('./replay.worker.ts',import.meta.url),{type:'module'})
        const {n,m,prim,kruskal}=study
        pending.value=true
        const finish=(result:ReplayIndex|null)=>{
          if(worker!==current)return
          current.terminate()
          worker=undefined
          pending.value=false
          index.value=result
        }
        current.onmessage=e=>{
          if(e.data&&!Array.isArray(prim.order))Object.assign(e.data,prim.order.pipes)
          finish(e.data)
        }
        current.onerror=()=>finish(null)
        current.postMessage({input:{n,m,prim,kruskal,context:[]},file:study.packed?undefined:file,scene})
      }
    }catch{pending.value=false;index.value=null}
  }
  function clear(){
    lead.value=1
    decision.value=null
    detail.value=false
    position.value=0
  }
  // Only explicit step-by-step playback reads the decision timeline.
  function move(to:number){
    const t=track.value
    if(!t||!detail.value)return
    position.value=Math.min(t.endTicks,Math.max(to,0))
    decision.value=frameAt(t,position.value)
    progress.value=decision.value.accepted
  }
  function gotoStep(step:number){
    lead.value=algorithm.value==='kruskal'&&!detail.value&&!step?0:1
    if(!detail.value||!track.value){
      decision.value=null
      position.value=0
      progress.value=step
      return
    }
    const t=track.value
    move(step===0?0:step===t.index.source.length?t.endTicks:t.ticks[step])
  }
  function toggleDetail(){
    const t=track.value
    if(!t)return
    playing.value=false
    const count=Math.floor(progress.value)
    detail.value=!detail.value
    gotoStep(detail.value&&count===t.index.source.length?0:count)
  }
  function nudge(direction:number){
    const to=direction>0?Math.floor(position.value)+1:Math.ceil(position.value)-1
    move(to)
  }
  function advance(delta:number,total:number){
    if(!detail.value){
      if(lead.value<1&&total){
        if(pending.value)return
        if(track.value){
          const duration=prepSeconds(algorithm.value)
          const left=(1-lead.value)*duration
          lead.value=Math.min(1,lead.value+delta/duration)
          if(delta<left)return
          delta-=left
        }
        lead.value=1
      }
      progress.value=advancePlan(progress.value,delta,total)
      return
    }
    if(algorithm.value==='kruskal'&&position.value<1){
      const remaining=(1-position.value)*2.04
      move(delta<remaining?position.value+delta/2.04:1+(delta-remaining)/1.18)
    }else move(position.value+delta/1.18)
  }
  onUnmounted(()=>worker?.terminate())
  return {index,detail,pending,decision,prelude,lead,position,ticks,prepare,clear,move,gotoStep,toggleDetail,nudge,advance}
}
