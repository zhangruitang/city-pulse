// Deterministic, fictional water networks. Coordinates are presentation data only.
// No edges are preselected. The original C++ program plans each dataset on load.
import {aurora,fourJunctions,twoDistricts,mountain} from './terrain.mjs'
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
process.chdir(fileURLToPath(new URL('..', import.meta.url)))
mkdirSync('data', { recursive: true })
let seed = 94125
const rnd = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296
const sq = x => x*x
const distance = (a,b) => Math.sqrt(sq(a[0]-b[0]) + sq(a[2]-b[2]) + sq(a[1]-b[1]))
function save(name, points, rows) {
  const csv = [points.length + ',' + rows.length, ...rows.map(r => r.join(','))].join('\n') + '\n'
  writeFileSync('data/' + name + '.csv', csv)
  writeFileSync('data/' + name + '.json', JSON.stringify(points.map(p => p.map(v => +v.toFixed(3)))))
  console.log(name, points.length, rows.length)
}

async function makeCity(name, n, m) {
  const sites = [], pipes = [], pairs = new Set(), zones = []
  const island = name === 'islands'
  const bay = name === 'bay'
  const channel=(x,z)=>z-9+.30*x+12*Math.sin(x*.063-.38)+4*Math.sin(x*.122)
  const coast=(x,z)=>Math.abs(channel(x,z))<7.3+1.6*Math.sin(x*.17) ||
    sq(x/106)+sq(z/66)>1+.16*Math.sin(x*.162)*Math.cos(z*.121)
  function road(i,j,rate) {
    const key = Math.min(i,j)*n + Math.max(i,j)
    if (i === j || pairs.has(key) || zones[i] !== zones[j]) return
    const w = Math.round(distance(sites[i],sites[j])*rate + 4 + rnd()*7)
    pairs.add(key)
    pipes.push([i+1,j+1,w])
  }
  function rise(x,z) {
    if (bay) return Math.sin(x*.085+z*.036)*2.5+Math.cos(z*.135)*1.9+
      8*Math.exp(-sq((x-51)/21)-sq((z+22)/16))+
      6*Math.exp(-sq((x+53)/19)-sq((z+21)/19)) -1.5
    return Math.cos(z*.084+x*.018)*1.8 + Math.sin(x*.095)*1.1 + Math.sin(z*.1-x*.043)*2.6 +
      (name==='ridge' ? Math.cos(.045*x-.047*z)*11 + Math.sin(.061*x+.016*z)*6 : -z*.025)
  }
  function site(x,z,grade,tier,zone=0) {
    sites.push([x,rise(x,z)+grade,z,tier])
    zones.push(zone)
    return sites.length-1
  }
  // Primary water mains, then branches and residential connections.
  function main(start, pts, zone=0) {
    let i=start
    const ids = []
    for(const [x,z,h=2] of pts) {
      const j=site(x,z,h,3,zone)
      if (i!==null) road(i,j,bay?.57:1.55)
      i=j
      ids.push(i)
    }
    return ids
  }
  if (island) {
    main(null,[[-40,2],[-53,-11],[-69,-21],[-74,-42]],1)
    main(0,[[-58,18],[-77,29]],1)
    main(null,[[0,-24],[11,-32],[29,-37],[45,-35],[58,-52]],2)
    main(7,[[-5,-47],[-17,-58]],2)
    main(null,[[22,32],[30,24],[50,20],[65,9],[82,12]],3)
    main(13,[[6,29],[-10,35],[-22,49]],3)
  } else if (bay) {
    // Long spans across the water. Group junctions into districts, leaving
    // the winding channel open between the two banks.
    const east=main(null, [[-9,3,19],[6,7,20],[20,3,17],[30,-9,13],[39,-16,11],[53,-17,8],[64,-13,7],[76,-11,9],[91,-20,6],[97,-30,3]])
    const west=main(0,[[-20,-5,15],[-34,-11,11],[-49,-8,9],[-58,1,11],[-65,13,10],[-78,21,9],[-91,17,7],[-101,7,3]])
    const north=main(west[1],[[-36,-23,12],[-25,-35,12],[-11,-39,10],[4,-33,8],[13,-36,7],[21,-48,3]])
    main(north[0],[[-49,-32,5],[-67,-31,4],[-79,-23,3],[-87,-11,2]])
    main(north[2],[[-5,-51,4],[9,-56,1]])
    main(west[2],[[-66,-14,5],[-80,-4,2]])
    const low=main(west[3],[[-50,17,12],[-38,27,8],[-31,40,7],[-18,49,6],[-3,50,3]])
    main(low[1],[[-21,20,6],[-11,14,5],[0,17,3]])
    main(low[2],[[-49,43,3],[-59,39,2]])
    const south=main(east[2],[[26,15,15],[22,26,14],[10,35,8],[4,43,7],[11,56,3]])
    main(south[1],[[36,35,9],[52,36,4],[61,28,2]])
    const tail=main(east[4],[[48,-1,9],[53,14,11],[66,20,8],[81,14,4],[87,4,1]])
    main(tail[1],[[40,17,7],[34,24,3]])
    const high=main(east[5],[[57,-30,6],[49,-42,6],[36,-47,4]])
    main(high[0],[[71,-39,4],[82,-34,2]])
    main(east[3],[[24,-22,10],[10,-21,8],[-4,-18,5],[-17,-21,3]])
  } else {
    const r=main(null,[[0,1,7],[14,-7,6],[27,-10,7],[43,-7,4],[56,-8,6],[67,-20,4],[82,-26,1],[98,-22,1]])
    const l=main(0,[[-14,7,5],[-29,9,4],[-39,4,6],[-51,-6,5],[-65,-12,6],[-81,-9,4],[-100,-5,2]])
    const d=main(l[1],[[-35,22,5],[-29,37,3],[-15,48,5],[1,51,1]])
    main(l[2],[[-55,15,4],[-65,30,4],[-79,35,1]])
    main(l[4],[[-70,-27,6],[-65,-43,3],[-54,-53,1]])
    main(l[3],[[-43,-21,4],[-29,-29,7],[-19,-44,4],[-21,-57,1]])
    const f=main(r[2],[[26,-25,6],[17,-40,3],[2,-48,2],[-3,-59,1]])
    main(f[0],[[41,-41,4],[58,-47,2],[70,-51,1]])
    const t=main(r[3],[[49,9,6],[46,23,4],[36,32,7],[33,49,2]])
    main(t[0],[[65,18,3],[71,34,2]])
    main(t[2],[[20,35,3],[6,27,4],[-5,15,3]])
    main(t[1],[[57,34,3],[54,45,1]])
    main(d[1],[[-50,37,3],[-57,49,1]])
    main(r[0],[[-1,-19,5],[-10,-28,3]])
  }
  const core=sites.length
  // Bundles of local distributors diverge from the mains.
  for(let i=0;i<core;i++) {
    for(let branch=0;branch<(bay?2:3);branch++){
      let last=i, theta=rnd()*Math.PI*2
      for(let k=0;k<2+Math.round(rnd()*2);k++) {
        const s=sites[last], dist=4+rnd()*4
        const x=s[0]+Math.cos(theta)*dist, z=s[2]+Math.sin(theta)*dist
        if(bay&&coast(x,z)) break
        if (sq(x/108)+sq(z/72)>1.04 || sites.some(p=>sq(x-p[0])+sq(z-p[2])<11)) break
        if (island && sites.some((p,j)=>zones[j]!==zones[i] && sq(x-p[0])+sq(z-p[2])<185)) break
        const j=site(x,z,1.2+rnd()*2+(bay?3.6/(1+k):0),2,zones[i])
        road(last,j,bay?2.0:3.2)
        theta+=.9*(rnd()-.5)
        last=j
      }
    }
  }
  // Branches are loosely concentrated around the existing routes.
  let tries=0
  const arteries=sites.length
  while(sites.length<n){
    if (++tries>180000) throw new Error('too many points')
    const i=Math.floor(Math.pow(rnd(),.8)*arteries)
    const t=rnd()*Math.PI*2, r=3+Math.pow(rnd(),1.1)*21
    const x=sites[i][0]+Math.cos(t)*r, z=sites[i][2]+Math.sin(t)*r
    if(bay&&coast(x,z))continue
    if(sq(x/111)+sq(z/71)>1+.075*Math.sin(x*.25)*Math.cos(z*.19))continue
    if(sites.some((p,j)=>sq(x-p[0])+sq(z-p[2])<(island && zones[i]!==zones[j]?120:5.3)))continue
    site(x,z,.45+rnd()*1.45,1,zones[i])
  }
  // For each point include its closest neighbours, in distance bands. The
  // different cost scales mimic shared trenches with low construction costs.
  const near=sites.map((p,i)=>sites.map((q,j)=>[j,distance(p,q)])
    .filter(([j])=>j!==i && zones[j]===zones[i]).sort((a,b)=>a[1]-b[1]).slice(0,60).map(v=>v[0]))
  for(let k=0;pipes.length<m && k<60;k++){
    for (let i=0;i<n && pipes.length<m;i++){
      if (near[i][k]===undefined)continue
      road(i,near[i][k],5+rnd()*3.2)
    }
  }
  for(let i=pipes.length-1;i>0;i--) {
    const j=Math.floor(rnd()*(i+1))
    ;[pipes[i],pipes[j]]=[pipes[j],pipes[i]]
  }
  if(name==='ridge')await saveTerrain(name,mountain(sites,pipes))
  else save(name,sites,pipes)
}
async function saveTerrain(name,{csv,positions}){
  writeFileSync('data/'+name+'.csv',new Uint8Array(await csv.arrayBuffer()))
  const xyz=new Float32Array(positions)
  const n=xyz.length/4
  if(n>100000)writeFileSync('data/'+name+'.f32',new Uint8Array(positions))
  else writeFileSync('data/'+name+'.json',JSON.stringify(Array.from({length:n},(_,i)=>
    Array.from(xyz.subarray(i*4,i*4+4),v=>+v.toFixed(3)))))
  console.log(name,n,'nodes')
}
await makeCity('bay',1200,14400)
await makeCity('ridge',360,2160)
await makeCity('islands',450,2700)
twoDistricts(save)
save('classic',[[-78,1,18,2],[-42,4,-40,3],[0,8,10,3],[39,4,-38,3],[76,2,24,2]],
  [[2,3,4],[4,5,2],[1,3,3],[3,5,8],[1,2,1],[3,4,6]])
fourJunctions(save)
await saveTerrain('aurora',aurora())
