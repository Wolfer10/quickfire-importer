import test from 'node:test'
import assert from 'node:assert/strict'
import {scanTables,tableRows} from './table-rows.mjs'
import {reviewImport} from './imports.mjs'
import {wikipedia} from './wikipedia.mjs'
import {run} from './scripts/quickfire.mjs'

const q='https://en.wikipedia.org/wiki/Colors'
const config={mode:'table',q,table:1,name:'Name',entity:'color'}
const scan=(rows,columns=['Name','Code'])=>({url:q,pageid:42,tables:[{number:1,columns,rows}]})
const preview=(rows,db=[])=>reviewImport({source:'wikipedia',rows,entity:'color'},false,
 {SUPABASE_SECRET_KEY:'test'},async url=>Response.json(url.includes('entity_type?')?
  [{id:1,type_key:'color'},{id:2,type_key:'food'}]:url.endsWith('gt.0')?db:[]))

test('table scan uses the canonical Wikipedia page after redirects',async()=>{
 const data={text:'<table></table>',title:'Color names',pageid:42}
 const result=await wikipedia({q,scan:true,tableRows:true},async()=>Response.json({parse:data}))
 assert.deepEqual(result,{origin:'https://en.wikipedia.org',url:'https://en.wikipedia.org/wiki/Color_names',pageid:42,html:data.text})
})

test('row IDs survive reordering and page renames, and a shared URL is not a duplicate',async()=>{
 const {rows}=await tableRows(scan([['Red'],['Blue'],[' red ']]),config)
 const result=await preview(rows)
 assert.deepEqual(result.fresh,[0,1])
 assert.equal(result.duplicates[0].reason,'key')
 assert.equal(result.samples[0].source_url,q)
 const next=await tableRows({...scan([['Green'],['RED']]),url:q+'_renamed'},config)
 assert.equal(rows[0].id,next.rows[1].id)
 const article={id:'Q42',title:'Colors',hu:'',en:'Colors',url:q}
 const db=[{...result.samples[0],id:1,entity_type_id:1},{id:2,name_en:'Blue',entity_type_id:2}]
 const check=await preview([article,...rows.slice(0,2)],db)
 assert.deepEqual(check.fresh,[0,2])
 assert.equal(check.duplicates[0].reason,'key')
 assert.equal(check.crossTopic[0].i,2)
 await assert.rejects(preview([{...rows[0],key:'fake'}]),/identity/)
 await assert.rejects(preview([{...rows[0],url:'https://evil.example/wiki/Name'}]),/Invalid/)
})

test('join only unambiguous six-digit colors in both tables and preserve provenance',async()=>{
 const source=scan([['Red','#FF0000'],['Blue','#0000ff'],['Aqua','00FFFF'],['Cyan','00ffff'],['Unknown',''],['','000000']])
 const second={...scan([['vörös','ff0000'],['kék','#0000FF'],['más','0000FF'],['cián','00FFFF'],['szín','']]),url:'https://hu.wikipedia.org/wiki/Sz%C3%ADn'}
 const join={on:'Code',table:1,key:'Code',name:'Name',format:'hex'}
 const {rows,stats}=await tableRows(source,{...config,join},second)
 assert.deepEqual(rows.map(r=>r.hu),['vörös','','','',''])
 assert.deepEqual(stats,{total:6,translated:1,unmatched:1,ambiguous:3,blankNames:1})
 const result=await preview(rows)
 assert.ok(result.samples[0].source_note.endsWith(second.url))
 assert.equal(result.samples[1].name_hu,'Blue')
 assert.equal(rows[0].fields.Code,'#FF0000')
 await assert.rejects(tableRows(source,{...config,join:{...join,format:'bad'}},second),/format/)
})

test('a separate key keeps identity when a bilingual name changes',async()=>{
 const options={...config,key:'Code',otherName:'EN',language:'hu'}
 const bilingual=title=>tableRows(scan([[title,'R','Red']],['Name','Code','EN']),options)
 const {rows:[row]}=await bilingual('piros')
 assert.equal(row.en,'Red')
 assert.equal(row.hu,'piros')
 assert.deepEqual(row.fields,{Code:'R'})
 assert.equal((await bilingual('vörös')).rows[0].id,row.id)
 await assert.rejects(tableRows(scan([['Red','']]),{...config,key:'Code'}),/identifier/)
})

test('CLI scans nested layout tables and reviews unlinked names, spans and edits',async t=>{
 try{import.meta.resolve('jsdom')}catch{return t.skip('jsdom not installed')}
 const {JSDOM}=await import('jsdom')
 const html='<table><tr><td><table><caption>Colors</caption>'+
  '<tr><th>Name</th><th colspan="2">Code</th></tr>'+
  '<tr><td>Red<sup class="reference">[1]</sup></td><td rowspan="2">x</td><td>1</td></tr>'+
  '<tr><th><a href="/wiki/Blue">Blue</a></th><td>2</td></tr>'+
  '<tr><td colspan="3">Section</td></tr></table></td></tr></table>'
 const multi='<table><tr><th rowspan="2">Név</th><th>RGB<br>(hex)</th></tr>'+
  '<tr><th>jel</th></tr><tr><td>piros</td><td>FF0000</td></tr></table>'
 const data={html,url:q,pageid:42}
 const nested=scanTables({...data,html:multi},new JSDOM('').window.document)
 assert.deepEqual(nested.tables[0].columns,['Név','RGB (hex) / jel'])
 assert.equal(scanTables(data,new JSDOM('').window.document).tables.length,1)
 const paths=[]
 const api={agent:true,async post(path,input){
  paths.push(path)
  if(path==='/search'){assert.ok(input.scan&&input.tableRows);return data}
  if(path==='/preview')return preview(input.rows)
  if(path==='/catalog')return {tracking:true,catalog:{tables:{color:{item_id:'bigint'}},saved:{},predicates:{}}}
  if(path==='/plan'){assert.equal(input.mappings.length,1);return {token:'test'}}
  assert.fail('Unexpected path '+path)
 }}
 const result=await run(api,'search',{mode:'table',q})
 assert.deepEqual(result.tables[0],{number:1,caption:'Colors',columns:['Name','Code','Code (2)'],count:2,sample:[['Red','x','1'],['Blue','x','2']]})
 const report=await run(api,'review',{...config,manual:[{name:'family',value:'primary'}]})
 assert.equal(report.rows[0].fields['Manual · family'],'primary')
 assert.deepEqual(report.mappings.map(m=>m.name),['family'])
 assert.match(report.reviewCode,/^[a-f0-9]{64}$/)
 assert.deepEqual(paths,['/search','/search','/preview','/catalog','/plan'])
})
