"use strict";
/* 渲染冒烟测试: 逐关绘制若干帧, 检查画布非空/色彩丰富/无异常 */
(function () {
  const out = [];
  const fails = [];
  function line(s) { out.push(s); }
  function assert(ok, msg) { if (!ok) fails.push(msg); }

  const cv = document.getElementById("game");
  const ctx = cv.getContext("2d");
  const W = cv.width, H = cv.height;

  function pixelStats() {
    const d = ctx.getImageData(0, 0, W, H).data;
    const colors = new Set();
    let nonBg = 0, sum = 0;
    const step = 4 * 7; // 抽样
    let n = 0;
    for (let i = 0; i < d.length; i += step) {
      const r = d[i], g = d[i + 1], b = d[i + 2];
      colors.add((r >> 3) << 10 | (g >> 3) << 5 | (b >> 3));
      sum += r + g + b;
      if (r > 12 || g > 12 || b > 12) nonBg++;
      n++;
    }
    return { distinct: colors.size, nonBgPct: nonBg / n * 100, avgLum: sum / n / 3 };
  }

  const themes = LEVELS.map(l => l.theme);
  let tested = 0;

  for (let li = 0; li < LEVELS.length; li++) {
    const lv = LEVELS[li];
    try {
      const hf = new TERRAIN.Heightfield().build(lv.segs, lv.seed);
      const world = PHYS.create(lv, hf);
      world.props = TERRAIN.decorate(lv, hf);
      // 走几帧让物理动起来
      const inp = { p1: { dir: 1, jump: false, brace: false }, p2: { dir: 1, jump: false, brace: false } };
      for (let f = 0; f < 90; f++) PHYS.step(world, 1 / 120, inp);
      // 相机: 跟着棺材
      const cam = { x: world.coffin.x, y: world.coffin.y + 1.2, zoom: 0.9 };
      ctx.clearRect(0, 0, W, H);
      RENDER.draw(ctx, W, H, world, cam, world.time, {});
      const st = pixelStats();
      tested++;
      line(`关${li + 1} ${lv.name}(${lv.theme}): 色彩种数=${st.distinct} 非空像素=${st.nonBgPct.toFixed(1)}% 平均亮度=${st.avgLum.toFixed(0)}`);
      // 黑暗主题(矿井/午夜/暴风雨/地狱)靠灯光照亮, 阈值放宽
      const darkTheme = ["tunnel", "night", "storm", "hell"].includes(lv.theme);
      const minDistinct = darkTheme ? 18 : 40;
      const minNonBg = darkTheme ? 8 : 30;
      assert(st.distinct > minDistinct, `关${li + 1} 色彩过于单调(${st.distinct})`);
      assert(st.nonBgPct > minNonBg, `关${li + 1} 画面太空(${st.nonBgPct.toFixed(1)}%)`);
      assert(st.avgLum > 6 && st.avgLum < 250, `关${li + 1} 亮度异常(${st.avgLum.toFixed(0)})`);
    } catch (e) {
      fails.push(`关${li + 1} 绘制异常: ${e.message}`);
      line(`关${li + 1} ✘ ${e.message}`);
    }
  }

  // 最终画面留在画布上: 重绘第1关一个"颠簸中"的瞬间
  try {
    const lv = LEVELS[5]; // 选个有颠簸的关
    const hf = new TERRAIN.Heightfield().build(lv.segs, lv.seed);
    const world = PHYS.create(lv, hf);
    world.props = TERRAIN.decorate(lv, hf);
    for (let f = 0; f < 600; f++) {
      const inp = { p1: { dir: 1, jump: f % 240 === 100, brace: false }, p2: { dir: 1, jump: f % 240 === 100, brace: false } };
      PHYS.step(world, 1 / 120, inp);
    }
    const cam = { x: world.coffin.x, y: world.coffin.y + 1.2, zoom: 0.9 };
    ctx.clearRect(0, 0, W, H);
    RENDER.draw(ctx, W, H, world, cam, world.time, {});
    line("");
    line(`最终展示: 关6 ${lv.name}, 棺材x=${world.coffin.x.toFixed(1)}, 尸体=${world.corpse.state}, 伤害=${world.damage.toFixed(0)}%`);
  } catch (e) { fails.push("展示帧异常: " + e.message); }

  const ok = fails.length === 0;
  document.getElementById("log").innerHTML =
    `<span class="${ok ? "pass" : "fail"}">${tested}关绘制 ${ok ? "全部通过 ✔" : "有 " + fails.length + " 个问题 ✘"}</span><br>` +
    fails.map(f => `<span class="fail">✘ ${f}</span>`).join("<br>") + "<br><br>" +
    out.join("\n");
  document.title = ok ? "RENDER PASS" : `RENDER FAIL ${fails.length}`;
})();