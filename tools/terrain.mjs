// Synthetic geography, not a solution file. All candidate pairs go to CSV.
// The two planners and every repair read it through the same C++ CSV input.
import {closeSync,openSync,writeFileSync,writeSync} from 'node:fs'
function seeded(seed) {
  return () => {
    seed=(seed+0x6d2b79f5)|0
    let r=Math.imul(seed^seed>>>15,1|seed)
    r^=r+Math.imul(r^r>>>7,61|r)
    return ((r^r>>>14)>>>0)/4294967296
  }
}

export function fourJunctions(save){
  // The cheapest two pipes are not incident to the fixed Prim start (node 1).
  // Unique weights: same MST, different first pipe and selection order.
  save('tiny',[[-69,2,-9,2],[-33,6,-43,3],[61,8,-16,3],[13,1,47,2]],
    [[1,2,3],[2,3,1],[3,4,2],[1,4,10],[1,3,4]])
}

export function twoDistricts(save){
  // Two independent street networks. Each corridor is on at least one cycle.
  const nodes=[
    [-96,2,-25,2],[-75,4,-47,2],[-47,5,-40,2],[-24,3,-31,2],
    [-87,3,5,2],[-65,6,-7,3],[-36,4,0,3],[-13,3,-12,2],
    [-77,2,35,2],[-52,4,21,2],[-31,2,30,2],[-14,1,48,2],
    [14,2,-39,2],[33,4,-51,2],[61,3,-36,2],[80,1,-21,2],
    [8,3,-10,2],[36,6,-4,3],[64,4,-13,3],[92,3,3,2],
    [19,1,20,2],[48,3,34,2],[68,4,22,2],[84,2,40,2],
  ]
  const streets=[
    [1,2],[2,3],[3,4],[5,6],[6,7],[7,8],[9,10],[10,11],[11,12],
    [1,5],[2,6],[3,7],[4,8],[5,9],[6,10],[7,11],[8,12],
  ]
  const west=[3,23,7,11,13,25,17,19,31,5,21,9,15,27,33,29,35]
  const east=[2,24,6,10,12,26,16,18,32,4,22,8,14,28,34,30,36]
  const roads=streets.map(([a,b],i)=>[a,b,west[i]])
  roads.push([2,7,1],[7,12,37])
  roads.push(...streets.map(([a,b],i)=>[a+12,b+12,east[i]]),[14,19,20],[20,23,38])
  save('loops',nodes,roads)
}

