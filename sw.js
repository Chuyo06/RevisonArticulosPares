const CACHE_NAME = 'RevisorPares_vFinal'; // Subimos versión
const ASSETS = [
  './',
  './index.html',
  './style.css',
  './js/db.js',
  './js/app.js',
  './manifest.json',
  './components/login.html',
  './components/dashboard.html',
  './components/modals.html'
];

// Instalar: cachear archivos del shell
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS))
  );
  self.skipWaiting();
});

// Activar: limpiar caches antiguas
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

// Fetch: Cache first para assets estáticos, Network first para API
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // Dejar pasar las llamadas a la API del backend sin cachear
  if (url.pathname.startsWith('/api/')) {
    return;
  }

  event.respondWith(
    caches.match(event.request).then((cached) => {
      return cached || fetch(event.request).then((response) => {
        // Cachear nuevas respuestas válidas
        if (response && response.status === 200 && response.type === 'basic') {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return response;
      });
    }).catch(() => {
      // Fallback offline: devolver index.html para navegación
      if (event.request.mode === 'navigate') {
        return caches.match('./index.html');
      }
    })
  );
});