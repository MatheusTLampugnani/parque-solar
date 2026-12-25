/**
 * Parque Solar — service worker (offline de verdade, sem dependência nova).
 *
 * Contrato de precache (build gera `dist/precache-manifest.json`):
 * o install busca `/precache-manifest.json` e precacheia tudo que ele listar
 * (index.html, bundles JS/CSS com hash, manifest, ícones). Formatos aceitos:
 *   { version, urls: [...] } (formato atual do plugin no vite.config) e,
 *   por tolerância: ["url", ...] | { files } | { assets } |
 *   { entries: [{ url }] } | { precache }   (strings ou {url})
 * Se o manifest faltar/falhar, caímos para a descoberta dos bundles a partir
 * do próprio index.html + shell mínimo — nunca fica só o shell.
 *
 * Atualização segura: um SW novo NÃO usa skipWaiting sozinho quando já há
 * uma versão controlando a sessão; ele espera a mensagem SKIP_WAITING
 * (botão "Atualizar" na UI) ou a próxima abertura do jogo. Na primeira
 * instalação (sem controller), ativa na hora.
 *
 * Ao navegar online, o precache é refrescado em segundo plano a partir do
 * manifest/index novos, então uma visita online já deixa a versão nova
 * pronta para rodar offline — mesmo se o sw.js não tiver mudado no deploy.
 */

const CACHE_VERSION = 'v3';
const CACHE_PREFIX = 'parque-solar-';
const CACHE_NAME = `${CACHE_PREFIX}${CACHE_VERSION}`;
const RUNTIME_CACHE = `${CACHE_PREFIX}runtime-${CACHE_VERSION}`;
const PRECACHE_MANIFEST_URL = '/precache-manifest.json';

// Mesma URL do <link> no index.html; precachear o CSS + woff2 deixa as
// fontes disponíveis offline. Se falhar, o CSS do jogo já tem fallback
// system-ui — nada essencial depende da rede.
const GOOGLE_FONTS_CSS_URL =
  'https://fonts.googleapis.com/css2?family=Fredoka:wght@500;600;700&family=JetBrains+Mono:wght@500;600;700&family=Plus+Jakarta+Sans:wght@500;600;700&display=swap';

const APP_SHELL = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/apple-touch-icon.png',
];

const OFFLINE_HTML = `<!doctype html>
<html lang="pt-BR">
  <head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Parque Solar — offline</title></head>
  <body style="font-family: system-ui, sans-serif; background:#CBE7F5; color:#2B2A27; display:flex; align-items:center; justify-content:center; min-height:100dvh; margin:0; padding:1rem; text-align:center">
    <main>
      <h1>Você está offline 🌳</h1>
      <p>O Parque Solar ainda não foi guardado neste aparelho. Conecte-se uma vez para baixar o jogo; depois ele abre sem internet.</p>
      <button onclick="location.reload()" style="font:inherit; font-weight:700; padding:.7rem 1.4rem; border:0; border-radius:.8rem; background:#E54D3C; color:#FFFDF7; cursor:pointer">Tentar de novo</button>
    </main>
  </body>
</html>`;

function normalizeUrl(raw) {
  if (typeof raw !== 'string' || raw.length === 0) return null;
  try {
    const url = new URL(raw, self.location.origin);
    if (url.origin !== self.location.origin) return null;
    return url.pathname + url.search;
  } catch {
    return null;
  }
}

function extractManifestUrls(data) {
  const list = Array.isArray(data)
    ? data
    : (data?.urls ?? data?.files ?? data?.assets ?? data?.entries ?? data?.precache ?? []);
  const urls = new Set();
  for (const item of Array.isArray(list) ? list : []) {
    const raw = typeof item === 'string' ? item : item?.url ?? item?.href ?? item?.path;
    const normalized = normalizeUrl(raw);
    if (normalized) urls.add(normalized);
  }
  return [...urls];
}

function extractAssetUrlsFromHtml(html) {
  const urls = new Set();
  const attrRe = /(?:src|href)\s*=\s*["']([^"']+)["']/g;
  let match;
  while ((match = attrRe.exec(html)) !== null) {
    const normalized = normalizeUrl(match[1]);
    if (
      normalized &&
      (normalized.startsWith('/assets/') ||
        normalized === '/manifest.webmanifest' ||
        normalized.startsWith('/icons/'))
    ) {
      urls.add(normalized);
    }
  }
  return [...urls];
}

async function cacheAddAll(cache, urls, onlyMissing = false) {
  // Um a um com catch: um arquivo faltando não derruba o precache inteiro
  // (o addAll atômico era um dos motivos de tela branca offline).
  // onlyMissing evita rebaixar os bundles a cada navegação no refresh.
  await Promise.all(
    urls.map(async (url) => {
      if (onlyMissing && (await cache.match(url, { ignoreVary: true }))) return;
      await cache.add(url).catch(() => {
        /* arquivo opcional/indisponível: segue o jogo */
      });
    })
  );
}

