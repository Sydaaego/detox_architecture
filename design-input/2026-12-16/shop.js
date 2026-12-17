import { inventory as allProducts, favoriteKey, productById, normalize, readFavorites, shopOrigins, visibleShopProducts } from "./shop-catalog.js";
import { demoCatalogKey } from "./admin-catalog.js";

const categoryNames = { all: 'Все', nutrition: 'Питание', active: 'Активность', rest: 'Сон' };
const catalogOrder = ['p3', 'p2', 'p5', 'p1'];
let inventory = visibleShopProducts();
const escapeText = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const exactOffers = {
  p7: [
    ['Ozon', 'https://www.ozon.ru/product/now-foods-b-100-100-rastitelnyh-kapsul-3284112951/'],
    ['Яндекс Маркет', 'https://market.yandex.ru/card/now-b-100-kompleks-vitaminov-gruppy-b-100-kapsul/103257902750']
  ]
};
const brands = [...new Set(allProducts.map(product => product.brand))];
const photos = '../../local-preview/public/september/img/preview-products';
const query = new URLSearchParams(location.search);
const connectedOrigin = shopOrigins.has(query.get('from')) ? query.get('from') : '';
const planEnabled = !connectedOrigin && query.get('plan') !== 'off';
const selectors = {
  title: document.querySelector('#page-title'), catalog: document.querySelector('#catalog-view'), other: document.querySelector('#other-view'),
  form: document.querySelector('#search-form'), input: document.querySelector('#search-input'), clear: document.querySelector('[data-action="clear-search"]'),
  assistant: document.querySelector('.search-submit'), categories: document.querySelector('#categories'), results: document.querySelector('#results'),
  feature: document.querySelector('#plan-feature'), collection: document.querySelector('#collection-preview'),
  favorite: document.querySelector('.favorites-link'), dialog: document.querySelector('#shop-dialog'), status: document.querySelector('#announcement')
};

const icons = {
  overview: '<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4m8-4v4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  chat: '<path d="M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-5 3V6a2 2 0 0 1 2-2Z"/><path d="M8 10h8m-8 4h5"/>',
  bag: '<path d="M5 8h14l1 12H4L5 8Zm4 0V6a3 3 0 0 1 6 0v2"/>',
  heart: '<path d="M12 20 4.7 13a4.5 4.5 0 1 1 6.4-6.3l.9.9.9-.9a4.5 4.5 0 1 1 6.4 6.3L12 20Z"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  filter: '<path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="2" fill="white"/><circle cx="15" cy="17" r="2" fill="white"/>',
  back: '<path d="m12 5-7 7 7 7M5 12h14"/>',
  next: '<path d="m9 6 6 6-6 6"/>',
  external: '<path d="M13 5h6v6m0-6-9 9m7-1v5H6V7h5"/>'
};
const icon = (name, fill = 'none') => `<svg viewBox="0 0 24 24" width="21" height="21" aria-hidden="true" fill="${fill}" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${icons[name]}</svg>`;
for (const node of document.querySelectorAll('[data-icon]')) node.insertAdjacentHTML('afterbegin', icon(node.dataset.icon));
selectors.clear.innerHTML = icon('close');
document.querySelector('[data-action="filter"]').innerHTML = icon('filter');
if (connectedOrigin) {
  const [route, label] = shopOrigins.get(connectedOrigin);
  const returnLink = document.querySelector('#source-return');
  returnLink.href = 'first-day/#' + route;
  returnLink.innerHTML = icon('back') + label;
  returnLink.hidden = false;
  for (const [selector, destination] of [['[data-icon="overview"]','today'], ['[data-icon="calendar"]','week'], ['.dock [data-icon="plus"]','assistant'], ['.dock [data-icon="chat"]','assistant']]) {
    document.querySelector(selector).href = 'first-day/#' + destination;
  }
}

