<script setup lang="ts">
import {computed} from 'vue'
import {Crosshair} from 'lucide-vue-next'
import {fmt,idText,type Incident} from './model'
import {CUT_AT,REPAIRED_AT} from './regions'
const props=defineProps<{event:Incident,phase:number}>()
defineEmits<{locate:[which:'source'|'target']}>()
const original=computed(()=>props.event.groups-Number(!props.event.replacement))
const delta=computed(()=>props.event.replacement?props.event.replacement[3]-props.event.failed[3]:0)
const done=computed(()=>props.phase>=REPAIRED_AT)
</script>
<template>
  <div class="cut" :data-phase="phase<CUT_AT?'before':!done||!event.replacement?'apart':'after'">
    <button class="source" title="定位断口" @click="$emit('locate','source')">
      <Crosshair :size="13"/>#{{idText(event.failed[0])}} {{phase<CUT_AT?'原管道':'断裂'}} <b>权重 {{fmt(event.failed[3])}}</b>
    </button>
    <div class="pieces">
      <span>片区</span><span :class="{live:phase<CUT_AT}">{{fmt(original)}}</span>
      <template v-if="phase>=CUT_AT">
        <i>→</i><span :class="{live:!done||!event.replacement}">{{fmt(original+1)}}</span>
        <span v-if="done&&event.replacement"><i>→</i><em>{{fmt(event.groups)}}</em></span>
        <span v-else class="sides" aria-label="断口两侧的节点数">
          <span>{{fmt(event.sideCounts[0])}}</span><i>+</i><span>{{fmt(event.sideCounts[1])}}</span><small>节点</small>
        </span>
      </template>
    </div>
    <span v-if="phase>=.38" class="options">{{fmt(event.optionCount)}} 条可替代<small v-if="!done&&event.optionCount>8"> · 显示前 8 条</small></span>
    <template v-if="phase>=.56">
      <button v-if="event.replacement" class="target" title="定位替代管道" @click="$emit('locate','target')">
        <Crosshair :size="13"/>#{{idText(event.replacement[0])}} 接替 <b>权重 {{fmt(event.replacement[3])}}</b>
      </button>
      <strong v-else class="blocked">无法恢复连通</strong>
    </template>
    <span v-if="done&&event.replacement" class="cost">成本 {{delta>0?'+':''}}{{fmt(delta)}}</span>
  </div>
</template>
<style scoped>
.cut {align-items:center;font-variant-numeric:tabular-nums;gap:clamp(9px,1.25vw,21px);font-size:13px}
.cut button,.pieces,.pieces span {display:inline-flex;align-items:center;gap:6px}
.pieces .live,.pieces em {color:var(--silver);font-style:normal;font-weight:600}
.pieces i {font-style:normal;color:#94a9b4}
.pieces,.cut button b {color:var(--mute);font-weight:440}
.cut button {white-space:nowrap;font-weight:540;padding:0;min-height:23px}
.cut button:hover {text-decoration:underline;text-underline-offset:5px}
.cut .source,.cut .blocked {color:#ff9876}
.cut .target,.cut .cost {color:var(--mint)}
.pieces .sides {margin-left:5px;gap:5px}
.sides span:first-child {color:#5be6ff}
.sides span:nth-child(3) {color:#ffc16d}
.cut small {font-size:12px;color:var(--mute)}
.sides span:before {content:'';display:block;width:6px;height:6px;background:currentColor;box-shadow:0 0 6px currentColor;border-radius:50%}
@media(max-width:1110px) {
  .cut {gap:7px 14px;flex-wrap:wrap;justify-content:center;font-size:12px}
  .cut button {font-size:12px}
  .cut button b {display:none}
}
@media(max-width:640px) {
  .cut {gap:4px 11px;justify-content:flex-start}
  .cut svg {display:none}
  .cut button {min-height:18px}
  .cut .options small {display:none}
  .pieces span,.pieces {gap:3px}
  .sides span:before {width:4px;height:4px}
  .cut .sides small {font-size:10px}
}
</style>
