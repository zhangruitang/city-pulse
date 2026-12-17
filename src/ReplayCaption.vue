<script setup lang="ts">
import { computed } from 'vue'
import { Crosshair, GitMerge, ListOrdered, Radio, ScanLine, Check } from 'lucide-vue-next'
import { fmt,type Study } from './model'
import {beginsComponent,type Action} from './replay'
import {labels} from './regions'

const props=defineProps<{study:Study,action:Action,playing:boolean,position:number,ticks:number}>()
defineEmits<{locate:[]}>()
const mark=computed(()=>{
  const {kind,index:p,k,id,pos,pool,part,blocked,accepted}=props.action
  const from=props.action.node
  const a=p.a[id],b=p.b[id]
  const degree=p.offset[from+1]-p.offset[from]
  const target=p.arrival[a]>k?a:b
  const n=p.ranked.length
  const summary=fmt(pool)+' 条候选'
  const count=fmt(pos)+' / '+fmt(n)
  const invalidated=kind==='grow'?pool-1-(p.source[k+1]===target?p.previous[k+1]:0):0
  const restart=k>0&&pos===1&&beginsComponent(props.action)
  switch(kind){
    case 'start':return [Radio,'从节点 '+from+' 出发',fmt(degree)+' 条邻接边待扫描']
    case 'scan':return [ScanLine,(restart?'新片区 · 节点 ':'扫描节点 ')+from+' · '+fmt(pos)+' / '+fmt(degree),blocked?(a===b?'自环，跳过':'已访问，跳过'):summary]
    case 'compare':return [Check,p.inherited[k]?'此前的候选最轻':'选出最轻边',summary]
    case 'grow':return [Check,part>=1?'已接入节点 '+target:'接入节点 '+target,invalidated>0&&part>=.62?fmt(invalidated)+' 条候选失效':p.inherited[k]?'来自此前的候选':'本轮最轻边']
    case 'sort':return [ListOrdered,part===0?'按输入顺序排列':part>=1?'边权升序就绪':'按边权从小到大排序',fmt(n)+' 条管道 · 同权按编号']
    case 'check':{
      const links=labels(props.study).plan
      const x=links.root(a,k),y=links.root(b,k)
      return [ScanLine,'检查节点 '+a+' 和 '+b,(x===y?'同根 '+x:'根 '+x+'、'+y)+' · 顺位 '+count]
    }
    case 'skip':return [null,a===b?'自环，跳过':'已连通，跳过','顺位 '+count]
    case 'merge':return [GitMerge,part>=1?'已合并两个片区':'合并两个片区',
      accepted===p.source.length&&n>pos?'还剩 '+fmt(n-pos)+' 条，无需检查':'顺位 '+count]
  }
})
const pipe=computed(()=>{
  const {id,index}=props.action
  return id?'#'+id+' · 权重 '+fmt(index.w[id]):''
})
</script>

<template>
  <div class="decision-strip" :data-action="action.kind" :aria-live="playing?'off':'polite'" aria-atomic="true">
    <div class="reason">
      <component v-if="mark[0]" :is="mark[0]" :size="16" aria-hidden="true"/>
      <strong>{{mark[1]}}</strong>
    </div>
    <div class="evidence"><span v-if="pipe" class="pipe-id">{{pipe}}</span><span>{{mark[2]}}</span></div>
    <span class="tick" :aria-label="'推演第 '+Math.ceil(position)+' 项，共 '+ticks+' 项'">{{fmt(Math.ceil(position))}}<i>/</i>{{fmt(ticks)}}</span>
    <button v-if="!playing&&action.kind!=='sort'" class="icon" title="定位当前判断" aria-label="定位当前判断" @click="$emit('locate')"><Crosshair :size="15"/></button>
  </div>
</template>

<style scoped>
.decision-strip {
  position:absolute;bottom:calc(var(--rail) + 76px);left:50%;transform:translateX(-50%);
  max-width:calc(100% - 140px);width:max-content;min-height:41px;
  display:flex;align-items:center;justify-content:center;gap:16px;padding:4px 15px;
  background:linear-gradient(105deg,#051627ed,#0a2032ed);border:1px solid #bce9ff33;
  border-radius:7px;font-size:var(--small);font-variant-numeric:tabular-nums;
  box-shadow:0 6px 30px #00172828;pointer-events:none;white-space:nowrap;
}
.reason,.evidence {display:flex;align-items:center;gap:8px}
.reason {color:var(--signal)}
.reason svg {flex-shrink:0}
.reason strong {font-weight:600}
.evidence {color:#c1d5e0;gap:14px}
.pipe-id {color:#f1faff}
.tick {font:12px var(--mono);color:#bfd4e1;border-left:1px solid #aecedf3d;padding-left:13px}
.tick i {font-style:normal;padding:0 5px;opacity:.55}
.decision-strip .icon {pointer-events:auto;height:30px;width:30px;margin:0 -7px;color:#d2ecf6}
.decision-strip .icon:hover {color:var(--signal)}
@media (max-height:820px) {
  .decision-strip {bottom:calc(var(--rail) + 68px)}
}
@media (max-width:890px){
  .decision-strip {gap:11px}
  .evidence {gap:9px}
}
@media (max-width:700px){
  .decision-strip {min-height:35px;right:auto;left:var(--edge);bottom:calc(var(--rail) + 66px);transform:none;
    display:grid;grid-template-columns:1fr auto auto;justify-content:start;column-gap:8px;row-gap:4px;
    padding:8px 11px;max-width:calc(100% - var(--edge) - 55px);font-size:12px;white-space:normal;line-height:1.32}
  .reason {grid-area:1/1/2/2;gap:5px}
  .tick {grid-area:1/2/2/3;font-size:10px;padding-left:6px;white-space:nowrap}
  .tick i {padding:0 2px}
  .evidence {grid-area:2/1/3/3;flex-wrap:wrap;row-gap:2px;font-size:11px}
  .decision-strip .icon {grid-area:1/3/3/4;margin-left:0}
}
@media (max-height:650px) and (min-width:701px){
  .decision-strip {bottom:calc(var(--rail) + 57px);min-height:32px;font-size:12px;padding:2px 11px}
}
@media (max-height:520px) {
  .decision-strip {max-width:calc(100% - 195px);left:var(--edge);transform:none;bottom:calc(var(--rail) + 33px)}
}
</style>
