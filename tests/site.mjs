// Run after build:web. By default this checks the actual Pages subdirectory locally.
import assert from 'node:assert/strict'
import {mkdirSync,readFileSync} from 'node:fs'
import {chromium} from 'playwright-core'
import {preview} from 'vite'

// Exercise the query strings visitors get from the README, including the selected algorithm.
const readme=readFileSync('README.md','utf8')
const link=label=>{
  const prefix='['+label+']('
  assert.ok(readme.includes(prefix),'Missing README link for '+label)
  return new URL(readme.split(prefix)[1].split(')')[0])
}
const published=link('在线体验')
assert.equal(published.protocol,'https:')
assert.ok(published.pathname.endsWith('/'))
const server=process.env.PULSE_URL?null:await preview({
  base:'/city-pulse/',build:{outDir:'dist-web'},preview:{host:'127.0.0.1',port:0}
})
const base=process.env.PULSE_URL||server.resolvedUrls.local[0]
const chrome=process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe'
const capture=process.argv.includes('--capture')
const width=Number(process.env.PULSE_WIDTH||1280)
const height=Number(process.env.PULSE_HEIGHT||800)
const problems=[]
let browser
try{
  browser=await chromium.launch({headless:true,executablePath:chrome,args:[
    '--no-first-run','--disable-extensions','--force-device-scale-factor=1',
    ...(process.env.PULSE_GPU==='0'?['--use-angle=swiftshader','--enable-unsafe-swiftshader']:['--enable-gpu',...(process.platform==='win32'?['--use-angle=d3d11']:[])])
  ]})
  const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:1,acceptDownloads:true})
  page.setDefaultTimeout(25000)
  page.on('pageerror',e=>problems.push(e.message))
  page.context().on('request',r=>{
    if(/^https?:/.test(r.url())&&(!r.url().startsWith(base)||r.method()!=='GET'||r.url().includes('/api/')))
      problems.push(r.method()+' '+r.url())
  })
  page.context().on('response',r=>{if(r.status()>=400)problems.push(r.status()+' '+r.url())})
  const button=name=>page.getByRole('button',{name,exact:true})
  const hit=async name=>button(name).first().click()
  const numbers=async()=>page.locator('.summary strong').allTextContents()
  const open=async params=>{
    await page.goto(base+params)
    await page.locator('.intro,.scene-toggle,.error').first().waitFor()
    if(await page.locator('.intro').count())await hit('跳过开场')
    await page.locator('.scene-toggle').waitFor()
    await page.evaluate(()=>document.fonts.ready)
  }
  await open('')
  if(base===published.href)assert.equal(page.url(),published.href)
  const image=new URL(await page.locator('meta[property="og:image"]').getAttribute('content'),base)
  assert.equal(image.pathname,new URL('share.jpg',base).pathname)
  if(base===published.href)assert.equal(image.href,new URL('share.jpg',published).href)
  const cover=await page.request.get(new URL('share.jpg',base).href)
  assert.equal(cover.status(),200)
  assert.ok((await cover.body()).equals(readFileSync('public/share.jpg')),'Outdated preview image')
  await page.locator('.steps strong').filter({hasText:'1,199'}).waitFor()
  assert.deepEqual(await numbers(),['32,621','1'])
  assert.equal(await button('逐项推演').getAttribute('aria-pressed'),'false')
  const scale=await page.evaluate(()=>[window.innerWidth,window.innerHeight,window.devicePixelRatio,window.visualViewport.scale])
  assert.deepEqual(scale,[width,height,1,1])
  console.log('Home',base,scale,'WebGL',!(await page.locator('.compat').count()))
  if(capture){
    assert.equal(await page.locator('.compat').count(),0,'Use a WebGL 2 browser for the cover image')
    mkdirSync('.qa',{recursive:true})
    await page.mouse.move(1,1)
    await page.waitForTimeout(2200)
    await page.screenshot({path:'.qa/share-'+width+'.jpg',type:'jpeg',quality:95})
  }
  await hit('查看选边列表')
  await page.getByRole('textbox',{name:'管道或节点编号'}).fill('13428')
  await page.locator('.results button').first().click()
  await hit('模拟断裂')
  await button('跳至结果').waitFor()
  await page.getByRole('slider',{name:'回放进度'}).click()
  assert.deepEqual(await page.locator('.cut .sides span').allTextContents(),['535','665'])
  assert.match(await page.locator('.cut .options').innerText(),/855 条可替代/)
  assert.deepEqual(await numbers(),['32,602','2'])
  await hit('跳至结果')
  await page.locator('.cut').filter({hasText:'#4534 接替'}).waitFor()
  assert.deepEqual(await numbers(),['32,628','1'])
  await hit('恢复原方案')
  await button('Prim').waitFor()
  assert.deepEqual(await numbers(),['32,621','1'])
  for(const algorithm of ['Prim','Kruskal']){
    const target=link(algorithm+' 逐项推演')
    assert.equal(target.origin+target.pathname,published.href)
    await open(target.search)
    await page.locator('.decision-strip').waitFor()
    assert.equal(await button(algorithm).getAttribute('aria-pressed'),'true')
    assert.equal(await button('逐项推演').getAttribute('aria-pressed'),'true')
    await hit('跳至终点')
    assert.deepEqual(await numbers(),['12','1'])
  }
  await hit('导入 CSV')
  const download=page.waitForEvent('download')
  await page.getByRole('link',{name:'四点样例'}).click()
  const path=await (await download).path()
  assert.equal(readFileSync(path,'utf8').replaceAll('\r',''),readFileSync('data/tiny.csv','utf8').replaceAll('\r',''))
  await page.locator('input[type=file]').setInputFiles({name:'四个节点.csv',mimeType:'text/csv',buffer:readFileSync(path)})
  await page.locator('.scene-toggle').filter({hasText:'四个节点'}).waitFor()
  assert.deepEqual(await numbers(),['6','1'])
  assert.deepEqual(problems,[])
  console.log('PASS  Static home, cover image, #13428 repair, reset, both deep links, CSV round trip without POST or external requests.')
}finally{
  if(problems.length)console.error(problems)
  await browser?.close()
  await server?.close()
}
