/**
 * sw.js — Service worker de la app instalable (PWA) LAMA QuitoConnect.
 *
 * Estrategia "red primero" para los archivos del propio portal: con internet siempre se usa la
 * versión publicada más reciente (las actualizaciones llegan solas) y se guarda una copia; sin
 * internet se usa esa copia. Si no hay conexión al abrir la app, se muestra offline.html.
 *
 * No se interceptan otros dominios: Supabase (datos y sesión), las librerías de PDF y los mapas
 * siempre van directo a la red, así nunca se muestran datos viejos del capítulo.
 */
const VERSION = "quitoconnect-v4";
const CACHE = `${VERSION}-app`;

// "Carcasa" de la app: lo mínimo para abrir rápido y mostrar el aviso sin conexión
const CARCASA = [
  "./", "index.html", "offline.html", "manifest.webmanifest",
  "css/styles.css",
  "js/config.js", "js/pwa.js", "js/auth.js", "js/db.js", "js/socios.js", "js/asambleas.js", "js/asistencia.js",
  "js/puntos.js", "js/mapa.js", "js/rodadas.js", "js/cuadro.js", "js/puntaje.js", "js/directiva.js",
  "js/documentos.js", "js/galeria.js", "js/copilotos.js", "js/motos.js", "js/pdf.js", "js/app.js",
  "images/logo_lama_quito.png", "images/lama_logo_int.png", "images/lama_logo_ec.jpeg", "fonts/CinzelDecorative-Bold.ttf",
  "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png",
];

self.addEventListener("install", (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // uno por uno: si un archivo falla, los demás se guardan igual
    await Promise.allSettled(CARCASA.map(u => cache.add(new Request(u, { cache: "reload" }))));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    // borra cachés de versiones anteriores
    const claves = await caches.keys();
    await Promise.all(claves.filter(k => k.startsWith("quitoconnect-") && k !== CACHE).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

const esPropio = (url) => url.origin === self.location.origin;

async function redPrimero(req, respaldo) {
  const cache = await caches.open(CACHE);
  try {
    // "no-cache": el navegador confirma con el servidor (respuesta 304 si no cambió), así una
    // versión nueva publicada se ve de inmediato y sin conexión se usa la copia guardada
    const resp = await fetch(req, { cache: "no-cache" });
    if (resp && resp.ok && resp.type === "basic") cache.put(req, resp.clone());
    return resp;
  } catch (err) {
    const guardada = await cache.match(req, { ignoreSearch: req.mode === "navigate" });
    if (guardada) return guardada;
    if (respaldo) {
      const r = await cache.match(respaldo);
      if (r) return r;
    }
    throw err;
  }
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (!esPropio(url)) return;                       // Supabase, CDN y mapas: directo a la red
  if (url.pathname.includes("/_manual/")) return;   // herramientas locales: sin caché

  if (req.mode === "navigate") {
    // sin conexión al abrir la app: página de aviso (el portal necesita internet para los datos)
    e.respondWith((async () => {
      try {
        // la página siempre se pide al servidor (no a la caché del navegador)
        const resp = await fetch(req.url, { cache: "no-store", credentials: "same-origin" });
        // una navegación no acepta respuestas "redirigidas": se entrega una copia limpia
        if (resp.redirected) {
          return new Response(await resp.blob(), { status: resp.status, statusText: resp.statusText, headers: resp.headers });
        }
        return resp;
      } catch (err) {
        const cache = await caches.open(CACHE);
        return (await cache.match("offline.html")) || Response.error();
      }
    })());
    return;
  }
  e.respondWith(redPrimero(req));
});
