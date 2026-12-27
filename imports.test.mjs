import test from 'node:test'
import assert from 'node:assert/strict'
import {wikipedia} from './wikipedia.mjs'
import {reviewImport,schemaRPC,historyRequest} from './imports.mjs'

const q='https://hu.wikipedia.org/wiki/Kategória:Magyar_színészek'
test('category URL, continuation and English title',async()=>{
 const result=await wikipedia({q,cursor:'abc'},async(url,options)=>{
  const params=new URL(url).searchParams
  assert.equal(options.redirect,'error')
  if(params.has('generator')){
   assert.equal(params.get('gcmcontinue'),'abc')
   assert.equal(params.get('gcmnamespace'),'0')
   return Response.json({query:{pages:[{ns:0,pageid:3,title:'Teszt',pageprops:{wikibase_item:'Q3'}}]},continue:{gcmcontinue:'next'}})
  }
  if(params.has('pageids'))return Response.json({query:{pages:[{pageid:3,langlinks:[{lang:'en',title:'Test'}]}]}})
  assert.equal(params.get('titles'),'Kategória:Magyar_színészek')
  return Response.json({query:{pages:[{ns:14,title:'Kategória:Magyar színészek'}]}})
 })
 assert.equal(result.next,'next')
 assert.deepEqual(result.rows,[{hu:'Teszt',en:'Test',title:'Teszt',id:'Q3',url:'https://hu.wikipedia.org/wiki/Teszt'}])
})
test('mobile article, missing translation and invalid domains',async()=>{
 const result=await wikipedia({q:'https://en.m.wikipedia.org/wiki/Test#section'},async()=>Response.json({query:{pages:[{ns:0,pageid:3,title:'Test'}]}}))
 assert.equal(result.rows[0].hu,'')
 assert.equal(result.rows[0].id,'wiki:en:3')
 await assert.rejects(wikipedia({q:'https://hu.wikipedia.org.example.org/wiki/Test'}),/URL/)
})
test('preview skips aliases and batch repeats, confirmation checks freshness and inserts only selected rows',async()=>{
 const writes=[],db=[{id:1,name_hu:'Existing',accepted_names:['Ábel']}]
 const request=async(url,options)=>{
  if(options.method==='POST'){
   assert.ok(url.endsWith('/qf_commit'))
   const args=JSON.parse(options.body)
   assert.equal(args.entity,'actor')
   assert.deepEqual(args.mappings,[])
   writes.push(args.records.map(r=>r.base))
   return Response.json({count:1,batch:'1'})
  }
  if(url.includes('entity_type?'))return Response.json([{id:7,type_key:'actor'}])
  return Response.json(url.endsWith('gt.0')?db:[])
 }
 const input={type:'7',source:'wikipedia',rows:['ÁBEL','Béla','Béla','Dóra'].map((title,i)=>({title,hu:title,en:'',id:'Q'+(i+1),url:'https://hu.wikipedia.org/wiki/'+i}))}
 const run=commit=>reviewImport(input,commit,{SUPABASE_SECRET_KEY:'test'},request)
 const result=await run(false)
 assert.deepEqual(result.fresh,[1,3])
 assert.equal(result.duplicates.length,2)
 Object.assign(input,{revision:result.revision,type:'7',selected:[0]})
 await assert.rejects(run(true),/Select/)
 assert.equal(writes.length,0)
 input.selected=[1]
 assert.deepEqual(await run(true),{count:1,batch:'1'})
 assert.equal(writes[0].length,1)
 assert.equal(writes[0][0].stable_key,'WP-Q2')
 assert.equal(writes[0][0].verification,'human_review')
 db.push({...writes[0][0],id:2})
 await assert.rejects(run(true),/changed/)
 assert.equal(writes.length,1)
})

test('list scan requests rendered article content and resolves only selected titles',async()=>{
 const q='https://hu.wikipedia.org/wiki/Magyarország_városai'
 const html='<table><tr><th>Város</th><th>Vármegye</th></tr></table>'
 const request=async url=>{
  const params=new URL(url).searchParams
  if(params.get('action')==='parse'){
   assert.equal(params.get('page'),'Magyarország_városai')
   assert.equal(params.get('prop'),'text')
   return Response.json({parse:{text:html}})
  }
  if(params.has('pageids'))return Response.json({query:{pages:[]}})
  assert.equal(params.get('titles'),'Szeged|Pécs')
  return Response.json({query:{pages:[{ns:0,title:'Szeged',pageid:1},{ns:0,title:'Pécs',pageid:2}]}})
 }
 assert.deepEqual(await wikipedia({q,scan:true},request),{html,origin:'https://hu.wikipedia.org'})
 const result=await wikipedia({q,titles:['Szeged','Pécs']},request)
 assert.deepEqual(result.rows.map(row=>row.hu),['Szeged','Pécs'])
 await assert.rejects(wikipedia({q,titles:['A|B']},request),/Invalid/)
 await assert.rejects(wikipedia({q,titles:Array(51).fill('X')},request),/Invalid/)
})

