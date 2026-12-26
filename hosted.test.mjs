import test from 'node:test'
import assert from 'node:assert/strict'
import handler from './hosted.mjs'
import {tableView} from './tables.mjs'
test('hosted API denies untrusted origins, anonymous reads and CSV writes',async t=>{
 const origin='https://example.github.io'
 process.env.PAGES_ORIGIN=origin

 async function call(site,auth,route){
   const res={setHeader(){},status(code){this.code=code;return this},json(){return this.code}}
   return handler({method:'POST',headers:{origin:site,authorization:auth},body:{route,input:{}}},res)
 }
 const token='Bearer mock'
 const user={email:'test@example.com',email_confirmed_at:'confirmed',identities:[]}
 delete process.env.SUPABASE_SECRET_KEY
 t.mock.method(globalThis,'fetch',async()=>Response.json(user))
 assert.equal(await call('https://other.invalid',token,'/tables'),403)
 assert.equal(await call(origin,'','/database'),401)
 assert.equal(await call(origin,token,'/tables'),403)
 user.identities.push({provider:'google',identity_data:{email:user.email,email_verified:true}})
 user.user_metadata={quickfire_role:'admin'}
 assert.equal(await call(origin,token,'/tables'),403)
 user.app_metadata={quickfire_role:'viewer'}
 assert.equal(await call(origin,token,'/tables'),403)
 for(const route of ['/history','/unlogged','/review-reversal','/revert']){
  assert.equal(await call(origin,'',route),401)
  assert.equal(await call(origin,token,route),403)
 }
 user.app_metadata.quickfire_role='admin'
 assert.equal(await call(origin,token,'/tables'),503)
 user.app_metadata.quickfire_role=null
 assert.equal(await call(origin,token,'/tables'),403)
 user.app_metadata.quickfire_role='admin'
 assert.equal(await call(origin,token,'/import'),404)
 delete process.env.SUPABASE_SECRET_KEY
 assert.equal(await call(origin,token,'/database'),503)
})
test('live table access uses an allowlist and needs no snapshot',async()=>{
 const env={SUPABASE_SECRET_KEY:'test'}
 await assert.rejects(tableView('../unknown',env),/Unknown/)
 const data=await tableView('actor',env,async()=>Response.json([{item_id:12}],{headers:{'content-range':'0-0/1'}}))
 assert.equal(data.rows[0][0],12)
})

test('dynamic tables use the current catalog and preserve mapped column labels and typed values',async()=>{
 const env={SUPABASE_SECRET_KEY:'test'}
 const catalog={
  tables:{city:{item_id:'bigint',county:'text','bad,select':'text'},private_notes:{secret:'text'}},
  saved:{
   'city:wikipedia:Vármegye':{field:'Vármegye',mode:'column',name:'county'},
   'city:wikipedia:Alias':{field:'Alias',mode:'attribute',name:'county'},
   'actor:wikipedia:Other':{field:'Other',mode:'column',name:'county'}
  }
 }
 const request=async url=>{
  if(String(url).endsWith('/qf_catalog'))return Response.json(catalog)
  assert.equal(url.pathname,'/rest/v1/city')
  const fields=url.searchParams.get('select')
  assert.equal(fields,catalog.tables.city.postal_code?'item_id,county,postal_code':'item_id,county')
  return Response.json([{item_id:12,county:'Baranya',postal_code:'0123'}],{headers:{'content-range':'0-0/1'}})
 }
 const city=await tableView('city',env,request)
 assert.deepEqual(city.columns,['item_id','county'])
 assert.deepEqual(city.rows,[[12,'Baranya']])
 assert.deepEqual(city.sources.county,[{field:'Vármegye',provider:'wikipedia'}])
 catalog.tables.city.postal_code='text'
 const refreshed=await tableView('city',env,request)
 assert.equal(refreshed.types.postal_code,'text')
 assert.deepEqual(refreshed.rows,[[12,'Baranya','0123']])
 await assert.rejects(tableView('private_notes',env,request),/Unknown/)
})

test('an empty answer bank still lists authorized lookup tables and exposes their headers',async()=>{
 const env={SUPABASE_SECRET_KEY:'test'}
 const request=async url=>{
  if(String(url).endsWith('/qf_catalog'))return Response.json({
   tables:{qf_ref_county:{label:'text',id:'bigint'},admin_keys:{id:'integer'}}
  })
  if(url.pathname.endsWith('/quiz_item'))assert.equal(url.searchParams.get('select'),'id,name_hu,name_en,stable_key')
  else assert.equal(url.pathname,'/rest/v1/qf_ref_county')
  return Response.json([])
 }
 const menu=await tableView(undefined,env,request)
 assert.deepEqual(menu.names,[])
 assert.equal(menu.counts.some(([name])=>name==='qf_ref_county'),true)
 assert.equal(menu.counts.some(([name])=>name==='admin_keys'),false)
 assert.deepEqual((await tableView('qf_ref_county',env,request)).columns,['id','label'])
 await assert.rejects(tableView('qf_ref_unregistered',env,request),/Unknown/)
})

test('table verification returns the stable key and rejects incomplete live reads',async()=>{
 const env={SUPABASE_SECRET_KEY:'test'}
 const request=async url=>{
  if(String(url).endsWith('/qf_catalog'))return Response.json({tables:{}})
  if(url.pathname.endsWith('/quiz_item')){
   return Response.json([{id:12,name_hu:'Pécs',name_en:'Pécs',stable_key:'WP-Q714'}],{headers:{'content-range':'0-0/1'}})
  }
  if(url.searchParams.get('offset')==='0')return Response.json([{item_id:12}],{headers:{'content-range':'0-0/2'}})
  return Response.json([],{headers:{'content-range':'*/2'}})
 }
 assert.deepEqual((await tableView(undefined,env,request)).names,[[12,'Pécs','Pécs','WP-Q714']])
 await assert.rejects(tableView('city',env,request),/incomplete/)
})
