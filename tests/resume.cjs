// Run with Playwright, Chromium and Python 3 against a deployed FileTrans origin.
const {chromium}=require('playwright-core')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const {execFileSync}=require('node:child_process')
const {randomBytes,createHash}=require('node:crypto')
const origin=process.env.FILETRANS_URL||'https://filetrans.ai.syspage.ru'

async function test(){
 const browser=await chromium.launch()
 const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'ft-resume-'))
 const payload=randomBytes(36*1024**2+321)
 const source=path.join(dir,'source.bin')
 fs.writeFileSync(source,payload)
 const a=await browser.newPage(), r=await browser.newPage()
 try{
  for(const p of [a,r]){
   p.setDefaultTimeout(30000)
   p.on('pageerror',console.error)
   await p.addInitScript(()=>{
    delete window.showSaveFilePicker
    window.showDirectoryPicker=()=>navigator.storage.getDirectory()
    window.WebSocket=class extends WebSocket{
     constructor(...args){super(...args);window.link=this}
    }
    window.interrupt=threshold=>{
     const bar=document.querySelector('progress')
     const observer=new MutationObserver(()=>{
      if(bar.value<threshold)return
      observer.disconnect()
      window.cutAt=bar.value
      window.link.close()
     })
     observer.observe(bar,{attributes:true})
    }
   })
  }
  await a.goto(origin)
  await a.setInputFiles('#input',source)
  await a.click('#create')
  await a.waitForSelector('#url')
  await r.goto(a.url())
  await r.waitForSelector('#zip')
  for(const [name,selector] of [['file','.row button'],['archive','#zip'],['directory','#saveFolder']]){
   const download=name==='directory'?null:r.waitForEvent('download')
   await r.evaluate(()=>{window.cutAt=0;window.interrupt(.12)})
   await a.evaluate(()=>{window.cutAt=0;window.interrupt(.65)})
   await r.click(selector)
   for(const p of [r,a]){
    await p.waitForFunction(()=>window.cutAt>0)
    await p.getByText('Пауза · ждём соединения',{exact:true}).waitFor()
    assert.ok(await p.evaluate(()=>document.querySelector('progress').value>=window.cutAt))
   }
   await a.getByText('Передано',{exact:true}).waitFor()
   await r.getByText('Принято',{exact:true}).waitFor()
   if(download){
    const file=await (await download).path()
    if(name==='file')assert.ok(fs.readFileSync(file).equals(payload))
    else execFileSync('python3',['-c',`
import sys, zipfile
with zipfile.ZipFile(sys.argv[1]) as z:
 assert z.read("source.bin")==open(sys.argv[2],"rb").read()
`,file,source])
   }else{
    const digest=await r.evaluate(async()=>{
     const root=await navigator.storage.getDirectory()
     const folder=await root.getDirectoryHandle('FileTrans')
     const file=await (await folder.getFileHandle('source.bin')).getFile()
     return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer())))
    })
    assert.deepEqual(digest,Array.from(createHash('sha256').update(payload).digest()))
   }
   console.log(name,'resumed twice; content verified')
  }
 }catch(error){
  for(const p of [a,r])console.log(await p.innerText('#status'),await p.innerText('#progress'))
  throw error
 }finally{
  await browser.close()
  fs.unlinkSync(source)
  fs.rmdirSync(dir)
 }
}
test().catch(error=>{console.error(error);process.exitCode=1})