import {suggest,convert} from './mapping.mjs'
const catalog={tables:{city:{item_id:'bigint',latitude:'numeric'}},predicates:{population:'integer'},saved:{}}
test('physical columns are preferred over implicit facts, attributes and lookups',()=>{
 const field=name=>suggest(name,['123'],'city','wikipedia',catalog)
 assert.equal(field('Vármegye').mode,'column')
 assert.equal(field('Szélesség').type,'numeric')
 assert.equal(field('Népesség (2024)').mode,'column')
 assert.equal(field('Terület (km²)').name,'area_km2')
 const saved={'city:wikipedia:Vármegye':{mode:'attribute',name:'county',type:'text'}}
 assert.deepEqual(suggest('Vármegye',[],'city','wikipedia',{...catalog,saved}),{mode:'column',name:'county',type:'text'})
 assert.deepEqual(field('Irányítószám'),{mode:'column',name:'postal_code',type:'text'})
 assert.equal(convert('0123',field('Irányítószám').type),'0123')
 assert.equal(suggest('Town',['Sample'],'unknown','wikipedia',catalog).mode,'ignore')
 assert.equal(suggest('Title',['Sample'],'city','wikipedia',catalog).mode,'column')
 assert.equal(convert('1 234,56','numeric'),'1234.56')
 assert.throws(()=>convert('2024-02-31','date'))
 assert.throws(()=>convert('123456','smallint'))
 assert.throws(()=>convert('1 2','integer'))
})
test('mapped SQL preview is read only and approval binds the selected values and user',async()=>{
 let commits=0
 const request=async(url,options)=>{
  if(url.endsWith('qf_catalog'))return Response.json(catalog)
  if(url.endsWith('qf_import')||url.endsWith('qf_commit')){
   const args=JSON.parse(options.body)
   assert.ok(Object.hasOwn(args,'approved'))
   if(args.approved===null)return Response.json(['ALTER TABLE public.city ADD COLUMN area numeric'])
   assert.ok(url.endsWith('/qf_commit'))
   commits++
   assert.equal(args.records[0].values.area,'12.3')
   return Response.json({count:1,batch:'2'})
  }
  return Response.json(url.includes('entity_type?')?[{id:1,type_key:'city'}]:[])
 }
 const input={source:'wikipedia',rows:[{id:'Q1',title:'Test',hu:'Test',en:'',url:'https://hu.wikipedia.org/wiki/Test',fields:{Area:'12,3'}}],
  type:'1',selected:[0],mappings:[{mode:'column',field:'Area',name:'area',type:'numeric'}]}
 const run=(mode,admin='a')=>reviewImport(input,mode,{SUPABASE_SECRET_KEY:'test'},request,admin)
 input.revision=(await run(false)).revision
 input.approval=(await run('plan')).token
 await assert.rejects(run(true,'b'),/Review/)
 input.rows[0].fields.Area='12,4'
 await assert.rejects(run(true),/Review/)
 assert.equal(commits,0)
 input.rows[0].fields.Area='12,3'
 assert.deepEqual(await run(true),{count:1,batch:'2'})
 assert.equal(commits,1)
})

import {describePlan} from './mapping.mjs'
test('preview distinguishes new columns from existing fields and orders lookup creation first',()=>{
 const fields=[
  {field:'County',mode:'lookup',name:'county'},
  {field:'Area',mode:'column',name:'area',type:'numeric'},
  {field:'Lat',mode:'column',name:'latitude',type:'numeric'},
  {field:'Population',mode:'fact',name:'population'}
 ]
 const {additions,destinations}=describePlan('city',catalog,fields)
 assert.deepEqual(additions,['Create table qf_ref_county (id, label)','Add city.county_id · bigint → qf_ref_county.id','Add city.area · numeric'])
 assert.equal(destinations.get('Lat'),'Existing · city.latitude')
 assert.equal(destinations.get('Population'),'Fact · population')
 assert.deepEqual(describePlan('city',{tables:{city:{county_id:'bigint'},qf_ref_county:{}}},fields.slice(0,1)).additions,[])
})

test('Wikipedia suggestions do not map the stable QID to a reserved relationship name',()=>{
 const field=name=>suggest(name,['Q123'],'city','wikipedia',catalog)
 assert.equal(field('wikidata_id').mode,'ignore')
 for(const label of ['wikidata_id','external_id','2024 population','№']){
  const {name}=field(label)
  assert.match(name,/^[a-z][a-z0-9_]{0,39}$/)
  assert.ok(!name.endsWith('_id'))
 }
})

