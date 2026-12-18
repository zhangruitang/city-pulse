import {decodeStudy} from './packed'
import type {Study} from './model'

export const browserEngine=import.meta.env.MODE==='web' ? ()=>import('./web/engine') : null
type Command = File | {sid:string,rev?:number,id?:number,algorithm?:string}
export async function api<T>(where:string,data?:Command):Promise<T>{
  if(browserEngine)return (await browserEngine()).api<T>(where,data)
  const result=await request<T>(where,data)
  if(where.startsWith('open/')){
    const study=result as Study
    try{await receiveStudy(study,where.slice(5))}
    catch(e){release(study.sid);throw e}
  }
  return result
}

export function release(sid?:string){
  if(!sid)return
  if(browserEngine)void browserEngine().then(worker=>worker.release(sid))
  else navigator.sendBeacon('/api/close',JSON.stringify({sid}))
}

async function request<T>(where: string, data?: unknown): Promise<T> {
  const res = await fetch('/api/'+where, {
    method: 'POST', body: data instanceof File ? data : JSON.stringify(data ?? {})
  })
  const json = await res.json()
  if (!res.ok) throw new Error(json.error || '无法连接本地计算服务。')
  return json
}

async function receiveStudy(study:Study,scene:string){
  if(!study.packed)return
  const get=async(url:string,init?:RequestInit)=>{
    const r=await fetch(url,init)
    if(!r.ok)throw Error('未能载入完整管网，请重新选择场景')
    return r.arrayBuffer()
  }
  const [packet,xyz]=await Promise.all([
    get('/api/packet',{method:'POST',body:JSON.stringify({sid:study.sid})}),
    scene==='aurora'?get('/samples/aurora.f32'):undefined
  ])
  decodeStudy(study,packet,xyz)
}
