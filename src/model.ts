import {packedLayout,type Order,type Sites,type Ids} from './packed.ts'
export type Edge = [number, number, number, number] // id, source, target, weight
export type Site = [number, number, number, number] // world x, height, depth, visual tier
export type Algorithm = 'prim' | 'kruskal'
export type Mode = 'plan' | 'fault' | 'analysis'
export type Layer = 'base' | 'context' | 'beacons' | 'flow'
export interface Plan {
  weight: number
  micros: number
  bytes: number
  order: Order
}
export type Compression={at:number,chain:number[]}
export interface Study {
  packed?:1
  initialPath:Compression
  sortedPath:Compression
  initialJoins:Ids
  sortedJoins:Ids
  n: number
  m: number
  groups: number
  roots: Ids
  context: Edge[]
  prim: Plan
  kruskal: Plan
  locations: Sites | null
  sid: string
  rev: number
}
export interface Incident {
  failed: Edge
  replacement: Edge | null
  sides: string
  sideCounts:[number,number]
  groups: number
  roots: number[]
  micros: number
  weight: number
  options: Edge[]
  optionCount: number
  rev: number
}
export type FaultLog = Omit<Incident,'sides'|'roots'|'options'>
export interface Hub {
  id: number
  score: number
}
export interface Illustration {
  points: Sites
  study: Study
  context: Edge[]
  edges: Order
  hubs: Hub[]
  event: Incident | null
  broken: ReadonlySet<number>
  history: Edge[]
  clusters: Ids
  algorithm: Algorithm
}
export interface Frame {
  playing: boolean
  decision: import('./replay').Action|null
  ignition:{node:number,part:number}|null
  time: number
  delta: number
  art: boolean
  progress: number
  phase: number
  intro: number
  layers: Record<Layer,boolean>
  hover: number
  hub: number
  idle: boolean
}
export const classic={id:'classic', title:'双环小样', desc:'五节点验算样本',n:5,m:6}
export const scenes = [
  { id:'tiny', title:'四点选边对照', desc:'同一棵生成树，两种选边顺序', n:4, m:5 },
  { id:'loops', title:'双片区管网', desc:'两个独立连通分量，各有备用管道', n:24, m:38 },
  { id:'islands', title:'离岛群落', desc:'三个独立片区的生成森林', n:450, m:2700 },
  { id:'bay', title:'江湾新区', desc:'跨江干线与三角洲支网', n:1200, m:14400 },
  { id:'ridge', title:'云岭山城', desc:'高差起伏的山地管网', n:30000, m:180000 },
  { id:'aurora', title:'极昼大陆', desc:'百万节点与跨区域干线', n:1000000, m:3000000 }
]
export const fmt = (n: number) => n.toLocaleString('en-US')
export const idText = (n: number) => String(n).padStart(4,'0')
export const timing = (us: number) => us < 1000 ? us + ' μs' : (us/1000).toFixed(2) + ' ms'
export const percent = (v: number) => (v*100).toFixed(2) + '%'

export async function api<T>(where: string, data?: unknown): Promise<T> {
  const res = await fetch('/api/'+where, {
    method: 'POST', body: data instanceof File ? data : JSON.stringify(data ?? {})
  })
  const json = await res.json()
  if (!res.ok) throw new Error(json.error || '无法连接本地计算服务。')
  return json
}

// Topology layout data for the already selected, acyclic undirected forest.
// Each row of a component is visited once, including isolated vertices.
export function branchMap(n:number,edges:Edge[],roots:number[]) {
  const adj: number[][] = Array.from({length:n},()=>[])
  for (const [,u,v] of edges) {
    adj[u-1].push(v-1)
    adj[v-1].push(u-1)
  }
  const groups = new Map<number,number[]>()
  roots.forEach((r,i) => {
    if (!groups.has(r)) groups.set(r,[])
    groups.get(r)!.push(i)
  })
  const cells = Array.from(groups.values()).sort((a,b)=>b.length-a.length)
  const parent = new Int32Array(n).fill(-1)
  const leaves = new Int32Array(n), depth = new Int32Array(n)
  const size = new Int32Array(n).fill(1)
  const blocks = cells.map(ids => {
    const root = ids.reduce((a,b)=>adj[a].length>adj[b].length?a:b)
    const list = [root]
    let maxDepth = 1
    for(let k=0;k<list.length;k++) {
      const u=list[k]
      for(const child of adj[u]) if (child!==parent[u]) {
        parent[child] = u
        depth[child] = depth[u]+1
        maxDepth = Math.max(depth[child],maxDepth)
        list.push(child)
      }
    }
    for(let k=list.length-1;k>=0;k--) {
      const u=list[k]
      if(!leaves[u])leaves[u]=1
      if(parent[u]!==-1){
        leaves[parent[u]]+=leaves[u]
        size[parent[u]]+=size[u]
      }
    }
    return {list,root,maxDepth}
  })
  return {blocks,adj,parent,depth,leaves,size}
}

// In a forest, the fraction of node pairs passing through a junction is the
// sum of pairs from distinct incident branches divided by C(n-1, 2).
// Reuse the layout's subtree counts instead of enumerating all pairs on
// very large forests. Reference values are checked against Graphology.
export function branchFractions(n:number,edges:Edge[],roots:number[]) {
  const fractions=new Float64Array(n)
  if(n<=2)return fractions
  const {blocks,adj,parent,size}=branchMap(n,edges,roots)
  const pairs=(n-1)*(n-2)/2
  for(const {list} of blocks)for(const u of list){
    let seen=list.length-size[u],through=0
    for(const child of adj[u])if(parent[child]===u){
      through+=size[child]*seen
      seen+=size[child]
    }
    fractions[u]=through/pairs
  }
  return fractions
}

// Imported CSV contains no coordinates. Use a deterministic branch layout
// of the chosen forest, preserving component spacing and graph identities.
export function locate(study: Study): Sites {
  if (study.locations?.length === study.n) return study.locations
  const { n, roots } = study
  if(!Array.isArray(study.prim.order)||!Array.isArray(roots))return packedLayout(n,study.prim.order)
  const out: Site[] = new Array(n)
  const {blocks,adj,parent,depth,leaves}=branchMap(n,study.prim.order,roots)
  const cols=blocks.length===1?1:Math.min(blocks.length,Math.ceil(Math.sqrt(blocks.length*1.4)))
  const rows=Math.ceil(blocks.length/cols)
  const offset=new Int32Array(n)
  blocks.forEach(({list,root,maxDepth},c)=>{
    const ox=((c%cols+.5)/cols-.5)*205, oz=((Math.floor(c/cols)+.5)/rows-.5)*126
    // Wind long unbranched imports through the view, keeping consecutive
    // nodes close without squeezing an entire chain into a single ray.
    const twist=leaves[root]<6?Math.max(1.3,Math.min(65,Math.log2(1+maxDepth/28)*5.6)):.35
    for(const u of list) {
      let acc = offset[u]
      for (const child of adj[u]) if(parent[child]===u) {
        offset[child]=acc
        acc+=leaves[child]
      }
      const rank=(offset[u]+.5*leaves[u])/leaves[root]
      const d=depth[u]/maxDepth
      const a=rank*2*Math.PI + c*1.42 + d*twist
      const radius=Math.pow(d,twist>5?.55:.75)
      out[u] = [ox+Math.cos(a)*radius*99/cols,
        Math.sin(a*3+d*8)*Math.min(7,28/rows)+1.5,
        oz+Math.sin(a)*radius*60/rows,
        list.length < 20 ? 3 : adj[u].length>3 ? 2 : 1]
    }
  })
  return out
}
