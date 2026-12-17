export const n=100000, m=1000000
export function* rows(){
  let chunk=n+','+m+'\n', count=0
  for(let span=1;count<m;span++) {
    for(let i=1;i<=n-span&&count<m;i++) {
      chunk+=i+','+(i+span)+','+span+'\n'
      if(++count%4096===0) { yield Buffer.from(chunk);chunk='' }
    }
  }
  if(chunk)yield Buffer.from(chunk)
}
