/* 缓存只属于当前安装路径，不能清理同一 Pages 域名的其他游戏。 */
const SCOPE = self.registration.scope;
const PREFIX = "fallbearers:" + new URL(SCOPE).pathname + ":";
const CACHE = PREFIX + "v4";
const ASSETS = [
  "./", "./index.html", "./css/style.css",
  "./js/util.js", "./js/levels.js", "./js/terrain.js", "./js/audio.js",
  "./js/physics.js", "./js/ai.js", "./js/render.js", "./js/input.js", "./js/game.js", "./js/main.js",
  "./manifest.json", "./icons/icon-192.png", "./icons/icon-512.png",
];
const urls = new Set(ASSETS.map(path => new URL(path, SCOPE).href));
self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE && (
    k.startsWith(PREFIX) || (new URL(SCOPE).pathname === "/game-fallbearers/" && /^fallbearers-v[123]$/.test(k))
  )).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET") return;
  const u = new URL(e.request.url);
  u.search = ""; u.hash = "";
  if (!urls.has(u.href)) return;
  // 只将游戏自己的页面/资源写入自己的缓存，脚本缺失时也绝不返回 HTML。
  e.respondWith((async () => {
    let live;
    try { live = await fetch(e.request); }
    catch (err) {
      const saved = await (await caches.open(CACHE)).match(u.href);
      if (saved) return saved;
      throw err;
    }
    if (live.ok) {
      const copy = live.clone();
      e.waitUntil(caches.open(CACHE).then(c => c.put(u.href, copy)).catch(() => {}));
    }
    return live;
  })());
});
