import {api} from '../../../../server/api';
import {pilotServices} from '../../../../server/privacy/pilot';

export const dynamic='force-dynamic';
let pilot:ReturnType<typeof pilotServices>|undefined;
function handler(req:Request){
  const origin=process.env.HILING_ORIGIN||'';
  if(process.env.HILING_PILOT_KEY){
    if(req.headers.get('host')!==new URL(origin).host)return new Response(null,{status:403});
    pilot??=pilotServices(Buffer.from(process.env.HILING_PILOT_KEY,'hex'),origin);
    const key=process.env.POLZA_API_KEY,model=process.env.POLZA_MODEL;
    const ip=origin.startsWith('https:')?req.headers.get('x-hiling-peer')||pilot.ip:pilot.ip;
    return api(req,{...pilot,ip,provider:key&&model?{key,model}:undefined});
  }
  return api(req,{origin});
}
export {handler as GET,handler as POST,handler as PUT,handler as DELETE,handler as PATCH};
