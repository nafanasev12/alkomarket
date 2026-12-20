const tokenField = document.querySelector('#adminToken');
const authCard = document.querySelector('#authCard');
const authError = document.querySelector('#authError');
const queueContent = document.querySelector('#queueContent');
const emptyQueue = document.querySelector('#emptyQueue');
const shopsEl = document.querySelector('#shopQueue');
const reviewsEl = document.querySelector('#reviewQueue');
const tokenMemory = { value: '' };
const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
function toast(message, kind = '') { const el = document.createElement('div'); el.className = `toast ${kind}`; el.textContent = message; document.querySelector('#toastRegion').append(el); setTimeout(() => el.remove(), 3500); }
async function call(path, options = {}) {
  const response = await fetch(path, { ...options, headers: { 'Content-Type': 'application/json', 'X-Admin-Token': tokenMemory.value, ...(options.headers || {}) }, body: options.body ? JSON.stringify(options.body) : undefined });
  const body = await response.json().catch(() => ({})); if (!response.ok) throw new Error(body.error || 'Ошибка сервера.'); return body;
}
function renderQueue(data) {
  const shops = data.shops || []; const reviews = data.reviews || [];
  document.querySelector('#shopCount').textContent = shops.length; document.querySelector('#reviewCount').textContent = reviews.length;
  shopsEl.innerHTML = shops.map((shop) => `<article class="queue-card"><h3>${escapeHtml(shop.name)}</h3><p>${escapeHtml(shop.address)}</p><p>${(shop.types || []).map((type) => type === 'beer' ? 'Пиво и слабоалкогольное' : 'Крепкий алкоголь').map(escapeHtml).join(' · ')}</p><p>${escapeHtml(shop.hours || 'Часы не указаны')} · ${Number(shop.lat).toFixed(5)}, ${Number(shop.lng).toFixed(5)}</p><p class="queue-metadata">Добавлено ${escapeHtml(new Date(shop.createdAt).toLocaleString('ru-RU'))}</p><div class="queue-actions"><button class="approve-button" data-kind="shops" data-id="${escapeHtml(shop.id)}" data-status="approved">Одобрить</button><button class="reject-button" data-kind="shops" data-id="${escapeHtml(shop.id)}" data-status="rejected">Отклонить</button></div></article>`).join('');
  reviewsEl.innerHTML = reviews.map((review) => `<article class="queue-card"><h3>Отзыв · ${review.rating}/5</h3><p>${escapeHtml(review.text)}</p><p class="queue-metadata">Точка ${escapeHtml(review.shopId)} · ${escapeHtml(new Date(review.createdAt).toLocaleString('ru-RU'))}</p><div class="queue-actions"><button class="approve-button" data-kind="reviews" data-id="${escapeHtml(review.id)}" data-status="approved">Одобрить</button><button class="reject-button" data-kind="reviews" data-id="${escapeHtml(review.id)}" data-status="rejected">Отклонить</button></div></article>`).join('');
  document.querySelectorAll('[data-kind]').forEach((button) => button.addEventListener('click', async () => {
    button.disabled = true;
    try { await call(`/api/admin/${button.dataset.kind}/${encodeURIComponent(button.dataset.id)}`, { method: 'POST', body: { status: button.dataset.status } }); await loadQueue(); toast(button.dataset.status === 'approved' ? 'Запись опубликована.' : 'Запись отклонена.'); }
    catch (error) { button.disabled = false; toast(error.message, 'error'); }
  }));
  const count = shops.length + reviews.length;
  queueContent.classList.toggle('hidden', count === 0); emptyQueue.classList.toggle('hidden', count !== 0);
}
async function loadQueue() { const data = await call('/api/admin/queue'); renderQueue(data); }
document.querySelector('#adminLogin').addEventListener('submit', async (event) => {
  event.preventDefault(); tokenMemory.value = tokenField.value;
  try { await loadQueue(); authError.classList.add('hidden'); authCard.classList.add('hidden'); }
  catch (error) { tokenMemory.value = ''; authError.textContent = error.message; authError.classList.remove('hidden'); }
});
document.querySelector('#refreshQueue').addEventListener('click', async () => { try { await loadQueue(); toast('Очередь обновлена.'); } catch (error) { toast(error.message, 'error'); } });
