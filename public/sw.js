// A download URL is single-use. Ask the page for data only as the browser reads it.
const streams=new Map()
self.addEventListener('install',()=>self.skipWaiting())
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()))
self.addEventListener('message',e=>{
 const {path,name,size}=e.data, port=e.ports[0]
 if(!path.startsWith('/save/'))return
 streams.set(path,{name,size,port})
 setTimeout(()=>streams.delete(path),30000)
 port.postMessage('ready')
})
self.addEventListener('fetch',e=>{
 const path=new URL(e.request.url).pathname
 if(!streams.has(path))return
 const {name,size,port}=streams.get(path)
 streams.delete(path)
 let resolve
 const body=new ReadableStream({
  start(controller){
   port.onmessage=({data})=>{
    if(data==='abort')controller.error(new Error('Interrupted'))
    else if(data==='end')controller.close()
    else controller.enqueue(new Uint8Array(data))
    resolve?.()
   }
  },
  pull(){return new Promise(done=>{resolve=done;port.postMessage('pull')})},
  cancel(){resolve?.();port.postMessage('cancel')}
 })
 e.respondWith(new Response(body,{headers:{
  'Content-Type':'application/octet-stream',
  'Content-Disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(name).replace(/'/g,'%27'),
  'Content-Length':String(size),'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'
 }}))
})
