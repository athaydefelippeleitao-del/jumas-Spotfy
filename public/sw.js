// JUMAS Cancioneiro - Service Worker
const STATIC_CACHE = 'jumas-static-v2';
const API_CACHE = 'jumas-api-v3';

const STATIC_ASSETS = ['/manifest.webmanifest', '/jumas-192.png', '/jumas-512.png', '/mae-rainha.jpg', '/santuario.webp'];
const BUILD_ASSET = /^\/assets\/.+\.(?:m?js|css|woff2?|ttf|webp|png|jpe?g|svg|ico)$/i;

// APIs que devem ser cacheadas para uso offline (somente GET)
const CACHEABLE_APIS = [
  '/api/songs',
  '/api/songbooks',
  '/api/artists',
  '/api/academy',
  '/api/settings/loading-image',
  '/api/settings/app-icon',
];

// A primeira página já baixou os arquivos antes de o worker assumir o controle.
self.addEventListener('install', (event) => {
  event.waitUntil(
    fetch('/', { cache: 'no-cache' })
      .then(storeAppShell)
      .catch(() => {})
      .then(() => self.skipWaiting())
  );
});

// ─── Activate: limpar caches antigos ─────────────────────────────────────
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key.startsWith('jumas-api-') && key !== API_CACHE)
          .map((key) => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

// ─── Fetch: estratégia inteligente por tipo de request ────────────────────
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Ignorar requests que não sejam GET
  if (request.method !== 'GET') return;

  // Ignorar requests para outras origens (ex: Supabase Storage)
  if (url.origin !== self.location.origin) return;

  if (CACHEABLE_APIS.includes(url.pathname) && !url.search) {
    // API: Network-first com fallback para cache
    event.respondWith(networkFirstApi(event));
  } else if (url.pathname.startsWith('/api/')) {
    return;
  } else if (url.pathname === '/manifest.webmanifest') {
    event.respondWith(currentManifest(request));
  } else if (!url.search && (BUILD_ASSET.test(url.pathname) || STATIC_ASSETS.includes(url.pathname) || url.pathname === '/logo.png')) {
    event.respondWith(cacheFirstStatic(event));
  } else if (request.mode === 'navigate' || url.pathname === '/' || url.pathname === '/index.html') {
    event.respondWith(currentAppShell(event, url));
  }
});

function localAssets(text, pattern, base) {
  const paths = new Set();
  for (const [, value] of text.matchAll(pattern)) {
    const url = new URL(value, base);
    if (url.origin === self.location.origin && !url.search && BUILD_ASSET.test(url.pathname)) {
      paths.add(url.pathname);
    }
  }
  return [...paths];
}

// Uma rota inexistente na Vercel pode retornar o index.html com status 200.
function validAsset(response) {
  return response.status === 200 && !response.headers.get('content-type')?.includes('text/html');
}

async function ensureAsset(cache, path, refresh = false) {
  const stored = !refresh && await cache.match(path);
  if (stored && validAsset(stored)) return stored;
  const response = await fetch(path, { cache: refresh ? 'no-cache' : 'force-cache' });
  if (!validAsset(response)) throw new Error('Arquivo indisponível');
  await cache.put(path, response.clone());
  return response;
}

