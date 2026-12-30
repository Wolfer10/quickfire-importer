import {schemaRPC} from './imports.mjs'
import schema from './schema.mjs'
import {readFile} from 'node:fs/promises'

const lookup=name=>/^qf_ref_[a-z][a-z0-9_]{0,39}$/.test(name)
export const allowed=name=>Object.hasOwn(schema,name)||lookup(name)

export function liveTables(catalog){
 const tables=Object.fromEntries(Object.entries(schema).map(([name,columns])=>[name,{columns}]))
 for(const [name,fields] of Object.entries(catalog?.tables||{})){
  if(!allowed(name))continue
  // Only simple identifiers can go into a PostgREST select expression.
  const columns=Object.keys(fields).filter(key=>/^[a-z][a-z0-9_]{0,62}$/.test(key))
  if(!columns.length)continue
  const baseline=schema[name]||['id','label']
  const types=Object.fromEntries(columns.map(key=>[key,fields[key]]))
  tables[name]={
   columns:[...baseline.filter(key=>Object.hasOwn(types,key)),...columns.filter(key=>!baseline.includes(key)).sort()],
   types,sources:Object.create(null)
  }
 }
 for(const [key,mapping] of Object.entries(catalog?.saved||{})){
  const [name,provider]=key.split(':')
  if(!Object.hasOwn(tables,name)||!tables[name].sources||!['column','lookup'].includes(mapping.mode))continue
  const column=mapping.name+(mapping.mode==='lookup'?'_id':'')
  if(!tables[name].columns.includes(column))continue
  const sources=tables[name].sources[column]??=[]
  sources.push({provider,field:mapping.field})
 }
 return tables
}

export async function rowsFor(table,columns,key,request,visit,ids){
 let offset=0
 const rows=[]
 let expected
 const headers={apikey:key,Prefer:'count=exact'}
 if(!key.startsWith('sb_secret_'))headers.Authorization='Bearer '+key
 for(;;){
   const url=new URL('https://yspgqxdtgcrtfyzgbxxq.supabase.co/rest/v1/'+table)
   url.search=new URLSearchParams({select:columns.join(','),order:columns.slice(0,3).join(','),limit:500,offset})
   if(ids)url.searchParams.set('id','in.('+ids.join(',')+')')
   const response=await request(url,{headers,signal:AbortSignal.timeout(15000),redirect:'error'})
   if(!response.ok)throw Error('Cannot read this table ('+response.status+').')
   const batch=await response.json()
   offset+=batch.length
   if(visit)await visit(batch)
   else for(const record of batch)rows.push(columns.map(k=>record[k]))
   const count=Number(response.headers.get('content-range')?.split('/')[1])
   if(Number.isFinite(count)){
    expected??=count
    if(count!==expected||offset>expected||(!batch.length&&offset<expected))
     throw Error('Row count changed or the response was incomplete. Refresh to reload.')
    if(offset===expected)break
   }
   if(!batch.length)break
 }
 if(expected!=null&&offset!==expected)throw Error('Incomplete table response. Refresh to reload.')
 return rows
}

export async function tableView(table,env=process.env,request=fetch){
 if(table!==undefined&&(typeof table!=='string'||!allowed(table)))throw Error('Unknown quiz table')
 const key=env.SUPABASE_SECRET_KEY||env.SUPABASE_SERVICE_ROLE_KEY
 const {tables,date}=key?{tables:liveTables(await schemaRPC('qf_catalog',{},env,request))}:
  JSON.parse(await readFile(new URL('tables-snapshot.json',import.meta.url),'utf8'))
 if(table===undefined){
  const names=key?await rowsFor('quiz_item',['id','name_hu','name_en','stable_key'],key,request):
   tables.quiz_item.rows.map(row=>[row[0],row[3],row[4],row[2]])
  const counts=Object.entries(tables).filter(([name])=>allowed(name)).map(([name,t])=>
   [name,name==='quiz_item'?names.length:t.rows?.length??null])
  return {date,live:!!key,names,counts}
 }
 if(!Object.hasOwn(tables,table))throw Error('Unknown quiz table')
 if(!key)return tables[table]
 const meta=tables[table]
 return {...meta,rows:await rowsFor(table,meta.columns,key,request)}
}
