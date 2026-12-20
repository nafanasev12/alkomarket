const MOSCOW = [55.7558, 37.6173];
const STORAGE_KEY = 'alkokarta.demo.v1';
const LEGAL_HOURS = { starts: 23, ends: 8 };

const demoShops = [
  { id: 'demo-01', name: 'Демо-точка № 01', address: 'Район Арбат · условный адрес', lat: 55.7528, lng: 37.5924, types: ['beer', 'strong'], hours: 'Демо-график', rating: 4.7, reviews: 18, initials: '01' },
  { id: 'demo-02', name: 'Демо-точка № 02', address: 'Пресненский район · условный адрес', lat: 55.7612, lng: 37.5798, types: ['beer'], hours: 'Демо-график', rating: 4.5, reviews: 12, initials: '02' },
  { id: 'demo-03', name: 'Демо-точка № 03', address: 'Тверской район · условный адрес', lat: 55.7668, lng: 37.6157, types: ['strong'], hours: 'Демо-график', rating: 4.8, reviews: 24, initials: '03' },
  { id: 'demo-04', name: 'Демо-точка № 04', address: 'Замоскворечье · условный адрес', lat: 55.7389, lng: 37.6291, types: ['beer', 'strong'], hours: 'Демо-график', rating: 4.4, reviews: 9, initials: '04' },
  { id: 'demo-05', name: 'Демо-точка № 05', address: 'Хамовники · условный адрес', lat: 55.7443, lng: 37.5795, types: ['beer'], hours: 'Демо-график', rating: 4.6, reviews: 15, initials: '05' },
  { id: 'demo-06', name: 'Демо-точка № 06', address: 'Басманный район · условный адрес', lat: 55.7638, lng: 37.6462, types: ['strong'], hours: 'Демо-график', rating: 4.3, reviews: 7, initials: '06' },
];

const demoReviews = {
  'demo-01': [
    { author: 'Гость', rating: 5, text: 'Демо-отзыв. Информация добавлена для примера интерфейса.', date: 'пример' },
    { author: 'Гость', rating: 4, text: 'Адреса и ассортимент нужно подтвердить перед запуском.', date: 'пример' },
  ],
  'demo-03': [{ author: 'Гость', rating: 5, text: 'Демонстрационная запись. Не является реальным отзывом.', date: 'пример' }],
};

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const state = {
  filter: 'all', query: '', shops: [...demoShops], selectedId: null,
  userLocation: null, nearestSort: false, markers: new Map(), pinMode: false,
  pickedPoint: null, map: null, telegramUser: null, serverReviews: [],
};

function loadLocal() {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{"shops":[],"reviews":[]}'); }
  catch { return { shops: [], reviews: [] }; }
}
function saveLocal(data) { localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); }
function escapeHTML(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}
function distanceKm(a, b) {
  const rad = (n) => n * Math.PI / 180;
  const dLat = rad(b[0] - a[0]); const dLng = rad(b[1] - a[1]);
  const calc = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(calc), Math.sqrt(1 - calc));
}
function formatDistance(shop) {
  const from = state.userLocation || MOSCOW;
  const km = distanceKm(from, [shop.lat, shop.lng]);
  return km < 1 ? `${Math.max(50, Math.round(km * 1000 / 50) * 50)} м` : `${km.toFixed(1).replace('.', ',')} км`;
}
function getReviews(id) {
  const local = loadLocal().reviews.filter((review) => review.shopId === id && review.status !== 'pending');
  return [...(demoReviews[id] || []), ...state.serverReviews.filter((review) => review.shopId === id), ...local];
}
function getVisibleShops() {
  const query = state.query.trim().toLocaleLowerCase('ru');
  const shops = state.shops.filter((shop) => {
    const matchesFilter = state.filter === 'all' || shop.types.includes(state.filter);
    const text = `${shop.name} ${shop.address}`.toLocaleLowerCase('ru');
    return matchesFilter && (!query || text.includes(query));
  });
  if (state.nearestSort) shops.sort((a, b) => distanceKm(state.userLocation || MOSCOW, [a.lat, a.lng]) - distanceKm(state.userLocation || MOSCOW, [b.lat, b.lng]));
  return shops;
}
function typeLabel(type) { return type === 'beer' ? 'Пиво и лёгкое' : 'Крепкий алкоголь'; }
function totalRating(shop) {
  const reviews = getReviews(shop.id);
  if (!reviews.length) return { rating: shop.rating || 0, count: shop.reviews || 0 };
  const avg = reviews.reduce((sum, item) => sum + Number(item.rating || 0), 0) / reviews.length;
  return { rating: avg, count: (shop.reviews || 0) + reviews.length };
}