const favorites = readFavorites({ includeHidden: true });
const defaultRoute = { view: 'catalog', product: '', from: '', search: '', category: 'all', brand: 'all', scroll: 0, returnView: '' };
function routeFromUrl() {
  const params = new URLSearchParams(location.search);
  const product = params.get('product') || '';
  const view = params.get('view');
  const category = params.get('category');
  const brand = params.get('brand');
  return {
    ...defaultRoute,
    view: product ? 'detail' : ['plan', 'favorites'].includes(view) ? view : 'catalog',
    product,
    from: connectedOrigin || (['plan', 'assistant', 'calendar'].includes(params.get('from')) ? params.get('from') : ''),
    search: (params.get('query') || '').slice(0, 160),
    category: Object.hasOwn(categoryNames, category) ? category : 'all',
    brand: brands.includes(brand) ? brand : 'all'
  };
}
let route = history.state?.shop || routeFromUrl();
let dialogTrigger = null;
let priorCatalog = null;
history.scrollRestoration = 'manual';
function routeUrl(state) {
  const url = new URL('shop.html', location.href);
  if (!planEnabled) url.searchParams.set('plan', 'off');
  if (state.product) url.searchParams.set('product', state.product);
  if (state.view === 'plan' || state.view === 'favorites') url.searchParams.set('view', state.view);
  if (state.from) url.searchParams.set('from', state.from);
  if (state.search) url.searchParams.set('query', state.search);
  if (state.category !== 'all') url.searchParams.set('category', state.category);
  if (state.brand !== 'all') url.searchParams.set('brand', state.brand);
  return url;
}
function saveRoute() { history.replaceState({ shop: route }, '', routeUrl(route)); }
function restoreScroll(value) {
  requestAnimationFrame(() => { window.scrollTo({ top: value, behavior: 'instant' }); });
}
function visit(view, product = '') {
  if (selectors.dialog.open) selectors.dialog.close();
  if (route.view === view && route.product === product) return;
  route.scroll = window.scrollY;
  route.returnProduct = view === 'detail' ? product : '';
  saveRoute();
  if (route.view === 'catalog') priorCatalog = { ...route };
  const returnView = view === 'detail' ? (route.view === 'detail' ? route.returnView : route.view) : '';
  const restored = view === 'catalog' ? priorCatalog : null;
  route = { ...route, view, product, from: connectedOrigin, scroll: 0, returnView, ...restored };
  history.pushState({ shop: route }, '', routeUrl(route));
  render();
  selectors.title.focus({ preventScroll: true });
  restoreScroll(route.scroll);
}
window.addEventListener('popstate', () => {
  if (selectors.dialog.open) selectors.dialog.close();
  route = history.state?.shop || routeFromUrl();
  render();
  if (route.view !== 'detail' && route.returnProduct) document.querySelector(`.product-card__name[data-id="${route.returnProduct}"]`)?.focus({ preventScroll: true });
  restoreScroll(route.scroll);
});
function updateCatalog(changes) {
  route = { ...route, ...changes, scroll: window.scrollY };
  saveRoute();
  renderCatalog();
}
function productLink(product) { return routeUrl({ ...route, view: 'detail', product: product.id, from: connectedOrigin }); }
function photo(product, eager = false) {
  const scenic = ['p4', 'p8', 'p12'].includes(product.id);
  return `<span class="product-photo tone-${product.tone}"><img class="${scenic ? 'product-photo__scene' : ''}" src="${photos}/${product.id}.webp" loading="${eager ? 'eager' : 'lazy'}" decoding="async" alt="Изображение для позиции «${product.name}»"></span>`;
}
function favoriteButton(product) {
  const active = favorites.has(product.id);
  return `<button type="button" class="favorite-toggle" data-action="toggle-favorite" data-id="${product.id}" aria-pressed="${active}" aria-label="${active ? 'Убрать из избранного' : 'В избранное'}: ${product.name}"><span>${icon('heart', active ? 'currentColor' : 'none')}</span></button>`;
}
function productCards(products) {
  return `<ul class="product-grid">${products.map((product, index) => `<li><article class="product-card" data-product="${product.id}">
    ${favoriteButton(product)}
    <a class="product-card__photo" href="${productLink(product)}" data-action="detail" data-id="${product.id}" tabindex="-1" aria-hidden="true">${photo(product, index < 2)}</a>
    <div class="product-card__body">
      <a class="product-card__name" href="${productLink(product)}" data-action="detail" data-id="${product.id}">${product.name}</a>
      ${planEnabled && product.plan ? `<p class="product-card__plan">${product.plan}</p>` : ''}
      <p class="product-card__description">${product.brand}${exactOffers[product.id] ? '' : '<span>Фото для примера</span>'}</p>
      <button type="button" class="product-card__buy" data-action="buy" data-id="${product.id}" aria-label="Где купить: ${product.name}">Где купить ${icon('next')}</button>
    </div>
  </article></li>`).join('')}</ul>`;
}
function emptyState(title, message, action, label) {
  return `<div class="empty-state"><h3>${title}</h3><p>${message}</p><button class="secondary-button" type="button" data-action="${action}">${label}</button></div>`;
}
function renderCatalog() {
  const terms = normalize(route.search).split(/\s+/).filter(Boolean);
  const catalog = [...catalogOrder.map(id => inventory.find(product => product.id === id)).filter(Boolean), ...inventory.filter(product => !catalogOrder.includes(product.id))];
  const options = catalog.filter(product => {
    const searchable = normalize(`${product.name} ${product.brand} ${product.description} ${product.sellerQuery}`);
    return (route.category === 'all' || product.category === route.category) &&
      (route.brand === 'all' || product.brand === route.brand) && terms.every(term => searchable.includes(term));
  });
  selectors.clear.hidden = !route.search;
  selectors.assistant.hidden = !route.search.trim();
  selectors.categories.innerHTML = Object.entries(categoryNames).map(([id, name]) => `<button type="button" data-action="category" data-id="${id}" aria-pressed="${route.category === id}"><span>${name}</span></button>`).join('');
  const brandFilter = route.brand === 'all' ? '' : `<div class="active-filter"><button class="secondary-button" type="button" data-action="clear-brand" aria-label="Снять фильтр ${route.brand}">${route.brand}${icon('close')}</button></div>`;
  selectors.results.innerHTML = brandFilter + (options.length ? productCards(options) : inventory.length ?
    emptyState('Ничего не найдено', 'Измените запрос или сбросьте поиск и фильтры.', 'reset', 'Сбросить и показать каталог') :
    '<div class="empty-state"><h3>В каталоге пока нет товаров</h3></div>');
  selectors.status.textContent = `Позиций ${options.length}`;
  const defaultView = !terms.length && route.category === 'all' && route.brand === 'all';
  selectors.collection.hidden = !defaultView || !planEnabled || !inventory.some(product => product.plan);
  selectors.feature.hidden = !defaultView || !planEnabled || !inventory.some(product => product.id === 'p5');
}
function renderFeature() {
  const magnesium = productById('p5');
  if (!magnesium) { selectors.feature.replaceChildren(); return; }
  selectors.feature.innerHTML = `<article class="plan-card">
    <img src="${photos}/${magnesium.id}.webp" alt="" decoding="async">
    <span class="plan-card__photo-caption">Фото для примера</span>
    <button class="plan-card__label" type="button" data-action="plan">Из вашего плана</button>
    <h2><a href="${productLink(magnesium)}" data-action="detail" data-id="${magnesium.id}" aria-label="${magnesium.name}">Магний + B6</a></h2><p>${magnesium.plan}</p>
    <button class="primary-button" type="button" data-action="buy" data-id="${magnesium.id}">Где купить ${icon('external')}</button>
  </article>`;
}
function detail(product) {
  if (!product) {
    const hidden = allProducts.some(item => item.id === route.product);
    return hidden ? emptyState('Товар недоступен', 'Сейчас этой позиции нет на витрине.', 'catalog', 'Открыть каталог') :
      emptyState('Товар не найден', 'В демонстрационном каталоге нет такой позиции.', 'catalog', 'Открыть каталог');
  }
  const source = { plan: ['Вернуться в план', 'plan'], assistant: ['Вернуться в чат', 'chat'], calendar: ['Вернуться в календарь', 'meds'] }[route.from];
  const backLabel = { favorites: 'Вернуться в избранное', plan: 'Вернуться к подборке', catalog: 'Вернуться в каталог' }[route.returnView] || 'Вернуться в каталог';
  const back = source ? `<a class="back-button" href="app.html?screen=${source[1]}">${icon('back')}${source[0]}</a><button type="button" class="back-button" data-action="catalog">В каталог</button>` : `<button type="button" class="back-button" data-action="back">${icon('back')}${backLabel}</button>`;
  const context = planEnabled && product.plan ? `<div class="detail-context"><h3>Из вашего плана</h3><p>${product.plan}</p><button class="secondary-button" type="button" data-action="plan">Смотреть подборку</button></div>` : '';
  const related = planEnabled && product.plan ? inventory.filter(item => item.plan && item.id !== product.id) : inventory.filter(item => item.category === product.category && item.id !== product.id);
  return `<div class="detail-nav">${back}</div><div class="detail-layout">
    <div class="detail-photo-frame">${photo(product, true)}${favoriteButton(product)}</div>
    <section class="detail-info" aria-label="Описание товара">
      <p class="detail-info__brand">${product.brand}<br>${categoryNames[product.category]}</p><p>${escapeText(product.description)}</p>${context}
      <button type="button" class="primary-button" data-action="buy" data-id="${product.id}">Где купить</button>
      <small>${exactOffers[product.id] ? 'Демонстрационная позиция. На фото упаковка товара.' : 'Демонстрационная позиция. Фото может показывать аналог.'}</small>
    </section>
  </div>${related.length ? `<section class="detail-related"><h2>${product.plan && planEnabled ? 'Другие позиции из плана' : 'В том же разделе'}</h2>${productCards(related)}</section>` : ''}`;
}
function render() {
  const product = productById(route.product);
  selectors.catalog.hidden = route.view !== 'catalog';
  selectors.other.hidden = route.view === 'catalog';
  selectors.favorite.setAttribute('aria-pressed', String(route.view === 'favorites'));
  selectors.favorite.innerHTML = icon('heart', route.view === 'favorites' ? 'currentColor' : 'none');
  if (route.view === 'catalog') {
    selectors.title.textContent = 'Магазин';
    selectors.input.value = route.search;
    renderFeature();
    renderCatalog();
  } else if (route.view === 'detail') {
    selectors.title.textContent = product?.name || 'Товар';
    selectors.other.innerHTML = detail(product);
  } else {
    const plan = route.view === 'plan';
    const products = plan ? inventory.filter(product => planEnabled && product.plan) : inventory.filter(product => favorites.has(product.id));
    selectors.title.textContent = plan ? 'Из вашего плана' : 'Избранное';
    selectors.other.innerHTML = `<button type="button" class="back-button" data-action="catalog">${icon('back')}Вернуться в каталог</button>` +
      (products.length ? (plan ? '<p class="product-intro">Позиции из демонстрационного плана. Откройте карточку, чтобы увидеть связанный пункт.</p>' : '') + productCards(products) :
        emptyState(plan ? 'Подборка пока пуста' : 'Пока ничего не сохранено', plan ? 'Позиции появятся здесь, когда будут связаны с планом.' : 'Нажмите сердце на карточке, чтобы сохранить товар.', 'catalog', 'В каталог'));
  }
}
function showDialog(title, body, trigger) {
  dialogTrigger = trigger;
  selectors.dialog.innerHTML = `<div class="sheet__header"><h2 id="sheet-title">${title}</h2><button class="round-button" type="button" data-action="close" aria-label="Закрыть" autofocus>${icon('close')}</button></div>${body}`;
  selectors.dialog.showModal();
}
function showSellers(product, trigger) {
  const exact = exactOffers[product.id];
  const escaped = encodeURIComponent(product.sellerQuery);
  const vendors = exact || (product.sellerQuery ? [
    ['Ozon', `https://www.ozon.ru/search/?text=${escaped}`],
    ['Яндекс Маркет', `https://market.yandex.ru/search?text=${escaped}`]
  ] : []);
  const caption = exact ? 'Карточки выбранного товара откроются в новой вкладке. Цену и наличие уточняйте у продавца.' :
    vendors.length ? 'Подтверждённых предложений в макете пока нет. Можно открыть поиск по названию в новой вкладке.' :
    'Для этой позиции пока нет предложений.';
  const vendorLink = exact ? 'Открыть карточку товара' : 'Открыть поиск по названию';
  const rows = vendors.map(([name, url]) => `<li><a class="seller-link" target="_blank" rel="noopener noreferrer" href="${url}"><span>${name}<small>${vendorLink}</small></span>${icon('external')}</a></li>`).join('');
  const sellerRows = `<p class="sheet__caption">${caption}</p>${rows ? `<ul class="seller-list">${rows}</ul>` : ''}`;
  showDialog('Где купить', `<div class="sheet-product">${photo(product, true)}<strong>${product.name}</strong></div>${sellerRows}<button class="secondary-button" data-action="close" type="button">Вернуться</button>`, trigger);
}
function showFilters(trigger) {
  showDialog('Фильтры каталога', `<form class="filter-form" id="filters">
    <label>Раздел плана<select name="category">${Object.entries(categoryNames).map(([id, name]) => `<option value="${id}" ${id === route.category ? 'selected' : ''}>${name}</option>`).join('')}</select></label>
    <label>Бренд в макете<select name="brand"><option value="all">Все бренды</option>${brands.map(brand => `<option ${brand === route.brand ? 'selected' : ''}>${brand}</option>`).join('')}</select></label>
    <button class="primary-button" type="submit">Показать товары</button></form>`, trigger);
}
function toggleFavorite(product, trigger) {
  const active = !favorites.has(product.id);
  if (active) favorites.add(product.id);
  else favorites.delete(product.id);
  try { localStorage.setItem(favoriteKey, JSON.stringify([...favorites])); } catch { /* Remains active for this view. */ }
  selectors.status.textContent = active ? 'Товар сохранён в избранное' : 'Товар убран из избранного';
  if (route.view === 'favorites') {
    render();
    (selectors.other.querySelector('.favorite-toggle') || selectors.other.querySelector('[data-action="catalog"]')).focus({ preventScroll: true });
    return;
  }
  const wrapper = document.createElement('template');
  wrapper.innerHTML = favoriteButton(product);
  const updated = wrapper.content.firstElementChild;
  trigger.replaceWith(updated);
  updated.focus({ preventScroll: true });
}
selectors.input.addEventListener('input', () => updateCatalog({ search: selectors.input.value }));
selectors.form.addEventListener('submit', event => {
  if (!connectedOrigin) return;
  event.preventDefault();
  const url = new URL('first-day/', location.href);
  url.searchParams.set('shopQuery', selectors.input.value.trim().slice(0, 160));
  url.hash = 'assistant';
  location.assign(url);
});
selectors.dialog.addEventListener('close', () => { if (dialogTrigger?.isConnected) dialogTrigger.focus({ preventScroll: true }); });
selectors.dialog.addEventListener('click', event => { if (event.target === selectors.dialog) {
  const bounds = selectors.dialog.getBoundingClientRect();
  if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) selectors.dialog.close();
} });
selectors.dialog.addEventListener('submit', event => {
  if (event.target.id !== 'filters') return;
  event.preventDefault();
  const filters = new FormData(event.target);
  updateCatalog({ category: filters.get('category'), brand: filters.get('brand') });
  selectors.dialog.close();
});
document.addEventListener('click', event => {
  const trigger = event.target.closest('[data-action]');
  if (!trigger || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const { action, id } = trigger.dataset;
  event.preventDefault();
  switch (action) {
    case 'catalog': visit('catalog'); break;
    case 'favorites': visit('favorites'); break;
    case 'plan': visit('plan'); break;
    case 'detail': visit('detail', id); break;
    case 'buy': {
      const product = productById(id);
      if (product) showSellers(product, trigger);
      break;
    }
    case 'filter': showFilters(trigger); break;
    case 'close': selectors.dialog.close(); break;
    case 'toggle-favorite': {
      const product = productById(id);
      if (product) toggleFavorite(product, trigger);
      break;
    }
    case 'category':
      updateCatalog({ category: id });
      selectors.categories.querySelector('[aria-pressed="true"]').focus({ preventScroll: true });
      break;
    case 'clear-brand': updateCatalog({ brand: 'all' }); document.querySelector('[data-action="filter"]').focus({ preventScroll: true }); break;
    case 'clear-search': selectors.input.value = ''; updateCatalog({ search: '' }); selectors.input.focus(); break;
    case 'reset': selectors.input.value = ''; updateCatalog({ search: '', category: 'all', brand: 'all' }); selectors.input.focus(); break;
    case 'back': if (route.returnView) history.back(); else visit('catalog'); break;
  }
});
window.addEventListener('storage', event => {
  if (event.key && !event.key.startsWith(demoCatalogKey + 'shop:')) return;
  const focused = document.activeElement;
  const focusedId = focused?.dataset.id;
  inventory = visibleShopProducts();
  if (selectors.dialog.open && dialogTrigger?.dataset.id && !productById(dialogTrigger.dataset.id)) selectors.dialog.close();
  render();
  if (!focused?.isConnected && focusedId) {
    const replacement = [...document.querySelectorAll('[data-id]')].find(element => element.dataset.id === focusedId && element.dataset.action === focused.dataset.action);
    (replacement || selectors.title).focus({ preventScroll: true });
  }
});
saveRoute();
render();
