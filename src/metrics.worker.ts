// Module C runs in a separate worker. Only active pipes contribute to the
// score, and a forest has exactly one path for every connected pair.
import { UndirectedGraph } from 'graphology'
import betweenness from 'graphology-metrics/centrality/betweenness'
import type { Edge, Hub } from './model'
import {packedFractions} from './packed'

function reference(n:number,edges:Edge[]) {
  const graph = new UndirectedGraph()
  for(let i=1;i<=n;i++) graph.addNode(i)
  for(const [,a,b] of edges) graph.addEdge(a,b)
  const values = betweenness(graph,{normalized:true,getEdgeWeight:null})
  return Float64Array.from({length:n},(_,i)=>values[i+1])
}
self.onmessage = ({data}: MessageEvent<{n:number,edges:Edge[],ends?:Uint32Array}>) => {
  const {n,edges,ends}=data
  const scores=ends?packedFractions(n,ends):reference(n,edges)
  const hubs:Hub[]=[]
  for(let i=0;i<n;i++){
    const score=scores[i]
    if(score<=0||hubs.length===5&&hubs[4].score>=score)continue
    const j=hubs.findIndex(h=>h.score<score)
    hubs.splice(j<0?hubs.length:j,0,{id:i+1,score})
    if(hubs.length>5)hubs.pop()
  }
  self.postMessage({hubs,scores},{transfer:[scores.buffer as ArrayBuffer]})
}
