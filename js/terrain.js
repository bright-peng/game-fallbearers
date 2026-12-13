"use strict";
/* ================= 地形生成 =================
 * 高度场 + 表面材质 + 装饰物。所有关卡共用同一生成器，
 * 由 levels.js 的参数序列驱动（第一性原理：地形 = 可组合的基本路段）。
 */
const TERRAIN = (() => {
  const DX = 0.25;           // 采样步长(米)
  const STEP_UP = 0.30;      // 自动迈过的小台阶高度
  const MAX_WALK_SLOPE = 1.9;// 可行走最大坡度 tan(≈62°)
  const SLIDE_SLOPE = 1.15;  // 超过此坡度会下滑 tan(≈49°)

  class Heightfield {
    constructor() { this.h = []; this.surf = []; this.len = 0; }
    build(segs, seed) {
      const noise = U.makeNoise1D(seed);
      let y = 0, x = 0;
      const pts = [{ x: 0, y: 0, s: "dirt" }];
      const waterZones = [], pits = [], gaps = [], embers = [];
      const push = (px, py, s) => pts.push({ x: px, y: py, s: s || "dirt" });
      // 对齐到采样网格(让断崖边缘落在采样点上, 边缘才"锐利")
      const alignGrid = (s) => {
        const k = Math.ceil(x / DX - 1e-6);
        const tx = k * DX;
        if (tx - x > 1e-6) { x = tx; push(x, y, s); }
      };

      for (const seg of segs) {
        const [t, a, b, c] = seg;
        switch (t) {
          case "flat": {
            const len = a;
            for (let i = 0; i < len / DX; i++) { x += DX; push(x, y + noise(x * 0.5) * 0.02, b || "dirt"); }
            break;
          }
          case "slope": { // a=坡度( dy/dx ), b=长度
            const len = b, dy = a * len, n = Math.max(2, Math.ceil(len / DX));
            for (let i = 0; i < n; i++) { x += len / n; y += dy / n; push(x, y, c || "dirt"); }
            break;
          }
          case "bumps": { // a=振幅, b=波长, c=长度, 第5参=材质
            const len = c, n = Math.max(4, Math.ceil(len / DX));
            for (let i = 0; i < n; i++) {
              x += len / n;
              const yy = y + Math.sin(x / b * U.TAU) * a * (0.6 + 0.4 * noise(x * 0.3));
              push(x, yy, seg[4] || "dirt");
            }
            break;
          }
          case "steps": { // a=级数, b=踢面高, c=踏面宽, 第5参=材质
            const n = a, rise = b, run = c;
            for (let i = 0; i < n; i++) {
              for (let k = 0; k < run / DX; k++) { x += DX; push(x, y, seg[4] || "stone"); }
              y += rise;
              push(x, y, seg[4] || "stone");
            }
            break;
          }
          case "water": { // a=长度, b=深度(<=0.85 可趟水)
            const len = a, depth = b, x0 = x;
            const down = Math.min(len * 0.3, 3);
            for (let i = 0; i < down / DX; i++) { x += DX; y -= depth * DX / down; push(x, y, "mud"); }
            const flat = len - down * 2;
            for (let i = 0; i < flat / DX; i++) { x += DX; push(x, y, "mud"); }
            for (let i = 0; i < down / DX; i++) { x += DX; y += depth * DX / down; push(x, y, "mud"); }
            waterZones.push({ x0, x1: x, depth });
            break;
          }
          case "ledge": { // a=高度(垂直抬升), b=顶部长度
            const hgt = a;
            y += hgt; push(x, y, "stone");
            const len = b || 4;
            for (let i = 0; i < len / DX; i++) { x += DX; push(x, y, "stone"); }
            break;
          }
          case "bridge": { // a=长度, b=下方深度(深坑/水), c=是否木板
            const len = a, drop = b === undefined ? 6 : b, x0 = x;
            pits.push({ x0, x1: x + len, depth: drop, wood: c !== 0 });
            for (let i = 0; i < len / DX; i++) { x += DX; push(x, y, "wood"); }
            break;
          }
          case "rough": { // 碎石岗: a=长度, b=石块高度(默认0.22)
            // 有界的"石块"剖面: 围绕基线上下跳变, 单次高差 ≤0.26(可迈过但很颠),
            // 不再像旧版那样随机游走出深坑/高墙(旧版会把棺材卡死在坑里)
            const len = a, amp = b || 0.22, base = y;
            let cur = 0, k = 0;
            const n = Math.max(4, Math.ceil(len / DX));
            for (let i = 0; i < n; i++) {
              x += len / n;
              if (k <= 0) {
                // 每块石头至少 2 个采样(0.5m) → 0.3m 视窗内最多一次高差, 可迈过
                k = 2 + Math.floor((noise(x * 3.1 + 11) * 0.5 + 0.5) * 2.99);
                const target = U.clamp(noise(x * 1.37 + 7) * amp * 1.7, -amp, amp);
                cur = U.clamp(target, cur - 0.26, cur + 0.26);
              }
              k--;
              push(x, base + cur, "gravel");
            }
            // 收尾回到基线
            while (Math.abs(cur) > 0.01) {
              cur = Math.abs(cur) <= 0.2 ? 0 : cur - Math.sign(cur) * 0.2;
              x += DX; push(x, base + cur, "gravel");
            }
            y = base;
            break;
          }
          case "gap": { // 断崖/深沟: a=宽度, b=深度(默认7). 掉下去 = 回检查点
            const wdt = a, depth = b === undefined ? 7 : b;
            alignGrid("stone");
            const x0 = x;
            const cells = Math.max(2, Math.round(wdt / DX));
            for (let i = 0; i < cells - 1; i++) { x += DX; push(x, y - depth, "dirt"); }
            x += DX; push(x, y, "stone");
            gaps.push({ x0, x1: x, y, depth });
            break;
          }
          case "embers": { // 余烬地: a=长度. 停留烫脚, 棺材在上方时尸体被烤
            const len = a, x0 = x;
            for (let i = 0; i < len / DX; i++) { x += DX; push(x, y + noise(x * 2.3) * 0.03, "ember"); }
            embers.push({ x0, x1: x });
            break;
          }
          default: break;
        }
      }
      // 重采样到均匀网格
      this.len = x;
      const n = Math.ceil(x / DX) + 2;
      this.h = new Float32Array(n); this.surf = new Array(n).fill("dirt");
      let pi = 0;
      for (let i = 0; i < n; i++) {
        const px = i * DX;
        while (pi < pts.length - 2 && pts[pi + 1].x < px) pi++;
        const p0 = pts[pi], p1 = pts[pi + 1] || p0;
        const t = p1.x > p0.x ? U.clamp((px - p0.x) / (p1.x - p0.x), 0, 1) : 0;
        this.h[i] = U.lerp(p0.y, p1.y, t);
        this.surf[i] = t < 0.5 ? p0.s : p1.s;
      }
      this.waterZones = waterZones; this.pits = pits; this.gaps = gaps; this.embers = embers;
      this.dx = DX;
      return this;
    }
    at(px) { // 高度(线性插值)
      const f = U.clamp(px / DX, 0, this.h.length - 2);
      const i = Math.floor(f), t = f - i;
      return U.lerp(this.h[i], this.h[i + 1], t);
    }
    slopeAt(px) {
      const h = 0.3;
      const y0 = this.at(px), yL = this.at(px - h), yR = this.at(px + h);
      const dropL = Math.abs(y0 - yL) > 0.35;
      const dropR = Math.abs(yR - y0) > 0.35;
      if (!dropL && !dropR) return U.clamp((yR - yL) / (2 * h), -1.5, 1.5);
      if (!dropL && dropR) return U.clamp((y0 - yL) / h, -1.5, 1.5);
      if (dropL && !dropR) return U.clamp((yR - y0) / h, -1.5, 1.5);
      return 0;
    }
    pitAt(px) { // 所在的木桥段(用于动态下沉晃动与绘制)
      for (let i = 0; i < this.pits.length; i++) {
        const p = this.pits[i];
        if (px > p.x0 && px < p.x1) {
          return { pit: p, idx: i, u: (px - p.x0) / Math.max(0.1, p.x1 - p.x0) };
        }
      }
      return null;
    }
    gapAt(px) { // 所在的断崖(若有)
      for (const g of this.gaps) if (px > g.x0 && px < g.x1) return g;
      return null;
    }
    // 前方 [x, x+dir*dist] 内的第一个断崖
    gapAhead(px, dir, dist) {
      let best = null;
      for (const g of this.gaps) {
        const edge = dir > 0 ? g.x0 : g.x1;
        const d = (edge - px) * dir;
        if (d >= -0.05 && d <= dist && (!best || d < best.d)) best = { g, d, w: g.x1 - g.x0 };
      }
      return best;
    }
    surfaceAt(px) {
      const i = U.clamp(Math.round(px / DX), 0, this.surf.length - 1);
      return this.surf[i];
    }
    stepUpLimit() { return STEP_UP; }
    maxWalkSlope() { return MAX_WALK_SLOPE; }
    slideSlope() { return SLIDE_SLOPE; }
  }

  /* ---------- 装饰物(按主题种子撒点) ---------- */
  function decorate(level, hf) {
    const r = U.rng(level.seed || 7);
    const props = [];
    const theme = level.theme;
    const table = {
      cemetery: [["grave", 9], ["deadtree", 16], ["cross", 26], ["fence", 40]],
      town: [["house", 18], ["lamp", 12], ["bench", 30], ["bush", 22]],
      country: [["tree", 14], ["bush", 20], ["fence", 34], ["hay", 44]],
      swamp: [["deadtree", 15], ["bush", 22], ["log", 30], ["reed", 18]],
      forest: [["pine", 9], ["pine", 13], ["bush", 24], ["rock", 40]],
      mountain: [["pine", 20], ["rock", 12], ["bush", 34]],
      desert: [["cactus", 16], ["rock", 26], ["skull", 44], ["deadtree", 38]],
      snow: [["pine", 13], ["rock", 26], ["snowman", 50]],
      rocks: [["rock", 8], ["rock", 13], ["deadtree", 36]],
      night: [["house", 18], ["lamp", 10], ["bench", 30]],
      storm: [["house", 18], ["lamp", 12], ["deadtree", 30]],
      cliff: [["pine", 24], ["rock", 14]],
      ice: [["pine", 16], ["rock", 24]],
      tunnel: [["pillar", 8], ["crystal", 30]],
      scorched: [["deadtree", 12], ["rock", 18], ["skull", 40], ["fire", 30]],
      highway: [["barrier", 10], ["car", 34], ["sign", 26]],
      hell: [["deadtree", 10], ["rock", 14], ["skull", 26], ["fire", 22], ["cross", 44]],
    }[theme] || [["tree", 14], ["rock", 30]];

    let x = 6 + r() * 8;
    while (x < hf.len - 6) {
      x += 3 + r() * 9;
      // 加权抽取
      let tot = 0; for (const e of table) tot += 1 / e[1];
      let pick = r() * tot, type = table[0][0];
      for (const e of table) { pick -= 1 / e[1]; if (pick <= 0) { type = e[0]; break; } }
      // 桥面上不放东西
      let onBridge = false;
      for (const p of hf.pits) if (x > p.x0 - 1 && x < p.x1 + 1) onBridge = true;
      for (const g of hf.gaps) if (x > g.x0 - 1.2 && x < g.x1 + 1.2) onBridge = true;
      if (onBridge) continue;
      props.push({ type, x, y: hf.at(x), s: 0.7 + r() * 0.7, v: r() });
    }
    // 起点/终点装饰
    props.unshift({ type: "startpost", x: 1.2, y: hf.at(1.2), s: 1, v: 0.5 });
    return props;
  }

  return { Heightfield, decorate, DX, STEP_UP, MAX_WALK_SLOPE, SLIDE_SLOPE };
})();
if (typeof window !== "undefined") window.TERRAIN = TERRAIN;