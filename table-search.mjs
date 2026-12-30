import {allowed,liveTables,rowsFor} from './tables.mjs'
import {ImportError,schemaRPC} from './imports.mjs'

import {fold,textMatcher} from './table-match.mjs'
const values=value=>Array.isArray(value)?value:[value]
const scalar=v=>typeof v==='string'?v.length<=200:typeof v==='boolean'||Number.isFinite(v)||v===null

export async function searchTable(input,env=process.env,request=fetch){
 if(!input||typeof input!=='object'||Array.isArray(input)||
    Object.keys(input).some(k=>!['table','search','filters','page','pageSize'].includes(k)))
   throw new ImportError('Expected table, optional search, filters, page and pageSize.')
 const {table,search='',filters={},page=1,pageSize=50}=input
 if(typeof table!=='string'||!allowed(table))throw new ImportError('Unknown quiz table.')
 if(typeof search!=='string'||search.length>200||!Number.isSafeInteger(page)||page<1||
    !Number.isInteger(pageSize)||pageSize<1||pageSize>100)throw new ImportError('Check search and pagination.')
 if(!filters||typeof filters!=='object'||Array.isArray(filters)||Object.keys(filters).length>16)
   throw new ImportError('Supply up to 16 column filters.')
 const key=env.SUPABASE_SECRET_KEY||env.SUPABASE_SERVICE_ROLE_KEY
 if(!key)throw Error('Live table search requires server credentials.')
 const meta=liveTables(await schemaRPC('qf_catalog',{},env,request))[table]
 if(!meta)throw new ImportError('Unknown quiz table.')
 const {columns}=meta
 const checks=Object.entries(filters).map(([field,value])=>{
   const options=values(value)
   if(!columns.includes(field)||!options.length||options.length>50||!options.every(scalar))
     throw new ImportError('Check filter column and values.')
   const normalize=v=>typeof v==='string'?fold(v):v
   const set=new Set(options.map(normalize))
   return row=>values(row[field]).some(v=>set.has(normalize(v)))
 })
 const matches=textMatcher(search, [...columns,'$linked'],({row,item},field)=>{
   if(field==='$linked')return Object.values(item??{}).flat().filter(v=>v!=null).map(fold)
   const value=row[field]
   return value==null?'':fold(typeof value==='object'?JSON.stringify(value):value)
 })
 const start=(page-1)*pageSize,rows=[]
 let total=0
 await rowsFor(table,columns,key,request,async batch=>{
   const candidates=batch.filter(row=>checks.every(check=>check(row)))
   const names=new Map()
   if(columns.includes('item_id')){
     const ids=[...new Set(candidates.map(r=>r.item_id).filter(id=>id!=null))]
     if(ids.some(id=>!/^\d+$/.test(String(id))))throw Error('Invalid item reference.')
     if(ids.length)await rowsFor('quiz_item',['id','name_hu','name_en','accepted_names'],key,request,
       items=>{for(const item of items)names.set(item.id,item)},ids)
   }
   for(const row of candidates){
     const item=names.get(row.item_id)
     if(!matches({row,item}))continue
     if(total++>=start&&rows.length<pageSize)rows.push(item?{row,item}:{row})
   }
 })
 return {table,columns,rows,page,pageSize,total,totalPages:Math.ceil(total/pageSize),hasMore:total>start+pageSize}
}
