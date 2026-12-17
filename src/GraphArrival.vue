<script setup lang="ts">
import {computed} from 'vue'
import {SkipForward} from 'lucide-vue-next'
import {fmt,type Study} from './model'
import {opening,smooth} from './regions'

const props=defineProps<{study:Study,phase:number,title:string}>()
defineEmits<{skip:[]}>()
const state=computed(()=>opening(props.study,props.phase))
const stages=['落下节点','铺开候选管道','并查集合并片区','片区识别完成']
const stops=[0,.13,.43,.82,1]
const step=computed(()=>props.phase<.13?0:props.phase<.43?1:props.phase<.82?2:3)
const info=computed(()=>{
  const s=state.value
  switch(step.value){
    case 0:return [fmt(s.nodes),'节点']
    case 1:return [fmt(s.pipes),'管道']
    case 2:return [fmt(s.groups),'连通片区']
    default:return [fmt(props.study.groups),'连通片区']
  }
})
const count=computed(()=>step.value===2?'已检查 '+fmt(state.value.examined)+' / '+fmt(props.study.m)+' 条边':
  step.value===3?'节点 '+fmt(props.study.n)+'　候选管道 '+fmt(props.study.m):props.title)
</script>
<template>
  <div class="intro" @click="$emit('skip')" :data-stage="step" aria-label="候选管网构建">
    <div class="opening-sign" :style="{opacity:1-smooth(phase,.86,.985)}">
      <img src="/pulse.svg" alt=""><strong>城脉</strong><span>PULSE</span>
    </div>
    <section class="reveal" :style="{opacity:1-smooth(phase,.93,1)}">
      <div class="phase">
        <span class="stage-index">0{{step+1}}</span>
        <b>{{stages[step]}}</b>
        <small>{{count}}</small>
      </div>
      <div class="tally"><b>{{info[0]}}</b><span>{{info[1]}}</span></div>
      <div class="film-line" aria-hidden="true">
        <i v-for="(a,i) in stops.slice(0,4)" :key="i" :style="{flex:stops[i+1]-a}">
          <em :style="{transform:'scaleX('+Math.max(0,Math.min(1,(phase-a)/(stops[i+1]-a)))+')'}"/>
        </i>
      </div>
    </section>
    <button @click.stop="$emit('skip')">跳过开场 <SkipForward :size="14"/></button>
  </div>
</template>
<style scoped>
.intro {cursor:pointer;--inset:clamp(22px,4.3vh,56px);color:var(--silver);
  background:linear-gradient(transparent 66%,#04112318 73%,#061528b5 94%,#061428)}
.opening-sign {position:absolute;top:var(--inset);left:var(--edge);display:flex;align-items:center;gap:13px;
  text-shadow:0 2px 16px #000;font-weight:520}
.opening-sign img {width:35px}
.opening-sign strong {letter-spacing:.11em;font-size:23px}
.opening-sign span {font-size:13px;letter-spacing:.26em;color:#b6cfda}
.intro button {position:absolute;right:var(--edge);top:var(--inset);height:32px;display:flex;align-items:center;
  gap:10px;color:#cfebf8;letter-spacing:.05em;font-size:14px}
.intro button:hover {color:var(--mint)}
.reveal {position:absolute;left:var(--edge);right:var(--edge);bottom:max(var(--inset),env(safe-area-inset-bottom));display:grid;
  grid-template-columns:1fr auto;align-items:center;gap:12px;text-shadow:0 2px 14px #03102e}
.phase,.tally {display:flex;align-items:baseline;gap:18px}
.stage-index {font:clamp(16px,1.6vw,25px) var(--mono);letter-spacing:.05em;color:var(--mint)}
.phase b {font-weight:500;font-size:clamp(21px,1.94vw,33px);letter-spacing:.06em}
.phase small,.tally span {color:#c5deea;font-variant-numeric:tabular-nums;font-size:clamp(13px,1.07vw,16px)}
.tally {gap:11px}
.tally b {font-variant-numeric:tabular-nums;font-size:clamp(23px,2.36vw,43px);font-weight:460;color:#ebffff}
.film-line {display:flex;gap:5px;grid-column:1/-1}
.film-line i {display:block;background:#9ccad34d;height:2px}
.film-line em {display:block;width:100%;height:100%;background:linear-gradient(90deg,#46c5f6,#77ffe6);box-shadow:0 0 10px #5bf7d690;transform-origin:0 0}
@media(max-width:720px){
  .opening-sign {gap:8px}
  .opening-sign img {width:28px}
  .opening-sign strong {font-size:19px}
  .opening-sign span {font-size:11px}
  .phase {display:grid;grid-template-columns:auto 1fr;gap:6px 9px}
  .phase b {font-size:clamp(14px,4.1vw,20px);white-space:nowrap}
  .phase small {grid-column:1/3;font-size:11px}
  .tally {flex-direction:column;align-items:end;gap:3px}
  .tally span {font-size:11px}
  .tally b {font-size:21px}
}
@media(prefers-reduced-motion:reduce){.film-line{display:none}}
</style>
