import {tableView} from './tables.mjs'

// Per-process only. Authorization must run before every lookup.
export function createTableCache(load=tableView,clock=Date.now){
 const entries=new Map()
 const pending=new Map()
 const ttl=60000,limit=16*1024*1024
 let bytes=0
 function remove(key){
  bytes-=entries.get(key).size
  entries.delete(key)
 }
 function clear(){
  entries.clear()
  pending.clear()
  bytes=0
 }
 async function read({table,cacheVersion},admin){
  if(!admin||typeof cacheVersion!=='string'||!/^[a-f0-9-]{36}$/.test(cacheVersion)||
    (table!==undefined&&typeof table!=='string'))return load(table)
  const key=JSON.stringify([admin,cacheVersion,table])
  const now=clock()
  for(const [id,entry] of entries)if(now-entry.time>=ttl)remove(id)
  const hit=entries.get(key)
  if(hit){
   entries.delete(key)
   entries.set(key,hit)
   return {...hit.data,cache:{hit:true,time:hit.time}}
  }
  if(pending.has(key))return pending.get(key)
  const task=Promise.resolve().then(()=>load(table)).then(data=>{
   const time=clock()
   // A concurrent write may have invalidated this read while it was in flight.
   if(pending.get(key)===task){
    const size=Buffer.byteLength(JSON.stringify(data))
    if(size<=limit){
     while(entries.size>=32||bytes+size>limit)remove(entries.keys().next().value)
     entries.set(key,{data,size,time})
     bytes+=size
    }
   }
   return {...data,cache:{hit:false,time}}
  }).finally(()=>{
   if(pending.get(key)===task)pending.delete(key)
  })
  pending.set(key,task)
  return task
 }
 return {read,clear}
}
export const tableCache=createTableCache()
