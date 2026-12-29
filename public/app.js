import {allocatePaths,collect,maxEntries,validPath,zipItem,readZip,newFolder,destination} from './folders.js'
import {icon} from './visual.js'
const $=id=>document.getElementById(id)
const drop=$('drop'), create=$('create'), status=$('status'), dialog=document.querySelector('dialog')
const random=n=>crypto.getRandomValues(new Uint8Array(n))
const hex=bytes=>Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('')
const encode=s=>new TextEncoder().encode(s)
const limit=50*1024**3, chunk=1024**2
let id=location.pathname.split('/')[2], secret=location.hash.slice(1)
let ws,key,owner=true,online=false,items=[],job,toastTimer,stopped=false,token,invite
function toast(text){
 const el=document.querySelector('output')
 el.textContent=text;el.hidden=false
 clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.hidden=true,4500)
}
$('help').onclick=()=>dialog.showModal()
$('close').onclick=()=>dialog.close()
$('copy').onclick=async()=>{
 try{await navigator.clipboard.writeText($('url').value);toast('Ссылка скопирована')}
 catch{$('url').select();toast('Скопируйте выделенную ссылку')}
}
$('url').onclick=()=>$('url').select()
const network=()=>$('network').textContent=navigator.onLine?'В сети':'Нет сети'
window.ononline=window.onoffline=network
network()
window.onbeforeunload=e=>{
 if(job?.writer||owner&&id&&items.length){e.preventDefault();e.returnValue=true}
}
$('cancel').onclick=()=>fail()
function size(n){
 const i=Math.min(3,Math.max(0,Math.floor(Math.log2(n||1)/10)))
 return (n/1024**i).toLocaleString('ru',{maximumFractionDigits:2})+' '+['Б','КБ','МБ','ГБ'][i]
}
let archive,reading=false,batch,visible=100,pending=[]
function fromFiles(files){
 return Array.from(files,file=>({file,path:file.webkitRelativePath||file.name}))
}
async function add(load){
 if(!owner||reading||job?.item.zip)return
 reading=true;render()
 try{
  const entries=await load()
  if(!entries.length)throw Error('Не найдено файлов. Попробуйте перетащить папку.')
  if(items.length+entries.length>maxEntries)throw Error('В канале может быть до 5 000 объектов')
  if(entries.some(e=>e.file?.size>limit))throw Error('Набор не добавлен. Размер одного файла ограничен 50 ГБ')
  const added=allocatePaths(items,entries)
  if(added.some((e,i)=>e.path!==entries[i].path))toast('Повторяющиеся или недопустимые имена изменены')
  items.push(...added.map(entry=>({...entry,id:hex(random(12))})))
  publish()
 }catch(e){toast(e.name==='Error'?e.message:'Не удалось прочитать папку. Проверьте права доступа.')}
 finally{reading=false;render()}
}
drop.onclick=e=>{
 if(!reading&&!job?.item.zip)$(e.target.closest('#folder')?'folderInput':'input').click()
}
for(const input of [$('input'),$('folderInput')]){
 input.onchange=()=>{
  const files=fromFiles(input.files)
  input.value=''
  add(()=>files)
 }
}
window.ondragover=e=>{e.preventDefault();drop.classList.add('over')}
window.ondragleave=()=>drop.classList.remove('over')
window.ondrop=e=>{
 e.preventDefault();window.ondragleave()
 const list=Array.from(e.dataTransfer.items).filter(i=>i.kind==='file')
 const entries=list.map(i=>i.webkitGetAsEntry?.())
 const files=fromFiles(e.dataTransfer.files)
 add(()=>entries.length&&entries.every(Boolean)?collect(entries,maxEntries-items.length):files)
}
function render(){
 const busy=!!job||!!batch
 $('cancel').hidden=!busy
 $('downloads').hidden=owner||!online||!items.length||busy
 $('zip').hidden=!archive
 $('saveFolder').hidden=!window.showDirectoryPicker
 $('summary').hidden=!items.length&&!reading
 $('summary').textContent=reading?'Читаем папку…':'Объектов: '+items.length+' · '+size(items.reduce((n,x)=>n+x.size,0))
 drop.classList.toggle('compact',!!items.length)
 $('files').replaceChildren(...items.slice(0,visible).map(item=>{
  const row=document.createElement('div')
  row.className='row'
  row.innerHTML='<i>'+icon('file')+'</i><div><strong></strong><small></small></div><button></button>'
  row.querySelector('strong').textContent=row.title=item.path
  row.querySelector('small').textContent=item.dir?'Пустая папка':size(item.size)
  const btn=row.querySelector('button')
  btn.innerHTML=owner?icon('x'):icon('down')+'Скачать'
  btn.hidden=!owner&&item.dir
  btn.setAttribute('aria-label',owner?'Убрать файл':'Скачать')
  btn.disabled=owner?reading||!!job?.item.zip||job?.item===item:busy||!online
  btn.onclick=()=>{
   if(!owner)return download(item)
   items=items.filter(x=>x!==item);render();publish()
  }
  return row
 }))
 if(items.length>visible){
  const more=document.createElement('button')
  more.id='more';more.textContent='Показать ещё'
  more.onclick=()=>{visible+=100;render()}
  $('files').append(more)
 }
 if(id&&online)status.textContent=owner?'Получатель подключён':items.length?'Файлы для скачивания':'Ожидаем файлы'
}
function publish(changed=true){
 if(!owner)return
 if(changed)archive=null
 if(!online)return
 if(items.length&&!archive)archive=zipItem(items,hex(random(12)))
 // Keep each encrypted manifest page below the WebSocket frame limit.
 const list=items.map(({path,size,id,dir})=>({path,size,id,dir}))
 let offset=0
 while(list.length-offset>100){
  send({page:list.slice(offset,offset+100)})
  offset+=100
 }
 send({list:list.slice(offset),archive})
}
$('zip').onclick=()=>download(archive)
$('saveFolder').onclick=async()=>{
 const group=batch={entries:items.slice(),index:0}
 render()
 try{
  const parent=await showDirectoryPicker({mode:'readwrite'})
  if(batch!==group)return
  group.root=await newFolder(parent)
  await nextFile(group)
 }catch(e){
  if(batch===group)fail(false)
  if(e.name!=='AbortError')toast('Не удалось сохранить папку')
 }
}
async function nextFile(group){
 while(batch===group&&group.index<group.entries.length){
  const item=group.entries[group.index++]
  const writer=await destination(group.root,item)
  if(!writer)continue
  if(batch!==group)return writer.abort()
  const j=begin(item,hex(random(16)))
  j.writer=writer
  if(online)send({get:item.id,request:j.request})
  return
 }
 if(batch===group){batch=null;render();toast('Все файлы сохранены в папку '+group.root.name)}
}
function errorPage(message){
 stopped=true;online=false
 if(job||batch)fail(false)
 items=[];render()
 $('session').hidden=create.hidden=drop.hidden=$('progress').hidden=true
 $('title').textContent='Канал недоступен'
 $('intro').textContent=message
 $('new').hidden=false
}
async function init(){
 if(id&&!/^[a-f0-9]{64}$/.test(secret))return errorPage('Нужна полная ссылка с ключом после #')
 try{
  secret=secret||hex(random(32))
  token=id&&localStorage.getItem('ft:'+id)||hex(random(32))
  localStorage.setItem('ft:'+(id||'test'),token)
  localStorage.removeItem('ft:test')
  invite=hex(await crypto.subtle.digest('SHA-256',encode('access:'+secret)))
  key=await crypto.subtle.importKey('raw',Uint8Array.from(secret.match(/../g),s=>parseInt(s,16)),'AES-GCM',false,['encrypt','decrypt'])
  connect()
 }catch{errorPage('Разрешите хранение данных сайта и откройте ссылку в современном браузере')}
}
create.onclick=()=>{create.disabled=true;init()}
if(id){
 create.hidden=drop.hidden=true
 $('title').textContent='Подключение…'
 $('intro').textContent='Проверяем доступ к каналу'
 init()
}
let incoming=Promise.resolve(),generation=0,joined=false,attempt=0,lastDone
function connect(){
 const sock=ws=new WebSocket('wss://'+location.host+'/socket')
 sock.binaryType='arraybuffer'
 let probe=Date.now(),authenticated=false
 const timer=setInterval(()=>{
  if(probe&&Date.now()-probe>45000){disconnect();return}
  if(authenticated&&!probe&&sock.readyState===1){
   probe=Date.now()
   sock.send('ping')
  }
 },12000)
 sock.onopen=()=>sock.send(JSON.stringify({id,token,invite,create:!id}))
 sock.onmessage=e=>{
  probe=0
  incoming=incoming.then(async()=>{
   if(ws!==sock||sock.readyState!==1)return
   if(typeof e.data==='string'){
    const msg=JSON.parse(e.data)
    if(msg.pong)return
    if(msg.id)authenticated=true
    return control(msg)
   }
   const data=await decrypt(e.data)
   if(ws===sock&&sock.readyState===1)await receive(data)
  }).catch(()=>{fail();toast('Не удалось проверить или записать данные')})
 }
 function disconnect(){
  clearInterval(timer)
  if(ws!==sock)return
  ws=null
  sock.close()
  if(stopped)return
  offline()
  if(!id){create.disabled=false;toast('Нет связи с сервером. Попробуйте ещё раз');return}
  status.textContent='Восстанавливаем соединение…'
  setTimeout(connect,Math.min(10000,1000*2**attempt++))
 }
 sock.onclose=disconnect
}
function control(msg){
 // A broken TCP session may still occupy our slot until the relay heartbeat expires.
 if(msg.error==='duplicate'&&joined){ws.close();return}
 if(msg.error)return errorPage({
  duplicate:'Канал уже открыт в другой вкладке.',
  locked:'Канал уже закреплён за другим получателем.',
  expired:'Ссылка истекла или канал не существует.',
  invalid:'Проверьте ссылку и ключ шифрования.',
  busy:'Сервис занят. Повторите попытку позже.'
 }[msg.error])
 if(msg.id){
  joined=true;attempt=0
  id=msg.id;owner=msg.role===0
  localStorage.setItem('ft:'+id,token)
  history.replaceState(null,'','/trans/'+id+'#'+secret)
  $('url').value=location.href
  $('session').hidden=false;create.hidden=true
  $('share').hidden=drop.hidden=!owner
  $('title').textContent=owner?'Канал создан':'Приём файлов'
  $('intro').textContent=owner?'Отправьте ссылку одному получателю':'Этот канал закреплён за вашим браузером'
  $('expiry').textContent='До '+new Date(msg.expires*1000).toLocaleString('ru',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})
  offline()
  if(!owner&&navigator.serviceWorker)navigator.serviceWorker.register('/sw.js').catch(()=>{})
 }else if(msg.online){
  online=true;render()
  if(owner)publish(false)
  else {
   const active=job?.writer?job:null
   send({sync:true,request:active?.request,get:active?.item.id,offset:active?.bytes,completed:lastDone})
  }
 }else offline()
}
function offline(){
 online=false;generation++
 pending=[]
 if(job){
  job.paused=true
  $('direction').textContent='Пауза · ждём соединения'
  $('speed').textContent='0 Б/с'
 }
 if(!owner&&!job&&!batch){items=[];archive=null}
 status.textContent=owner?'Ожидаем получателя':'Ожидаем отправителя'
 render()
}

