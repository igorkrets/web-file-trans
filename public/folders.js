import {makeZip,predictLength} from './client-zip.js'

export const maxEntries=5000
const encoder=new TextEncoder()
const length=s=>encoder.encode(s).length
const taken=s=>s.normalize('NFC').toLowerCase()
const forbidden=/[\\/:*?"<>|\x00-\x1f\u202a-\u202e\u2066-\u2069]/g

function clean(part){
 let name=part.replace(forbidden,'_').replace(/[. ]+$/,'')||'_'
 if(/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name))name='_'+name
 return name
}

export function validPath(path){
 return typeof path==='string'&&length(path)<=4096&&path.split('/').every(p=>p&&clean(p)===p)
}

// Reserve each path component so a file cannot shadow a directory on extraction.
export function allocatePaths(existing,entries){
 const used=new Set()
 for(const {path} of existing){
  let base=''
  for(const part of path.split('/')){
   base+=part
   used.add(taken(base))
   base+='/'
  }
 }
 const dirs=new Map()
 return entries.map(entry=>{
  let path='',source=''
  const parts=entry.path.split('/')
  for(const [i,raw] of parts.entries()){
   source+=raw+'/'
   const directory=entry.dir||i<parts.length-1
   if(directory&&dirs.has(source)){path=dirs.get(source);continue}
   const part=clean(raw)
   const pos=directory||part.lastIndexOf('.')<=0?part.length:part.lastIndexOf('.')
   let name=part,n=1
   while(used.has(taken(path+name)))name=part.slice(0,pos)+' ('+(++n)+')'+part.slice(pos)
   path+=name
   used.add(taken(path))
   if(directory){dirs.set(source,path+'/');if(i<parts.length-1)path+='/'}
  }
  if(!validPath(path))throw Error('Слишком длинный путь к файлу')
  return {...entry,path,name:path.split('/').pop(),size:entry.file?.size??0}
 })
}

export async function collect(entries,remaining){
 const result=[]
 function append(entry){
  if(result.length>=remaining)throw Error('В канале может быть до '+maxEntries+' объектов')
  result.push(entry)
 }
 async function walk(entry,prefix){
  const path=prefix+entry.name
  if(entry.isFile){
   const file=await new Promise((ok,no)=>entry.file(ok,no))
   append({file,path})
  }else if(entry.isDirectory){
   const reader=entry.createReader()
   let empty=true
   for(;;){
    const group=await new Promise((ok,no)=>reader.readEntries(ok,no))
    if(!group.length)break
    empty=false
    for(const child of group)await walk(child,path+'/')
   }
   if(empty)append({path,dir:true})
  }else throw Error('Не удалось прочитать папку')
 }
 for(const entry of entries)await walk(entry,'')
 return result
}

export function zipItem(items,id){
 const entries=items.map(({path,file,dir})=>dir?{name:path+'/'}:{name:path,input:file})
 return {id,name:'FileTrans.zip',size:Number(predictLength(entries)),zip:true,
  open:()=>makeZip(entries,{compress:false}).getReader()}
}

// Repack the variable-sized ZIP output into the existing fixed-size encrypted frames.
export async function readZip(j,length){
 const bytes=new Uint8Array(length)
 let offset=0
 while(offset<length){
  if(!j.tail?.length){
   const {value,done}=await j.reader.read()
   if(done)throw Error('Incomplete ZIP')
   j.tail=value
  }
  const count=Math.min(length-offset,j.tail.length)
  bytes.set(j.tail.subarray(0,count),offset)
  offset+=count
  j.tail=j.tail.subarray(count)
 }
 return bytes
}

export async function newFolder(parent){
 for(let n=1;;n++){
  const name=n===1?'FileTrans':'FileTrans ('+n+')'
  try{await parent.getDirectoryHandle(name)}
  catch(e){
   if(e.name==='NotFoundError')return parent.getDirectoryHandle(name,{create:true})
   if(e.name!=='TypeMismatchError')throw e
  }
 }
}

export async function destination(root,item){
 if(!validPath(item.path))throw Error('Invalid path')
 const parts=item.path.split('/')
 const name=item.dir?null:parts.pop()
 for(const part of parts)root=await root.getDirectoryHandle(part,{create:true})
 if(name)return (await root.getFileHandle(name,{create:true})).createWritable()
}
