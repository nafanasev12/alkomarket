import { createServer } from 'node:http';
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
if (existsSync(path.join(root, '.env'))) process.loadEnvFile(path.join(root, '.env'));
const dataPath = path.resolve(process.env.DATA_PATH || path.join(root, 'data.json'));
const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || '127.0.0.1';
const botToken = process.env.TELEGRAM_BOT_TOKEN || '';
const adminToken = process.env.ADMIN_TOKEN || '';
const requireTelegramAuth = process.env.REQUIRE_TELEGRAM_AUTH === 'true';
const maxBodyBytes = 24 * 1024;
const allowedTypes = new Set(['beer', 'strong']);
const mimeTypes = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };
const publicFiles = new Map([
  ['/', 'index.html'], ['/index.html', 'index.html'], ['/app.js', 'app.js'], ['/styles.css', 'styles.css'],
  ['/admin.html', 'admin.html'], ['/admin.js', 'admin.js'], ['/admin.css', 'admin.css'],
  ['/vendor/leaflet/leaflet.js', 'vendor/leaflet/leaflet.js'], ['/vendor/leaflet/leaflet.css', 'vendor/leaflet/leaflet.css'],
  ['/vendor/leaflet/images/layers-2x.png', 'vendor/leaflet/images/layers-2x.png'], ['/vendor/leaflet/images/layers.png', 'vendor/leaflet/images/layers.png'],
  ['/vendor/leaflet/images/marker-icon-2x.png', 'vendor/leaflet/images/marker-icon-2x.png'], ['/vendor/leaflet/images/marker-icon.png', 'vendor/leaflet/images/marker-icon.png'],
  ['/vendor/leaflet/images/marker-shadow.png', 'vendor/leaflet/images/marker-shadow.png'], ['/vendor/leaflet/LICENSE', 'vendor/leaflet/LICENSE'],
]);