function renderList() {
  const list = $('#shopList');
  const shops = getVisibleShops();
  $('#resultCount').textContent = String(shops.length).padStart(2, '0');
  const demoCount = shops.filter((shop) => shop.id.startsWith('demo-')).length;
  $('#mapStatus').textContent = `Москва · ${demoCount} демо · ${shops.length - demoCount} от сообщества`;
  $('#emptyState').classList.toggle('hidden', shops.length > 0);
  list.classList.toggle('hidden', shops.length === 0);
  list.innerHTML = shops.map((shop) => {
    const rating = totalRating(shop);
    const pending = shop.pending ? '<span class="shop-tag pending">НА МОДЕРАЦИИ</span>' : (shop.id.startsWith('demo-') ? '' : '<span class="shop-tag approved">ПРОВЕРЕНО МОДЕРАТОРОМ</span>');
    return `<article class="shop-card ${state.selectedId === shop.id ? 'selected' : ''}" data-shop-id="${escapeHTML(shop.id)}" tabindex="0">
      <div class="shop-emblem ${shop.types.includes('strong') && !shop.types.includes('beer') ? 'strong' : ''}">${escapeHTML(shop.initials || 'М')}</div>
      <div class="shop-copy"><strong class="shop-name">${escapeHTML(shop.name)}</strong><div class="shop-address">${escapeHTML(shop.address)}</div>
        <div class="shop-tags">${shop.types.map((type) => `<span class="shop-tag ${type === 'strong' ? 'strong' : ''}">${escapeHTML(typeLabel(type))}</span>`).join('')}${pending}</div>
      </div><div class="shop-meta"><span class="shop-distance">${formatDistance(shop)}</span><span class="shop-rating"><b>★</b> ${rating.rating ? rating.rating.toFixed(1) : '—'}</span></div>
    </article>`;
  }).join('');
  $$('.shop-card', list).forEach((card) => {
    card.addEventListener('click', () => selectShop(card.dataset.shopId));
    card.addEventListener('keydown', (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); selectShop(card.dataset.shopId); } });
  });
  renderMarkers(shops);
}

function markerIcon(shop) {
  const klass = shop.pending ? ' pin-pending' : '';
  const strong = shop.types.includes('strong') && !shop.types.includes('beer') ? ' strong' : '';
  return L.divIcon({ className: 'custom-marker', html: `<div class="pin-shell${klass}"><div class="pin-shape${strong}"></div></div>`, iconSize: [36, 42], iconAnchor: [18, 40], popupAnchor: [0, -36] });
}
function popupHTML(shop) {
  return `<div class="map-popup"><b>${escapeHTML(shop.name)}</b><p>${escapeHTML(shop.address)}</p><p>${shop.types.map(typeLabel).join(' · ')}</p><button data-open-shop="${escapeHTML(shop.id)}">Отзывы и детали</button></div>`;
}
function renderMarkers(shops) {
  if (!state.map) return;
  const visibleIds = new Set(shops.map((shop) => shop.id));
  for (const [id, marker] of state.markers) if (!visibleIds.has(id)) { marker.remove(); state.markers.delete(id); }
  for (const shop of shops) {
    let marker = state.markers.get(shop.id);
    if (marker) { marker.setIcon(markerIcon(shop)); marker.setPopupContent(popupHTML(shop)); }
    else {
      marker = L.marker([shop.lat, shop.lng], { icon: markerIcon(shop), keyboard: true }).bindPopup(popupHTML(shop), { closeButton: true });
      marker.addTo(state.map); marker.on('click', () => { state.selectedId = shop.id; renderList(); }); state.markers.set(shop.id, marker);
    }
  }
}
function selectShop(id) {
  const shop = state.shops.find((item) => item.id === id);
  if (!shop) return;
  state.selectedId = id; renderList(); state.map?.flyTo([shop.lat, shop.lng], Math.max(state.map.getZoom(), 15), { duration: .55 });
  const marker = state.markers.get(id); if (marker) marker.openPopup();
}

