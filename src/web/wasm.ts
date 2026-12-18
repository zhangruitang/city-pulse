type Engine={
  memory:WebAssembly.Memory
  _initialize():void
  reserve_csv(bytes:number):number
  study():number
  change(mode:number,id:number):number
  response_size():number
  response_data():number
  packet_data():number
  packet_size():number
  release_packet():void
}
export async function createEngine(wasm:ArrayBuffer){
  let e:Engine
  const view=()=>new DataView(e.memory.buffer)
  const badFd=()=>8 // WASI EBADF: no files or standard streams are exposed.
  const {instance}=await WebAssembly.instantiate(wasm,{wasi_snapshot_preview1:{
    environ_get:()=>0,
    environ_sizes_get:(count:number,length:number)=>{
      view().setUint32(count,0,true);view().setUint32(length,0,true);return 0
    },
    clock_time_get:(clock:number,_precision:bigint,p:number)=>{
      const ms=clock===0?Date.now():performance.now()
      view().setBigUint64(p,BigInt(Math.floor(ms*1e6)),true)
      return 0
    },
    fd_close:badFd,fd_prestat_get:badFd,fd_prestat_dir_name:badFd,
    fd_seek:badFd,fd_write:badFd,
    poll_oneoff:()=>52, // WASI ENOSYS: the engine never waits for I/O.
    proc_exit:()=>{throw Error('计算引擎已停止，请重新选择场景。')}
  }})
  e=instance.exports as unknown as Engine
  e._initialize()
  function read(){
    const start=e.response_data()
    return JSON.parse(new TextDecoder().decode(new Uint8Array(e.memory.buffer,start,e.response_size())))
  }
  return {
    open(csv:ArrayBuffer){
      if(csv.byteLength>96*1024*1024)throw Error('CSV 文件不能超过 96 MiB。')
      const start=e.reserve_csv(csv.byteLength)
      new Uint8Array(e.memory.buffer,start,csv.byteLength).set(new Uint8Array(csv))
      const code=e.study()
      if(code===2)throw Error('CSV 格式有误，请检查行数、节点编号和整数权重。')
      if(code)throw Error('两种算法的规划结果校验失败。')
      const study=read()
      let packet:ArrayBuffer|undefined
      if(study.packed){
        const p=e.packet_data()
        packet=e.memory.buffer.slice(p,p+e.packet_size())
        e.release_packet()
      }
      return {study,packet}
    },
    change(mode:number,id:number){
      if(e.change(mode,id))throw Error('请检查算法名称。')
      const result=read()
      if(result.error)throw Error(result.error==='RESET_REQUIRED'?'请先恢复原方案。':'管道不在当前方案中。')
      return result
    }
  }
}
