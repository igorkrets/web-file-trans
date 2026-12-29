import test from 'node:test'
import assert from 'node:assert/strict'
import {allocatePaths,collect,validPath,zipItem,readZip} from '../public/folders.js'

test('paths stay relative and collisions are resolved',()=>{
 for(const bad of ['../test','/a','a/../b','a//b','C:/test','a\\b','con.txt'])assert.equal(validPath(bad),false)
 const entries=allocatePaths([{path:'dir/a'}],[{path:'dir/a'},{path:'dir/b'},{path:'dir/A'}])
 assert.deepEqual(entries.map(e=>e.path),['dir (2)/a','dir (2)/b','dir (2)/A (2)'])
})

test('drag traversal reads every batch and includes empty directories',async()=>{
 const folder=(name,groups)=>({name,isDirectory:true,createReader:()=>({readEntries:ok=>ok(groups.shift()||[])})})
 const file=name=>({name,isFile:true,file:ok=>ok(new File(['x'],name))})
 const entries=await collect([folder('dir',[[file('a')],[file('b'),folder('empty',[])]])],3)
 assert.deepEqual(entries.map(e=>e.path),['dir/a','dir/b','dir/empty'])
 await assert.rejects(collect([file('a'),file('b')],1))
})

test('STORE stream matches predicted length at arbitrary frame boundaries',async()=>{
 const item=zipItem([{path:'папка/a',file:new File(['hello'],'a')},{path:'empty',dir:true}],'test')
 const j={reader:item.open()},parts=[]
 for(let i=0;i<item.size;i+=17)parts.push(await readZip(j,Math.min(17,item.size-i)))
 assert.equal((await j.reader.read()).done,true)
 assert.equal(j.tail.length,0)
 const bytes=Buffer.concat(parts)
 assert.equal(bytes.readUInt32LE(0),0x04034b50)
 assert.equal(bytes.readUInt16LE(8),0)
 assert.equal(bytes.readUInt32LE(bytes.length-22),0x06054b50)
 assert.equal(bytes.readUInt16LE(bytes.length-12),2)
 assert.ok(bytes.includes('папка/a'))
 assert.ok(bytes.includes('empty/'))
 assert.ok(bytes.includes('hello'))
})
