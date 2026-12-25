import {sources} from './sources.mjs'
const cache=new Map()
let nextRequest=0
async function api(params,request,retry=true){
 if(request===fetch){
   const start=Math.max(Date.now(),nextRequest)
   nextRequest=start+1500
   await new Promise(resolve=>setTimeout(resolve,start-Date.now()))
 }
 const url='https://hu.wikipedia.org/w/api.php?'+new URLSearchParams({format:'json',formatversion:2,...params})
 const response=await request(url,{headers:{'User-Agent':'QuickfireQuizImporter/1.0 (interactive Hungarian quiz research)'},signal:AbortSignal.timeout(20000)})
 if(response.status===429&&retry){
   const seconds=Number(response.headers.get('retry-after')||10)
   if(seconds<=60){
     nextRequest=Math.max(nextRequest,Date.now()+seconds*1000)
     return api(params,request,false)
   }
 }
 if(!response.ok)throw Error('Hungarian Wikipedia returned '+response.status+'. Try again later.')
 const data=await response.json()
 if(data.error)throw Error(data.error.info)
 return data
}
export function titles(key,text){
 const results=new Set()
 if(key==='hu-leaders'){
   const section=text.split(/^==\s*Lista\s*==\s*$/m)[1]?.split(/^==[^=]/m)[0]||''
   for(const match of section.replace(/\[\[([^|\]\n]+)\|'''([^\]\n]+)'''\]\]/g,"'''[[$1|$2]]'''").matchAll(/^\|[^\n]*?'''\[\[([^|\]#]+)[^\]]*\]\]'''/gm))results.add(match[1])
 }else{
   const table=text.split('{|')[1]?.split('|}')[0]||''
   for(const match of table.matchAll(/^\|\s*\[\[([^|\]#]+)[^\]]*\]\]/gm))results.add(match[1])
 }
 if(!results.size)throw Error('No names found. Check the Wikipedia table layout.')
 return [...results]
}
export async function fetchActors(request=fetch,key='hu-actors'){
 const page=sources[key][1],entries=new Map()
 const add=data=>{
   for(const p of data.query?.pages||[]){
     if(p.pageid&&p.ns!==undefined&&p.ns!==0)continue
     if(p.pageid)entries.set(p.pageid,[p.title,p.pageprops?.wikibase_item||'',p.pageid])
   }
 }
 const props={action:'query',prop:'pageprops',ppprop:'wikibase_item'}
 if(page.startsWith('Kategória:')){
   let next={}
   do{
    const data=await api({...props,generator:'categorymembers',gcmtitle:page,gcmnamespace:0,gcmtype:'page',gcmlimit:500,...next},request)
    add(data)
    next=data.continue
   }while(next)
 }else{
   const data=await api({action:'parse',page,prop:'wikitext'},request)
   const names=titles(key,data.parse.wikitext)
   while(names.length)add(await api({...props,redirects:1,titles:names.splice(0,50).join('|')},request))
 }
 const sort=new Intl.Collator('hu')
 return [...entries.values()].sort((a,b)=>sort.compare(a[0],b[0]))
}
export function actors(key){
 if(!Object.hasOwn(sources,key))throw Error('Unknown Wikipedia source')
 if(!cache.has(key)||cache.get(key).expires<Date.now()){
  const rows=fetchActors(fetch,key).catch(e=>{cache.delete(key);throw e})
  cache.set(key,{rows,expires:Date.now()+900000})
 }
 return cache.get(key).rows
}
