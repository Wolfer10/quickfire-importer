export async function runQuery(query,request=fetch){
 if(typeof query!=='string'||!/^\s*(?:(?:#[^\n]*\n|PREFIX\s+[\w-]*:\s*<[^>]+>)\s*)*SELECT\b/i.test(query))
   throw Error('Use a SELECT query.')
 const response=await request('https://query.wikidata.org/sparql',{
   method:'POST',headers:{'User-Agent':'QuickfireQuizImporter/1.0 (local interactive quiz tool)',
   Accept:'application/sparql-results+json'},body:new URLSearchParams({query}),signal:AbortSignal.timeout(60000)
 })
 if(!response.ok)throw Error(response.status===429?'Wikidata is busy. Wait before retrying.':
   'Wikidata returned '+response.status+'. Check the syntax or narrow your filters.')
 const {head,results}=await response.json()
 return {columns:head.vars,rows:results.bindings.slice(0,500).map(row=>head.vars.map(k=>row[k]?.value??'')),truncated:results.bindings.length>500}
}
