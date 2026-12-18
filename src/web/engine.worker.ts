import {createEngine} from './wasm'
import {aurora} from '../../tools/terrain.mjs'
import wasmPath from '../../web/citypipe.wasm?url'

const samples=import.meta.env.BASE_URL+'samples/'
let engine:Awaited<ReturnType<typeof createEngine>>
let rev=0
async function get(path:string){
  const response=await fetch(path)
  if(!response.ok)throw Error('未能加载管网资源，请刷新重试。')
  return response
}
self.onmessage=async({data:{where,data}})=>{
  try{
    if(where==='generate'){
      self.postMessage({csv:aurora().csv})
    }else if(where.startsWith('open/')){
      const scene=where.slice(5)
      if(data?.size>96*1024*1024)throw Error('CSV 文件不能超过 96 MiB。')
      const large=scene==='aurora'?aurora():undefined
      const [wasm,input,locations]=await Promise.all([
        get(wasmPath).then(r=>r.arrayBuffer()),
        (data??large?.csv)?.arrayBuffer()??get(samples+scene+'.csv').then(r=>r.arrayBuffer()),
        data||large?null:get(samples+scene+'.json').then(r=>r.json())
      ])
      engine=await createEngine(wasm)
      const {study,packet}=engine.open(input)
      study.locations=locations
      study.rev=rev
      const positions=large?.positions
      const transfer:ArrayBuffer[]=[]
      if(packet)transfer.push(packet)
      if(positions)transfer.push(positions)
      self.postMessage({study,packet,positions},{transfer})
    }else{
      if(where!=='reset'&&where!=='break')throw Error('不支持的计算指令。')
      if(data.rev!==rev)throw Error('方案已更新，请重试。')
      const result=engine.change(where==='reset'?0:data.algorithm==='prim'?1:2,data.id??0)
      self.postMessage({...result,rev:++rev})
    }
  }catch(error){
    self.postMessage({error:error instanceof WebAssembly.RuntimeError?'计算失败，请尝试较小的管网。':(error as Error).message})
  }
}
