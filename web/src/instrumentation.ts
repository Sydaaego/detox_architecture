import {buildLabel} from './server/status';
export function register(){
  if(process.env.NEXT_RUNTIME==='nodejs' && process.env.NEXT_PHASE!=='phase-production-build'){
    buildLabel(process.env.HILING_BUILD);
    if (!process.env.DATABASE_URL) throw Error('Missing DATABASE_URL');
  }
}
