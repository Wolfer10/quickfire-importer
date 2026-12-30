import test from 'node:test'
import assert from 'node:assert/strict'
import {searchTable} from './table-search.mjs'
import {ImportError} from './imports.mjs'
import handler from './hosted.mjs'

const env={SUPABASE_SECRET_KEY:'test'}
const cities=[{item_id:1,county:'Vas'},{item_id:2,county:'Zala'},{item_id:3,county:'Győr-Moson-Sopron'}]
const items=[{id:1,name_hu:'Kőszeg',accepted_names:['Güns']},{id:2,name_hu:'Hévíz'},{id:3,name_hu:'Győr'}]
async function request(url){
 if(String(url).endsWith('/qf_catalog'))return Response.json({tables:{city:{item_id:'bigint',county:'text'},qf_ref_county:{id:'bigint',label:'text'}}})
 const table=url.pathname.split('/').pop()
 const data={city:cities,quiz_item:items,qf_ref_county:[{id:1,label:'Vas'}]}[table]
 const offset=Number(url.searchParams.get('offset'))
 const rows=table==='quiz_item'?data.filter(i=>url.searchParams.get('id').includes(String(i.id))):data
 return Response.json(rows.slice(offset,offset+1),{headers:{'content-range':offset+'-'+offset+'/'+rows.length}})
}
const find=input=>searchTable(input,env,request)
test('filters across batches before pagination and attaches names',async()=>{
 const result=await find({table:'city',filters:{county:['vas','GYOR-MOSON-SOPRON']},pageSize:1,page:2})
 assert.equal(result.total,2)
 assert.equal(result.hasMore,false)
 assert.equal(result.rows[0].item.name_hu,'Győr')
 assert.equal((await find({table:'city',search:'GUNS'})).rows[0].row.county,'Vas')
 assert.equal((await find({table:'city',filters:{county:'Zala',item_id:1}})).total,0)
 assert.equal((await find({table:'qf_ref_county',search:'vas'})).total,1)
 assert.equal((await find({table:'city',search:'%'})).total,0)
})
test('rejects invalid identifiers, filters and page sizes',async()=>{
 for(const args of [{table:'../city'},{table:'constructor'},{filters:{bogus:1}},{filters:{county:[]}},{pageSize:101},{select:'*'}])
  await assert.rejects(find({table:'city',...args}),ImportError)
})
test('hosted agent can search without admin table access',async t=>{
 const origin='https://example.github.io',key='x'.repeat(32)
 Object.assign(process.env,env,{PAGES_ORIGIN:origin,QUICKFIRE_AGENT_KEY:key})
 t.mock.method(globalThis,'fetch',request)
 const call=(route,token=key)=>handler({method:'POST',headers:{origin,authorization:'Quickfire '+token},body:{route,input:{table:'city',filters:{county:'Vas'}}}},
  {setHeader(){},status(code){this.code=code;return this},json(data){return this.code??data}})
 assert.equal(await call('/table-search','wrong'),401)
 assert.equal(await call('/tables'),403)
 assert.equal((await call('/table-search')).total,1)
})

test('dashboard and service match the same names without matching hidden fields or linked keys',async()=>{
 const {textMatcher,fold}=await import('./table-match.mjs')
 const cells=[fold('Kőszeg'),fold('Vas')]
 const read=(row,index)=>row[index]
 assert.equal(textMatcher(' KOSZEG ',[0],read)(cells),true)
 assert.equal(textMatcher('vas',[0],read)(cells),false)
 assert.equal(textMatcher('vas',[0,1],read)(cells),true)
 assert.equal((await find({table:'city',search:' KOSZEG '})).total,1)
 assert.equal((await find({table:'city',search:'name_hu'})).total,0)
})
