import {schemaRPC} from './imports.mjs'
import schema from './schema.mjs'
import {readFile} from 'node:fs/promises'
import {dashboard} from './dashboard.mjs'
let snapshot
export async function tableView(table,env=process.env,request=fetch){
 if(table!==undefined&&(typeof table!=='string'||(!Object.hasOwn(schema,table)&&!/^qf_ref_[a-z0-9_]+$/.test(table))))throw Error('Unknown quiz table')
 const key=env.SUPABASE_SECRET_KEY||env.SUPABASE_SERVICE_ROLE_KEY
 if(!key)snapshot??=JSON.parse(await readFile(new URL('tables-snapshot.json',import.meta.url),'utf8'))
 const {tables,date}=key?{tables:Object.fromEntries(Object.entries(schema).map(([name,columns])=>[name,{columns}]))}:snapshot
 if(key){
  const catalog=await schemaRPC('qf_catalog',{},env,request)
  for(const [name,fields] of Object.entries(catalog?.tables||{})){
   if(Object.hasOwn(tables,name)||/^qf_ref_[a-z0-9_]+$/.test(name))
    tables[name]={columns:[...new Set([...(tables[name]?.columns||[]),...Object.keys(fields)])]}
  }
 }
 if(table===undefined){
   const names=key?(await dashboard(env,request)).rows.map(([id,hu,en])=>[id,hu,en]):
     tables.quiz_item.rows.map(row=>[row[0],row[3],row[4]])
   return {date,live:!!key,names,counts:Object.entries(tables).map(([name,t])=>[name,t.rows?.length??null])}
 }
 if(typeof table!=='string'||!Object.hasOwn(tables,table))throw Error('Unknown quiz table')
 if(!key)return tables[table]
 const {columns}=tables[table],rows=[]
 const headers={apikey:key,Prefer:'count=exact'}
 if(!key.startsWith('sb_secret_'))headers.Authorization='Bearer '+key
 for(;;){
   const url=new URL('https://yspgqxdtgcrtfyzgbxxq.supabase.co/rest/v1/'+table)
   url.search=new URLSearchParams({select:columns.join(','),order:columns.slice(0,3).join(','),limit:500,offset:rows.length})
   const response=await request(url,{headers,signal:AbortSignal.timeout(15000),redirect:'error'})
   if(!response.ok)throw Error('Cannot read this table ('+response.status+').')
   const batch=await response.json()
   for(const record of batch)rows.push(columns.map(k=>record[k]))
   if(!batch.length||rows.length>=Number(response.headers.get('content-range')?.split('/')[1]))break
 }
 return {columns,rows}
}
