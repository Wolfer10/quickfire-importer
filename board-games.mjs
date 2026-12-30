import {ImportError} from './imports.mjs'

const origin='https://tarsasjatekok.com'
const category='/tarsasjatek/mechanizmus/kooperativ'
const entities={amp:'&',quot:'"',apos:"'",lt:'<',gt:'>',nbsp:' '}
function decode(text){
 return text.replace(/&(#x[\da-f]+|#\d+|\w+);/gi,(all,key)=>{
   if(!key.startsWith('#'))return Object.hasOwn(entities,key)?entities[key]:all
   return String.fromCodePoint(Number(key.slice(1).replace(/^x/i,'0x')))
 }).trim()
}

export function parseGames(html,page){
 const list=html.split('</boardgame-search>')[0]
 const rows=[],held=[],seen=new Set()
 let repeated=0
 const cards=list.matchAll(/<h3\b[^>]*itemprop="name"[^>]*>\s*<a href="([^"]+)"[^>]*>([^<]+)<\/a>/gi)
 for(const [,path,label] of cards){
   const title=decode(label)
   const id=path.slice('/tarsasjatek/'.length)
   if(!path.startsWith('/tarsasjatek/')||!/^[a-z0-9][a-z0-9-]{0,179}$/.test(id)||!title.toLowerCase().endsWith(' társasjáték')){
     held.push({path,title,reason:'Check edition, expansion or unrecognized title'})
     continue
   }
   if(seen.has(id)){repeated++;continue}
   seen.add(id)
   rows.push({id,url:origin+path,hu:title.slice(0,-' társasjáték'.length),en:'',
     fields:{source_slug:id,play_styles:['Kooperatív']}})
 }
 if(!html.includes('</boardgame-search>'))throw new ImportError('No game cards found. Check the page and source layout.')
 if(!rows.length&&!held.length){
   // The final partial page can link to an empty search result. Only accept
   // an explicit empty dataset for this page beyond the source's own total.
   const metadata=list.match(/searchResult:\s*(\{[^\n]*?\}),\s*usePager:/)
   const result=metadata&&JSON.parse(decode(metadata[1]))
   const total=Number(result?.filtered_total)
   if(result?.page===page&&Array.isArray(result.data)&&!result.data.length&&
      Number.isSafeInteger(total)&&total>0&&Number.isInteger(result.limit)&&result.limit>0&&
      page===Math.ceil(total/result.limit)+1&&!list.includes('Következő oldal'))
     return {rows,held,next:null,stats:{page,candidates:0,held:0,sourceTotal:total,terminal:true}}
   throw new ImportError('No game cards found. Check the page and source layout.')
 }
 const next=list.includes('href="'+category+'/'+(page+1)+'"')?page+1:null
 if(!next&&list.includes('Következő oldal'))throw new ImportError('Unrecognized pagination.')
 return {rows,held,next,stats:{page,candidates:rows.length,held:held.length,repeated}}
}

async function gamePage({q,page=1},request=fetch){
 if(q!=='kooperativ'||!Number.isInteger(page)||page<1||page>10000)
   throw new ImportError('Use kooperativ and a positive page number up to 10000.')
 const res=await request(origin+category+(page===1?'':'/'+page),{redirect:'error',signal:AbortSignal.timeout(15000)})
 if(!res.ok)throw new ImportError('Board game source returned '+res.status)
 return parseGames(await res.text(),page)
}

// Follow source links in bounded batches so a long list fits Vercel's request deadline.
export async function games(input,request=fetch){
 if(input.allPages!==true)return gamePage(input,request)
 const pages=[],started=Date.now()
 let page=input.page??1
 do{
   const result=await gamePage({...input,page},request)
   pages.push(result)
   page=result.next
 }while(page!==null&&pages.length<20&&Date.now()-started<22000)
 return {pages,next:page}
}