function showToast(message, kind = '') {
  const item = document.createElement('div'); item.className = `toast ${kind}`; item.textContent = message; $('#toastRegion').append(item);
  window.setTimeout(() => item.remove(), 3600);
}
function openModal(html) {
  $('#modalContent').innerHTML = html; $('#modalBackdrop').classList.remove('hidden'); document.body.style.overflow = 'hidden';
  $('#modalClose').focus();
}
function closeModal() {
  $('#modalBackdrop').classList.add('hidden'); document.body.style.overflow = ''; $('#modalContent').innerHTML = '';
}
function showDetail(shopId) {
  const shop = state.shops.find((item) => item.id === shopId); if (!shop) return;
  const reviews = getReviews(shop.id); const rating = totalRating(shop);
  const reviewsHTML = reviews.length ? reviews.map((review) => `<div class="review-item"><div class="review-head"><b>${escapeHTML(review.author || 'Гость')}</b><span>${'★'.repeat(Math.max(1, Number(review.rating || 1)))} · ${escapeHTML(review.date || 'пример')}</span></div><p>${escapeHTML(review.text)}</p></div>`).join('') : '<p class="field-hint">Пока нет подтверждённых отзывов.</p>';
  openModal(`<p class="modal-eyebrow">ДЕМОНСТРАЦИОННАЯ ТОЧКА · ДАННЫЕ НЕ ПРОВЕРЕНЫ</p><h2 id="modalTitle">${escapeHTML(shop.name)}</h2><p class="modal-intro">${escapeHTML(shop.address)}<br />Время работы и ассортимент требуют подтверждения.</p>
    <div class="detail-stats"><span>★ <strong>${rating.rating ? rating.rating.toFixed(1) : '—'}</strong></span><span>${rating.count} отзывов</span><span>${formatDistance(shop)}</span></div>
    <div class="shop-tags">${shop.types.map((type) => `<span class="shop-tag ${type === 'strong' ? 'strong' : ''}">${escapeHTML(typeLabel(type))}</span>`).join('')}</div>
    <div class="legal-card">Категории показывают типы, которые указали пользователи. Они не подтверждают наличие товара или его доступность для продажи.</div>
    <div style="display:flex;justify-content:space-between;align-items:center;margin-top:19px"><strong style="font:700 12px Manrope">Отзывы сообщества</strong><button class="secondary-button" id="writeReview">Оставить отзыв</button></div>
    <div style="margin-top:9px">${reviewsHTML}</div>`);
  $('#writeReview').addEventListener('click', () => showReviewForm(shop));
}

