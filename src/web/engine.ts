import { decodeStudy } from '../packed'
import type { Study } from '../model'

let nextSession=0
const jobs = new Map<string,Worker>()
function createWorker(){
  return new Worker(new URL('./engine.worker.ts',import.meta.url),{type:'module'})
}
function run<T>(worker:Worker, request:unknown){
  // The instance mutates on every cut. Never replace an in-flight response handler.
  if(worker.onmessage) return Promise.reject<T>(Error('正在计算，请稍候。'))
  return new Promise<T>((resolve,reject)=>{
    worker.onmessage=({data})=>data.error?reject(Error(data.error)):resolve(data)
    worker.onerror=worker.onmessageerror=()=>reject(Error('计算引擎未响应，请重新载入场景。'))
    worker.postMessage(request)
  }).finally(()=>{
    worker.onmessage=worker.onerror=worker.onmessageerror=null
  })
}
export async function generateCSV(){
  const worker=createWorker()
  try{return (await run<{csv:Blob}>(worker,{where:'generate'})).csv}
  finally{worker.terminate()}
}
export function release(sid?:string){
  if(!sid)return
  jobs.get(sid)?.terminate()
  jobs.delete(sid)
}
export async function api<T>(where:string,data?:File|{sid:string,rev?:number,id?:number,algorithm?:string}):Promise<T>{
  if(where.startsWith('open/')){
    const worker=createWorker()
    try{
      const {study,packet,positions}=await run<{study:Study,packet?:ArrayBuffer,positions?:ArrayBuffer}>(worker,{where,data})
      if(packet)decodeStudy(study,packet,positions)
      study.sid=String(++nextSession)
      jobs.set(study.sid,worker)
      return study as T
    }catch(e){worker.terminate();throw e}
  }
  const worker=data && 'sid' in data && jobs.get(data.sid)
  if(!worker)throw Error('请重新载入场景。')
  return run<T>(worker,{where,data})
}
