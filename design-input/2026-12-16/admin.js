import { demoCatalogKey, labProducts, readLabProducts, shopDescriptionLimit, validLabPrice, validShopDescription, writeCatalogChange } from './admin-catalog.js';
import { inventory, normalize, readShopProducts } from './shop-catalog.js';
import { coachLinkKey, firstDayKey, readCoachLink, readDemoRecord } from './first-day/coach-bridge.js';

const find = id => document.getElementById(id);
const catalog = find('admin-catalog');
const rows = find('catalog-rows');
const search = find('catalog-search');
const status = find('admin-status');
const editor = find('admin-editor');
const price = find('lab-price');
const description = find('shop-description');
const visible = find('shop-visible');
const error = find('editor-error');
const number = new Intl.NumberFormat('ru-RU');
const config = {
  labs: { title: 'Пакеты и исследования', column: 'Цена, ₽', preview: 'Каталог анализов', url: '../labs.html#catalog', source: labProducts, read: readLabProducts },
  shop: { title: 'Товары', column: 'Видимость', preview: 'Открыть витрину', url: 'shop.html', source: inventory, read: readShopProducts }
};
let section = 'overview';
let editedProduct = null;
let focusRow = null;
let savedId = null;
description.maxLength = shopDescriptionLimit;

function renderRows() {
  const phrase = normalize(search.value);
  const products = config[section].read();
  const matches = products.filter(product => normalize(`${product.name} ${product.type || product.brand}`).includes(phrase));
  const focusedRow = rows.contains(document.activeElement) ? document.activeElement.dataset.product : '';
  rows.replaceChildren(...matches.map(product => {
    const row = document.createElement('tr');
    const name = document.createElement('th');
    const detail = document.createElement('small');
    const value = row.insertCell();
    const actions = row.insertCell();
    const edit = document.createElement('button');
    name.scope = 'row';
    detail.className = 'hint';
    detail.textContent = product.type || product.brand;
    name.append(product.name, detail);
    if (product.id === savedId) {
      const saved = document.createElement('small');
      saved.className = 'admin-saved';
      saved.textContent = 'Сохранено';
      name.append(saved);
    }
    row.prepend(name);
    value.className = 'admin-value';
    if (section === 'labs') value.textContent = number.format(product.price);
    else {
      value.textContent = product.hidden ? 'Скрыт' : 'На витрине';
      value.dataset.published = String(!product.hidden);
    }
    edit.type = 'button';
    edit.className = 'button secondary';
    edit.dataset.product = product.id;
    edit.textContent = 'Изменить';
    edit.setAttribute('aria-label', `Изменить «${product.name}»`);
    edit.setAttribute('aria-haspopup', 'dialog');
    actions.append(edit);
    return row;
  }));
  catalog.querySelector('table').hidden = !matches.length;
  find('admin-empty').hidden = matches.length > 0;
  find('search-count').textContent = phrase ? `Найдено ${matches.length} из ${products.length}` : `Всего ${products.length}`;
  if (focusedRow) (rows.querySelector(`[data-product="${focusedRow}"]`) || search).focus({ preventScroll: true });
}

function renderOverview() {
  const products = readShopProducts();
  const demo = readDemoRecord(firstDayKey);
  const profile = demo?.profile?.id;
  const coach = readCoachLink(profile);
  find('lab-count').textContent = `Позиций ${labProducts.length}`;
  find('shop-count').textContent = `На витрине ${products.filter(product => !product.hidden).length} из ${products.length}`;
  find('demo-profile-state').textContent = profile ? 'Создан' : 'Не создан';
  find('demo-coach-state').textContent = !coach ? 'Не подключена' : coach.revoked ? 'Доступ отозван' : 'Подключена';
}

