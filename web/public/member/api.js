export async function api(path,method='GET',body,key){
  const headers={};
  if(method!=='GET'){
    const {csrf}=await api('/auth/flow');
    headers['X-CSRF-Token']=csrf;
    headers['Content-Type']='application/json';
    if(key)headers['Idempotency-Key']=key;
  }
  const response=await fetch('/api/v1'+path,{method,headers,cache:'no-store',body:JSON.stringify(body)});
  if(response.status===401)location.replace('/beta');
  if(!response.ok)throw Object.assign(Error('Ошибка запроса'),{status:response.status});
  return response.json();
}
export const esc=value=>String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
window.addEventListener('pageshow',event=>{if(event.persisted)location.reload()});