// Ordered authenticated messages. Binary frames bind each chunk to its request and offset.
let outgoing=Promise.resolve()
function send(message){
 const socket=ws,epoch=generation,iv=random(12)
 const bytes=message instanceof Uint8Array?message:encode(JSON.stringify(message))
 const encrypted=crypto.subtle.encrypt({name:'AES-GCM',iv},key,bytes)
 outgoing=outgoing.then(async()=>{
  const body=new Uint8Array(await encrypted)
  const packet=new Uint8Array(12+body.length)
  packet.set(iv);packet.set(body,12)
  if(online&&epoch===generation&&socket===ws&&socket.readyState===1)socket.send(packet)
 }).catch(()=>socket.close())
 return outgoing
}
async function decrypt(packet){
 return new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:new Uint8Array(packet,0,12)},key,new Uint8Array(packet,12)))
}
function begin(item,request){
 job={item,request,bytes:0,sent:0,frames:new Map(),paused:!online}
 showTransfer()
 update(0);render()
 return job
}
function showTransfer(){
 const {item}=job
 job.paused=!online;job.time=performance.now();job.last=job.bytes
 $('progress').hidden=false
 $('direction').textContent=(owner?'Отдача':'Приём')+(item.zip?' ZIP':batch?' · '+batch.index+' из '+batch.entries.length:'')
 if(!online)$('direction').textContent='Пауза · ждём соединения'
 $('speed').textContent='0 Б/с'
}
function update(bytes,end=false){
 const j=job, total=j.item.size, now=performance.now()
 j.bytes=bytes
 if(!j.paused&&(now-j.time>350||(end&&j.last===0))){
  $('speed').textContent=size((bytes-j.last)*1000/Math.max(1,now-j.time))+'/с'
  j.last=bytes;j.time=now
 }
 const fraction=end?1:bytes/(total||1)
 document.querySelector('progress').value=fraction
 $('percent').textContent=Math.floor(100*fraction)+'%'
 $('volume').textContent=size(bytes)+' из '+size(total)
 if(end){
  $('direction').textContent=owner?'Передано':'Принято'
  job=null;render()
 }
}
function fail(notify=true){
 batch=null
 if(!job){$('direction').textContent='Передача прервана';render();return}
 const j=job;job=null
 if(notify&&online)send({request:j.request,cancel:true})
 j.reader?.cancel().catch(()=>{})
 j.writer?.abort().catch(()=>{})
 $('direction').textContent='Передача прервана'
 render()
}
async function download(item){
 const j=begin(item,hex(random(16)))
 try{
  if(window.showSaveFilePicker){
   const handle=await showSaveFilePicker({suggestedName:item.name})
   j.writer=await handle.createWritable()
  }else j.writer=await streamDownload(item)
  if(job!==j)return j.writer.abort()
  if(online&&j.paused)showTransfer()
  if(online)send({get:item.id,request:j.request})
 }catch(e){
  if(job===j)fail(false)
  if(e.name!=='AbortError')toast('Не удалось начать загрузку. Попробуйте Chrome или Edge на компьютере.')
 }
}
async function streamDownload(item){
 const sw=(await timeout(navigator.serviceWorker.ready)).active
 if(!navigator.serviceWorker.controller){
  await timeout(new Promise(resolve=>navigator.serviceWorker.addEventListener('controllerchange',resolve,{once:true})))
 }
 const {port1:port,port2}=new MessageChannel(), path='/save/'+hex(random(16))
 let ready,pull,rejectPull
 const started=new Promise(resolve=>ready=resolve)
 function next(){
  pull=new Promise((resolve,reject)=>{
   port.onmessage=({data})=>{
    if(data==='ready')ready()
    if(data==='pull')resolve()
    if(data==='cancel')reject(new Error('cancel'))
   }
   rejectPull=reject
  })
  pull.catch(()=>{})
 }
 next()
 sw.postMessage({path,name:item.name,size:item.size},[port2])
 await timeout(started)
 const a=document.createElement('a')
 a.href=path;a.click()
 await timeout(pull)
 return {
  async write(bytes){await pull;next();port.postMessage(bytes.buffer,[bytes.buffer])},
  async close(){port.postMessage('end')},
  async abort(){rejectPull();port.postMessage('abort')}
 }
}
function timeout(operation){
 let timer
 const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),15000)})
 return Promise.race([operation,deadline]).finally(()=>clearTimeout(timer))
}
async function pump(j){
 if(j.running)return
 j.running=true
 try{
  while(job===j&&!j.paused&&j.sent-j.bytes<16*chunk&&j.sent<j.item.size){
   const start=j.sent
   const slice=j.reader?await readZip(j,Math.min(chunk,j.item.size-start)):
    await j.item.file.slice(start,start+chunk).arrayBuffer()
   if(job!==j)return
   if(!slice.byteLength)throw Error()
   const frame=new Uint8Array(37+slice.byteLength)
   frame.set(encode(j.request),1)
   new DataView(frame.buffer).setUint32(33,start/chunk)
   frame.set(new Uint8Array(slice),37)
   // The ZIP reader is forward-only. Keep just the unacknowledged window.
   j.frames.set(start,frame)
   j.sent+=slice.byteLength
   if(!j.paused)send(frame)
  }
  if(j.sent===j.item.size&&!j.finished&&job===j){
   if(j.reader&&(j.tail?.length||!(await j.reader.read()).done))throw Error('ZIP length mismatch')
   if(job!==j)return
   j.finished=true
   if(!j.paused)send({request:j.request,end:true})
  }
 }catch{if(job===j)fail()}finally{j.running=false}
}
function acknowledge(j,offset){
 if(!Number.isSafeInteger(offset)||offset<j.bytes||offset>j.sent||
    (offset!==j.item.size&&offset%chunk!==0))throw Error('Invalid offset')
 for(const start of j.frames.keys())if(start<offset)j.frames.delete(start)
 update(offset)
}
function synchronize(msg){
 const j=job
 if(j&&j.request!==msg.request){
  if(msg.completed===j.request&&j.finished)update(j.sent,true)
  else fail(false)
 }
 if(!msg.request)return
 if(!job){
  if(msg.offset!==0)return send({request:msg.request,cancel:true})
  send({request:msg.request,ready:true})
  return startSending(msg)
 }
 if(j.item.id!==msg.get)return fail()
 acknowledge(j,msg.offset)
 showTransfer()
 send({request:j.request,ready:true})
 for(const frame of j.frames.values())send(frame)
 if(j.finished)send({request:j.request,end:true})
 else pump(j)
}
function startSending(msg){
 const item=archive?.id===msg.get&&!reading?archive:items.find(i=>!i.dir&&i.id===msg.get)
 if(!item||job)return send({request:msg.request,cancel:true})
 const transfer=begin(item,msg.request)
 if(item.zip)transfer.reader=item.open()
 pump(transfer)
}
const decode=bytes=>new TextDecoder().decode(bytes)
async function receive(data){
 const j=job
 if(data[0]===0){
  if(owner||!j||j.paused||decode(data.subarray(1,33))!==j.request)return
  if(new DataView(data.buffer).getUint32(33)*chunk!==j.bytes||
     data.length-37!==Math.min(chunk,j.item.size-j.bytes))return fail()
  const count=j.bytes+data.length-37
  await j.writer.write(data.slice(37))
  if(j===job){update(count);if(online)send({request:j.request,ack:count})}
  return
 }
 const msg=JSON.parse(decode(data))
 if(!owner&&(msg.page||msg.list)){
  const page=msg.page||msg.list
  if(!Array.isArray(page)||pending.length+page.length>maxEntries)throw Error()
  for(const entry of page){
   const path=entry.path??entry.name
   if(!validPath(path)||!Number.isSafeInteger(entry.size)||entry.size<0||entry.size>limit)throw Error()
   pending.push({id:entry.id,path,name:path.split('/').pop(),size:entry.size,dir:!!entry.dir})
  }
  if(msg.page)return
  items=pending;pending=[]
  archive=msg.archive&&Number.isSafeInteger(msg.archive.size)&&msg.archive.size>0?
   {name:'FileTrans.zip',size:msg.archive.size,id:msg.archive.id,zip:true}:null
  render();return
 }
 if(owner&&msg.sync)return synchronize(msg)
 if(owner&&msg.get)return startSending(msg)
 if(!j||msg.request!==j.request)return
 if(msg.cancel)return fail(false)
 if(!owner&&msg.ready)return showTransfer()
 if(j.paused)return
 if(owner){
  if(msg.done&&j.sent===j.item.size)return update(j.sent,true)
  if(Number.isSafeInteger(msg.ack)&&msg.ack>j.bytes&&msg.ack<=j.sent){
   acknowledge(j,msg.ack);pump(j)
  }
 }else if(msg.end){
  if(j.bytes!==j.item.size)return fail()
  await j.writer.close()
  if(j===job){
   lastDone=j.request
   if(online)send({request:j.request,done:true})
   update(j.bytes,true)
   if(batch)await nextFile(batch)
  }
 }
}