function openSection() {
  const hash = location.hash.slice(1);
  section = Object.hasOwn(config, hash) ? hash : 'overview';
  const page = config[section];
  const overview = find('admin-overview');
  const focusInOverview = overview.contains(document.activeElement);
  const focusInCatalog = catalog.contains(document.activeElement);
  if (editor.open) editor.close();
  document.querySelectorAll('.admin-nav a').forEach(tab => {
    if (tab.hash === '#' + section) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  });
  overview.hidden = Boolean(page);
  catalog.hidden = !page;
  search.value = '';
  status.textContent = '';
  savedId = null;
  if (!page) {
    renderOverview();
    if (focusInCatalog) document.querySelector('.admin-nav [aria-current]').focus();
    return;
  }
  find('admin-catalog-title').textContent = page.title;
  find('admin-column').textContent = page.column;
  const preview = find('client-preview');
  preview.href = page.url;
  preview.textContent = page.preview;
  renderRows();
  if (focusInOverview) find('admin-catalog-title').focus();
}

function openEditor(product) {
  editedProduct = product;
  const lab = section === 'labs';
  find('editor-title').textContent = product.name;
  find('editor-detail').textContent = product.type || product.brand;
  find('lab-editor').hidden = !lab;
  find('shop-editor').hidden = lab;
  price.disabled = !lab;
  description.disabled = lab;
  visible.disabled = lab;
  error.hidden = true;
  if (lab) price.value = product.price;
  else {
    description.value = product.description;
    visible.checked = !product.hidden;
  }
  editor.showModal();
  (lab ? price : description).focus();
}

function fieldError(message, field) {
  error.textContent = message;
  error.hidden = false;
  field.focus();
}

function editableValues(product) {
  return section === 'labs' ? { price: product.price } : { description: product.description, hidden: Boolean(product.hidden) };
}

find('admin-form').addEventListener('submit', event => {
  event.preventDefault();
  if (!editedProduct) return;
  const { id, name } = editedProduct;
  const page = config[section];
  const lab = section === 'labs';
  const descriptionText = description.value.trim();
  if (lab && !validLabPrice(price.valueAsNumber)) return fieldError('Введите целую цену больше нуля.', price);
  if (!lab && !validShopDescription(descriptionText)) return fieldError(`Введите описание до ${shopDescriptionLimit} знаков.`, description);
  const current = page.read().find(product => product.id === id);
  const currentValues = JSON.stringify(editableValues(current));
  const change = lab ? { price: price.valueAsNumber } : { description: descriptionText, hidden: !visible.checked };
  const nextValues = JSON.stringify(change);
  if (currentValues === nextValues) {
    editor.close();
    status.textContent = 'Изменений нет.';
    return;
  }
  if (currentValues !== JSON.stringify(editableValues(editedProduct))) {
    fieldError('Эту позицию обновили в другой вкладке. Откройте редактор снова, чтобы увидеть текущие данные.', lab ? price : description);
    return;
  }
  const source = page.source.find(product => product.id === id);
  try {
    writeCatalogChange(section, id, nextValues === JSON.stringify(editableValues(source)) ? null : change);
  } catch {
    fieldError('Не удалось сохранить данные в этом браузере. Введённые значения остались в форме.', lab ? price : description);
    return;
  }
  editor.close();
  savedId = id;
  renderRows();
  status.textContent = `Изменения для «${name}» сохранены.`;
});

rows.addEventListener('click', event => {
  const button = event.target.closest('button[data-product]');
  if (!button) return;
  focusRow = button.dataset.product;
  openEditor(config[section].read().find(product => product.id === focusRow));
});
find('editor-cancel').addEventListener('click', () => editor.close());
find('admin-form').addEventListener('input', () => { error.hidden = true; });
editor.addEventListener('close', () => {
  editedProduct = null;
  if (focusRow && !catalog.hidden) (rows.querySelector(`[data-product="${focusRow}"]`) || search).focus({ preventScroll: true });
  focusRow = null;
});
search.addEventListener('input', renderRows);
find('clear-search').addEventListener('click', () => {
  search.value = '';
  renderRows();
  search.focus();
});
window.addEventListener('hashchange', openSection);
window.addEventListener('storage', event => {
  const catalogChanged = !event.key || event.key.startsWith(demoCatalogKey);
  if (section === 'overview') {
    if (catalogChanged || [firstDayKey, coachLinkKey].includes(event.key)) renderOverview();
  } else if (catalogChanged) renderRows();
});
openSection();
