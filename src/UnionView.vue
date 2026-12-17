<script setup lang="ts">
import {computed,ref} from 'vue'
import {ArrowRight, CornerDownRight, LocateFixed, Projector, RotateCcw} from 'lucide-vue-next'
import {fmt,type Study} from './model'
import type {ReplayIndex} from './replay'

const props=defineProps<{study:Study,index:ReplayIndex|null,damaged:boolean}>()
defineEmits<{inspect:[number],intro:[]}>()
const play=ref(0)
const fromSort=computed(()=>props.study.sortedPath.chain.length>2)
const path=computed(()=>fromSort.value?props.study.sortedPath:props.study.initialPath)
const chain=computed(()=>path.value.chain)
const rank=computed(()=>props.index?.acceptedAt.at(-1))
const after=computed(()=>[chain.value[0],chain.value.at(-1)])
</script>
<template>
  <section class="sets">
    <div class="stat"><span>原图连通片区</span><b>{{fmt(study.groups)}} 个</b></div>
    <div class="stat"><span>有效合并</span><b>{{fmt(study.initialJoins.length/3)}} 次</b></div>
    <div v-if="rank!==undefined" class="stat"><span>Kruskal 实际检查</span><b>{{fmt(rank+1)}} / {{fmt(study.m)}}</b></div>
    <p v-if="rank!==undefined&&rank+1<study.m">选满 {{fmt(study.n-study.groups)}} 条后，剩余 {{fmt(study.m-rank-1)}} 条无需检查。</p>
    <div v-if="chain.length>2" class="compression">
      <div class="heading"><b>路径压缩</b><button class="icon" aria-label="重播路径压缩" title="重播路径压缩" @click="play++"><RotateCcw :size="14"/></button></div>
      <p>{{fromSort?'Kruskal':'建图'}} 第 {{fmt(path.at)}} 次检查的父指针</p>
      <div :key="play" class="journey">
        <div class="chain"><span>查找前</span><div>
          <template v-for="(node,i) of chain" :key="node">
            <ArrowRight v-if="i" :size="12"/><b :style="{animationDelay:(.11*i)+'s'}">{{node}}</b>
          </template>
        </div></div>
        <div class="chain new"><span>压缩后</span><div>
          <template v-for="(node,i) of after" :key="node">
            <CornerDownRight v-if="i" :size="13"/><b :style="{animationDelay:(.11*chain.length+.23*i)+'s'}">{{node}}</b>
          </template>
        </div></div>
      </div>
      <button class="secondary wide" v-if="fromSort&&!damaged&&index" @click="$emit('inspect',path.at)">
        <LocateFixed :size="15"/>查看这次判断
      </button>
    </div>
    <p v-else>端点查到同一个根时，加入管道会形成环。检查过的路径都已直达根节点。</p>
    <button class="secondary wide" @click="$emit('intro')"><Projector :size="15"/>重播建图与片区合并</button>
  </section>
</template>
<style scoped>
.sets {font-variant-numeric:tabular-nums;padding:1px 0;font-size:13px}
.stat,.heading {display:flex;align-items:center;justify-content:space-between;gap:7px}
.stat {color:var(--mute);min-height:27px;flex-wrap:wrap}
.stat b,.heading b {color:var(--silver);font-weight:520}
.stat:first-child b,.heading b {color:var(--mint)}
.compression {border-top:1px solid var(--line);margin-top:14px;padding-top:10px}
.heading .icon {width:26px;height:26px}
.sets p {color:var(--mute);font-size:12px;line-height:1.6;margin:5px 0}
.journey {margin:8px 0 0;display:grid;gap:9px}
.chain,.chain>div {display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.chain>div {flex:1;color:#96bbd0}
.chain span {color:var(--mute);font-size:12px;margin-right:5px}
.chain b {font:13px var(--mono);background:#89cbff12;min-width:25px;padding:4px 6px;text-align:center;border-radius:4px;
  color:#c4e4ff;animation:mark .66s ease-out both}
.new b,.new>div {color:var(--mint)}
.new b {background:#7bffdf18}
.sets .secondary.wide {margin-top:12px;height:34px;min-height:34px;font-size:13px}
@keyframes mark {0%{opacity:.2}40%{opacity:1;box-shadow:0 0 18px #73eeff45}100%{opacity:1}}
@media (prefers-reduced-motion:reduce) {.chain b {animation:none}}
</style>