// Refinement around a small set of anchor sites. Each new street connects to
// plausible neighbours. Costs vary with length, rise, and excavation discounts.
function network(n,m,rnd){
  const xyz=new Float32Array(n*4)
  const pairs=new Uint32Array(m*2)
  const weights=new Uint16Array(m)
  let count=0,edges=0
  const distance=(a,b)=>Math.hypot(xyz[a*4]-xyz[b*4],xyz[a*4+1]-xyz[b*4+1],xyz[a*4+2]-xyz[b*4+2])
  function point(x,y,z,kind){
    const i=count++
    xyz.set([x,y,z,kind],4*i)
    return i
  }
  function link(a,b,rate=1,cost){
    if(a===b||a>=count||b>=count||a<0||b<0||edges>=m)throw Error('Invalid street')
    pairs[edges*2]=a+1;pairs[edges*2+1]=b+1
    weights[edges++]=cost??Math.max(1,Math.round((4+distance(a,b)*rate)*(1+rnd()*.46)+rnd()*5))
  }
  // Child index ranges are contiguous. Local candidates are generated only
  // from earlier sites in a neighbourhood, avoiding any n-by-n distance matrix.
  function fill(limit,radius,base,degree,terrain){
    const old=count
    const width=(limit-old)/old
    for(let j=0;j<old&&count<limit;j++){
      const arms=Math.floor((j+1)*width)-Math.floor(j*width), start=count, angle=rnd()*Math.PI*2
      const cx=xyz[4*j], cy=xyz[4*j+1], cz=xyz[4*j+2]
      for(let k=0;k<arms&&count<limit;k++){
        const theta=angle+2.399963*k+.35*(rnd()-.5)
        const r=radius*Math.sqrt((k+.7)/arms)*(.79+.36*rnd())
        const x=cx+r*Math.cos(theta),z=cz+r*Math.sin(theta)*.82
        const y=terrain?terrain(x,z):cy+(rnd()-.5)*radius*.34
        point(x,y,z,base)
      }
      const size=count-start
      // Adjacent groups also share a more expensive reserve connection.
      // The clockwise stencil avoids repeated undirected street pairs.
      for(let k=0;k<size;k++){
        const from=start+k
        const options=[j]
        for(let b=start;b<count;b++)if(b!==from)options.push(b)
        const candidates=options.filter(b=>b===j||(b-from+size)%size<=Math.floor((size-1)/2))
        if(size%2===0&&k<size/2)candidates.push(from+size/2)
        candidates.sort((a,b)=>distance(from,a)-distance(from,b))
        if(k===0&&!candidates.slice(0,degree).includes(j)){
          candidates.splice(candidates.indexOf(j),1);candidates.unshift(j)
        }
        // Keep a local path back to each trunk independent of cost.
        const clockwise=start+(k+1)%size
        if(size>2&&!candidates.slice(0,degree).includes(clockwise)){
          candidates.splice(candidates.indexOf(clockwise),1);candidates.unshift(clockwise)
        }
        if(k===size-1){
          let nearest=-1,d=Infinity
          for(let i=Math.max(0,j-14);i<=Math.min(old-1,j+14);i++){
            if(i===j)continue
            const length=distance(from,i)
            if(length<d){d=length;nearest=i}
          }
          if(nearest>=0)candidates.splice(degree-1,0,nearest)
          if(!candidates.slice(0,degree).includes(clockwise))candidates[0]=clockwise
        }
        for(let q=0;q<degree&&edges<m;q++){
          const to=candidates[q]
          if(to==null)throw Error('Insufficient neighbours: '+[size,k,degree])
          link(from,to,to<old&&to!==j?0:(7+8*rnd())/radius,to<old&&to!==j?Math.min(65530,Math.round(28+distance(from,to)*2+rnd()*15)):undefined)
        }
      }
    }
  }
  function save(name){
    if(count!==n||edges!==m)throw Error('Graph size mismatch '+[count,edges])
    const order=Uint32Array.from({length:m},(_,i)=>i)
    for(let i=m-1;i>0;i--){
      const j=Math.floor(rnd()*(i+1)),k=order[i]
      order[i]=order[j];order[j]=k
    }
    const handle=openSync('data/'+name+'.csv','w')
    let chunk=n+','+m+'\n'
    try{
      for(let i=0;i<m;i++){
        const row=order[i]
        chunk+=pairs[2*row]+','+pairs[2*row+1]+','+weights[row]+'\n'
        if(chunk.length>131072){writeSync(handle,chunk);chunk=''}
      }
      if(chunk)writeSync(handle,chunk)
    }finally{closeSync(handle)}
    if(n>100000)writeFileSync('data/'+name+'.f32',Buffer.from(xyz.buffer))
    else writeFileSync('data/'+name+'.json',JSON.stringify(Array.from({length:n},(_,i)=>
      Array.from(xyz.subarray(i*4,i*4+4),v=>+v.toFixed(3)))))
    console.log(name,count,edges)
  }
  return {point,link,fill,save,xyz,get count(){return count}}
}

export function mountain(sites,roads){
  const rnd=seeded(517)
  const a=network(30000,180000,rnd)
  for(const s of sites)a.point(...s)
  for(const [i,j,w] of roads)a.link(i-1,j-1,0,w)
  const terrain=(x,z)=>Math.cos(z*.084+x*.018)*1.8 + Math.sin(x*.095)*1.1 + Math.sin(z*.1-x*.043)*2.6 +
    Math.cos(.045*x-.047*z)*11 + Math.sin(.061*x+.016*z)*6 + .25 + rnd()*.95
  a.fill(30000,6.2,1,6,terrain)
  a.save('ridge')
}

