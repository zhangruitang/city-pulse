import {build} from 'vite'
import {copyFileSync, mkdirSync, writeFileSync} from 'node:fs'

const base=process.argv[2]??'/city-pulse/'
if(!/^\/(?:[a-zA-Z0-9._-]+\/)*$/.test(base))throw Error('站点路径应以 / 开始和结束，例如 /city-pulse/')
const outDir='dist-web'
// Link previews need an absolute image URL on the public site.
const origin=process.env.PULSE_ORIGIN??(base==='/city-pulse/'?'https://zhangruitang.github.io':'')
const plugins=origin?[{
  name:'share-image',
  transformIndexHtml(html){
    return html.replace('content="'+base+'share.jpg"', 'content="'+new URL(base+'share.jpg',origin).href+'"')
  }
}]:[]
await build({mode:'web',base,build:{outDir},plugins})

// Only ship the public presets. The million-node graph is generated in the Worker.
mkdirSync(outDir+'/samples',{recursive:true})
for(const name of ['tiny','classic','loops','islands','bay','ridge']){
  for(const suffix of ['csv','json']){
    const file=name+'.'+suffix
    copyFileSync('data/'+file,outDir+'/samples/'+file)
  }
}
writeFileSync(outDir+'/.nojekyll','')
console.log('Static site ready in '+outDir+' for '+base)