function showReviewForm(shop) {
  openModal(`<p class="modal-eyebrow">ОТЗЫВ СООБЩЕСТВУ</p><h2 id="modalTitle">Расскажите о точке</h2><p class="modal-intro">Отзыв отправится на модерацию и станет виден после проверки.</p>
    <form id="reviewForm"><div class="form-field"><label>Оценка</label><div class="stars" aria-label="Выберите оценку">
      ${[5, 4, 3, 2, 1].map((value) => `<input type="radio" name="rating" id="star${value}" value="${value}" ${value === 5 ? 'checked' : ''}><label for="star${value}" title="${value}">★</label>`).join('')}
    </div></div><div class="form-field"><label for="reviewText">Комментарий</label><textarea id="reviewText" maxlength="600" placeholder="Коротко и по делу" required></textarea></div>
    <p class="field-hint">Не публикуйте личные данные и не предлагайте обходить ограничения продажи.</p><button class="primary-button" type="submit">Отправить на проверку</button></form>`);
  $('#reviewForm').addEventListener('submit', async (event) => {
    event.preventDefault(); const button = $('button[type="submit"]', event.currentTarget); button.disabled = true;
    const rating = Number(new FormData(event.currentTarget).get('rating') || 5); const text = $('#reviewText').value.trim();
    try { await submitReview(shop.id, rating, text); closeModal(); showToast('Отзыв отправлен на модерацию. Спасибо!'); }
    catch (error) { button.disabled = false; showToast(error.message, 'error'); }
  });
}

function showAddForm() {
  const point = state.pickedPoint || state.userLocation || MOSCOW;
  openModal(`<p class="modal-eyebrow">ПОМОГИТЕ СООБЩЕСТВУ</p><h2 id="modalTitle">Добавить магазин</h2><p class="modal-intro">Новая точка появится на карте после проверки модератором.</p>
    <form id="shopForm"><div class="form-field"><label for="shopName">Название или описание</label><input id="shopName" maxlength="80" placeholder="Например, магазин у метро" required></div>
      <div class="form-field"><label for="shopAddress">Адрес или ориентир</label><input id="shopAddress" maxlength="140" placeholder="Улица, дом, район" required></div>
      <div class="form-field"><label for="shopHours">Часы работы (если знаете)</label><input id="shopHours" maxlength="40" placeholder="Необязательно"></div>
      <div class="form-field"><label>Ассортимент по данным пользователя</label><label class="check-row"><input type="checkbox" name="type" value="beer"> Пиво и слабоалкогольные напитки</label><label class="check-row"><input type="checkbox" name="type" value="strong"> Крепкий алкоголь</label></div>
      <div class="map-pin-instruction" id="pinInfo">${state.pickedPoint ? 'Метка выбрана на карте. Проверьте адрес перед отправкой.' : 'Координаты будут приблизительными. Для точной метки закройте форму и нажмите на карту.'}<br><span class="field-hint">${point[0].toFixed(5)}, ${point[1].toFixed(5)}</span></div>
      <button class="primary-button" type="submit">Отправить на проверку</button><p class="field-hint" style="margin-top:10px">Добавляя информацию, вы подтверждаете, что она не призывает нарушать местные правила продажи.</p>
    </form>`);
  $('#shopForm').addEventListener('submit', async (event) => {
    event.preventDefault(); const form = event.currentTarget; const button = $('button[type="submit"]', form); button.disabled = true;
    const types = $$('input[name="type"]:checked', form).map((input) => input.value);
    if (!types.length) { button.disabled = false; showToast('Выберите хотя бы одну категорию.', 'warn'); return; }
    const payload = { name: $('#shopName').value.trim(), address: $('#shopAddress').value.trim(), hours: $('#shopHours').value.trim() || 'Не указано', types, lat: point[0], lng: point[1] };
    try { await submitShop(payload); closeModal(); state.pickedPoint = null; showToast('Точка отправлена на модерацию. Спасибо!'); }
    catch (error) { button.disabled = false; showToast(error.message, 'error'); }
  });
}

