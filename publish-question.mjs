import {schemaRPC,ImportError} from './imports.mjs'

export async function publishQuestion(input,confirm,rpc=schemaRPC){
 const {topicKey,title,titleEn,prompt,type,keys,reviewCode}=input??{}
 const wiki=(type==='city'&&['hu_cities_west','hu_cities_south','hu_cities_north'].includes(topicKey))||
   (type==='plant_species'&&topicKey==='hu_flowers')
 const selection=(type==='profession'&&topicKey==='hu_professions')||
   (type==='sport'&&topicKey==='hu_sports')||(type==='language'&&topicKey==='hu_spoken_languages')
 const dynamic=typeof topicKey==='string'&&/^hu_api_[a-z][a-z0-9_]{1,51}$/.test(topicKey)&&
   typeof type==='string'&&/^[a-z][a-z0-9_]{0,47}$/.test(type)&&type!=='dictionary_word'
 const pattern=dynamic?/^[^\x00-\x1f\x7f]{1,512}$/:selection&&type==='sport'?/^(?:WP-Q[0-9]+|quickfire-olympics:[a-záéíóöőúüű -]{1,100})$/:
   wiki||selection?/^WP-Q[0-9]+$/:/^TJ-[a-z0-9-]{1,180}$/
 const fields=['topicKey','title','titleEn','prompt','type','keys']
 if(confirm)fields.push('reviewCode')
 if(!input||Object.keys(input).some(k=>!fields.includes(k))||
    typeof topicKey!=='string'||!/^hu_[a-z0-9_]{2,56}$/.test(topicKey)||(!dynamic&&!wiki&&!selection&&(type!=='board_game'||topicKey.startsWith('hu_api_')))||
    ![title,titleEn,prompt].every((v,i)=>typeof v==='string'&&v.trim()&&v.length<=(i===2?300:100))||
    !Array.isArray(keys)||!keys.length||keys.length>100||new Set(keys).size!==keys.length||
    !keys.every(k=>typeof k==='string'&&k.trim()===k&&pattern.test(k))||
    confirm&&(typeof reviewCode!=='string'||!/^([a-f0-9]{64})$/.test(reviewCode)))
   throw new ImportError('Check question fields, distinct source keys and approval.')
 return rpc(dynamic?'qf_publish_api_topic':selection?'qf_publish_topic_selection':wiki?'qf_publish_counties_flowers':'qf_publish_question',{p_key:topicKey,p_title:title.trim(),p_title_en:titleEn.trim(),
   p_prompt:prompt.trim(),p_type:type,p_keys:keys,p_review:confirm?reviewCode:null})
}

export async function approveAnswers(input,confirm,rpc=schemaRPC){
 const {topicKey,keys,reviewCode}=input??{}
 const fields=confirm?['topicKey','keys','reviewCode']:['topicKey','keys']
 const animal=typeof topicKey==='string'&&/^hu_api_[a-z][a-z0-9_]{1,51}$/.test(topicKey)
 if((!animal&&topicKey!=='hu_cooperative_board_games')||Object.keys(input).some(k=>!fields.includes(k))||
   !Array.isArray(keys)||!keys.length||keys.length>(animal?100:10000)||new Set(keys).size!==keys.length||
   !keys.every(k=>typeof k==='string'&&(animal?/^[^\x00-\x1f\x7f]{1,512}$/:/^TJ-[a-z0-9-]{1,180}$/).test(k)&&k.trim()===k)||
   confirm&&(typeof reviewCode!=='string'||!/^[a-f0-9]{64}$/.test(reviewCode)))
   throw new ImportError('Check topic, distinct answer keys and approval.')
 return rpc(animal?'qf_extend_animal_answers':'qf_approve_board_answers',{p_topic:topicKey,p_keys:keys,p_review:confirm?reviewCode:null})
}
