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

export const normalize = text => text.toLowerCase().replaceAll('ё', 'е').trim();
export const shopOrigins = new Map([
  ['first-day-today', ['today', 'Вернуться в «Сегодня»']],
  ['first-day-week', ['week', 'Вернуться в план']],
  ['first-day-assistant', ['assistant', 'Вернуться к ассистенту']]
]);

