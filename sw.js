/* 화면 파일만 저장해 두고 인터넷 없이도 열어요. 가계부 기록은 여기를 지나가지 않아요.
   BUILD와 FILES는 tools/build-web.sh가 채워요. 파일이 하나라도 바뀌면 BUILD가 달라져 새 판으로 바뀌어요. */
const PREFIX = 'elixir-web-';
const CACHE = `${PREFIX}f51ba3285014`;
const FILES = ["./", "./advisor.js", "./app.js", "./boot.js", "./brokerage.js", "./catalog.js", "./icon-180.png", "./icon-192.png", "./icon-512.png", "./icon.svg", "./ledger-sync.js", "./manifest.webmanifest", "./mascot.js", "./model.js", "./native.js", "./styles.css", "./web.css", "./web.js"];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES.map((url) => new Request(url, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key.startsWith(PREFIX) && key !== CACHE).map((key) => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  event.respondWith(caches.open(CACHE).then(async (cache) => (await cache.match(request.mode === 'navigate' ? './' : request, { ignoreSearch: true })) || fetch(request)));
});