async function telegramInitData() {
  const tg = window.Telegram?.WebApp;
  if (!tg) return '';
  try { tg.ready(); tg.expand(); tg.setHeaderColor?.('#f3f4ef'); tg.setBackgroundColor?.('#f3f4ef'); } catch { /* browser preview */ }
  state.telegramUser = tg.initDataUnsafe?.user || null;
  if (state.telegramUser?.first_name) $('#avatarLetter').textContent = state.telegramUser.first_name.trim().slice(0, 1).toLocaleUpperCase('ru');
  return tg.initData || '';
}
let initDataPromise;
async function api(path, options = {}) {
  initDataPromise ||= telegramInitData();
  const initData = await initDataPromise;
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (initData) headers['X-Telegram-Init-Data'] = initData;
  const response = await fetch(path, { ...options, headers, body: options.body ? JSON.stringify(options.body) : undefined });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Не удалось отправить данные. Попробуйте позже.');
  return data;
}
async function submitShop(payload) {
  let created;
  try { created = await api('/api/shops', { method: 'POST', body: payload }); }
  catch (error) { if (error.message === 'Failed to fetch') throw new Error('Сервер пока недоступен. Проверьте, что приложение запущено.'); throw error; }
  const local = loadLocal(); const id = created.id || `local-${Date.now()}`;
  local.shops.push({ ...payload, id, initials: payload.name.trim().slice(0, 2).toLocaleUpperCase('ru'), pending: true }); saveLocal(local);
  state.shops.push({ ...payload, id, initials: payload.name.trim().slice(0, 2).toLocaleUpperCase('ru'), pending: true }); renderList();
}
async function submitReview(shopId, rating, text) {
  try { await api(`/api/shops/${encodeURIComponent(shopId)}/reviews`, { method: 'POST', body: { rating, text } }); }
  catch (error) { if (error.message === 'Failed to fetch') throw new Error('Сервер пока недоступен. Попробуйте позже.'); throw error; }
  const local = loadLocal(); local.reviews.push({ shopId, rating, text, author: state.telegramUser?.first_name || 'Гость', status: 'pending', date: 'на проверке' }); saveLocal(local);
}

function requestLocation() {
  if (!navigator.geolocation) { showToast('Геолокация недоступна в этом браузере.', 'warn'); return; }
  $('#locateButton').classList.add('locating');
  navigator.geolocation.getCurrentPosition((position) => {
    state.userLocation = [position.coords.latitude, position.coords.longitude]; state.nearestSort = true; renderList();
    const nearest = getVisibleShops()[0]; state.map.flyTo(state.userLocation, 14, { duration: .6 });
    if (nearest) { selectShop(nearest.id); showToast(`Ближайшая демонстрационная точка — ${formatDistance(nearest)}. Данные не подтверждены.`); }
    else showToast('Рядом пока нет отмеченных точек.');
    $('#locateButton').classList.remove('locating');
  }, () => { $('#locateButton').classList.remove('locating'); showToast('Не удалось получить геопозицию. Разрешите доступ или выберите точку на карте.', 'warn'); }, { enableHighAccuracy: false, timeout: 9000, maximumAge: 60000 });
}

function showLegalInfo() {
  const hour = Number(new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', hour12: false, timeZone: 'Europe/Moscow' }).format(new Date()));
  const restricted = hour >= LEGAL_HOURS.starts || hour < LEGAL_HOURS.ends;
  const text = restricted
    ? 'Сейчас действует ограничение на розничную продажу алкоголя в Москве. Приложение не подсказывает магазины для обхода ограничений.'
    : 'В Москве розничная продажа алкоголя ограничена с 23:00 до 08:00. Уточняйте правила региона.';
  $('#legalText').textContent = text;
}

function initMap() {
  if (!window.L) { showToast('Не загрузилась карта. Проверьте подключение к интернету.', 'warn'); return; }
  state.map = L.map('map', { zoomControl: false, attributionControl: false, scrollWheelZoom: true, tap: true }).setView(MOSCOW, 13);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }).addTo(state.map);
  state.map.on('click', (event) => {
    if (!state.pinMode) return;
    state.pickedPoint = [event.latlng.lat, event.latlng.lng]; state.pinMode = false; state.map.getContainer().style.cursor = '';
    showToast('Метка выбрана. Заполните карточку магазина.'); showAddForm();
  });
  state.map.on('popupopen', (event) => {
    const button = event.popup.getElement()?.querySelector('[data-open-shop]');
    if (button) button.addEventListener('click', () => showDetail(button.dataset.openShop), { once: true });
  });
  $('#zoomIn').addEventListener('click', () => state.map.zoomIn()); $('#zoomOut').addEventListener('click', () => state.map.zoomOut());
  renderList();
}

