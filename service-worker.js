const CACHE_PREFIX = 'datacenter-omnia-';
const APP_VERSION = '20261214_planta_pintada_relatorio_v139';
const SHELL_CACHE = `${CACHE_PREFIX}shell-${APP_VERSION}`;
const RUNTIME_CACHE = `${CACHE_PREFIX}runtime-${APP_VERSION}`;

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
  `/checkin.js?v=${APP_VERSION}`,
  `/qr-scanner.js?v=${APP_VERSION}`,
  `/app.js?v=${APP_VERSION}`,
  '/exceljs.min.js',
  '/assets/workforce-seed.json',
  '/assets/heating-cooling-logo.png',
  '/assets/heating-cooling-logo.jpg',
  '/assets/afonso-franca-logo.png',
  '/assets/formularios/FOR-ALM-5.1-check-list-de-equipamentos-rev01.xlsx',
  '/assets/icons/datacenter-omnia-192.png',
  '/assets/icons/datacenter-omnia-512.png',
  '/assets/icons/apple-touch-icon.png',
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

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    await cache.addAll(APP_SHELL);
    await Promise.allSettled(OPTIONAL_LIBRARIES.map(url => cache.add(url)));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter(key => key.startsWith(CACHE_PREFIX) && ![SHELL_CACHE, RUNTIME_CACHE].includes(key))
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

async function networkFirst(request, fallbackUrl = '') {
  const cache = await caches.open(RUNTIME_CACHE);
  try {
    // Ignora o cache HTTP do navegador nos arquivos essenciais. A copia do
    // Cache Storage abaixo continua garantindo o funcionamento offline.
    const response = await fetch(request, { cache: 'no-store' });
    if (response && (response.ok || response.type === 'opaque')) {
      cache.put(request, response.clone()).catch(() => { });
    }
    return response;
  } catch (error) {
    const cached = await caches.match(request);
    if (cached) return cached;
    if (fallbackUrl) {
      const fallback = await caches.match(fallbackUrl, { ignoreSearch: true });
      if (fallback) return fallback;
    }
    throw error;
  }
}

async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response && (response.ok || response.type === 'opaque')) {
    const cache = await caches.open(RUNTIME_CACHE);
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
    // Scripts e estilos precisam consultar a rede para que o aplicativo PWA
    // instalado receba o deploy atual mesmo quando a chave ?v for esquecida.
    if (['script', 'style', 'worker'].includes(request.destination)) {
      event.respondWith(networkFirst(request));
    } else {
      event.respondWith(cacheFirst(request));
    }
    return;
  }

  if (['script', 'style', 'font'].includes(request.destination)) {
    event.respondWith(networkFirst(request));
  }
});
