"use strict";
/* 入口 */
(function () {
  function boot() {
    GAME.boot();
    // PWA service worker (仅 http/https 下生效)
    if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
      navigator.serviceWorker.register("sw.js").catch(() => {});
    }
  }
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();