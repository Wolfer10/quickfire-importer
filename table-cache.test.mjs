import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {createTableCache} from './table-cache.mjs'
const input={table:'city',cacheVersion:randomUUID()}
test('table cache separates admins, tables and refreshes and expires in one minute',async()=>{
 let calls=0,time=0
 const cache=createTableCache(async()=>({n:++calls}),()=>time)
 const get=(params=input,admin='a')=>cache.read(params,admin)
 assert.equal((await get()).cache.hit,false)
 assert.equal((await get()).cache.hit,true)
 assert.equal((await get(input,'b')).n,2)
 assert.equal((await get({...input,table:undefined})).n,3)
 assert.equal((await get({...input,cacheVersion:randomUUID()})).n,4)
 time=60000
 assert.equal((await get()).n,5)
 cache.clear()
 assert.equal((await get()).n,6)
})
test('concurrent reads share work and late results cannot refill an invalidated cache',async()=>{
 let calls=0,release
 const cache=createTableCache(async()=>{
  const n=++calls
  if(n===1)await new Promise(resolve=>{release=resolve})
  if(n===2)throw Error('offline')
  return {n}
 })
 const get=()=>cache.read(input,'a')
 const first=get(),second=get()
 await Promise.resolve()
 cache.clear()
 await assert.rejects(get(),/offline/)
 assert.equal((await get()).n,3)
 release()
 assert.equal((await first).n,1)
 assert.equal((await second).n,1)
 assert.equal((await get()).n,3)
})
