const CACHE_NAME = 'koala-mode-v161';
// Loaded by index.html from Google's CDN; without them the app can't start,
// so they're cached up front too (keep the version in step with index.html).
const FIREBASE_FILES = ['app', 'auth', 'firestore']
    .map(name => `https://www.gstatic.com/firebasejs/10.14.1/firebase-${name}-compat.js`);
const CORE_FILES = [
    './',
    './index.html',
    './style.css',
    './exercise-presets.js',
    './food-presets.js',
    './app.js',
    './nutrition.js',
    './import-layouts.js',
    './spreadsheet-import.js',
    './programs.js',
    './splash.js',
    './share-workout.js',
    './feedback.js',
    './tour.js',
    './firebase-init.js',
    './manifest.json',
    './icon-192.png',
    './icon-512.png',
    './icon-toolbox.png',
    './splash/darumadrop-one.woff2',
    './splash/high-five.webp',
    './splash/high-five-dark.webp',
    './splash/lift-koala.webp',
    './splash/lift-girl.webp',
    ...FIREBASE_FILES,
];
// How long opening the app waits for a weak connection before using the saved copy.
const OPEN_TIMEOUT_MS = 5000;

self.addEventListener('install', event => {
    event.waitUntil(
        caches.open(CACHE_NAME).then(cache =>
            Promise.all(CORE_FILES.map(url =>
                fetch(url, { cache: 'reload' }).then(response => {
                    if (!response.ok) throw new Error(`${url}: ${response.status}`);
                    return cache.put(url, response);
                })
            ))
        )
    );
    self.skipWaiting();
});

self.addEventListener('activate', event => {
    event.waitUntil(
        caches.keys().then(names =>
            Promise.all(names.filter(n => n !== CACHE_NAME).map(n => caches.delete(n)))
        )
    );
    self.clients.claim();
});

// Pages opened from the saved copy: their scripts and styles come from it
// too, so an old page never runs with half of a new version.
const savedCopyPages = new Set();

function fromNetwork(event) {
    // 'no-cache' still asks every time, but only downloads a file that changed.
    return fetch(event.request, { cache: 'no-cache' }).then(response => {
        if (response.ok) {
            const copy = response.clone();
            event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.put(event.request, copy)));
        }
        return response;
    });
}

// From the network, or an error when it hasn't started to answer in time.
function fromNetworkInTime(event) {
    const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error('slow connection')), OPEN_TIMEOUT_MS));
    return Promise.race([fromNetwork(event), timeout]);
}

async function openPage(event) {
    const saved = await caches.match(event.request, { ignoreSearch: true });
    if (!saved) return fromNetwork(event);
    try {
        return await fromNetworkInTime(event);
    } catch (err) {
        savedCopyPages.add(event.resultingClientId);
        return saved;
    }
}

self.addEventListener('fetch', event => {
    if (event.request.method !== 'GET') return;
    const url = event.request.url;
    // Only the app's own files and the Firebase scripts. Firestore's and the
    // sign-in's traffic is left alone: it used to be stored here as well.
    if (!url.startsWith(self.registration.scope) && !FIREBASE_FILES.includes(url)) return;
    if (event.request.mode === 'navigate') {
        event.respondWith(openPage(event));
    } else if (savedCopyPages.has(event.clientId) || FIREBASE_FILES.includes(url)) {
        // The Firebase files never change for a version, so no need to ask again.
        event.respondWith(caches.match(event.request).then(saved => saved || fromNetwork(event)));
    } else {
        // The same for its scripts and styles: one that never answers would
        // leave the app on the opening screen.
        event.respondWith(caches.match(event.request).then(saved =>
            (saved ? fromNetworkInTime(event).catch(() => saved) : fromNetwork(event))));
    }
});
