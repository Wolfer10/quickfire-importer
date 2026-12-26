const token=process.env.TMDB_READ_TOKEN
export async function search(q,request=fetch){
  async function lookup(language){
    const params=new URLSearchParams({query:q,language,include_adult:'false'})
    const r=await request('https://api.themoviedb.org/3/search/movie?'+params,{
      headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(12000)})
    if(!r.ok) throw Error('TMDB returned '+r.status+'. Check your token or retry later.')
    return (await r.json()).results
  }
  const [en,hu]=await Promise.all(['en-US','hu-HU'].map(lookup))
  return en.filter(x=>!x.adult && Number.isSafeInteger(x.id)).map(x=>({
    id:x.id,en:x.title,hu:hu.find(y=>y.id===x.id)?.title||'',
    year:x.release_date?.slice(0,4)||''}))
}
