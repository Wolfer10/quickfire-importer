import {ImportError,reviewImport,schemaRPC} from './imports.mjs'

function cleanName(value){
 if(typeof value!=='string'||!value.trim()||value.length>512||/[\x00-\x1f]/.test(value))
  throw new ImportError('Use nonempty names of up to 512 characters.')
 return value.trim().normalize('NFC')
}

function validate(edits,saved){
 const allowed=saved?['id','hu','en','addAliases']:['id','hu','en']
 if(!Array.isArray(edits)||!edits.length||edits.length>500)throw new ImportError('Supply 1–500 name edits.')
 const seen=new Set()
 return edits.map(edit=>{
  const id=edit?.id
  if(typeof id!=='string'||!id.trim()||id.length>512||seen.has(id))throw new ImportError('Use unique source IDs or saved stable keys.')
  seen.add(id)
  const clean={id}
  if(Object.keys(edit).some(k=>!allowed.includes(k))||Object.keys(edit).length<2)
   throw new ImportError(saved?'Each edit needs id and hu, en or addAliases.':'Draft edits require id and hu or en.')
  for(const lang of ['hu','en'])if(Object.hasOwn(edit,lang)){
   clean[lang]=cleanName(edit[lang])
  }
  if(Object.hasOwn(edit,'addAliases')){
   if(!Array.isArray(edit.addAliases)||!edit.addAliases.length||edit.addAliases.length>50)
    throw new ImportError('Supply 1–50 aliases per edit.')
   clean.addAliases=edit.addAliases.map(cleanName)
  }
  return clean
 })
}

export async function bulkEdit(route,input,administrator,env=process.env,request=fetch){
 const {entity,rows}=input
 const edits=validate(input.edits,route!=='/bulk-edit')
 if(route==='/bulk-edit'){
  if(!Array.isArray(rows)||rows.some(r=>typeof r?.id!=='string'))throw new ImportError('Supply Wikipedia draft rows.')
  const pending=new Map(edits.map(e=>[e.id,e]))
  const changes=[]
  const updated=rows.map(row=>{
   const edit=pending.get(row.id)
   if(!edit)return row
   const after={...row,...edit}
   if(after.hu!==row.hu||after.en!==row.en){
    delete after.translationUrl
    delete after.ambiguous
   }
   changes.push({id:row.id,before:{en:row.en,hu:row.hu},after:{en:after.en,hu:after.hu}})
   return after
  })
  if(changes.length!==edits.length||new Set(changes.map(c=>c.id)).size!==edits.length)
   throw new ImportError('Each edited ID must match exactly one draft row.')
  const result=await reviewImport({rows:updated,source:'wikipedia',entity},false,env,request)
  return {...result,rows:updated,changes}
 }
 if(typeof entity!=='string'||!/^[a-z][a-z0-9_]{0,47}$/.test(entity))throw new ImportError('Choose an entity for saved edits.')
 const agent=administrator==='agent:quickfire'
 const aliasOnly=edits.every(edit=>edit.addAliases&&!Object.hasOwn(edit,'hu')&&!Object.hasOwn(edit,'en'))
 const commit=route==='/bulk-edit/confirm'
 if(commit&&((agent&&!aliasOnly)||typeof input.reviewCode!=='string'||!/^[a-f0-9]{64}$/.test(input.reviewCode)))
  throw new ImportError('An administrator must review and approve these edits.')
 const result=await schemaRPC('qf_bulk_names',{entity,edits,administrator,approval:commit?input.reviewCode:null},env,request)
 if(agent&&!aliasOnly)delete result.reviewCode
 return result
}
