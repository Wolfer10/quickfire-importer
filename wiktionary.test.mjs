import test from 'node:test'
import assert from 'node:assert/strict'
import {parseEntry,mergeEntries,searchWords,dictionaryRequest} from './wiktionary.mjs'
import {run} from './scripts/quickfire.mjs'
const page=(title,content,revid=1)=>({title,revisions:[{revid,slots:{main:{content}}}]})
const english=(title,text)=>page(title,'==Hungarian==\n'+text)
const enDog=english('kutya','===Noun===\n# [[dog]]\n#: {{syn|hu|eb|q1=formal}}')
const huDog=page('kutya','{{hunfn}}\n# [[állat]]\n# {{bizalmas|lang=hu}} Ember.\n{{hunsyn}}\n* [[eb]]\n{{-der-}}\n* [[ebadó]]')
test('keeps senses, labels and relations separate from unassigned links and foreign languages',()=>{
 const a=parseEntry(enDog,'en'),b=parseEntry(huDog,'hu')
 assert.deepEqual(a.senses[0].relations,[{kind:'synonym',term:'eb',label:'formal'}])
 assert.equal(b.senses[1].labels[0],'informal')
 assert.deepEqual(b.senses[1].relations,[])
 assert.deepEqual(b.unassigned,[{kind:'synonym',term:'eb'}])
 const row=mergeEntries('kutya',[a,b])
 assert.deepEqual(row.pos,['noun'])
 assert.equal(row.sources.length,2)
 const homonym=parseEntry(english('vár','====Noun====\n# castle\n#: {{syn|hu|erőd}}\n====Verb====\n# wait\n#: {{ant|hu|indul}}\n==Latin==\n===Verb===\n# garbage'),'en')
 assert.deepEqual(homonym.pos,['noun','verb'])
 assert.equal(homonym.senses.length,2)
 assert.equal(homonym.senses[1].relations[0].kind,'antonym')
 assert.equal(parseEntry(page('ház','==Latin==\n===Noun===\n# house'),'en'),null)
})
test('conservative decomposition and independent syllable counts',()=>{
 const a=parseEntry(english('kávéház','===Etymology===\n{{af|hu|kávé|ház|t1=coffee}}\n===Noun===\n# café'),'en')
 const b=parseEntry(page('kávéház','{{hunfn}}\n{{-etim-}}\n{{összeetim|kávé|ház|magyar}}'),'hu')
 assert.deepEqual(mergeEntries('kávéház',[a,b]).compound,['kávé','ház'])
 const c=parseEntry(english('egészség','===Etymology===\n{{affix|hu|egész|-ség}}\n===Pronunciation===\n{{hyphenation|hu|egész|ség}}\n{{hu-syll|e|gész|ség}}\n===Noun===\n# health'),'en')
 const row=mergeEntries('egészség',[c])
 assert.equal(row.suffix,'-ség')
 assert.equal(row.compound,null)
 assert.equal(row.syllables,3)
 assert.equal(row.syllablesEstimated,false)
 assert.equal(mergeEntries('kávéház',[a,{...b,parts:[['ká','véház']]}]).compound,null)
})
test('input, cursor and spelling checks exclude forms and retain accents',async()=>{
 const fetch=async url=>{
  const q=new URL(url)
  if(q.searchParams.has('list')){
   assert.equal(q.searchParams.get('cmcontinue'),'after')
   return Response.json({query:{categorymembers:[{title:'kutya'}]},continue:{cmcontinue:'next'}})
  }
  return Response.json({query:{pages:q.searchParams.get('titles').split('|').map(t=>
   english(t,t==='házak'?'===Noun===\n# {{inflection of|hu|ház||nom|p}}':'===Noun===\n# definition'))}})
 }
 const x=await searchWords({edition:'en',words:['kar','KÁR','kár','házak','a|b']},fetch)
 assert.deepEqual(x.rows.map(r=>r.id),['kar','kár'])
 assert.equal(x.skipped.length,3)
 const cat=await searchWords({category:'Hungarian nouns',cursor:'after',edition:'en'},fetch)
 assert.equal(cat.next,'next')
 await assert.rejects(searchWords({edition:'https://example.com',words:['test']},fetch),/editions/)
 await assert.rejects(searchWords({words:Array(26).fill('a')},fetch),/25/)
})
test('review is read only, filters saved spellings, and binds approval to source revisions, actor and selection',async()=>{
 const writes=[]
 let revision=1
 const fetch=async(url,opt)=>{
  if(url.endsWith('qf_dictionary_existing'))return Response.json(['eb'])
  if(url.endsWith('qf_dictionary_import')){
   writes.push(JSON.parse(opt.body))
   return Response.json({count:1})
  }
  return Response.json({query:{pages:[{...enDog,revisions:[{...enDog.revisions[0],revid:revision}]},english('eb','===Noun===\n# dog')]}})
 }
 const cfg={source:'wiktionary',words:['kutya','eb'],edition:'en'}
 const api=actor=>({agent:actor==='agent:quickfire',post:(route,x)=>dictionaryRequest(route,x,actor,{SUPABASE_SECRET_KEY:'test'},fetch)})
 const report=await run(api('admin'),'review',cfg)
 assert.deepEqual(report.duplicates,['eb'])
 assert.deepEqual(report.selected,['kutya'])
 const code=report.reviewCode
 assert.ok(code)
 const agent=api('agent:quickfire')
 const agentCode=(await run(agent,'review',cfg)).reviewCode
 assert.ok(agentCode)
 assert.notEqual(agentCode,code)
 await assert.rejects(run(agent,'confirm',cfg),/review code/)
 await assert.rejects(run(agent,'confirm',cfg,code),/Review/)
 await assert.rejects(run(agent,'confirm',{...cfg,ids:[]},agentCode),/Review/)
 await assert.rejects(run(api('another'),'confirm',cfg,code),/Review/)
 await assert.rejects(run(api('admin'),'confirm',{...cfg,ids:['eb']},code),/Selection/)
 revision++
 await assert.rejects(run(agent,'confirm',cfg,agentCode),/Review/)
 await assert.rejects(run(api('admin'),'confirm',cfg,code),/Review/)
 assert.equal(writes.length,0)
 revision--
 assert.equal((await run(api('admin'),'confirm',cfg,code)).count,1)
 assert.equal(writes.length,1)
 assert.equal(writes[0].records[0].lemma,'kutya')
 assert.equal((await run(agent,'confirm',cfg,agentCode)).count,1)
 assert.equal(writes[1].administrator,'agent:quickfire')
 assert.deepEqual(writes[1].records,writes[0].records)
})