async function storeAppShell(response) {
  if (!response.ok || !response.headers.get('content-type')?.includes('text/html')) return;
  const cache = await caches.open(STATIC_CACHE);
  const html = await response.clone().text();
  const assets = localAssets(html, /(?:src|href)=["']([^"']+)["']/gi, self.location.origin);
  if (!assets.some(path => /\.m?js$/.test(path))) return;
  const previous = await cache.match('/index.html');
  const changed = !previous || await previous.text() !== html;

  // Só substituir o HTML anterior depois de garantir seus novos módulos e estilos.
  await Promise.all(assets.map(async path => {
    const asset = await ensureAsset(cache, path);
    if (!path.endsWith('.css')) return;
    const resources = localAssets(await asset.text(), /url\(\s*["']?([^"')\s]+)["']?\s*\)/gi, asset.url);
    await Promise.allSettled(resources.map(resource => ensureAsset(cache, resource)));
  }));
  await Promise.allSettled(STATIC_ASSETS.map(path => ensureAsset(cache, path, changed && !!previous)));
  // Estes módulos ficam disponíveis para a primeira abertura sem rede.
  // O conteúdo de contas e listas pessoais nunca faz parte deste pacote.
  const extras = html.match(/<meta name="jumas-offline" content="([^"]+)"/)?.[1] || '';
  const offline = extras.split(' ').filter(path => BUILD_ASSET.test(path) && !path.includes('..'));
  await Promise.allSettled(offline.map(path => ensureAsset(cache, path)));
  if (changed) await cache.put('/index.html', response);
}

async function currentManifest(request) {
  const cache = await caches.open(STATIC_CACHE).catch(() => null);
  try {
    const response = await fetch(request, { cache: 'no-cache' });
    if (validAsset(response)) {
      await cache?.put(request, response.clone()).catch(() => {});
      return response;
    }
  } catch { /* o manifesto anterior continua disponível sem rede */ }
  return (await cache?.match(request)) || Response.error();
}

async function currentAppShell(event, url) {
  let response;
  try {
    response = await fetch(event.request);
    if (!url.search && (url.pathname === '/' || url.pathname === '/index.html')) {
      event.waitUntil(storeAppShell(response.clone()).catch(() => {}));
    }
    if (response.status < 500) return response;
  } catch { /* Abrir a última versão completa se a rede falhar. */ }
  const cache = await caches.open(STATIC_CACHE);
  return (await cache.match('/index.html')) || response || new Response('Offline', { status: 503 });
}

// ─── Estratégia: Network-first para APIs ─────────────────────────────────
async function cachePublicData(path, response) {
  if (path === '/api/songs') {
    // O cache do service worker é compartilhado por todas as contas da origem.
    const { songs } = await response.json();
    for (const song of songs) delete song.isFavorite;
    response = Response.json({ songs }, { headers: { 'X-Offline': 'true' } });
  } else if (/private|no-store/i.test(response.headers.get('cache-control') || '')) {
    return;
  }
  const cache = await caches.open(API_CACHE);
  await cache.put(path, response);
}

async function networkFirstApi(event) {
  const { request } = event;
  const path = new URL(request.url).pathname;
  try {
    const networkResponse = await fetch(request);
    if (networkResponse.ok) {
      event.waitUntil(cachePublicData(path, networkResponse.clone()).catch(() => {}));
    }
    return networkResponse;
  } catch (err) {
    // Offline: retornar do cache
    const cache = await caches.open(API_CACHE).catch(() => null);
    const cached = await cache?.match(path);
    if (cached) {
      console.log('[SW] Offline - servindo do cache:', request.url);
      return cached;
    }
    // Sem cache: retornar erro amigável em JSON
    return new Response(
      JSON.stringify({ error: 'Sem conexão e sem dados em cache', offline: true }),
      {
        status: 503,
        headers: { 'Content-Type': 'application/json', 'X-Offline': 'true' },
      }
    );
  }
}

// ─── Estratégia: Cache-first para assets ─────────────────────────────────
async function cacheFirstStatic(event) {
  const { request } = event;
  const cache = await caches.open(STATIC_CACHE).catch(() => null);
  const cached = await cache?.match(request);
  if (cached && validAsset(cached)) return cached;
  const response = await fetch(request);
  if (cache && validAsset(response)) {
    event.waitUntil(cache.put(request, response.clone()).catch(() => {}));
  }
  return response;
}

// ─── Mensagem: forçar atualização do SW ──────────────────────────────────
self.addEventListener('message', (event) => {
  if (event.data === 'skipWaiting') {
    self.skipWaiting();
  }
});