test('RPC 404 identifies the failure stage without exposing row details or retrying writes',async()=>{
 const env={SUPABASE_SECRET_KEY:'test'}
 let calls=0
 const failure=(code,message)=>async()=>{
  calls++
  return Response.json({code,message,details:'private row contents'},{status:404})
 }
 await assert.rejects(schemaRPC('qf_import',{approved:[]},env,failure('42P01','relation "city" does not exist')),error=>{
  assert.match(error.message,/confirmed write.*42P01.*Object: city/)
  assert.doesNotMatch(error.message,/private/)
  return true
 })
 assert.equal(calls,1)
 await assert.rejects(schemaRPC('qf_import',{approved:null},env,failure('PGRST202','missing')),/SQL review.*PGRST202/)
 await assert.rejects(schemaRPC('qf_catalog',{},env,failure('42P01','missing')),/catalog.*42P01/)
 assert.equal(await schemaRPC('qf_catalog',{},env,failure('PGRST202','missing')),null)
})

test('history binds the server identity and accepts only reviewed batch confirmations',async()=>{
 const writes=[]
 const request=async(url,opt)=>{
  writes.push([url.split('/').pop(),JSON.parse(opt.body)])
  return Response.json({})
 }
 const run=(route,input)=>historyRequest(route,input,'admin',{SUPABASE_SECRET_KEY:'test'},request)
 const ticket='12345678-1234-1234-1234-123456789abc'
 const input={batch:'43',administrator:'other',ids:[99]}
 await assert.rejects(run('/history',{before:'-1'}),/cursor/)
 await assert.rejects(run('/review-reversal',{batch:'9223372036854775808'}),/ID/)
 await assert.rejects(run('/revert',input),/confirmation/)
 await assert.rejects(run('/revert',{...input,ticket,confirmation:'REVERT 42 1'}),/confirmation/)
 await run('/review-reversal',input)
 await run('/revert',{...input,ticket,confirmation:'REVERT 43 2'})
 assert.deepEqual(writes,[
  ['qf_review_reversal',{batch:'43',administrator:'admin'}],
  ['qf_revert',{batch:'43',administrator:'admin',ticket,confirmation:'REVERT 43 2'}]
 ])
})
test('missing history RPC allows a capability check but blocks tracked writes',async()=>{
 const request=async()=>Response.json({code:'PGRST202'},{status:404})
 const call=(name,args)=>schemaRPC(name,args,{SUPABASE_SECRET_KEY:'test'},request)
 assert.equal(await call('qf_history',{before_id:0}),null)
 await assert.rejects(call('qf_history',{before_id:null}),/202610120003/)
 await assert.rejects(call('qf_commit',{}),/202610120003/)
})

test('names and aliases are scoped by topic while identities stay global',async()=>{
 const types=[{id:1,type_key:'color'},{id:2,type_key:'food_item'},{id:3,type_key:'drink'}]
 const db=[
  {id:1,entity_type_id:1,name_en:'Orange',accepted_names:['Citrus'],stable_key:'WP-Q88',source_url:'https://en.wikipedia.org/wiki/Color'},
  {id:2,entity_type_id:2,name_en:'Apple',accepted_names:['Alma']},
  {id:3,entity_type_id:3,name_en:'Apple',accepted_names:['Alma']}
 ]
 const writes=[]
 const request=async(url,options)=>{
  if(url.endsWith('/qf_commit')){
   writes.push(JSON.parse(options.body))
   return Response.json({batch:'1',count:1})
  }
  if(url.includes('entity_type?'))return Response.json(types)
  assert.match(url,/entity_type_id/)
  return Response.json(url.endsWith('gt.0')?db:[])
 }
 const rows=['Orange','orange','CITRUS','Alma','Other','Color'].map((title,i)=>({
  title,en:title,hu:'',id:i===4?'Q88':'Q'+(i+1),url:'https://en.wikipedia.org/wiki/'+title
 }))
 const run=(params={},commit=false)=>reviewImport({source:'wikipedia',rows,...params},commit,{SUPABASE_SECRET_KEY:'fixture'},request)
 assert.deepEqual((await run()).fresh,[])
 const p=await run({entity:'food_item'})
 assert.deepEqual(p.fresh,[0,2])
 assert.deepEqual(p.crossTopic.map(x=>[x.i,x.matches[0].topic]),[[0,'color'],[2,'color']])
 assert.deepEqual(p.duplicates.map(x=>x.reason),['name','name','key','url'])
 assert.equal(p.duplicates[1].match,'#2 Apple')
 const input={revision:p.revision,type:'2',selected:[0]}
 await assert.rejects(run({...input,type:'3'},true),/changed/)
 await assert.rejects(run({...input,selected:[3]},true),/Select/)
 await run(input,true)
 assert.equal(writes.length,1)
 assert.equal(writes[0].entity,'food_item')
 db.push({...writes[0].records[0].base,id:4,entity_type_id:2})
 await assert.rejects(run(input,true),/changed/)
})
