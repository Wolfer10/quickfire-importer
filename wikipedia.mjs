export class WikipediaInputError extends Error {}

function parsePage(value){
 const invalid=new WikipediaInputError('Enter a Wikipedia article or category URL.')
 if(typeof value!=='string'||value.length>2048)throw invalid
 let url,title
 try{
  url=new URL(value)
  title=url.pathname.startsWith('/wiki/')?decodeURIComponent(url.pathname.slice(6)):
   url.pathname==='/w/index.php'?url.searchParams.get('title'):null
 }catch{throw invalid}
 const match=url.hostname.match(/^([a-z][a-z0-9-]*)(?:\.m)?\.wikipedia\.org$/)
 if(!match||!['https:','http:'].includes(url.protocol)||url.port||url.username||url.password||
    !title?.trim()||/[|\x00-\x1f]/.test(title))throw invalid
 return {lang:match[1],origin:'https://'+match[1]+'.wikipedia.org',title}
}

export async function wikipedia({q,links,cursor,scan,tableRows,titles,term,language='en'},request=fetch){
 if(term!==undefined&&(typeof term!=='string'||!term.trim()||term.length>160||
    typeof language!=='string'||!/^[a-z][a-z0-9-]{0,20}$/.test(language)))
  throw new WikipediaInputError('Enter a search term and Wikipedia language code.')
 const {lang,origin,title}=term===undefined?parsePage(q):{origin:'https://'+language+'.wikipedia.org'}
 const signal=AbortSignal.timeout(25000)
 async function query(params){
  const url=origin+'/w/api.php?'+new URLSearchParams({action:'query',format:'json',formatversion:2,...params})
  const response=await request(url,{redirect:'error',signal,headers:{'User-Agent':'QuickfireQuizImporter/1.0 (https://github.com/Wolfer10/quickfire-importer)'}})
  if(!response.ok)throw Error('Wikipedia returned HTTP '+response.status)
  const data=await response.json()
  if(data.error)throw Error(data.error.info)
  return data
 }
 if(term!==undefined){
  const data=await query({list:'search',srsearch:term.trim(),srnamespace:0,srlimit:20,srprop:''})
  return {matches:data.query.search.map(({title})=>({title,url:origin+'/wiki/'+encodeURIComponent(title.replaceAll(' ','_'))}))}
 }
 const props={prop:'pageprops',ppprop:'wikibase_item'}
 if(scan){
  const data=await query({action:'parse',page:title,redirects:1,prop:'text',disableeditsection:1})
  if(!data.parse?.text)throw new WikipediaInputError('No article content available.')
  const result={html:data.parse.text,origin}
  if(tableRows){
   const {pageid,title:canonical}=data.parse
   if(!Number.isSafeInteger(pageid)||pageid<1||!canonical)throw new WikipediaInputError('Missing Wikipedia page identity.')
   result.pageid=pageid
   result.url=origin+'/wiki/'+encodeURIComponent(canonical.replaceAll(' ','_'))
  }
  return result
 }
 const originals=new Map()
 let pages,next=null
 if(titles!==undefined){
  if(!Array.isArray(titles)||!titles.length||titles.length>50||
     titles.some(t=>typeof t!=='string'||!t.trim()||t.length>512||/[|\x00-\x1f]/.test(t)))
   throw new WikipediaInputError('Invalid Wikipedia list entries.')
  const data=(await query({titles:titles.join('|'),redirects:1,...props})).query
  for(const {from,to} of [...data.normalized||[],...data.redirects||[]])originals.set(to,originals.get(from)||from)
  pages=data.pages
 }else{
  const root=(await query({titles:title,redirects:1,...props})).query?.pages?.[0]
  if(!root||root.invalid||![0,14].includes(root.ns)||root.ns===0&&root.missing)
   throw new WikipediaInputError('Article not found or unsupported page type.')
  const category=root.ns===14
  pages=cursor||category?[]:[root]
  if(category||links){
   const key=category?'gcmcontinue':'gplcontinue'
   const params=category?
    {generator:'categorymembers',gcmtitle:root.title,gcmnamespace:0,gcmlimit:50}:
    {generator:'links',titles:root.title,gplnamespace:0,gpllimit:50}
   if(cursor){
    if(typeof cursor!=='string'||cursor.length>4096)throw new WikipediaInputError('Invalid page cursor.')
    params[key]=cursor
   }
   const data=await query({...params,...props,redirects:1})
   pages.push(...data.query?.pages||[])
   next=data.continue?.[key]||null
  }
 }
 const byId=new Map()
 for(const page of pages){
  if(page.ns!==0||!page.pageid||page.missing)continue
  byId.set(page.pageid,{...(originals.has(page.title)?{original:originals.get(page.title)}:{}),title:page.title,hu:lang==='hu'?page.title:'',en:lang==='en'?page.title:'',
   id:page.pageprops?.wikibase_item||'wiki:'+lang+':'+page.pageid,
   url:origin+'/wiki/'+encodeURIComponent(page.title.replaceAll(' ','_'))})
 }
 const ids=[...byId.keys()]
 for(let i=0;i<ids.length;i+=50){
  for(const target of ['hu','en']){
   if(target===lang)continue
   const data=await query({pageids:ids.slice(i,i+50).join('|'),prop:'langlinks',lllang:target,lllimit:50})
   for(const page of data.query.pages){
    const link=page.langlinks?.find(item=>item.lang===target)
    if(link)byId.get(page.pageid)[target]=link.title
   }
  }
 }
 return {rows:[...byId.values()],next}
}
