// Shared by the browser grid and hosted search. Callers choose searchable fields.
export function fold(value){
 return String(value).normalize('NFD').replace(/\p{M}/gu,'').toLowerCase()
}

export function textMatcher(search,fields,read){
 const term=fold(search.trim())
 const includes=value=>value.includes(term)
 return row=>!term||fields.some(field=>{
   const text=read(row,field)
   return Array.isArray(text)?text.some(includes):includes(text)
 })
}