async function loadData() {
  try {
    const value = JSON.parse(await readFile(dataPath, 'utf8'));
    return { shops: Array.isArray(value.shops) ? value.shops : [], reviews: Array.isArray(value.reviews) ? value.reviews : [] };
  } catch { return { shops: [], reviews: [] }; }
}
let data = await loadData();
let saveQueue = Promise.resolve();
function persist() {
  saveQueue = saveQueue.then(async () => {
    const tempPath = `${dataPath}.tmp`;
    await writeFile(tempPath, JSON.stringify(data, null, 2), 'utf8');
    const { rename } = await import('node:fs/promises');
    await rename(tempPath, dataPath);
  });
  return saveQueue;
}
function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body), 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(body);
}
async function readJson(req) {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (Buffer.byteLength(raw) > maxBodyBytes) throw Object.assign(new Error('Слишком большой запрос.'), { status: 413 });
  }
  try { return JSON.parse(raw || '{}'); } catch { throw Object.assign(new Error('Проверьте формат данных.'), { status: 400 }); }
}
function validTelegramInitData(initData) {
  if (!botToken || !initData) return false;
  try {
    const params = new URLSearchParams(initData);
    const hash = params.get('hash');
    const authDate = Number(params.get('auth_date'));
    if (!hash || !/^[a-f0-9]{64}$/i.test(hash) || !Number.isFinite(authDate)) return false;
    if (Math.abs(Date.now() / 1000 - authDate) > 60 * 60 * 24) return false;
    params.delete('hash');
    params.delete('signature');
    const checkString = [...params.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([key, value]) => `${key}=${value}`).join('\n');
    const secretKey = createHmac('sha256', 'WebAppData').update(botToken).digest();
    const expected = createHmac('sha256', secretKey).update(checkString).digest();
    const provided = Buffer.from(hash, 'hex');
    return provided.length === expected.length && timingSafeEqual(provided, expected);
  } catch { return false; }
}
function getTelegramUser(req) {
  const initData = req.headers['x-telegram-init-data'];
  if (!botToken || typeof initData !== 'string' || !validTelegramInitData(initData)) return null;
  try { return JSON.parse(new URLSearchParams(initData).get('user') || 'null'); } catch { return null; }
}
function authorize(req) {
  const user = getTelegramUser(req);
  if (user) return user;
  if (requireTelegramAuth) return null;
  return { id: 'local-preview', first_name: 'Гость' };
}
function isAdmin(req) {
  if (!adminToken) return false;
  const provided = req.headers['x-admin-token'];
  if (typeof provided !== 'string') return false;
  const expected = Buffer.from(adminToken); const candidate = Buffer.from(provided);
  return expected.length === candidate.length && timingSafeEqual(expected, candidate);
}
function cleanString(value, maxLength) { return typeof value === 'string' ? value.trim().slice(0, maxLength) : ''; }
function validateShop(body) {
  const name = cleanString(body.name, 80); const address = cleanString(body.address, 140);
  const hours = cleanString(body.hours, 40); const types = [...new Set(Array.isArray(body.types) ? body.types.filter((type) => allowedTypes.has(type)) : [])];
  const lat = Number(body.lat); const lng = Number(body.lng);
  if (name.length < 2) throw Object.assign(new Error('Добавьте название магазина.'), { status: 400 });
  if (address.length < 4) throw Object.assign(new Error('Добавьте более подробный адрес.'), { status: 400 });
  if (!types.length) throw Object.assign(new Error('Выберите хотя бы одну категорию.'), { status: 400 });
  if (!Number.isFinite(lat) || lat < 41 || lat > 82 || !Number.isFinite(lng) || lng < 19 || lng > 180) throw Object.assign(new Error('Проверьте координаты точки.'), { status: 400 });
  return { name, address, hours: hours || 'Не указано', types, lat, lng };
}
function validateReview(body) {
  const rating = Number(body.rating); const text = cleanString(body.text, 600);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw Object.assign(new Error('Оценка должна быть от 1 до 5.'), { status: 400 });
  if (text.length < 8) throw Object.assign(new Error('Комментарий должен содержать не менее 8 символов.'), { status: 400 });
  return { rating, text };
}
function securityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Permissions-Policy', 'geolocation=(self)');
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' https://telegram.org; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob: https://*.tile.openstreetmap.org; connect-src 'self' https://*.tile.openstreetmap.org; frame-ancestors 'self'; base-uri 'self'; form-action 'self'");
}
async function handler(req, res) {
  securityHeaders(res);
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  if (url.pathname === '/api/health' && req.method === 'GET') return sendJson(res, 200, { ok: true, telegramAuthRequired: requireTelegramAuth });
  if (url.pathname === '/api/shops' && req.method === 'GET') {
    const visible = data.shops.filter((shop) => shop.status === 'approved');
    const shopIds = new Set(visible.map((shop) => shop.id));
    const reviews = data.reviews.filter((review) => review.status === 'approved' && (shopIds.has(review.shopId) || review.shopId.startsWith('demo-'))).map(({ status, submittedBy, ...review }) => review);
    return sendJson(res, 200, { shops: visible.map(({ status, submittedBy, ...shop }) => shop), reviews });
  }
  if (url.pathname === '/api/shops' && req.method === 'POST') {
    const user = authorize(req); if (!user) return sendJson(res, 401, { error: 'Откройте приложение через Telegram.' });
    const body = await readJson(req); const clean = validateShop(body);
    const shop = { id: randomUUID(), ...clean, status: 'pending', submittedBy: String(user.id), createdAt: new Date().toISOString() };
    data.shops.push(shop); await persist();
    return sendJson(res, 201, { id: shop.id, status: shop.status, message: 'Точка отправлена на модерацию.' });
  }
  const reviewMatch = url.pathname.match(/^\/api\/shops\/([^/]+)\/reviews$/);
  if (reviewMatch && req.method === 'POST') {
    const user = authorize(req); if (!user) return sendJson(res, 401, { error: 'Откройте приложение через Telegram.' });
    const shopId = decodeURIComponent(reviewMatch[1]);
    const knownShop = data.shops.some((shop) => shop.id === shopId && shop.status === 'approved') || shopId.startsWith('demo-');
    if (!knownShop) return sendJson(res, 404, { error: 'Точка не найдена.' });
    const body = await readJson(req); const clean = validateReview(body);
    const review = { id: randomUUID(), shopId, ...clean, status: 'pending', submittedBy: String(user.id), createdAt: new Date().toISOString() };
    data.reviews.push(review); await persist();
    return sendJson(res, 201, { id: review.id, status: review.status, message: 'Отзыв отправлен на модерацию.' });
  }
  if (url.pathname === '/api/admin/queue' && req.method === 'GET') {
    if (!isAdmin(req)) return sendJson(res, 401, { error: 'Нужен ключ модератора.' });
    return sendJson(res, 200, {
      shops: data.shops.filter((shop) => shop.status === 'pending'),
      reviews: data.reviews.filter((review) => review.status === 'pending'),
    });
  }
  const moderateShop = url.pathname.match(/^\/api\/admin\/shops\/([^/]+)$/);
  if (moderateShop && req.method === 'POST') {
    if (!isAdmin(req)) return sendJson(res, 401, { error: 'Нужен ключ модератора.' });
    const id = decodeURIComponent(moderateShop[1]); const body = await readJson(req);
    if (!['approved', 'rejected'].includes(body.status)) return sendJson(res, 400, { error: 'Недопустимое решение.' });
    const shop = data.shops.find((item) => item.id === id);
    if (!shop) return sendJson(res, 404, { error: 'Точка не найдена.' });
    shop.status = body.status; shop.moderatedAt = new Date().toISOString(); await persist();
    return sendJson(res, 200, { status: shop.status });
  }
  const moderateReview = url.pathname.match(/^\/api\/admin\/reviews\/([^/]+)$/);
  if (moderateReview && req.method === 'POST') {
    if (!isAdmin(req)) return sendJson(res, 401, { error: 'Нужен ключ модератора.' });
    const id = decodeURIComponent(moderateReview[1]); const body = await readJson(req);
    if (!['approved', 'rejected'].includes(body.status)) return sendJson(res, 400, { error: 'Недопустимое решение.' });
    const review = data.reviews.find((item) => item.id === id);
    if (!review) return sendJson(res, 404, { error: 'Отзыв не найден.' });
    review.status = body.status; review.moderatedAt = new Date().toISOString(); await persist();
    return sendJson(res, 200, { status: review.status });
  }
  if (url.pathname.startsWith('/api/')) return sendJson(res, 404, { error: 'Маршрут не найден.' });

  let publicPath;
  try { publicPath = decodeURIComponent(url.pathname); } catch { return sendJson(res, 400, { error: 'Некорректный путь.' }); }
  const fileName = publicFiles.get(publicPath);
  if (!fileName) return sendJson(res, 404, { error: 'Файл не найден.' });
  const filePath = path.join(root, fileName);
  try {
    const content = await readFile(filePath);
    res.writeHead(200, { 'Content-Type': mimeTypes[path.extname(filePath)] || 'application/octet-stream', 'Content-Length': content.length, 'Cache-Control': path.extname(filePath) === '.html' ? 'no-cache' : 'public, max-age=3600' });
    res.end(content);
  } catch { sendJson(res, 500, { error: 'Не удалось открыть страницу.' }); }
}

const server = createServer((req, res) => {
  handler(req, res).catch((error) => {
    console.error(error);
    if (!res.headersSent) sendJson(res, error.status || 500, { error: error.status ? error.message : 'Внутренняя ошибка сервера.' });
    else res.destroy();
  });
});
server.listen(port, host, () => console.log(`АлкоКарта доступна: http://localhost:${port}`));

process.on('SIGINT', () => server.close(() => process.exit(0)));
process.on('SIGTERM', () => server.close(() => process.exit(0)));
