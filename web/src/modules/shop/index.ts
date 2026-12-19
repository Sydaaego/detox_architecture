import type {PoolClient} from 'pg';
import {Denied,uuid} from '../identity/access';

export function sellerURL(marketplace:string,raw:string){
  try{
    const url=new URL(raw);
    if(url.protocol!=='https:'||url.port||url.username||url.password||url.search||url.hash)return null;
    if(marketplace==='ozon'&&['www.ozon.ru','ozon.ru'].includes(url.hostname)&&/^\/product\/[a-z0-9-]*\d+\/?$/i.test(url.pathname))return url.href;
    if(marketplace==='yandex'&&url.hostname==='market.yandex.ru'&&/^\/(card|product--[^/]+)\/(?:[a-z0-9-]+\/)?\d+\/?$/i.test(url.pathname))return url.href;
  }catch{return null;}
  return null;
}
const current=`WITH latest AS (
  SELECT DISTINCT ON (source,source_key) * FROM catalog.products ORDER BY source,source_key,revision DESC
), published AS (
  SELECT * FROM latest WHERE reviewed_at<=now() AND withdrawn_at IS NULL
)`;
export async function catalog(db:PoolClient,userId:string){
  const {rows}=await db.query(current+`, offers AS (
    SELECT DISTINCT ON(source,source_key) * FROM catalog.product_links ORDER BY source,source_key,revision DESC
  ) SELECT p.id,p.category,p.label,f.product_id IS NOT NULL AS favorite,o.marketplace,o.url
    FROM published p LEFT JOIN activity.favorites f ON f.product_id=p.id AND f.user_id=$1
    LEFT JOIN offers o ON o.product_id=p.id AND o.withdrawn_at IS NULL AND o.reviewed_at<=now()
    ORDER BY p.label,p.id,o.marketplace`,[userId]);
  const products=new Map<string,{id:string,label:string,category:string,favorite:boolean,offers:{url:string,marketplace:string}[]}>();
  for(const {id,label,category,favorite,marketplace,url} of rows){
    if(!products.has(id))products.set(id,{id,label,category,favorite,offers:[]});
    const href=url&&sellerURL(marketplace,url);
    if(href)products.get(id)!.offers.push({marketplace,url:href});
  }
  return {products:[...products.values()]};
}
export async function favorite(db:PoolClient,userId:string,id:string,value:unknown){
  if(typeof value!=='boolean'||!uuid.test(id))throw new Denied(422);
  if(value){
    const row=await db.query(current+' SELECT id FROM published WHERE id=$1',[id]);
    if(!row.rowCount)throw new Denied(404);
    await db.query('INSERT INTO activity.favorites(user_id,product_id) VALUES ($1,$2) ON CONFLICT DO NOTHING',[userId,id]);
  }else await db.query('DELETE FROM activity.favorites WHERE user_id=$1 AND product_id=$2',[userId,id]);
  return {id,favorite:value};
}