export function aurora(){
  const rnd=seeded(8442)
  const a=network(1000000,3000000,rnd)
  // Long ridges separated by a winding glacial strait. Coordinates in
  // world units; the camera doesn't need to construct a million JS arrays.
  const elevation=(x,z)=>3.4*Math.sin(.092*x+.029*z)+3.8*Math.cos(.115*z-.031*x)+
    4*Math.sin(.044*x-.06*z)+5.2*Math.exp(-((x-28)**2+(z+13)**2)/950)
  const routes=[
    [null, [[-3,1],[8,5],[22,3],[33,-4],[46,-9],[55,-18],[63,-31],[80,-39],[96,-34]]],
    [0,[[-16,-5],[-30,-9],[-42,-7],[-52,2],[-61,15],[-73,21],[-86,18],[-99,9]]],
    [10,[[-32,-19],[-25,-31],[-9,-39],[4,-37],[14,-28],[27,-28],[33,-42],[46,-51]]],
    [11,[[-55,-15],[-67,-19],[-78,-14],[-84,-3]]],
    [12,[[-44,15],[-32,23],[-31,37],[-21,46],[-8,48]]],
    [13,[[-54,31],[-61,43]]],
    [2,[[27,15],[35,23],[49,23],[60,16],[64,5],[73,-5],[90,-7]]],
    [37,[[39,36],[32,46],[20,51],[7,46]]],
    [4,[[57,-3],[70,-8],[81,-22]]],
    [9,[[-24,-16],[-32,-27],[-44,-35],[-60,-41]]],
    [1,[[6,-8],[10,-17],[19,-19]]],
    [31,[[-18,28],[-8,31]]],
    [38,[[57,32],[72,33],[84,23],[92,11]]]
  ]
  const used=new Set()
  let links=0
  const road=(u,v,rate)=>{
    const key=Math.min(u,v)*1024+Math.max(u,v)
    if(used.has(key)||links>=3000)return
    used.add(key);links++;a.link(u,v,rate)
  }
  for(const [start,line] of routes){
    let prev=start
    for(const [x,z] of line){
      const i=a.point(x,elevation(x,z)+5+5*Math.exp(-x*x/1200),z,3)
      if(prev!=null)road(prev,i,.43+rnd()*.4)
      prev=i
    }
  }
  const mains=a.count
  let attempts=0
  while(a.count<1000){
    if(++attempts>100000)throw Error('not enough space')
    const root=Math.floor(Math.pow(rnd(),1.72)*mains),pos=a.xyz
    const theta=rnd()*Math.PI*2,radius=3+Math.pow(rnd(),1.2)*19
    const x=pos[4*root]+Math.cos(theta)*radius,z=pos[4*root+2]+Math.sin(theta)*radius
    if((x/112)**2+(z/69)**2>1.09)continue
    const coast=z-10+7*Math.sin(.088*x)+3.6*Math.cos(.17*x)-.094*x
    if(Math.abs(coast)<6.2||Math.abs(z+26+4.8*Math.cos(x*.061))<2.7)continue
    let best=Infinity,j=-1
    for(let k=0;k<a.count;k++){
      const d=(x-pos[4*k])**2+(z-pos[4*k+2])**2
      if(d<best){best=d;j=k}
    }
    if(best<5.7)continue
    const i=a.point(x,elevation(x,z)+1+rnd()*1.5,z,2)
    road(i,j,1.2+rnd())
  }
  const neighbours=Array.from({length:1000},(_,i)=>{
    const d=j=>(a.xyz[4*i]-a.xyz[4*j])**2+(a.xyz[4*i+2]-a.xyz[4*j+2])**2
    return Array.from({length:1000},(_,j)=>j).filter(j=>j!==i).sort((u,v)=>d(u)-d(v)).slice(0,20)
  })
  for(let rank=0;rank<20&&links<3000;rank++)for(let i=0;i<1000;i++)road(i,neighbours[i][rank],2.4+rnd()*3)
  a.fill(10000,2.55,1,3)
  a.fill(100000,.675,1,3)
  a.fill(1000000,.186,1,3)
  a.save('aurora')
}