async function precacheFonts(cache, onlyMissing = false) {
  try {
    if (onlyMissing && (await cache.match(GOOGLE_FONTS_CSS_URL, { ignoreVary: true }))) return;
    const response = await fetch(GOOGLE_FONTS_CSS_URL);
    if (!response.ok) return;
    const css = await response.clone().text();
    await cache.put(GOOGLE_FONTS_CSS_URL, response).catch(() => {});
    const fontUrls = new Set();
    const urlRe = /url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\)/g;
    let match;
    while ((match = urlRe.exec(css)) !== null) {
      fontUrls.add(match[1].replace(/["']/g, ''));
    }
    await Promise.all(
      [...fontUrls].map(async (url) => {
        try {
          const fontResponse = await fetch(url);
          if (fontResponse.ok) await cache.put(url, fontResponse);
        } catch {
          /* fonte é enfeite: fallback do sistema cobre */
        }
      })
    );
  } catch {
    /* sem rede na instalação: fontes caem para o fallback local */
  }
}

/**
 * Precache completo. Retorna a lista autoritativa de URLs (manifest) ou
 * null quando só deu para usar o fallback do index.html.
 */
async function precacheAll(cache, onlyMissing = false) {
  let manifestUrls = null;
  try {
    const response = await fetch(PRECACHE_MANIFEST_URL, { cache: 'no-cache' });
    if (response.ok) {
      const urls = extractManifestUrls(await response.json());
      if (urls.length > 0) manifestUrls = urls;
    }
  } catch {
    /* manifest ausente (dev/build antigo): usa o fallback abaixo */
  }

  if (manifestUrls) {
    const urls = new Set([...APP_SHELL, ...manifestUrls]);
    await cacheAddAll(cache, [...urls], onlyMissing);
    await precacheFonts(cache, onlyMissing);
    return [...urls];
  }

  // Fallback: shell + bundles com hash descobertos no index.html servido.
  await cacheAddAll(cache, APP_SHELL, onlyMissing);
  try {
    const response = await fetch('/index.html', { cache: 'no-cache' });
    if (response.ok) {
      const html = await response.clone().text();
      await cache.put('/index.html', response).catch(() => {});
      await cacheAddAll(cache, extractAssetUrlsFromHtml(html), onlyMissing);
    }
  } catch {
    /* offline durante a instalação: shell já tentado acima */
  }
  await precacheFonts(cache, onlyMissing);
  return null;
}

/** Remove bundles com hash de deploys antigos que saíram do manifest. */
async function pruneStaleAssets(cache, keepUrls) {
  if (!keepUrls) return;
  const keep = new Set(keepUrls);
  const requests = await cache.keys();
  await Promise.all(
    requests
      .filter((request) => {
        const { pathname } = new URL(request.url);
        return pathname.startsWith('/assets/') && !keep.has(pathname);
      })
      .map((request) => cache.delete(request).catch(() => false))
  );
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      const manifestUrls = await precacheAll(cache);
      await pruneStaleAssets(cache, manifestUrls);
      // Primeira instalação: ativa já. Atualização: espera a UI pedir
      // (SKIP_WAITING) para não trocar os arquivos no meio da sessão.
      const clients = await self.clients.matchAll({ includeUncontrolled: true });
      if (!self.registration.active || clients.length === 0) {
        await self.skipWaiting();
      }
    })()
  );
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') {
    void self.skipWaiting();
  }
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter(
            (key) =>
              key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME && key !== RUNTIME_CACHE
          )
          .map((key) => caches.delete(key))
      );
      await self.clients.claim();
    })()
  );
});

/** Refresca o precache em segundo plano após uma navegação online. */
async function refreshPrecacheInBackground() {
  try {
    const cache = await caches.open(CACHE_NAME);
    const manifestUrls = await precacheAll(cache, true);
    await pruneStaleAssets(cache, manifestUrls);
  } catch {
    /* segundo plano: nunca quebra a navegação */
  }
}

async function handleNavigate(request, event) {
  try {
    const response = await fetch(request);
    if (response.ok) {
      const copy = response.clone();
      event.waitUntil(
        (async () => {
          const cache = await caches.open(CACHE_NAME);
          await cache.put('/index.html', copy).catch(() => {});
          await refreshPrecacheInBackground();
        })()
      );
    }
    return response;
  } catch {
    const cached =
      (await caches.match('/index.html', { ignoreSearch: true })) ??
      (await caches.match('/', { ignoreSearch: true }));
    if (cached) return cached;
    // Nunca retornar undefined: página offline amigável em pt-BR.
    return new Response(OFFLINE_HTML, {
      status: 200,
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    });
  }
}

async function handleCacheFirst(request) {
  const cached = await caches.match(request, { ignoreVary: true });
  if (cached) return cached;
  try {
    const response = await fetch(request);
    if (response.ok) {
      const copy = response.clone();
      const cache = await caches.open(CACHE_NAME);
      await cache.put(request, copy).catch(() => {});
    }
    return response;
  } catch {
    return new Response('Recurso indisponível offline.', {
      status: 504,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }
}

async function handleStaleWhileRevalidate(request, event) {
  const cached = await caches.match(request, { ignoreVary: true });
  const network = fetch(request)
    .then(async (response) => {
      if (response.ok) {
        const copy = response.clone();
        const cache = await caches.open(RUNTIME_CACHE);
        await cache.put(request, copy).catch(() => {});
      }
      return response;
    })
    .catch(() => null);
  if (cached) {
    event.waitUntil(network.then(() => undefined));
    return cached;
  }
  const response = await network;
  return (
    response ??
    new Response('Recurso indisponível offline.', {
      status: 504,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    })
  );
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  // Nunca cachear a API do Supabase: save na nuvem é sempre fresco.
  if (url.hostname.endsWith('supabase.co') || url.hostname.endsWith('supabase.in')) {
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(handleNavigate(request, event));
    return;
  }

  const isSameOrigin = url.origin === self.location.origin;
  const isGoogleFonts =
    url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';

  if (!isSameOrigin && !isGoogleFonts) return;

  // Bundles com hash são imutáveis: cache-first (é o que garante o offline).
  if (isSameOrigin && url.pathname.startsWith('/assets/')) {
    event.respondWith(handleCacheFirst(request));
    return;
  }

  event.respondWith(handleStaleWhileRevalidate(request, event));
});
