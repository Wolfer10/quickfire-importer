import test from 'node:test'
import assert from 'node:assert/strict'
import {bulkEdit} from './bulk-edit.mjs'
import {run} from './scripts/quickfire.mjs'
const env={SUPABASE_SECRET_KEY:'test'}
const row={id:'Q1',title:'Red',en:'Red',hu:'',url:'https://en.wikipedia.org/wiki/Red'}
const edit={id:row.id,hu:'Piros'}
const draft={entity:'color',rows:[row],edits:[edit]}
const agent='agent:quickfire'

test('draft edits rerun duplicate checks and feed the CLI review without writing',async()=>{
 const api={agent:true,async post(route,input){
  if(route==='/search')return {rows:[row]}
  assert.equal(route,'/bulk-edit')
  return bulkEdit(route,input,agent,env,async(url,options)=>{
   assert.equal(options.method,undefined)
   return Response.json(url.includes('entity_type?')?[{id:1,type_key:'color'}]:
    url.endsWith('gt.0')?[{id:2,entity_type_id:1,name_hu:'Piros'}]:[])
  })
 }}
 const result=await run(api,'review',draft)
 assert.equal(result.duplicates[0].reason,'name')
 assert.equal(result.rows[0].hu,'Piros')
 assert.equal(result.editsApplied[0].before.hu,'')
 assert.equal(row.hu,'')
})
test('unknown, repeated, blank or unsafe edits fail before any request',async()=>{
 for(const edits of [[{id:'Q2',en:'Red'}],[edit,edit],[{id:'Q1',hu:' '}],[{...edit,stable_key:'X'}],[]])
  await assert.rejects(bulkEdit('/bulk-edit',{...draft,edits},agent,{},()=>assert.fail()),/edit|names|IDs|draft/i)
})
test('saved edits use separate approval, bound to the current user, inaccessible to agents',async()=>{
 const code='f'.repeat(64)
 const api={agent:true,post:(route,input)=>bulkEdit(route,input,api.agent?agent:'admin',env,async(url,options)=>{
  assert.ok(url.endsWith('/rpc/qf_bulk_names'))
  const body=JSON.parse(options.body)
  assert.equal(body.administrator,api.agent?agent:'admin')
  if(body.approval===null)return Response.json({reviewCode:code})
  assert.equal(body.approval,code)
  return Response.json({count:1})
 })}
 assert.equal((await run(api,'edit-review',draft)).reviewCode,undefined)
 await assert.rejects(run(api,'edit-confirm',draft,code),/administrator/i)
 await assert.rejects(bulkEdit('/bulk-edit/confirm',{...draft,reviewCode:code},agent),/administrator/)
 api.agent=false
 assert.equal((await run(api,'edit-review',draft)).reviewCode,code)
 assert.deepEqual(await run(api,'edit-confirm',draft,code),{count:1})
})

test('only saved edits accept validated alias additions',async()=>{
 const call=(addAliases,route='/bulk-edit/preview')=>bulkEdit(route,{...draft,edits:[{id:'Q1',addAliases}]},agent,env,async(url,options)=>{
  assert.deepEqual(JSON.parse(options.body).edits,[{id:'Q1',addAliases:['szibériai']}])
  return Response.json({changes:[]})
 })
 assert.deepEqual(await call([' szibériai ']),{changes:[]})
 for(const value of [[],null,'cat',[' '],[2],['a'.repeat(513)],Array(51).fill('x')])
  await assert.rejects(call(value),/aliases|names/)
 await assert.rejects(call(['cat'],'/bulk-edit'),/Draft/)
 const reviewCode='a'.repeat(64)
 const aliasBatch={...draft,edits:[{id:'Q1',addAliases:['cica']}]}
 const request=async(url,options)=>Response.json(JSON.parse(options.body).approval?{count:1}:{reviewCode})
 assert.equal((await bulkEdit('/bulk-edit/preview',aliasBatch,agent,env,request)).reviewCode,reviewCode)
 assert.equal((await bulkEdit('/bulk-edit/confirm',{...aliasBatch,reviewCode},agent,env,request)).count,1)
})