function setup() {
  const saved = loadLocal();
  state.shops.push(...saved.shops.map((shop) => ({ ...shop, pending: true })));
  $('#searchInput').addEventListener('input', (event) => { state.query = event.target.value; renderList(); });
  $$('.filter-chip').forEach((chip) => chip.addEventListener('click', () => {
    state.filter = chip.dataset.filter; $$('.filter-chip').forEach((item) => item.classList.toggle('active', item === chip)); renderList();
  }));
  $('#sortButton').addEventListener('click', () => {
    if (!state.userLocation) { state.nearestSort = !state.nearestSort; renderList(); showToast(state.nearestSort ? 'Сортировка от центра Москвы.' : 'Исходный порядок точек.'); return; }
    state.nearestSort = !state.nearestSort; renderList(); showToast(state.nearestSort ? 'Сначала ближайшие магазины.' : 'Исходный порядок точек.');
  });
  $('#locateButton').addEventListener('click', requestLocation);
  $('#addShopButton').addEventListener('click', () => {
    if (state.pickedPoint) { showAddForm(); return; }
    if (state.pinMode) { state.pinMode = false; state.map.getContainer().style.cursor = ''; showToast('Выбор точки отменён.'); return; }
    state.pinMode = true; closeModal(); state.map.getContainer().style.cursor = 'crosshair';
    showToast('Нажмите на карту, чтобы поставить метку магазина.');
  });
  $('#modalClose').addEventListener('click', closeModal); $('#modalBackdrop').addEventListener('click', (event) => { if (event.target === $('#modalBackdrop')) closeModal(); });
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape') { closeModal(); if (state.pinMode) { state.pinMode = false; state.map.getContainer().style.cursor = ''; } } });
  $('#dismissLegal').addEventListener('click', () => $('#legalNotice').classList.add('hidden'));
  $('#aboutLink').addEventListener('click', (event) => { event.preventDefault(); openModal('<p class="modal-eyebrow">ПРОЕКТ</p><h2 id="modalTitle">Карта от сообщества</h2><p class="modal-intro">АлкоКарта — демонстрационный прототип каталога. Точки, отзывы и график на этой версии не подтверждены и не описывают реальные магазины.</p><div class="legal-card">Перед публичным запуском нужны проверяемые источники данных, региональные правила, модерация и опубликованная политика обработки данных.</div>'); });
  $('#rulesLink').addEventListener('click', (event) => { event.preventDefault(); openModal('<p class="modal-eyebrow">ПРАВИЛА СООБЩЕСТВА</p><h2 id="modalTitle">Достоверно и уважительно</h2><p class="modal-intro">Указывайте только то, что можете подтвердить. Не добавляйте личные сведения, предложения обходить ограничения продажи или информацию о незаконной торговле. Все новые точки и отзывы проходят модерацию.</p>'); });
  $('#profileButton').addEventListener('click', () => showToast(state.telegramUser ? `Привет, ${state.telegramUser.first_name}!` : 'Профиль появится после запуска в Telegram.'));
  initMap(); showLegalInfo(); initDataPromise = telegramInitData(); loadPublicData();
  const ageAccepted = localStorage.getItem('alkokarta.age18') === 'yes';
  if (!ageAccepted) $('#ageGate').classList.remove('hidden');
  $('#ageConfirm').addEventListener('click', () => { localStorage.setItem('alkokarta.age18', 'yes'); $('#ageGate').classList.add('hidden'); });
}

async function loadPublicData() {
  try {
    const result = await api('/api/shops');
    const publicShops = (result.shops || []).map((shop) => ({ ...shop, initials: shop.name.trim().slice(0, 2).toLocaleUpperCase('ru') }));
    state.shops = [...demoShops, ...publicShops, ...loadLocal().shops.map((shop) => ({ ...shop, pending: true }))];
    state.serverReviews = result.reviews || [];
    renderList();
  } catch { /* demo view stays available if the API is temporarily offline */ }
}

setup();
