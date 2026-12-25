import {initBuilder} from './builder.mjs'
const find=s=>document.querySelector(s)
const form=find('form'),list=find('main'),save=find('#save'),statusLine=find('#status')

const picker=find('select')
let source='movies'
const builder=find('#builder')
initBuilder(post)
picker.onchange=()=>{
 if(source!=='wikidata'&&selected().length&&!confirm('Discard selection and switch sources?')){picker.value=source;return}
 source=picker.value
 const country=source==='countries'
 list.replaceChildren()
 const wiki=source==='wikidata'
 form.hidden=find('section').hidden=wiki
 builder.hidden=!wiki
 if(wiki){find('h1').textContent='Wikidata query builder';find('p').textContent='Combine conditions to find quiz answers. All conditions must match.';statusLine.textContent='Preview only · No API key required';if(find('#template').value.startsWith('hu-'))find('#load').click();return}
 update()
 form.reset()
 find('h1').textContent=country?'Import countries':'Import movie titles'
 find('p').textContent=country?'Compare country names with the local CSV. Existing ISO codes are protected.':'Check both titles before adding a movie for review.'
 form.querySelector('input').placeholder=country?'Try Hungary':'Try Son of Saul'
 form.querySelector('input').setAttribute('aria-label',country?'Country':'Movie title')
 form.querySelector('button').textContent=country?'Search countries':'Search TMDB'
 statusLine.textContent=country?'Hungarian names are suggestions from Intl.DisplayNames. Verify before saving.':'Verify both translations.'
}
const selected=()=>Array.from(list.children).filter(el=>el.querySelector('input').checked)
function update(){
  const n=source==='wikidata'?0:selected().length
  find('#count').textContent=n+' selected'
  save.disabled=!n
}
list.onchange=update
async function post(path,data,done){
  builder.inert=picker.disabled=form.querySelector('button').disabled=save.disabled=list.inert=true
  statusLine.textContent='Working…'
  try{
    const response=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...data,source})})
    const result=await response.json()
    if(!response.ok) throw Error(result.error)
    done(result)
  }catch(e){statusLine.textContent=e.message}
  finally{builder.inert=picker.disabled=form.querySelector('button').disabled=list.inert=false;update()}
}
form.onsubmit=e=>{
  e.preventDefault()
  if(selected().length&&!confirm('Discard this selection and search again?'))return
  post('/search',{q:form.querySelector('input').value},rows=>{
    list.replaceChildren()
    statusLine.textContent=rows.length?source==='countries'?rows.length+' results shown (up to 20). Refine your search for more.':rows.length+' results shown. Verify translations, especially identical titles.':'No matches. Try another spelling.'
    for(const row of rows){
      const el=document.createElement('article')
      el.innerHTML='<div><label><input type="checkbox"> <span></span></label><br><a target="_blank" rel="noopener">TMDB ↗</a></div><label>English<input type="text"></label><label>Hungarian<input type="text"></label>'
      el.querySelector('span').textContent=row.year||'Undated'
      el.querySelector('a').href='https://www.themoviedb.org/movie/'+row.id
      const [,en,hu]=el.querySelectorAll('input')
      en.value=row.en
      hu.value=row.hu
      if(source==='countries'){
        el.querySelector('span').textContent=row.id+' / '+row.iso3
        const link=el.querySelector('a')
        link.href='https://restcountries.com/docs/countries'
        link.textContent='API docs ↗'
        const info=document.createElement('small')
        info.style.gridColumn='1/-1'
        info.textContent='ISO '+row.numeric+' · Landlocked: '+(row.landlocked??'unknown')+(row.existing?' · Already saved as '+row.existing:' · New code')
        el.append(info)
        if(row.existing)el.querySelectorAll('input').forEach(input=>input.disabled=true)
      }
      el.readRow=()=>({...row,en:en.value,hu:hu.value})
      list.append(el)
    }
  })
}
save.onclick=()=>{
  const rows=selected().map(el=>el.readRow())
  post('/import',{rows},result=>{
    statusLine.textContent=result.count+' added to answers.csv for review. '+(rows.length-result.count)+' skipped due to matching codes, IDs or names.'
    selected().forEach(el=>el.querySelector('input').checked=false)
  })
}
