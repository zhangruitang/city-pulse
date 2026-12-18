import { fullInput, indexReplay, type ReplayInput } from './replay'

self.onmessage = async ({data}:{data:{input:ReplayInput,file?:File,scene:string}}) => {
  try{
    const {input,scene}=data
    let file:Blob|undefined=data.file
    if(!file&&Array.isArray(input.prim.order)){
      const response=await fetch(import.meta.env.BASE_URL+'samples/'+scene+'.csv')
      if(!response.ok)throw Error('读取场景失败')
      file=await response.blob()
    }
    const result=indexReplay(input,file?await fullInput(file,input.n,input.m):undefined)
    // The UI owns the original packed columns already. Sending the views back
    // would keep a second, mostly unused 72 MB packet alive for the whole run.
    const {a,b,w,...trace}=result
    const output=Array.isArray(input.prim.order)?result:trace
    const transfer=[...new Set(Object.values(output).map(a=>a.buffer as ArrayBuffer))]
    self.postMessage(output,{transfer})
  }catch{
    self.postMessage(null)
  }
}
