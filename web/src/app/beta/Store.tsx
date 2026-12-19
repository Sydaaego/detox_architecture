const inventory = [
  ['p1', 'Железо хелат с витамином C', 'DetoxMind', 'nutrition', 'rose', 'Хелатная форма железа с витамином C.', 'Железо в плане', 'железо бисглицинат витамин C'],
  ['p2', 'Витамин D3', 'DetoxMind', 'nutrition', 'blue', 'Витамин D3 в масляной форме.', 'Витамин D в плане', 'витамин D3 холекальциферол'],
  ['p3', 'Омега-3, рыбий жир', 'Nordica', 'active', 'gold', 'Омега-3 из рыбьего жира.', '', 'омега 3 Nordic Naturals'],
  ['p4', 'Ашваганда, экстракт корня', 'Verba', 'rest', 'gold', 'Экстракт корня ашваганды.', '', 'ашваганда экстракт корня'],
  ['p5', 'Магний бисглицинат + B6', 'DetoxMind', 'rest', 'mint', 'Магний в форме бисглицината с витамином B6.', 'Вечерний ритуал', 'магний бисглицинат B6'],
  ['p6', 'Цинк пиколинат', 'Ipsum', 'nutrition', 'blue', 'Цинк в форме пиколината.', '', 'цинк пиколинат'],
  ['p7', 'Витамин B-комплекс 100', 'NOW', 'active', 'gold', 'Комплекс витаминов группы B.', '', 'NOW B-100'],
  ['p8', 'Мелисса и пассифлора', 'Verba', 'rest', 'mint', 'Травяной сбор с мелиссой и пассифлорой.', '', 'мелисса пассифлора сбор'],
  ['p9', 'Омега-3 из водорослей', 'Nordica', 'active', 'mint', 'Омега-3 из микроводорослей.', '', 'Nordic Naturals Algae Omega'],
  ['p10', 'Родиола розовая, экстракт', 'Ipsum', 'active', 'rose', 'Экстракт родиолы розовой.', '', 'родиола розовая экстракт'],
  ['p11', 'Кальций, магний и D3', 'NOW', 'nutrition', 'blue', 'Минеральный комплекс с витамином D3.', '', 'кальций магний D3 NOW'],
  ['p12', 'Спокойный вечер', 'DetoxMind', 'rest', 'lilac', 'Вечерний комплекс с магнием, глицином и L-теанином.', 'Вечерний ритуал', '']
].map(([id, name, brand, category, tone, description, plan, sellerQuery]) => ({ id:id!, name, brand, category, tone, description, plan, sellerQuery }));
import {useState} from 'react';
const categories={all:'Все',nutrition:'Питание',active:'Активность',rest:'Сон'};
export default function Store(){
  const [query,search]=useState('');
  const [category,choose]=useState('all');
  const [item,open]=useState<typeof inventory[number]>();
  const [saved,save]=useState<string[]>([]);
  const [only,filter]=useState(false);
  const normalize=(text:string)=>text.toLowerCase().replace(/ё/g,'е').trim();
  const products=inventory.filter(p=>(!only||saved.includes(p.id))&&(category==='all'||category===p.category)&&
    normalize([p.name,p.brand,p.sellerQuery].join(' ')).includes(normalize(query)));
  const heart=(id:string)=><button className="heart" aria-label="В избранное" aria-pressed={saved.includes(id)}
    onClick={()=>save(saved.includes(id)?saved.filter(k=>k!==id):[...saved,id])}>{saved.includes(id)?'♥':'♡'}</button>;
  return <section className="market"><h1>Магазин</h1>
    <p>Демонстрационный каталог. Подборки не являются назначениями.</p>
    {item?<article className="beta-card">
      <button onClick={()=>open(undefined)}>К каталогу</button>
      <img className={item.tone} src={'/garden/'+item.id+'.webp'} alt=""/>
      {heart(item.id)}<h2>{item.name}</h2><p>{item.brand}</p><p>{item.description}</p>
      {item.sellerQuery&&<a target="_blank" rel="noopener noreferrer" href={'https://www.ozon.ru/search/?text='+encodeURIComponent(item.brand+' '+item.sellerQuery)}>Искать на Ozon ↗</a>}
    </article>:<>
    <input type="search" aria-label="Поиск по каталогу" placeholder="Название или бренд" value={query} onChange={e=>search(e.target.value)}/>
    <div className="chips">{Object.entries(categories).map(([id,title])=><button key={id} aria-pressed={id===category} onClick={()=>choose(id)}>{title}</button>)}
      <button aria-pressed={only} onClick={()=>filter(!only)}>Избранное · {saved.length}</button></div>
    {!products.length&&<button onClick={()=>{choose('all');search('');filter(false);}}>Ничего не найдено · Сбросить</button>}
    <div className="shelf">{products.map(p=><article key={p.id}><button onClick={()=>{open(p);window.scrollTo(0,0)}}>
      <img className={p.tone} src={'/garden/'+p.id+'.webp'} alt=""/><small>{p.brand}</small>{p.name}</button>{heart(p.id)}</article>)}</div>
    </>}
  </section>
}
