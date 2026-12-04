// Service worker de Trivoit' : garde les fichiers du site pour l'ouvrir sans réseau.
// Modèle : la tâche Gradle wasmJsSite en fait sw.js, avec la version et la liste des fichiers de cette compilation.
//
// Seuls les fichiers du site sont mis en cache. Jamais Supabase (données, connexion temps réel), Nominatim
// ni les cartes : tout ce qui vient d'une autre adresse passe directement par le réseau.

const CACHE = "trivoit-dfe217752d56e68d";
const FILES = [
    "./",
    "bccfa839aa4b38489c76.wasm",
    "c1b763b4462d903a5da5.wasm",
    "carte.js",
    "composeResources/fr.paulcasal.trivoit.resources/drawable/trivoit_logo.png",
    "composeResources/fr.paulcasal.trivoit.resources/font/nunito_bold.ttf",
    "composeResources/fr.paulcasal.trivoit.resources/font/nunito_extrabold.ttf",
    "composeResources/fr.paulcasal.trivoit.resources/font/nunito_regular.ttf",
    "composeResources/fr.paulcasal.trivoit.resources/font/nunito_semibold.ttf",
    "composeResources/fr.paulcasal.trivoit.resources/values/strings.commonMain.cvr",
    "config.js",
    "icons/apple-touch-icon.png",
    "icons/favicon-32.png",
    "icons/icon-192.png",
    "icons/icon-512.png",
    "icons/icon-maskable-512.png",
    "index.html",
    "manifest.webmanifest",
    "trivoit.js"
];

self.addEventListener("install", (event) => {
    // Un fichier qui manque n'empêche pas l'installation : il sera demandé au réseau.
    event.waitUntil(caches.open(CACHE).then((cache) =>
        Promise.all(FILES.map((file) => cache.add(new Request(file, { cache: "reload" })).catch(() => undefined)))
    ));
});

self.addEventListener("activate", (event) => {
    // Les caches des versions précédentes sont effacés.
    event.waitUntil(
        caches.keys()
            .then((keys) => Promise.all(keys.filter((key) => key.startsWith("trivoit-") && key !== CACHE).map((key) => caches.delete(key))))
            .then(() => self.clients.claim())
    );
});

self.addEventListener("fetch", (event) => {
    const request = event.request;
    if (request.method !== "GET") return;
    const url = new URL(request.url);
    if (url.origin !== self.location.origin) return;
    if (url.pathname.endsWith("/sw.js")) return;
    event.respondWith(
        caches.open(CACHE)
            .then((cache) => cache.match(request, { ignoreSearch: true }))
            .then((cached) => cached || fetch(request))
    );
});

// « Recharger » dans le message de nouvelle version : la nouvelle version prend la main tout de suite.
self.addEventListener("message", (event) => {
    if (event.data === "skipWaiting") self.skipWaiting();
});
