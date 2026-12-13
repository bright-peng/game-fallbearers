/* 离线缓存: 网络优先(开发时改动立即生效), 离线时回退缓存 */
const CACHE = "fallbearers-v3";
const ASSETS = [
  "./", "./index.html", "./css/style.css",
  "./js/util.js", "./js/levels.js", "./js/terrain.js", "./js/audio.js",
  "./js/physics.js", "./js/ai.js", "./js/render.js", "./js/input.js", "./js/game.js", "./js/main.js",
  "./manifest.json", "./icons/icon-192.png", "./icons/icon-512.png",
];
self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET") return;
  // 网络优先: 永远拿到最新文件; 网络失败(离线)时用缓存
  e.respondWith(
    fetch(e.request).then(res => {
      if (res.ok) {
        const cp = res.clone();
        caches.open(CACHE).then(c => c.put(e.request, cp));
      }
      return res;
    }).catch(() =>
      caches.match(e.request).then(r => r || caches.match("./index.html"))
    )
  );
});