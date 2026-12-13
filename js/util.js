"use strict";
/* ================= 通用工具 ================= */
const U = (() => {
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => v < a ? a : (v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = t => t * t * (3 - 2 * t);
  const dist = (x1, y1, x2, y2) => Math.hypot(x2 - x1, y2 - y1);

  // 可复现随机数 (mulberry32)
  function rng(seed) {
    let a = (seed >>> 0) || 1;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // 一维值噪声
  function makeNoise1D(seed) {
    const r = rng(seed);
    const N = 512, g = new Float32Array(N);
    for (let i = 0; i < N; i++) g[i] = r() * 2 - 1;
    return function (x) {
      const xi = Math.floor(x), xf = x - xi;
      const a = g[((xi % N) + N) % N], b = g[(((xi + 1) % N) + N) % N];
      return lerp(a, b, smooth(xf));
    };
  }

  function fmtTime(s) {
    s = Math.max(0, Math.floor(s));
    return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
  }

  // 颜色工具
  function shade(hex, amt) { // amt: -1..1
    const n = parseInt(hex.slice(1), 16);
    let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    if (amt >= 0) { r += (255 - r) * amt; g += (255 - g) * amt; b += (255 - b) * amt; }
    else { r *= (1 + amt); g *= (1 + amt); b *= (1 + amt); }
    return `rgb(${r | 0},${g | 0},${b | 0})`;
  }
  function rgba(hex, a) {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  }

  // 2D 向量
  const v = {
    add: (a, b) => ({ x: a.x + b.x, y: a.y + b.y }),
    sub: (a, b) => ({ x: a.x - b.x, y: a.y - b.y }),
    mul: (a, s) => ({ x: a.x * s, y: a.y * s }),
    len: a => Math.hypot(a.x, a.y),
    cross: (a, b) => a.x * b.y - a.y * b.x, // z 分量
  };

  return { TAU, clamp, lerp, smooth, dist, rng, makeNoise1D, fmtTime, shade, rgba, v };
})();
if (typeof window !== "undefined") window.U = U;