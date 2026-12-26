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
