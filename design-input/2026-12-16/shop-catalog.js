import { readCatalogChange, validShopDescription } from './admin-catalog.js';

export const inventory = [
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
].map(([id, name, brand, category, tone, description, plan, sellerQuery]) => ({ id, name, brand, category, tone, description, plan, sellerQuery }));

export const favoriteKey = 'hiling-demo-shop-favorites-v1';
function readProduct(product) {
  const { description, hidden } = readCatalogChange('shop', product.id);
  return {
    ...product,
    description: validShopDescription(description) ? description : product.description,
    hidden: hidden === true
  };
}
export const readShopProducts = () => inventory.map(readProduct);
export const visibleShopProducts = () => readShopProducts().filter(product => !product.hidden);
export const productById = id => {
  const product = inventory.find(item => item.id === id);
  if (!product) return undefined;
  const current = readProduct(product);
  return current.hidden ? undefined : current;
};
export const normalize = text => text.toLowerCase().replaceAll('ё', 'е').trim();
export const shopOrigins = new Map([
  ['first-day-today', ['today', 'Вернуться в «Сегодня»']],
  ['first-day-week', ['week', 'Вернуться в план']],
  ['first-day-assistant', ['assistant', 'Вернуться к ассистенту']]
]);

export function readFavorites({ includeHidden = false } = {}) {
  try {
    const ids = JSON.parse(localStorage.getItem(favoriteKey));
    const exists = includeHidden ? id => inventory.some(product => product.id === id) : productById;
    return new Set(Array.isArray(ids) ? ids.filter(exists) : []);
  } catch {
    return new Set();
  }
}

export function matchProducts(query) {
  const cleaned = normalize(query).replace(/[^а-яa-z0-9]+/gi, ' ').trim();
  if (!cleaned) return [];
  const terms = cleaned.split(/\s+/);
  return visibleShopProducts().filter(product => {
    const text = normalize(`${product.name} ${product.brand} ${product.description} ${product.sellerQuery}`).replace(/[^а-яa-z0-9]+/gi, ' ');
    return terms.every(term => text.includes(term));
  });
}
