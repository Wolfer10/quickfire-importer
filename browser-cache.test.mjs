import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {runInNewContext} from 'node:vm'

const shell=await readFile(new URL('./shell.js',import.meta.url),'utf8')
function setup(){
 let now=1000,version='v1',admin='a',calls=0
 const window={}
 const sessionStorage=Object.create({
  getItem(key){return this[key]},
  setItem(key,value){this[key]=value},
  removeItem(key){delete this[key]}
 })
 const header={querySelectorAll:()=>[],querySelector:()=>({})}
 const document={querySelector:()=>header,addEventListener(){}}
 runInNewContext(shell,{window,sessionStorage,document,location:{pathname:'/'},Date:{now:()=>now}})
 window.tableVersion=()=>version
 window.tableAdmin=async()=>admin
 const reader=()=>window.createTableReader(async table=>({table,n:++calls,cache:{time:now}}))
 return {reader,advance:()=>now+=60000,switchUser:()=>admin='b',window}
}
test('table switches, concurrent requests and page navigation reuse reads until expiry',async()=>{
 const {reader,advance,switchUser}=setup()
 const read=reader()
 const [a,b]=await Promise.all([read('city','v1'),read('city','v1')])
 assert.equal(a.n,b.n)
 assert.equal((await read(undefined,'v1')).n,2)
 assert.equal((await read('city','v1')).cache.hit,true)
 assert.equal((await reader()('city','v1')).n,1)
 advance()
 assert.equal((await read('city','v1')).n,3)
 switchUser()
 assert.equal((await read('city','v1')).n,4)
 assert.equal((await read('city','v2')).n,5)
})
test('failed reads retry and missing versions bypass caching',async()=>{
 const {window}=setup()
 let calls=0
 const read=window.createTableReader(async()=>{
  if(++calls===1)throw Error('offline')
  return {cache:{time:1000}}
 })
 await assert.rejects(read('city','v1'),/offline/)
 await read('city','v1')
 await read('city')
 await read('city')
 assert.equal(calls,4)
})
