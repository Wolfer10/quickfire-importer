import {resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
const here=fileURLToPath(new URL('.',import.meta.url))
const root=resolve(here,process.env.QUIZ_APP_DIR||'../Hungarian Quiz app')
export const answerFile=(category,topic)=>pathToFileURL(resolve(root,'quiz-categories',category,topic,'answers.csv'))
