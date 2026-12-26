import test from 'node:test'
import assert from 'node:assert/strict'
import {search,merge,server} from './server.mjs'
test('pairs translations by ID',async()=>{
 const rows=await search('sample',async url=>({ok:true,json:async()=>({results:url.includes('hu-HU')?[{id:2,title:'Kettő'}]:[{id:1,title:'One'},{id:2,title:'Two'}]})}))
 assert.deepEqual(rows.map(x=>x.hu),['','Kettő'])
})
test('CSV quoting and repeat imports',()=>{
 const row={id:123,en:'One, "Two"',hu:'Kettő'}
 const result=merge('header',[row,row])
 assert.equal(result.count,1)
 assert.match(result.data,/human_review/)
 assert.equal(merge(result.data,[{...row,id:124,hu:'Other'}]).count,0)
 assert.equal(merge(result.data,[{...row,id:125,en:'Other',hu:'Ketto'}]).count,0)
 assert.throws(()=>merge('',[{...row,hu:''}]))
})
test('serve UI and reject foreign origins',async t=>{
 await new Promise(resolve=>server.listen(4317,'127.0.0.1',resolve))
 t.after(()=>server.close())
 const url='http://127.0.0.1:4317'
 assert.match(await (await fetch(url)).text(),/Database tables/)
 assert.match(await (await fetch(url+'/import.html')).text(),/Entity type/)
 assert.match(await (await fetch(url+'/tables.html?table=city')).text(),/Database tables/)
 assert.equal((await fetch(url+'/import',{method:'POST',headers:{Origin:'https://example.com'}})).status,400)
})
import {lookupCountries} from './countries.mjs'
test('country search and ISO deduplication',async()=>{
 const [hu]=await lookupCountries('Hungary','test',async(url,options)=>{
   assert.equal(options.headers.Authorization,'Bearer test')
   assert.equal(new URL(url).searchParams.get('q'),'Hungary')
   return {ok:true,json:async()=>({data:{objects:[{names:{common:'Hungary'},codes:{alpha_2:'HU',alpha_3:'HUN',ccn3:'348'},landlocked:true}]}})}
 },new URL('./test-country.csv',import.meta.url))
 assert.equal(hu.hu,'Magyarország')
 assert.ok(hu.existing)
 const result=merge('header',[hu],true)
 assert.match(result.data,/"HU;HUN".*"human_review".*"HUN","348"/)
 assert.equal(merge(result.data,[{...hu,en:'Changed',hu:'Changed'}],true).count,0)
})

import {client,run} from './scripts/quickfire.mjs'
test('Quickfire client uses local HTTP, resolves query articles and confirms only an unchanged review',async t=>{
 const api=client({})
 const previous=process.env.SUPABASE_SECRET_KEY
 process.env.SUPABASE_SECRET_KEY='sb_secret_fixture'
 t.after(()=>{
  if(previous===undefined)delete process.env.SUPABASE_SECRET_KEY
  else process.env.SUPABASE_SECRET_KEY=previous
 })
 await new Promise(resolve=>server.listen(4317,'127.0.0.1',resolve))
 t.after(()=>server.close())
 const pages=['Budapest','Szeged'].map((title,i)=>({title,pageid:i+1,ns:0,pageprops:{wikibase_item:'Q'+(i+1)}}))
 const q='https://en.wikipedia.org/wiki/Budapest'
 let sql='ALTER TABLE city ADD COLUMN population bigint',commits=0
 // client captured the real fetch before replacing only the server's outbound calls.
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  const {hostname,pathname,searchParams:p}=new URL(url)
  if(hostname==='query.wikidata.org'){
   return Response.json({head:{vars:['article','population']},results:{bindings:pages.map(({title},i)=>({
    article:{value:'https://en.wikipedia.org/wiki/'+title},population:{value:String(12000+i)}
   }))}})
  }
  if(hostname==='en.wikipedia.org'){
   if(p.get('list')==='search')return Response.json({query:{search:[pages[0]]}})
   if(p.get('action')==='parse')return Response.json({parse:{text:'<table><tr><th>City</th><th>Population</th></tr><tr><td><a href="/wiki/Szeged">Szeged</a></td><td>12001</td></tr></table>'}})
   if(p.get('prop')==='langlinks')return Response.json({query:{pages:[]}})
   return Response.json({query:{pages:pages.filter(row=>p.get('titles').split('|').includes(row.title))}})
  }
  if(hostname!=='yspgqxdtgcrtfyzgbxxq.supabase.co')throw Error('Unexpected request')
  switch(pathname.split('/').pop()){
   case 'entity_type':return Response.json([{id:7,type_key:'city'}])
   case 'quiz_item':return Response.json(p.get('id')==='gt.0'?[{id:3,stable_key:'WP-Q1',name_en:'Budapest'}]:[])
   case 'qf_catalog':return Response.json({tables:{city:{item_id:'integer'}},saved:{}})
   case 'qf_history':return Response.json([])
   case 'qf_import':
    assert.equal(JSON.parse(options.body).approved,null)
    return Response.json([sql])
   case 'qf_commit':{
    const {records,approved}=JSON.parse(options.body)
    assert.deepEqual(approved,[sql])
    assert.equal(records.length,1)
    assert.equal(records[0].base.stable_key,'WP-Q2')
    assert.deepEqual(records[0].values,{population:'12001'})
    commits++
    return Response.json({batch:'18',count:1})
   }
   default:throw Error('Unexpected endpoint '+pathname)
  }
 })
 assert.deepEqual((await run(api,'search',{term:'Budapest'})).matches,[{title:'Budapest',url:q}])
 assert.equal((await run(api,'search',{q})).rows[0].id,'Q1')
 const config={source:'wikidata',q:'SELECT ?article ?population WHERE {} LIMIT 2',entity:'city'}
 assert.equal((await run(api,'search',config)).rows.length,2)
 await assert.rejects(run(api,'review',config),/articleColumn/)
 config.articleColumn='article'
 const review=await run(api,'review',config)
 assert.deepEqual(review.selected,[1])
 assert.equal(review.duplicates[0].match,'#3 Budapest')
 assert.deepEqual(review.changes,['Add city.population · bigint'])
 assert.deepEqual(review.statements,[sql])
 await assert.rejects(run(api,'confirm',config),/review changed/)
 const old=sql
 sql='changed'
 await assert.rejects(run(api,'confirm',config,review.reviewCode),/review changed/)
 assert.equal(commits,0)
 sql=old
 assert.deepEqual(await run(api,'confirm',config,review.reviewCode),{batch:'18',count:1})
 assert.equal(commits,1)
 await t.test('optional list mode uses the frontend table parser',async t=>{
  try{import.meta.resolve('jsdom')}catch{return t.skip('jsdom not installed')}
  const list={q,mode:'list'}
  assert.equal((await run(api,'search',list)).groups[0].label,'Table 1 · City')
  const result=await run(api,'search',{...list,groups:[1]})
  assert.deepEqual(result.rows[0].fields,{Population:'12001'})
 })
})
