const CACHE_PREFIX = 'datacenter-omnia-';
const APP_VERSION = '20261222_dh_isolation_v297';
const SHELL_CACHE = `${CACHE_PREFIX}shell-${APP_VERSION}`;
const RUNTIME_CACHE = `${CACHE_PREFIX}runtime-${APP_VERSION}`;
const PROJECTS_CACHE = `${CACHE_PREFIX}projetos-v2`;

const APP_SHELL = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  `/styles.css?v=${APP_VERSION}`,
  `/offline-sync.js?v=${APP_VERSION}`,
  `/inventory.js?v=${APP_VERSION}`,
  `/cautelas.js?v=${APP_VERSION}`,
  `/radios.js?v=${APP_VERSION}`,
  `/spools.js?v=${APP_VERSION}`,
  `/planta3d.js?v=${APP_VERSION}`,
  `/projetos-vistas.js?v=${APP_VERSION}`,
  `/support-type-modal.js?v=${APP_VERSION}`,
  `/support-reports.js?v=${APP_VERSION}`,
  `/checkin-map.js?v=${APP_VERSION}`,
  `/checkin.js?v=${APP_VERSION}`,
  `/qr-scanner.js?v=${APP_VERSION}`,
  `/app.js?v=${APP_VERSION}`,
  '/assets/icons/datacenter-omnia-192.png',
  '/assets/icons/datacenter-omnia-512.png',
  '/assets/icons/apple-touch-icon.png'
];

const OPTIONAL_APP_ASSETS = [
  '/exceljs.min.js',
  '/assets/workforce-seed.json',
  '/assets/plantas/mapa-terreo.json',
  '/assets/plantas/mapa-cobertura.json',
  '/assets/projetos/catalog.json',
  '/assets/heating-cooling-logo.png',
  '/assets/heating-cooling-logo.jpg',
  '/assets/afonso-franca-logo.png',
  '/assets/formularios/FOR-ALM-5.1-check-list-de-equipamentos-rev01.xlsx',
  '/assets/vendor/html5-qrcode.min.js',
  '/Modelo_Importacao_Spools_Lista_Suspensa.xlsx',
  '/Planilha_Spools_SUPERCORE_DH04.xlsx'
];

const OPTIONAL_LIBRARIES = [
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js',
  'https://cdn.jsdelivr.net/npm/qrcodejs@1.0.0/qrcode.min.js'
];

function isCacheableResponse(response) {
  return Boolean(response && (response.status === 200 || response.type === 'opaque'));
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    // Usa allSettled para que uma falha pontual de rede ou arquivo ausente nunca
    // impeça a instalação do Service Worker (requisito para instalar o PWA no celular).
    await Promise.allSettled(APP_SHELL.map(url => cache.add(url)));
    await Promise.allSettled(OPTIONAL_APP_ASSETS.map(url => cache.add(url)));
    await Promise.allSettled(OPTIONAL_LIBRARIES.map(url => cache.add(url)));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter(key => key.startsWith(CACHE_PREFIX) && ![SHELL_CACHE, RUNTIME_CACHE, PROJECTS_CACHE].includes(key))
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

async function networkFirst(request, fallbackUrl = '', cacheName = RUNTIME_CACHE) {
  const cache = await caches.open(cacheName);
  try {
    // Ignora o cache HTTP do navegador nos arquivos essenciais. A copia do
    // Cache Storage abaixo continua garantindo o funcionamento offline.
    const response = await fetch(request, { cache: 'no-store' });
    if (isCacheableResponse(response)) {
      cache.put(request, response.clone()).catch(() => { });
    }
    return response;
  } catch (error) {
    const cached = await caches.match(request) || await caches.match(request, { ignoreSearch: true });
    if (cached) return cached;
    if (fallbackUrl) {
      const fallback = await caches.match(fallbackUrl, { ignoreSearch: true });
      if (fallback) return fallback;
    }
    throw error;
  }
}

async function cacheFirst(request, cacheName = RUNTIME_CACHE) {
  const cached = await caches.match(request) || await caches.match(request, { ignoreSearch: true });
  if (cached) return cached;
  const response = await fetch(request);
  if (isCacheableResponse(response)) {
    const cache = await caches.open(cacheName);
    cache.put(request, response.clone()).catch(() => { });
  }
  return response;
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.hostname.endsWith('.supabase.co')) return;

  if (request.mode === 'navigate') {
    event.respondWith(networkFirst(request, '/index.html'));
    return;
  }

  if (url.origin === self.location.origin) {
    // Catálogo e manifestos dos projetos: rede primeiro (pega novos PDFs) com fallback offline
    if (url.pathname.startsWith('/assets/projetos/') && url.pathname.endsWith('.json')) {
      event.respondWith(networkFirst(request, '', PROJECTS_CACHE));
      return;
    }
    // Pranchas, cadernos PDF e plantas 3D ficam no cache persistente de projetos
    if (url.pathname.startsWith('/assets/projetos/') || url.pathname.startsWith('/assets/plantas/')) {
      event.respondWith(cacheFirst(request, PROJECTS_CACHE));
      return;
    }
    // Scripts e estilos precisam consultar a rede para que o aplicativo PWA
    // instalado receba o deploy atual mesmo quando a chave ?v for esquecida.
    if (['script', 'style', 'worker'].includes(request.destination)) {
      event.respondWith(networkFirst(request));
    } else {
      event.respondWith(cacheFirst(request));
    }
    return;
  }

  // Bibliotecas externas versionadas (pdf.js, pdf.worker.js, xlsx, qrcode):
  // cacheFirst garante abertura offline mesmo para Web Workers (destination === 'worker' ou '')
  if (OPTIONAL_LIBRARIES.includes(request.url)) {
    event.respondWith(cacheFirst(request, SHELL_CACHE));
    return;
  }

  if (['script', 'style', 'font', 'worker'].includes(request.destination)) {
    event.respondWith(networkFirst(request));
  }
});
