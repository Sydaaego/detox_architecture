export const demoCatalogKey = 'hiling-demo-catalog-v1:';

export const labProducts = [
  { id: 'baseline', type: 'Пакет', name: 'Базовый чекап', items: ['Общий анализ крови', 'Ферритин', 'Глюкоза'], price: 2190, icon: 'tube-rack', tone: '' },
  { id: 'cbc', type: 'Исследование', name: 'Общий анализ крови', items: ['Общий анализ крови'], price: 690, icon: 'microscope', tone: 'coral' },
  { id: 'ferritin', type: 'Исследование', name: 'Ферритин', items: ['Ферритин'], price: 850, icon: 'lab-flask', tone: 'amber' }
];

export const shopDescriptionLimit = 280;
export const validLabPrice = price => Number.isSafeInteger(price) && price > 0;
export const validShopDescription = value => typeof value === 'string' && value.trim().length > 0 && value.length <= shopDescriptionLimit;

export function readCatalogChange(catalog, id, storage) {
  try {
    const change = JSON.parse((storage ?? globalThis.localStorage)?.getItem(`${demoCatalogKey}${catalog}:${id}`));
    return change && typeof change === 'object' ? change : {};
  } catch {
    return {};
  }
}

export function writeCatalogChange(catalog, id, change) {
  const key = `${demoCatalogKey}${catalog}:${id}`;
  if (change) localStorage.setItem(key, JSON.stringify(change));
  else localStorage.removeItem(key);
}

export function readLabProducts(storage) {
  return labProducts.map(product => {
    const { price } = readCatalogChange('labs', product.id, storage);
    return validLabPrice(price) ? { ...product, price } : product;
  });
}
