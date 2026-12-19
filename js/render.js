"use strict";
/* ================= 渲染 =================
 * 程序化写实风: 分层视差背景 + 光影渐变 + 材质细节 + 天气 + 暗角。
 * 全部 Canvas 2D, 无外部素材。世界坐标 y 向上, 通过 ctx 变换映射。
 */
const RENDER = (() => {
  const PPM = 46; // 每米像素(基准)

  /* ---------- 主题调色板 ---------- */
  const THEMES = {
    cemetery: { skyT: "#141a2a", skyB: "#3c3a44", far: "#10141d", mid: "#181d26", fog: "rgba(130,140,150,0.10)", dark: 0.30, cel: "moon", ridge: "mountain" },
    town:     { skyT: "#2a3550", skyB: "#8a7a68", far: "#232a38", mid: "#2c3240", fog: "rgba(180,170,150,0.06)", dark: 0.12, cel: "sun", ridge: "city" },
    country:  { skyT: "#3a4a66", skyB: "#a08a68", far: "#2a3242", mid: "#333c38", fog: "rgba(190,180,150,0.07)", dark: 0.05, cel: "sun", ridge: "hill" },
    swamp:    { skyT: "#26302a", skyB: "#5a6048", far: "#1c241f", mid: "#242c22", fog: "rgba(120,140,110,0.14)", dark: 0.18, cel: "sun", ridge: "treeline" },
    forest:   { skyT: "#1c2622", skyB: "#44503e", far: "#141c18", mid: "#1c2620", fog: "rgba(110,130,110,0.16)", dark: 0.26, cel: "sun", ridge: "treeline" },
    mountain: { skyT: "#31435e", skyB: "#9a9a90", far: "#26344a", mid: "#30404a", fog: "rgba(200,210,220,0.10)", dark: 0.04, cel: "sun", ridge: "mountain" },
    desert:   { skyT: "#6a5a48", skyB: "#c8a878", far: "#5a4a3a", mid: "#6a563e", fog: "rgba(220,190,140,0.10)", dark: 0, cel: "sunHot", ridge: "dune" },
    snow:     { skyT: "#4a5668", skyB: "#9aa4ae", far: "#3a4452", mid: "#4a545e", fog: "rgba(220,228,238,0.16)", dark: 0.06, cel: "sun", ridge: "mountain" },
    rocks:    { skyT: "#3a3a42", skyB: "#7a7268", far: "#2a2a30", mid: "#34343a", fog: "rgba(160,150,140,0.08)", dark: 0.10, cel: "sun", ridge: "mountain" },
    night:    { skyT: "#0a0e18", skyB: "#1a2030", far: "#0c1018", mid: "#121822", fog: "rgba(60,70,90,0.12)", dark: 0.55, cel: "moon", ridge: "city" },
    storm:    { skyT: "#12161e", skyB: "#2a3038", far: "#10141a", mid: "#181e24", fog: "rgba(80,90,100,0.16)", dark: 0.42, cel: "none", ridge: "city" },
    cliff:    { skyT: "#2c3a52", skyB: "#8a8a84", far: "#223044", mid: "#2c3a44", fog: "rgba(190,200,210,0.12)", dark: 0.08, cel: "sun", ridge: "mountain" },
    ice:      { skyT: "#3c4c60", skyB: "#a8b8c4", far: "#2c3a4c", mid: "#3c4c58", fog: "rgba(210,225,235,0.14)", dark: 0.05, cel: "sun", ridge: "mountain" },
    tunnel:   { skyT: "#0c0a08", skyB: "#1a1610", far: "#0a0806", mid: "#141008", fog: "rgba(60,50,30,0.10)", dark: 0.72, cel: "none", ridge: "none" },
    scorched: { skyT: "#3a2a22", skyB: "#7a4a30", far: "#2a1e18", mid: "#382820", fog: "rgba(200,120,60,0.08)", dark: 0.22, cel: "sunDim", ridge: "ruin" },
    highway:  { skyT: "#44506a", skyB: "#a89880", far: "#333c50", mid: "#3c4450", fog: "rgba(180,170,150,0.08)", dark: 0.06, cel: "sun", ridge: "city" },
    hell:     { skyT: "#200a08", skyB: "#5a1e10", far: "#180806", mid: "#241008", fog: "rgba(220,80,30,0.10)", dark: 0.38, cel: "none", ridge: "ruin" },
  };

  const SURF = {
    dirt: "#4a3c2c", grass: "#3f4a2e", stone: "#4a4a4e", gravel: "#55504a",
    mud: "#3a2f22", sand: "#8a744e", snow: "#c8ccd4", ice: "#9ab4c4",
    wood: "#5a4632", water: "#2a3a44", ember: "#3a1c14",
  };

  function gY(world, x) {
    return (typeof PHYS !== "undefined" && PHYS.groundY) ? PHYS.groundY(world, x) : world.hf.at(x);
  }

  let noiseB = null;
  function bgNoise(x) {
    if (!noiseB) noiseB = U.makeNoise1D(99);
    return noiseB(x);
  }

  /* ---------- 主绘制 ---------- */
  function draw(ctx, W, H, world, cam, time, opts) {
    opts = opts || {};
    const theme = THEMES[world.level.theme] || THEMES.cemetery;
    const s = cam.zoom * PPM; // 像素/米
    const shx = (Math.random() - 0.5) * world.shake * 14;
    const shy = (Math.random() - 0.5) * world.shake * 10;

    // ----- 天空 -----
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, theme.skyT); sky.addColorStop(1, theme.skyB);
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);

    // ----- 天体 -----
    if (theme.cel !== "none") {
      const cx = W * 0.72, cy = H * 0.2;
      const glow = ctx.createRadialGradient(cx, cy, 4, cx, cy, 130);
      const gc = theme.cel === "moon" ? "200,210,235" : (theme.cel === "sunHot" ? "255,220,150" : "240,220,170");
      glow.addColorStop(0, `rgba(${gc},0.55)`); glow.addColorStop(1, `rgba(${gc},0)`);
      ctx.fillStyle = glow; ctx.fillRect(cx - 130, cy - 130, 260, 260);
      ctx.fillStyle = theme.cel === "moon" ? "#d8dce8" : (theme.cel === "sunDim" ? "#c87840" : "#f0e0b0");
      ctx.beginPath(); ctx.arc(cx, cy, theme.cel === "moon" ? 22 : 26, 0, U.TAU); ctx.fill();
      if (theme.cel === "moon") { ctx.fillStyle = theme.skyT; ctx.beginPath(); ctx.arc(cx + 9, cy - 5, 18, 0, U.TAU); ctx.fill(); }
    }

    // ----- 远景山脊/城市/树线 (视差) -----
    drawRidge(ctx, W, H, cam, s, time, theme, 0.12, 0.62, theme.far, 0);
    drawRidge(ctx, W, H, cam, s, time, theme, 0.3, 0.72, theme.mid, 1);

    // ----- 世界层 -----
    ctx.save();
    ctx.translate(W / 2 + shx, H * 0.58 + shy);
    ctx.scale(s, -s);
    ctx.translate(-cam.x, -cam.y);

    drawTerrain(ctx, world, cam, W, H, s, time);
    drawProps(ctx, world, time, theme, "back");
    drawDecals(ctx, world);
    drawCheckpointFlags(ctx, world, time);
    drawFinish(ctx, world, time);

    // 实体: 后棺人 → 棺材+尸体 → 前棺人
    const [c0, c1] = world.carriers;
    drawCarrier(ctx, world, c0, time, 0);
    drawCoffin(ctx, world, time);
    drawCorpseAll(ctx, world, time);
    drawCarrier(ctx, world, c1, time, 1);
    drawFragments(ctx, world);
    drawParticles(ctx, world);
    drawProps(ctx, world, time, theme, "front");

    ctx.restore();

    // ----- 天气(屏幕空间) -----
    drawWeather(ctx, W, H, world, time, opts);

    // ----- 黑暗 + 光源 -----
    if (theme.dark > 0.02) {
      ctx.fillStyle = `rgba(4,4,10,${theme.dark})`;
      ctx.fillRect(0, 0, W, H);
      drawLights(ctx, W, H, world, cam, s, time);
    }
    if (opts.flash > 0) { ctx.fillStyle = `rgba(220,225,255,${opts.flash * 0.5})`; ctx.fillRect(0, 0, W, H); }

    // ----- 暗角 -----
    const vg = ctx.createRadialGradient(W / 2, H * 0.45, Math.min(W, H) * 0.42, W / 2, H * 0.5, Math.max(W, H) * 0.75);
    vg.addColorStop(0, "rgba(0,0,0,0)"); vg.addColorStop(1, "rgba(0,0,0,0.55)");
    ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
  }

  /* ---------- 远景 ---------- */
  function drawRidge(ctx, W, H, cam, s, time, theme, par, baseY, color, kind) {
    ctx.fillStyle = color;
    ctx.beginPath();
    const off = cam.x * par * PPM * cam.zoom;
    ctx.moveTo(0, H);
    for (let px = 0; px <= W; px += 10) {
      const wx = (px + off) / PPM;
      let y;
      switch (theme.ridge) {
        case "mountain":
          y = H * baseY - (Math.abs(bgNoise(wx * 0.05 + par * 9)) * 0.9 + bgNoise(wx * 0.15) * 0.25) * H * 0.3;
          break;
        case "hill":
          y = H * baseY - (bgNoise(wx * 0.06 + par * 5) * 0.5 + 0.5) * H * 0.16;
          break;
        case "dune":
          y = H * baseY - (Math.sin(wx * 0.08 + par * 7) * 0.5 + 0.5) * H * 0.1 + bgNoise(wx * 0.05) * H * 0.05;
          break;
        case "treeline": {
          y = H * baseY - H * 0.08;
          const t = bgNoise(wx * 0.4 + par * 20);
          if (t > 0.1) y -= (t - 0.1) * H * 0.22; // 树尖
          break;
        }
        case "city": {
          y = H * baseY - H * 0.05;
          const cell = Math.floor(wx * 0.25 + par * 13);
          const hgt = (bgNoise(cell * 3.7) * 0.5 + 0.5) * H * 0.24 + H * 0.04;
          y -= hgt;
          break;
        }
        case "ruin": {
          y = H * baseY - H * 0.06;
          const cell = Math.floor(wx * 0.3 + par * 17);
          y -= (bgNoise(cell * 5.1) * 0.5 + 0.5) * H * 0.14 + (bgNoise(cell * 1.3) > 0.3 ? H * 0.05 : 0);
          break;
        }
        default: y = H * baseY;
      }
      ctx.lineTo(px, y);
    }
    ctx.lineTo(W, H);
    ctx.closePath(); ctx.fill();
    // 城市窗光
    if (theme.ridge === "city" && theme.dark > 0.3) {
      ctx.fillStyle = "rgba(230,200,120,0.5)";
      const off2 = cam.x * par * PPM * cam.zoom;
      for (let px = 0; px <= W; px += 10) {
        const wx = (px + off2) / PPM;
        const cell = Math.floor(wx * 0.25 + par * 13);
        if (bgNoise(cell * 3.7) > 0.2 && bgNoise(cell * 11 + px) > 0.55)
          ctx.fillRect(px, H * baseY - H * 0.05 - bgNoise(cell * 3.7) * H * 0.12, 3, 4);
      }
    }
  }

  /* ---------- 地形 ---------- */
  function drawTerrain(ctx, world, cam, W, H, s, time) {
    const hf = world.hf;
    const x0 = cam.x - W / (2 * s) - 1, x1 = cam.x + W / (2 * s) + 1;
    const bottom = cam.y - H / s;

    // 土壤主体
    ctx.beginPath();
    ctx.moveTo(x0, bottom);
    for (let x = x0; x <= x1; x += 0.22) ctx.lineTo(x, gY(world, x));
    ctx.lineTo(x1, bottom);
    ctx.closePath();
    const soil = ctx.createLinearGradient(0, cam.y + 2, 0, cam.y - 6);
    soil.addColorStop(0, "#2e2620"); soil.addColorStop(1, "#14100c");
    ctx.fillStyle = soil; ctx.fill();

    // 桥下深渊(先覆盖土壤底部, 让木桥呈现真实悬空感)
    for (const p of hf.pits) {
      if (p.x1 < x0 || p.x0 > x1) continue;
      const gy = hf.at(p.x0);
      const dep = p.depth || 5;
      const g = ctx.createLinearGradient(0, gy, 0, gy - dep);
      g.addColorStop(0, "rgba(8,8,12,0.85)"); g.addColorStop(1, "rgba(4,4,6,0.98)");
      ctx.fillStyle = g;
      ctx.fillRect(p.x0, bottom, p.x1 - p.x0, gy - bottom - 0.05);
      // 左右岩壁与木墩立柱
      ctx.fillStyle = "#3a2c1e";
      ctx.fillRect(p.x0 - 0.08, bottom, 0.14, gy - bottom);
      ctx.fillRect(p.x1 - 0.06, bottom, 0.14, gy - bottom);
    }

    // 表面材质条带(断崖内部不画高光条)
    let runSurf = hf.surfaceAt(x0), runStart = x0;
    const flush = (endX) => {
      const mid = (runStart + endX) * 0.5;
      if (hf.gapAt && hf.gapAt(mid)) return;
      ctx.beginPath();
      ctx.moveTo(runStart, gY(world, runStart));
      for (let x = runStart; x <= endX; x += 0.22) ctx.lineTo(x, gY(world, x));
      for (let x = endX; x >= runStart; x -= 0.22) ctx.lineTo(x, gY(world, x) - 0.16);
      ctx.closePath();
      ctx.fillStyle = SURF[runSurf] || SURF.dirt;
      ctx.fill();
      // 顶部高光
      ctx.beginPath();
      ctx.moveTo(runStart, gY(world, runStart));
      for (let x = runStart; x <= endX; x += 0.22) ctx.lineTo(x, gY(world, x));
      ctx.strokeStyle = "rgba(255,255,240,0.10)"; ctx.lineWidth = 0.03; ctx.stroke();
    };
    for (let x = x0; x <= x1; x += 0.22) {
      const sf = hf.surfaceAt(x);
      if (sf !== runSurf) { flush(x - 0.01); runSurf = sf; runStart = x; }
    }
    flush(x1);

    // 动态弯曲木桥板细节(桥护栏绳 + 桥板接缝)
    for (const p of hf.pits) {
      if (p.x1 < x0 || p.x0 > x1) continue;
      ctx.strokeStyle = "rgba(110,85,55,0.45)"; ctx.lineWidth = 0.025;
      ctx.beginPath();
      for (let x = p.x0; x <= p.x1; x += 0.35) {
        const yy = gY(world, x) + 0.42;
        x === p.x0 ? ctx.moveTo(x, yy) : ctx.lineTo(x, yy);
      }
      ctx.stroke();
      ctx.strokeStyle = "#4a3826"; ctx.lineWidth = 0.04;
      for (const px of [p.x0 + 0.1, p.x1 - 0.1]) {
        const gy = gY(world, px);
        ctx.beginPath(); ctx.moveTo(px, gy); ctx.lineTo(px, gy + 0.46); ctx.stroke();
      }
    }

    // 断崖深渊视觉强化(暗色梯度 + 两侧峭壁边线 + 警示碎石边)
    for (const gp of hf.gaps || []) {
      if (gp.x1 < x0 || gp.x0 > x1) continue;
      const g = ctx.createLinearGradient(0, gp.y, 0, gp.y - (gp.depth || 6));
      g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(0.35, "rgba(4,4,8,0.8)"); g.addColorStop(1, "rgba(0,0,0,0.98)");
      ctx.fillStyle = g;
      ctx.fillRect(gp.x0, bottom, gp.x1 - gp.x0, gp.y - bottom);
      ctx.strokeStyle = "rgba(210,160,90,0.45)"; ctx.lineWidth = 0.035;
      ctx.beginPath();
      ctx.moveTo(gp.x0, gp.y); ctx.lineTo(gp.x0, gp.y - (gp.depth || 6));
      ctx.moveTo(gp.x1, gp.y); ctx.lineTo(gp.x1, gp.y - (gp.depth || 6));
      ctx.stroke();
      // 崖口小石沿标记
      ctx.fillStyle = "#8a785a";
      ctx.fillRect(gp.x0 - 0.14, gp.y - 0.04, 0.16, 0.06);
      ctx.fillRect(gp.x1 - 0.02, gp.y - 0.04, 0.16, 0.06);
    }

    // 表面细节
    detailPass(ctx, world, x0, x1, time);

    // 水
    for (const z of hf.waterZones) {
      if (z.x1 < x0 || z.x0 > x1) continue;
      const lvl = hf.at(z.x0) - z.depth * 0.25;
      ctx.beginPath();
      ctx.moveTo(z.x0, lvl);
      for (let x = z.x0; x <= z.x1; x += 0.3)
        ctx.lineTo(x, lvl + Math.sin(x * 2.2 + time * 1.8) * 0.03 + Math.sin(x * 5 - time * 2.6) * 0.015);
      ctx.lineTo(z.x1, lvl);
      for (let x = z.x1; x >= z.x0; x -= 0.5) ctx.lineTo(x, hf.at(x));
      ctx.closePath();
      ctx.fillStyle = "rgba(40,60,66,0.62)"; ctx.fill();
      ctx.strokeStyle = "rgba(150,190,200,0.25)"; ctx.lineWidth = 0.025;
      ctx.beginPath();
      for (let x = z.x0; x <= z.x1; x += 0.3) {
        const y = lvl + Math.sin(x * 2.2 + time * 1.8) * 0.03;
        x === z.x0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }

  function detailPass(ctx, world, x0, x1, time) {
    const hf = world.hf;
    const r = U.rng(1234);
    for (let x = Math.floor(x0 * 2) / 2; x <= x1; x += 0.5) {
      if (hf.gapAt && hf.gapAt(x)) continue;
      const sf = hf.surfaceAt(x);
      const y = gY(world, x);
      const h1 = r(), h2 = r();
      switch (sf) {
        case "grass":
          if (h1 > 0.5) { ctx.strokeStyle = "rgba(90,110,60,0.7)"; ctx.lineWidth = 0.02;
            ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (h2 - 0.5) * 0.1, y + 0.12 + h1 * 0.1); ctx.stroke(); }
          break;
        case "gravel":
          if (h1 > 0.4) { ctx.fillStyle = "rgba(120,115,105,0.5)";
            ctx.beginPath(); ctx.arc(x, y + 0.02, 0.03 + h2 * 0.03, 0, U.TAU); ctx.fill(); }
          break;
        case "snow":
          if (h1 > 0.7) { ctx.fillStyle = "rgba(255,255,255,0.6)";
            ctx.fillRect(x, y + 0.02, 0.03, 0.03); }
          break;
        case "ice":
          ctx.strokeStyle = "rgba(220,240,250,0.15)"; ctx.lineWidth = 0.02;
          ctx.beginPath(); ctx.moveTo(x - 0.2, y + 0.03); ctx.lineTo(x + 0.25, y + 0.05); ctx.stroke();
          break;
        case "wood": // 桥板
          ctx.strokeStyle = "rgba(20,14,8,0.6)"; ctx.lineWidth = 0.025;
          ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - 0.16); ctx.stroke();
          break;
        case "mud":
          if (h1 > 0.6) { ctx.fillStyle = "rgba(70,55,35,0.5)";
            ctx.beginPath(); ctx.ellipse(x, y + 0.01, 0.09, 0.02, 0, 0, U.TAU); ctx.fill(); }
          break;
        case "sand":
          if (h1 > 0.75) { ctx.strokeStyle = "rgba(200,170,120,0.3)"; ctx.lineWidth = 0.015;
            ctx.beginPath(); ctx.moveTo(x - 0.15, y + 0.02); ctx.quadraticCurveTo(x, y + 0.06, x + 0.15, y + 0.02); ctx.stroke(); }
          break;
        case "ember": {
          const glow = 0.45 + 0.35 * Math.sin(time * 5 + x * 4.3);
          ctx.strokeStyle = `rgba(255,105,30,${glow.toFixed(2)})`; ctx.lineWidth = 0.035;
          ctx.beginPath(); ctx.moveTo(x - 0.16, y - 0.02); ctx.lineTo(x + 0.14, y - 0.04); ctx.stroke();
          if (h1 > 0.35) {
            ctx.fillStyle = `rgba(255,190,60,${(glow * 0.9).toFixed(2)})`;
            ctx.beginPath(); ctx.arc(x + (h2 - 0.5) * 0.2, y + 0.02, 0.035, 0, U.TAU); ctx.fill();
          }
          break;
        }
      }
    }
  }

  /* ---------- 装饰物 ---------- */
  function drawProps(ctx, world, time, theme, layer) {
    for (const p of world.props) {
      const isBack = p.type !== "fire" && p.type !== "startpost";
      if ((layer === "back") !== isBack) continue;
      const { x, y, s: sc, v } = p;
      ctx.save(); ctx.translate(x, y); ctx.scale(sc, sc);
      switch (p.type) {
        case "grave":
          ctx.fillStyle = "#3a3d42";
          ctx.beginPath(); ctx.moveTo(-0.3, 0); ctx.lineTo(-0.3, 0.7); ctx.arc(0, 0.7, 0.3, Math.PI, 0); ctx.lineTo(0.3, 0); ctx.closePath(); ctx.fill();
          ctx.fillStyle = "#2a2d32"; ctx.fillRect(-0.05, 0.45, 0.1, 0.35); ctx.fillRect(-0.16, 0.56, 0.32, 0.09);
          ctx.fillStyle = "rgba(60,80,50,0.4)"; ctx.fillRect(-0.3, 0, 0.6, 0.06);
          break;
        case "cross":
          ctx.strokeStyle = "#2e2a24"; ctx.lineWidth = 0.09;
          ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, 1.1); ctx.moveTo(-0.3, 0.75); ctx.lineTo(0.3, 0.75); ctx.stroke();
          break;
        case "deadtree": {
          ctx.strokeStyle = "#241e18"; ctx.lineCap = "round";
          ctx.lineWidth = 0.12; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0.05, 1.4); ctx.stroke();
          ctx.lineWidth = 0.05;
          for (let i = 0; i < 4; i++) {
            const yy = 0.6 + i * 0.22, dir = i % 2 ? 1 : -1;
            ctx.beginPath(); ctx.moveTo(0.03, yy);
            ctx.quadraticCurveTo(dir * 0.3, yy + 0.15, dir * (0.4 + v * 0.2), yy + 0.4); ctx.stroke();
          }
          break;
        }
        case "pine":
          ctx.fillStyle = "#1e2a20"; ctx.fillRect(-0.06, 0, 0.12, 0.5);
          for (let i = 0; i < 3; i++) {
            const wdt = 0.7 - i * 0.18, yy = 0.4 + i * 0.55;
            ctx.fillStyle = i === 0 ? "#22301f" : (i === 1 ? "#26361f" : "#2a3c22");
            ctx.beginPath(); ctx.moveTo(-wdt / 2, yy); ctx.lineTo(0, yy + 0.75); ctx.lineTo(wdt / 2, yy); ctx.closePath(); ctx.fill();
          }
          break;
        case "tree":
          ctx.fillStyle = "#33281e"; ctx.fillRect(-0.08, 0, 0.16, 1.0);
          ctx.fillStyle = v > 0.5 ? "#2c3a24" : "#33402a";
          ctx.beginPath(); ctx.arc(0, 1.35, 0.55, 0, U.TAU); ctx.arc(-0.35, 1.1, 0.4, 0, U.TAU); ctx.arc(0.35, 1.15, 0.38, 0, U.TAU); ctx.fill();
          break;
        case "bush":
          ctx.fillStyle = "#2a3422";
          ctx.beginPath(); ctx.arc(0, 0.2, 0.3, 0, U.TAU); ctx.arc(0.25, 0.14, 0.22, 0, U.TAU); ctx.arc(-0.25, 0.15, 0.2, 0, U.TAU); ctx.fill();
          break;
        case "house": {
          const hw = 1.6 + v, hh = 1.4 + v * 0.8;
          ctx.fillStyle = "#26221c"; ctx.fillRect(-hw / 2, 0, hw, hh);
          ctx.fillStyle = "#1c1914";
          ctx.beginPath(); ctx.moveTo(-hw / 2 - 0.15, hh); ctx.lineTo(0, hh + 0.7); ctx.lineTo(hw / 2 + 0.15, hh); ctx.closePath(); ctx.fill();
          const lit = theme.dark > 0.2 && v > 0.35;
          ctx.fillStyle = lit ? "rgba(230,190,110,0.85)" : "#141210";
          ctx.fillRect(-hw / 4 - 0.14, hh * 0.35, 0.28, 0.34);
          ctx.fillRect(hw / 4 - 0.14, hh * 0.35, 0.28, 0.34);
          break;
        }
        case "lamp":
          ctx.strokeStyle = "#1a1a1e"; ctx.lineWidth = 0.07;
          ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, 2.0); ctx.quadraticCurveTo(0, 2.15, 0.3, 2.15); ctx.stroke();
          ctx.fillStyle = theme.dark > 0.2 ? "#ffd88a" : "#3a3a3a";
          ctx.beginPath(); ctx.arc(0.32, 2.1, 0.09, 0, U.TAU); ctx.fill();
          break;
        case "bench":
          ctx.fillStyle = "#2e2620"; ctx.fillRect(-0.5, 0.35, 1.0, 0.08); ctx.fillRect(-0.5, 0.1, 0.08, 0.3); ctx.fillRect(0.42, 0.1, 0.08, 0.3);
          ctx.fillRect(-0.5, 0.6, 1.0, 0.07);
          break;
        case "fence":
          ctx.strokeStyle = "#33291e"; ctx.lineWidth = 0.06;
          for (let i = -1; i <= 1; i++) { ctx.beginPath(); ctx.moveTo(i * 0.5, 0); ctx.lineTo(i * 0.5, 0.6); ctx.stroke(); }
          ctx.beginPath(); ctx.moveTo(-0.6, 0.45); ctx.lineTo(0.6, 0.45); ctx.stroke();
          break;
        case "hay":
          ctx.fillStyle = "#6a5836"; ctx.beginPath(); ctx.arc(0, 0.4, 0.42, 0, U.TAU); ctx.fill();
          ctx.strokeStyle = "#57472a"; ctx.lineWidth = 0.03;
          ctx.beginPath(); ctx.arc(0, 0.4, 0.3, 0, U.TAU); ctx.arc(0, 0.4, 0.18, 0, U.TAU); ctx.stroke();
          break;
        case "cactus":
          ctx.fillStyle = "#3a5230";
          ctx.beginPath(); ctx.roundRect(-0.12, 0, 0.24, 1.2, 0.12); ctx.fill();
          ctx.beginPath(); ctx.roundRect(-0.45, 0.5, 0.16, 0.5, 0.08); ctx.fill();
          ctx.beginPath(); ctx.roundRect(0.29, 0.7, 0.16, 0.4, 0.08); ctx.fill();
          break;
        case "skull":
          ctx.fillStyle = "#9a9284"; ctx.beginPath(); ctx.arc(0, 0.12, 0.13, 0, U.TAU); ctx.fill();
          ctx.fillStyle = "#141210"; ctx.beginPath(); ctx.arc(-0.05, 0.13, 0.03, 0, U.TAU); ctx.arc(0.05, 0.13, 0.03, 0, U.TAU); ctx.fill();
          break;
        case "snowman":
          ctx.fillStyle = "#d8dde4"; ctx.beginPath(); ctx.arc(0, 0.3, 0.3, 0, U.TAU); ctx.arc(0, 0.75, 0.2, 0, U.TAU); ctx.fill();
          ctx.fillStyle = "#141210"; ctx.beginPath(); ctx.arc(-0.06, 0.8, 0.025, 0, U.TAU); ctx.arc(0.06, 0.8, 0.025, 0, U.TAU); ctx.fill();
          break;
        case "rock":
          ctx.fillStyle = "#3c3a38";
          ctx.beginPath(); ctx.moveTo(-0.4, 0); ctx.lineTo(-0.25, 0.35); ctx.lineTo(0.1, 0.45); ctx.lineTo(0.4, 0.2); ctx.lineTo(0.35, 0); ctx.closePath(); ctx.fill();
          ctx.fillStyle = "rgba(255,255,255,0.06)"; ctx.beginPath(); ctx.moveTo(-0.25, 0.35); ctx.lineTo(0.1, 0.45); ctx.lineTo(0.05, 0.3); ctx.closePath(); ctx.fill();
          break;
        case "log":
          ctx.fillStyle = "#33281c"; ctx.beginPath(); ctx.roundRect(-0.8, 0.05, 1.6, 0.28, 0.14); ctx.fill();
          ctx.fillStyle = "#4a3a28"; ctx.beginPath(); ctx.ellipse(0.8, 0.19, 0.06, 0.14, 0, 0, U.TAU); ctx.fill();
          break;
        case "reed":
          ctx.strokeStyle = "#4a5232"; ctx.lineWidth = 0.03;
          for (let i = -2; i <= 2; i++) { ctx.beginPath(); ctx.moveTo(i * 0.08, 0); ctx.quadraticCurveTo(i * 0.1, 0.4, i * 0.16 + Math.sin(time + i) * 0.03, 0.8); ctx.stroke(); }
          break;
        case "pillar":
          ctx.fillStyle = "#2e2418"; ctx.fillRect(-0.12, 0, 0.24, 3.4); ctx.fillRect(-0.7, 3.1, 1.4, 0.22);
          break;
        case "crystal":
          ctx.fillStyle = "rgba(120,200,220,0.7)";
          ctx.beginPath(); ctx.moveTo(0, 0.5); ctx.lineTo(0.12, 0.15); ctx.lineTo(0, 0); ctx.lineTo(-0.12, 0.15); ctx.closePath(); ctx.fill();
          break;
        case "fire": {
          const fl = Math.sin(time * 9 + v * 10) * 0.5 + 0.5;
          const g = ctx.createRadialGradient(0, 0.3, 0.05, 0, 0.3, 1.6);
          g.addColorStop(0, "rgba(255,160,60,0.5)"); g.addColorStop(1, "rgba(255,120,30,0)");
          ctx.fillStyle = g; ctx.fillRect(-1.6, -1.3, 3.2, 3.2);
          ctx.fillStyle = "#e87820";
          ctx.beginPath(); ctx.moveTo(-0.18, 0); ctx.quadraticCurveTo(0, 0.5 + fl * 0.3, 0.18, 0); ctx.closePath(); ctx.fill();
          ctx.fillStyle = "#f8c840";
          ctx.beginPath(); ctx.moveTo(-0.09, 0); ctx.quadraticCurveTo(0, 0.3 + fl * 0.2, 0.09, 0); ctx.closePath(); ctx.fill();
          ctx.fillStyle = "#241c14"; ctx.fillRect(-0.3, -0.04, 0.6, 0.08);
          break;
        }
        case "barrier":
          ctx.fillStyle = "#8a8478"; ctx.fillRect(-0.5, 0, 1.0, 0.3);
          ctx.fillStyle = "#a83020";
          for (let i = 0; i < 4; i++) ctx.fillRect(-0.5 + i * 0.26, 0.02, 0.13, 0.26);
          break;
        case "car":
          ctx.fillStyle = "#2a2e34";
          ctx.beginPath(); ctx.roundRect(-1.1, 0.25, 2.2, 0.5, 0.12); ctx.fill();
          ctx.beginPath(); ctx.roundRect(-0.6, 0.6, 1.1, 0.4, 0.1); ctx.fill();
          ctx.fillStyle = "#14161a"; ctx.beginPath(); ctx.arc(-0.6, 0.25, 0.18, 0, U.TAU); ctx.arc(0.65, 0.25, 0.18, 0, U.TAU); ctx.fill();
          break;
        case "sign":
          ctx.strokeStyle = "#3a3a3a"; ctx.lineWidth = 0.06;
          ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, 1.3); ctx.stroke();
          ctx.fillStyle = "#4a6a3a"; ctx.beginPath(); ctx.roundRect(-0.45, 1.0, 0.9, 0.4, 0.05); ctx.fill();
          break;
        case "startpost":
          ctx.strokeStyle = "#4a4238"; ctx.lineWidth = 0.07;
          ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, 1.0); ctx.stroke();
          ctx.fillStyle = "#6a5a40"; ctx.beginPath(); ctx.roundRect(-0.05, 0.8, 0.55, 0.28, 0.04); ctx.fill();
          break;
      }
      ctx.restore();
    }
  }

  /* ---------- 检查点/终点 ---------- */
  function drawCheckpointFlags(ctx, world, time) {
    for (const cp of world.checkpoints) {
      const y = world.hf.at(cp.x);
      ctx.strokeStyle = cp.done ? "#8a7448" : "#4a4438"; ctx.lineWidth = 0.05;
      ctx.beginPath(); ctx.moveTo(cp.x, y); ctx.lineTo(cp.x, y + 1.3); ctx.stroke();
      const wav = Math.sin(time * 3 + cp.x) * 0.06;
      ctx.fillStyle = cp.done ? "#c9a24a" : "#5a5448";
      ctx.beginPath(); ctx.moveTo(cp.x, y + 1.3); ctx.lineTo(cp.x + 0.5, y + 1.15 + wav); ctx.lineTo(cp.x, y + 1.0); ctx.closePath(); ctx.fill();
    }
  }
  function drawFinish(ctx, world, time) {
    const x = world.finishX, y = world.hf.at(x);
    // 光柱
    const g = ctx.createLinearGradient(0, y, 0, y + 6);
    g.addColorStop(0, "rgba(230,200,120,0.25)"); g.addColorStop(1, "rgba(230,200,120,0)");
    ctx.fillStyle = g; ctx.fillRect(x - 0.8, y, 1.6, 6);
    // 墓碑
    ctx.fillStyle = "#4a4d52";
    ctx.beginPath(); ctx.moveTo(x - 0.45, y); ctx.lineTo(x - 0.45, y + 0.9); ctx.arc(x, y + 0.9, 0.45, Math.PI, 0); ctx.lineTo(x + 0.45, y); ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#3a3d42";
    ctx.beginPath(); ctx.moveTo(x - 0.6, y); ctx.lineTo(x - 0.6, y + 0.15); ctx.lineTo(x + 0.6, y + 0.15); ctx.lineTo(x + 0.6, y); ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#2a2d32"; ctx.fillRect(x - 0.06, y + 0.55, 0.12, 0.5); ctx.fillRect(x - 0.2, y + 0.68, 0.4, 0.1);
  }

  /* ---------- 抬棺人 ---------- */
  function ikKnee(hx, hy, fx, fy, l1, l2, bend) {
    let dx = fx - hx, dy = fy - hy;
    let d = Math.hypot(dx, dy);
    d = U.clamp(d, Math.abs(l1 - l2) + 0.02, l1 + l2 - 0.02);
    const a1 = Math.acos(U.clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1));
    const base = Math.atan2(dy, dx);
    const ang = base + a1 * bend;
    return { x: hx + Math.cos(ang) * l1, y: hy + Math.sin(ang) * l1 };
  }

  const SUIT = ["#1c1c22", "#22201c"]; // P1 深蓝黑, P2 棕黑
  const TIE = ["#7a2020", "#2a3a5a"];
  const SKIN = ["#c8a888", "#b89878"];

  function drawCarrier(ctx, world, c, time, idx) {
    const suit = SUIT[idx], tie = TIE[idx], skin = SKIN[idx];
    const bob = c.bob;
    const crouch = c.crouch || 0;
    const hipX = c.x, hipY = c.y + PHYS.C.hipY - crouch * 0.30 - bob + c.lean * 0.05;
    const liftBend = c.lifting ? c.facing * 0.25 : 0;
    const shoX = hipX + (c.lean * 0.45 + liftBend) + c.facing * 0.03, shoY = hipY + 0.42 - (c.lifting ? 0.08 : 0);
    const headX = shoX + c.facing * 0.04, headY = shoY + 0.2;

    // --- 腿 ---
    const speedF = U.clamp(Math.abs(c.vx) / 2.4, 0, 1.2);
    const stride = 0.34 * (0.4 + speedF);
    const legs = [];
    for (let i = 0; i < 2; i++) {
      let fx, fy;
      if (Math.abs(c.vx) > 0.3 && c.grounded) {
        const t = ((c.phase + i * 0.5) % 1 + 1) % 1;
        if (t < 0.6) { // 支撑期: 脚从前往后
          fx = c.x + stride * (1 - t / 0.6) * 1.4 - stride * 0.7;
          fy = gY(world, fx);
        } else { // 摆动期
          const u = (t - 0.6) / 0.4;
          fx = U.lerp(c.x - stride * 0.7, c.x + stride * 0.7, U.smooth(u));
          fy = gY(world, fx) + Math.sin(u * Math.PI) * (0.16 + speedF * 0.1);
        }
      } else {
        fx = c.x + (i === 0 ? -0.13 - crouch * 0.06 : 0.13 + crouch * 0.06) * c.facing + c.vx * 0.06;
        fy = gY(world, fx);
        if (!c.grounded) { fy = c.y - 0.15 - i * 0.08; fx = c.x - c.facing * 0.1; }
      }
      legs.push({ fx, fy });
    }

    // 远侧腿(先画, 暗色)
    drawLeg(ctx, hipX - c.facing * 0.05, hipY, legs[1].fx, legs[1].fy, U.shade(suit, -0.35));
    // 远侧手臂
    drawArm(ctx, shoX - c.facing * 0.06, shoY - 0.02, world, c, idx, true);

    // --- 躯干(西装) ---
    ctx.save();
    const torsoAng = Math.atan2(shoY - hipY, shoX - hipX) - Math.PI / 2;
    ctx.translate(hipX, hipY); ctx.rotate(torsoAng + c.lean * 0.3);
    const tg = ctx.createLinearGradient(-0.2, 0, 0.2, 0);
    tg.addColorStop(0, U.shade(suit, -0.25)); tg.addColorStop(0.5, suit); tg.addColorStop(1, U.shade(suit, 0.12));
    ctx.fillStyle = tg;
    ctx.beginPath();
    ctx.moveTo(-0.17, -0.06);
    ctx.quadraticCurveTo(-0.21, 0.25, -0.15, 0.46);
    ctx.lineTo(0.15, 0.46);
    ctx.quadraticCurveTo(0.21, 0.25, 0.17, -0.06);
    ctx.closePath(); ctx.fill();
    // 衬衫+领带
    ctx.fillStyle = "#c8c2b4";
    ctx.beginPath(); ctx.moveTo(-0.05, 0.46); ctx.lineTo(0.05, 0.46); ctx.lineTo(0, 0.3); ctx.closePath(); ctx.fill();
    ctx.fillStyle = tie;
    ctx.beginPath(); ctx.moveTo(-0.02, 0.44); ctx.lineTo(0.02, 0.44); ctx.lineTo(0.012, 0.26); ctx.lineTo(-0.012, 0.26); ctx.closePath(); ctx.fill();
    // 衣褶
    ctx.strokeStyle = "rgba(0,0,0,0.25)"; ctx.lineWidth = 0.012;
    ctx.beginPath(); ctx.moveTo(-0.08, 0.1); ctx.quadraticCurveTo(-0.02, 0.2, -0.06, 0.34); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0.09, 0.08); ctx.quadraticCurveTo(0.04, 0.22, 0.07, 0.36); ctx.stroke();
    ctx.restore();

    // 近侧腿
    drawLeg(ctx, hipX + c.facing * 0.05, hipY, legs[0].fx, legs[0].fy, suit);

    // --- 头 ---
    ctx.fillStyle = skin;
    ctx.beginPath(); ctx.arc(headX, headY, 0.115, 0, U.TAU); ctx.fill();
    // 阴影(下颌)
    ctx.fillStyle = "rgba(0,0,0,0.18)";
    ctx.beginPath(); ctx.arc(headX, headY - 0.03, 0.115, Math.PI * 1.1, Math.PI * 1.9); ctx.fill();
    // 帽子
    if (idx === 0) { // 圆顶礼帽
      ctx.fillStyle = "#141416";
      ctx.beginPath(); ctx.arc(headX, headY + 0.07, 0.125, Math.PI, 0); ctx.fill();
      ctx.fillRect(headX - 0.17, headY + 0.05, 0.34, 0.03);
    } else { // 鸭舌帽
      ctx.fillStyle = "#26221c";
      ctx.beginPath(); ctx.arc(headX, headY + 0.06, 0.12, Math.PI, 0); ctx.fill();
      ctx.beginPath(); ctx.ellipse(headX + c.facing * 0.12, headY + 0.06, 0.09, 0.025, 0, 0, U.TAU); ctx.fill();
    }
    // 疲惫表情(受力大时)
    if (c.load > 1500) {
      ctx.strokeStyle = "rgba(60,30,20,0.8)"; ctx.lineWidth = 0.015;
      ctx.beginPath(); ctx.moveTo(headX + c.facing * 0.05, headY + 0.01); ctx.lineTo(headX + c.facing * 0.09, headY + 0.02); ctx.stroke();
      // 汗
      if (Math.sin(time * 7 + idx * 3) > 0.6) {
        ctx.fillStyle = "rgba(160,200,230,0.7)";
        ctx.beginPath(); ctx.arc(headX - c.facing * 0.08, headY + 0.06 - (time * 0.3 % 0.1), 0.018, 0, U.TAU); ctx.fill();
      }
    }

    // 近侧手臂(画在最前)
    drawArm(ctx, shoX + c.facing * 0.04, shoY, world, c, idx, false);

    // 抓握吃紧预警圈
    const hd = world.coffin.hands[c.side < 0 ? 0 : 1];
    if ((c.gripStress || 0) > 0.25 && c.slip <= 0 && !isNaN(hd.x)) {
      const pulse = 0.5 + 0.5 * Math.sin(time * 24);
      ctx.strokeStyle = `rgba(235,65,50,${(0.35 + c.gripStress * 0.55) * pulse})`;
      ctx.lineWidth = 0.03;
      ctx.beginPath(); ctx.arc(hd.x, hd.y, 0.12 + c.gripStress * 0.06, 0, U.TAU); ctx.stroke();
    }

    // P1/P2 标记
    const mx = headX, my = headY + 0.42 + Math.sin(time * 2 + idx) * 0.03;
    ctx.fillStyle = idx === 0 ? "rgba(200,80,80,0.9)" : "rgba(90,130,200,0.9)";
    ctx.beginPath(); ctx.moveTo(mx, my - 0.12); ctx.lineTo(mx - 0.08, my); ctx.lineTo(mx + 0.08, my); ctx.closePath(); ctx.fill();

    // 平衡条(低于 0.78 或踉跄时出现)
    if ((c.balance !== undefined && c.balance < 0.78) || c.stagger > 0) {
      const bw = 0.48, bh = 0.055, bx = mx - bw / 2, by = my + 0.06;
      ctx.fillStyle = "rgba(10,10,12,0.75)";
      ctx.fillRect(bx - 0.015, by - 0.015, bw + 0.03, bh + 0.03);
      ctx.fillStyle = c.balance > 0.45 ? "#7dc87d" : (c.balance > 0.2 ? "#e8b04a" : "#e05050");
      ctx.fillRect(bx, by, bw * U.clamp(c.balance, 0, 1), bh);
    }
    // 踉跄星星
    if (c.stagger > 0) {
      ctx.fillStyle = "#f0d060";
      for (let k = 0; k < 2; k++) {
        const ang = time * 8 + k * Math.PI;
        ctx.beginPath(); ctx.arc(headX + Math.cos(ang) * 0.18, headY + 0.22 + Math.sin(ang) * 0.05, 0.03, 0, U.TAU); ctx.fill();
      }
    }
    // 拾取/捞尸进度环
    const picking = (c.lifting && c.pickT > 0) || c.grabTimer > 0;
    if (picking) {
      const prog = c.lifting ? U.clamp(c.pickT / 0.55, 0, 1) : U.clamp(c.grabTimer / (c.bracing ? 0.35 : 0.75), 0, 1);
      ctx.strokeStyle = "rgba(20,16,12,0.75)"; ctx.lineWidth = 0.05;
      ctx.beginPath(); ctx.arc(mx, my + 0.26, 0.12, 0, U.TAU); ctx.stroke();
      ctx.strokeStyle = "#e8b04a"; ctx.lineWidth = 0.04;
      ctx.beginPath(); ctx.arc(mx, my + 0.26, 0.12, -Math.PI / 2, -Math.PI / 2 + prog * U.TAU); ctx.stroke();
    }
    // 等待合力跳双箭头
    const wide = world.hf.gapAhead(world.carriers[1].x, 1, 1.6)?.w > AI.SINGLE_GAP;
    const together = world.time - world.superJumpT < 0.35;
    if (c.wantSync || together || (wide && world.corpse.state === "inside")) {
      const jumpBob = Math.abs(Math.sin(time * 9)) * 0.07;
      ctx.strokeStyle = together ? "#a9efbc" : world.time - c.lastJump < PHYS.C.syncWin || c.wantSync ? "#ffcf62" : "#e7dfd2";
      ctx.lineWidth = 0.035;
      for (let k = 0; k < 2; k++) {
        const ay = my + 0.14 + k * 0.10 + jumpBob;
        ctx.beginPath(); ctx.moveTo(mx - 0.09, ay - 0.06); ctx.lineTo(mx, ay); ctx.lineTo(mx + 0.09, ay - 0.06); ctx.stroke();
      }
    }
  }

  function drawLeg(ctx, hx, hy, fx, fy, color) {
    const knee = ikKnee(hx, hy, fx, fy, 0.46, 0.44, 1);
    ctx.strokeStyle = color; ctx.lineCap = "round";
    ctx.lineWidth = 0.13;
    ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(knee.x, knee.y); ctx.lineTo(fx, fy + 0.04); ctx.stroke();
    // 鞋
    ctx.lineWidth = 0.09;
    ctx.beginPath(); ctx.moveTo(fx - 0.03, fy + 0.03); ctx.lineTo(fx + 0.12, fy + 0.03); ctx.stroke();
  }

  function drawArm(ctx, sx, sy, world, c, idx, far) {
    const hf = world.hf;
    // 手目标: 物理给出的握持点; 若脱手则垂下
    let hx, hy;
    const hd = world.coffin.hands[c.side < 0 ? 0 : 1];
    if (c.slip > 0 || isNaN(hd.x)) {
      hx = sx + c.facing * 0.1; hy = sy - 0.5 + Math.sin(world.time * 10) * 0.05;
    } else { hx = hd.x; hy = hd.y; }
    const elbow = ikKnee(sx, sy, hx, hy, 0.34, 0.32, -1);
    ctx.strokeStyle = far ? U.shade(SUIT[idx], -0.35) : SUIT[idx];
    ctx.lineCap = "round"; ctx.lineWidth = 0.095;
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(elbow.x, elbow.y); ctx.lineTo(hx, hy); ctx.stroke();
    // 手
    ctx.fillStyle = far ? U.shade(SKIN[idx], -0.3) : SKIN[idx];
    ctx.beginPath(); ctx.arc(hx, hy, 0.055, 0, U.TAU); ctx.fill();
  }

  /* ---------- 棺材 ---------- */
  function drawCoffin(ctx, world, time) {
    const c = world.coffin;
    const { L, H, wallT, floorT } = PHYS.K;
    ctx.save();
    ctx.translate(c.x, c.y); ctx.rotate(c.a);

    // 棺内(背板+衬里)
    const inner = ctx.createLinearGradient(0, -H / 2 + floorT, 0, H / 2);
    inner.addColorStop(0, "#241a12"); inner.addColorStop(1, "#3a2418");
    ctx.fillStyle = inner;
    ctx.fillRect(-L / 2 + wallT, -H / 2 + floorT, L - wallT * 2, H - floorT);
    // 衬里褶皱
    ctx.strokeStyle = "rgba(90,50,30,0.5)"; ctx.lineWidth = 0.02;
    for (let i = 0; i < 5; i++) {
      const xx = -L / 2 + wallT + 0.2 + i * (L - wallT * 2 - 0.4) / 4;
      ctx.beginPath(); ctx.moveTo(xx, -H / 2 + floorT); ctx.quadraticCurveTo(xx + 0.05, 0, xx, H / 2 - 0.05); ctx.stroke();
    }
    // 血渍(随损坏度)
    if (world.damage > 5) {
      const n = Math.min(8, Math.floor(world.damage / 12));
      ctx.fillStyle = "rgba(110,15,12,0.55)";
      for (let i = 0; i < n; i++) {
        const sx = ((i * 73) % 100) / 100 * (L - 0.6) - (L - 0.6) / 2;
        ctx.beginPath(); ctx.ellipse(sx + 0.3, -H / 2 + floorT + 0.03, 0.12 + (i % 3) * 0.05, 0.03, 0, 0, U.TAU); ctx.fill();
      }
    }

    // 端部挡板(全高)
    ctx.fillStyle = "#4a3826";
    ctx.fillRect(-L / 2, -H / 2, wallT, H);
    ctx.fillRect(L / 2 - wallT, -H / 2, wallT, H);

    // 近侧壁(切到 45% 高度, 露出尸体)
    const cutY = -H / 2 + (H - floorT) * 0.45;
    const wg = ctx.createLinearGradient(0, -H / 2, 0, cutY);
    wg.addColorStop(0, "#5a4632"); wg.addColorStop(0.6, "#4a3826"); wg.addColorStop(1, "#3a2c1e");
    ctx.fillStyle = wg;
    ctx.fillRect(-L / 2, -H / 2, L, cutY + H / 2);
    // 木纹
    ctx.strokeStyle = "rgba(30,20,10,0.4)"; ctx.lineWidth = 0.014;
    for (let i = 0; i < 4; i++) {
      const yy = -H / 2 + 0.1 + i * 0.12;
      if (yy > cutY) break;
      ctx.beginPath(); ctx.moveTo(-L / 2 + 0.05, yy);
      for (let x = -L / 2 + 0.05; x <= L / 2 - 0.05; x += 0.3)
        ctx.lineTo(x, yy + Math.sin(x * 3 + i * 7) * 0.012);
      ctx.stroke();
    }
    // 结疤
    ctx.fillStyle = "rgba(30,20,10,0.5)";
    ctx.beginPath(); ctx.ellipse(-L * 0.25, -H / 2 + 0.18, 0.05, 0.03, 0.3, 0, U.TAU); ctx.fill();
    ctx.beginPath(); ctx.ellipse(L * 0.3, -H / 2 + 0.3, 0.04, 0.025, -0.2, 0, U.TAU); ctx.fill();
    // 棺沿顶部高光
    ctx.fillStyle = "#6a5438";
    ctx.fillRect(-L / 2, cutY - 0.03, L, 0.035);
    // 铁箍
    ctx.fillStyle = "#2a2a2e";
    ctx.fillRect(-L * 0.3 - 0.04, -H / 2, 0.08, cutY + H / 2);
    ctx.fillRect(L * 0.3 - 0.04, -H / 2, 0.08, cutY + H / 2);
    ctx.fillStyle = "#4a4a50";
    for (const xx of [-L * 0.3, L * 0.3]) {
      ctx.beginPath(); ctx.arc(xx, -H / 2 + 0.08, 0.02, 0, U.TAU); ctx.arc(xx, cutY - 0.08, 0.02, 0, U.TAU); ctx.fill();
    }
    // 把手(铁环)
    ctx.strokeStyle = "#3a3a40"; ctx.lineWidth = 0.035;
    for (const s of [-1, 1]) {
      ctx.beginPath(); ctx.arc(s * (L / 2 - 0.18), PHYS.K.handleY, 0.07, 0, U.TAU); ctx.stroke();
    }
    // 棺材大幅倾斜警示弧(提示低端即将甩出尸体)
    if (Math.abs(c.a) > 0.24 && world.corpse.state === "inside") {
      const lowSide = c.a > 0 ? -1 : 1;
      const pulse = 0.4 + 0.5 * Math.sin(time * 16);
      ctx.strokeStyle = `rgba(240,120,40,${pulse})`; ctx.lineWidth = 0.045;
      ctx.beginPath();
      ctx.arc(lowSide * (L / 2 - wallT), H / 2, 0.22, lowSide < 0 ? 0 : Math.PI * 0.5, lowSide < 0 ? Math.PI * 0.5 : Math.PI);
      ctx.stroke();
    }
    ctx.restore();
  }

  /* ---------- 尸体 ---------- */
  function drawCorpseBody(ctx, bloodLevel) {
    // 沿局部 x 轴躺卧, 中心在 (0,0), 长 len
    const len = PHYS.B.len, r = PHYS.B.r;
    // 下半身: 寿衣
    const sg = ctx.createLinearGradient(0, -r, 0, r);
    sg.addColorStop(0, "#d8d2c4"); sg.addColorStop(1, "#a8a294");
    ctx.fillStyle = sg;
    ctx.beginPath(); ctx.roundRect(-len / 2, -r * 0.9, len * 0.58, r * 1.8, r * 0.7); ctx.fill();
    // 褶皱
    ctx.strokeStyle = "rgba(120,115,100,0.5)"; ctx.lineWidth = 0.015;
    for (let i = 0; i < 4; i++) {
      const xx = -len / 2 + 0.15 + i * 0.22;
      ctx.beginPath(); ctx.moveTo(xx, -r * 0.7); ctx.quadraticCurveTo(xx + 0.06, 0, xx, r * 0.7); ctx.stroke();
    }
    // 上身: 苍白皮肤
    const pg = ctx.createLinearGradient(0, -r, 0, r);
    pg.addColorStop(0, "#c4bca8"); pg.addColorStop(0.5, "#b0a890"); pg.addColorStop(1, "#8a8470");
    ctx.fillStyle = pg;
    ctx.beginPath(); ctx.roundRect(-len / 2 + len * 0.55, -r * 0.85, len * 0.34, r * 1.7, r * 0.6); ctx.fill();
    // 肋骨
    ctx.strokeStyle = "rgba(90,85,70,0.6)"; ctx.lineWidth = 0.018;
    for (let i = 0; i < 3; i++) {
      const xx = -len / 2 + len * 0.6 + i * 0.11;
      ctx.beginPath(); ctx.arc(xx, 0, r * 0.55, -0.9, 0.9); ctx.stroke();
    }
    // 手臂(交叠于胸前)
    ctx.strokeStyle = "#a89880"; ctx.lineCap = "round"; ctx.lineWidth = 0.09;
    ctx.beginPath(); ctx.moveTo(-len / 2 + len * 0.62, r * 0.3); ctx.quadraticCurveTo(-len / 2 + len * 0.75, r * 0.55, -len / 2 + len * 0.88, r * 0.2); ctx.stroke();
    // 脚端(寿衣下鼓起的脚)
    ctx.fillStyle = "#9a9484";
    ctx.beginPath(); ctx.ellipse(-len / 2 + 0.12, 0, 0.14, r * 0.75, 0, 0, U.TAU); ctx.fill();
    // 头
    const headX = -len / 2 + len * 0.95 + 0.13;
    const hg = ctx.createRadialGradient(headX - 0.03, 0.03, 0.02, headX, 0, 0.16);
    hg.addColorStop(0, "#c0b8a0"); hg.addColorStop(1, "#8a8270");
    ctx.fillStyle = hg;
    ctx.beginPath(); ctx.arc(headX, 0, 0.15, 0, U.TAU); ctx.fill();
    // 闭眼+缝线嘴(黑色幽默)
    ctx.strokeStyle = "#3a352a"; ctx.lineWidth = 0.016;
    ctx.beginPath(); ctx.moveTo(headX + 0.02, 0.05); ctx.lineTo(headX + 0.08, 0.055); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(headX + 0.02, -0.05); ctx.lineTo(headX + 0.08, -0.045); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(headX + 0.1, 0); ctx.lineTo(headX + 0.14, 0); ctx.stroke();
    ctx.lineWidth = 0.01;
    for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.moveTo(headX + 0.1 + i * 0.015, -0.02); ctx.lineTo(headX + 0.11 + i * 0.015, 0.02); ctx.stroke(); }
    // 血迹
    if (bloodLevel > 0) {
      ctx.fillStyle = `rgba(120,16,12,${U.clamp(bloodLevel, 0, 0.8)})`;
      ctx.beginPath(); ctx.ellipse(-len * 0.1, -r * 0.3, 0.2, 0.07, 0.2, 0, U.TAU); ctx.fill();
      ctx.beginPath(); ctx.ellipse(len * 0.25, r * 0.2, 0.13, 0.05, -0.3, 0, U.TAU); ctx.fill();
    }
  }

  function drawCorpseAll(ctx, world, time) {
    const cp = world.corpse;
    if (cp.state === "shattered") return; // 碎片单独画
    ctx.save();
    if (cp.state === "inside" || cp.state === "free" || cp.state === "hang") {
      ctx.translate(cp.x, cp.y); ctx.rotate(cp.a);
      drawCorpseBody(ctx, world.damage / 250);
    }
    ctx.restore();
    // 尸体掉落/悬挂救援标记
    if (cp.state === "free" || cp.state === "hang") {
      const bob = Math.sin(time * 8) * 0.06;
      ctx.save();
      ctx.translate(cp.x, cp.y + 0.48 + bob);
      ctx.scale(1, -1); // 翻转回正常文字方向
      ctx.fillStyle = "rgba(20,16,12,0.82)";
      ctx.beginPath(); ctx.roundRect(-0.46, -0.14, 0.92, 0.26, 0.06); ctx.fill();
      ctx.strokeStyle = "#e8b04a"; ctx.lineWidth = 0.025; ctx.stroke();
      ctx.fillStyle = "#e8b04a"; ctx.font = "bold 0.16px sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      if (cp.state === "hang") {
        ctx.fillText(Math.abs(world.coffin.va) > 3 ? (world.coffin.va > 0 ? "↶ 稳棺" : "↷ 稳棺") : "↓ 挂沿", 0, 0);
        ctx.fillRect(-0.42, 0.08, 0.84 * Math.max(0, 1 - cp.hangT / cp.hangSlip), 0.025);
      } else ctx.fillText("↓ 遗体", 0, 0);
      ctx.restore();
    }
  }

  function drawFragments(ctx, world) {
    for (const f of world.fragments) {
      ctx.save();
      ctx.translate(f.x, f.y); ctx.rotate(f.a);
      ctx.fillStyle = "#a89880";
      switch (f.type) {
        case "head": {
          const hg = ctx.createRadialGradient(-0.02, 0.02, 0.01, 0, 0, 0.14);
          hg.addColorStop(0, "#b8b098"); hg.addColorStop(1, "#7a7260");
          ctx.fillStyle = hg;
          ctx.beginPath(); ctx.arc(0, 0, 0.13, 0, U.TAU); ctx.fill();
          ctx.strokeStyle = "#3a352a"; ctx.lineWidth = 0.014;
          ctx.beginPath(); ctx.moveTo(0.02, 0.04); ctx.lineTo(0.07, 0.05); ctx.stroke();
          break;
        }
        case "torso": {
          const pg = ctx.createLinearGradient(0, -0.14, 0, 0.14);
          pg.addColorStop(0, "#b0a890"); pg.addColorStop(1, "#7a7460");
          ctx.fillStyle = pg;
          ctx.beginPath(); ctx.roundRect(-0.3, -0.14, 0.6, 0.28, 0.12); ctx.fill();
          ctx.strokeStyle = "rgba(90,85,70,0.6)"; ctx.lineWidth = 0.016;
          for (let i = 0; i < 2; i++) { ctx.beginPath(); ctx.arc(-0.05 + i * 0.12, 0, 0.09, -0.9, 0.9); ctx.stroke(); }
          break;
        }
        case "armL": case "armR":
          ctx.strokeStyle = "#a89880"; ctx.lineCap = "round"; ctx.lineWidth = 0.08;
          ctx.beginPath(); ctx.moveTo(-0.2, 0); ctx.lineTo(0.2, 0.03); ctx.stroke();
          ctx.fillStyle = "#b8a888"; ctx.beginPath(); ctx.arc(0.22, 0.03, 0.05, 0, U.TAU); ctx.fill();
          break;
        case "legL": case "legR":
          ctx.strokeStyle = "#d8d2c4"; ctx.lineCap = "round"; ctx.lineWidth = 0.1;
          ctx.beginPath(); ctx.moveTo(-0.25, 0); ctx.lineTo(0.2, 0); ctx.stroke();
          ctx.fillStyle = "#4a4438"; ctx.beginPath(); ctx.ellipse(0.26, 0, 0.08, 0.05, 0, 0, U.TAU); ctx.fill();
          break;
        case "ribs":
          ctx.strokeStyle = "#c8c0a8"; ctx.lineWidth = 0.025;
          for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(0, -0.05 + i * 0.05, 0.09, 0.3, Math.PI - 0.3); ctx.stroke(); }
          break;
      }
      // 断面血
      ctx.fillStyle = "rgba(120,16,12,0.7)";
      ctx.beginPath(); ctx.ellipse(-0.28, 0, 0.04, 0.08, 0, 0, U.TAU); ctx.fill();
      ctx.restore();
    }
  }

  /* ---------- 血液痕迹 ---------- */
  function drawDecals(ctx, world) {
    for (const d of world.decals) {
      const hf = world.hf;
      const y = hf.at(d.x);
      ctx.fillStyle = `rgba(90,12,10,${d.a * 0.6})`;
      ctx.beginPath();
      const r = U.rng(d.seed * 1000 | 0);
      ctx.ellipse(d.x, y + 0.02, d.r, d.r * 0.25, 0, 0, U.TAU);
      ctx.fill();
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.ellipse(d.x + (r() - 0.5) * d.r * 2.4, y + 0.02, d.r * 0.2 * r() + 0.02, d.r * 0.06, 0, 0, U.TAU);
        ctx.fill();
      }
    }
  }

  /* ---------- 粒子 ---------- */
  function drawParticles(ctx, world) {
    for (const p of world.particles) {
      const a = 1 - p.t / p.life;
      switch (p.type) {
        case "blood": ctx.fillStyle = `rgba(130,18,14,${a})`; break;
        case "dust": ctx.fillStyle = `rgba(140,130,110,${a * 0.5})`; break;
        case "splash": ctx.fillStyle = `rgba(140,170,180,${a * 0.7})`; break;
        case "spark": ctx.fillStyle = `rgba(255,175,55,${a})`; break;
        default: ctx.fillStyle = `rgba(200,200,200,${a * 0.5})`;
      }
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, U.TAU); ctx.fill();
    }
  }

  /* ---------- 光源 ---------- */
  function drawLights(ctx, W, H, world, cam, s, time) {
    const toScreen = (wx, wy) => ({
      x: W / 2 + (wx - cam.x) * s,
      y: H * 0.58 - (wy - cam.y) * s,
    });
    ctx.globalCompositeOperation = "lighter";
    // 行动光源: 黑暗关卡里抬棺人提着灯, 永远照亮棺材周围(防止全黑不可玩)
    const th = THEMES[world.level.theme] || THEMES.cemetery;
    if (th.dark > 0.25 && world.coffin && world.carriers) {
      const cx = (world.carriers[0].x + world.carriers[1].x) / 2;
      const cy = world.coffin.y + 0.5;
      const sp = toScreen(cx, cy);
      const flick = 0.9 + Math.sin(time * 9) * 0.06 + Math.sin(time * 23.7) * 0.04;
      const rad = 4.6 * s * flick;
      const g = ctx.createRadialGradient(sp.x, sp.y, 4, sp.x, sp.y, rad);
      g.addColorStop(0, `rgba(255,205,125,${0.36 * flick})`);
      g.addColorStop(0.55, `rgba(255,175,85,${0.17 * flick})`);
      g.addColorStop(1, "rgba(255,150,60,0)");
      ctx.fillStyle = g;
      ctx.fillRect(sp.x - rad, sp.y - rad, rad * 2, rad * 2);
    }
    for (const p of world.props) {
      if (p.type !== "lamp" && p.type !== "fire" && p.type !== "crystal") continue;
      const wy = p.type === "lamp" ? p.y + 2.1 * p.s : p.y + 0.3 * p.s;
      const sp = toScreen(p.x, wy);
      if (sp.x < -100 || sp.x > W + 100) continue;
      const rad = (p.type === "lamp" ? 3.2 : p.type === "fire" ? 2.6 : 1.4) * p.s * s;
      const flick = p.type === "fire" ? 0.85 + Math.sin(time * 11 + p.v * 9) * 0.15 : 1;
      const g = ctx.createRadialGradient(sp.x, sp.y, 2, sp.x, sp.y, rad * flick);
      const col = p.type === "crystal" ? "120,200,220" : "255,190,100";
      g.addColorStop(0, `rgba(${col},${(p.type === "crystal" ? 0.25 : 0.4) * flick})`);
      g.addColorStop(1, `rgba(${col},0)`);
      ctx.fillStyle = g;
      ctx.fillRect(sp.x - rad, sp.y - rad, rad * 2, rad * 2);
    }
    ctx.globalCompositeOperation = "source-over";
  }

  /* ---------- 天气与风场 ---------- */
  let rainDrops = null, snowFlakes = null, ashFlakes = null, windLines = null;
  function drawWeather(ctx, W, H, world, time, opts) {
    const wtype = world.level.weather;
    if (wtype === "rain") {
      if (!rainDrops) { rainDrops = []; for (let i = 0; i < 90; i++) rainDrops.push({ x: Math.random() * 2000, y: Math.random() * 1200, s: 0.5 + Math.random() }); }
      ctx.strokeStyle = "rgba(160,180,210,0.28)"; ctx.lineWidth = 1;
      ctx.beginPath();
      const windX = world.wind * 30;
      for (const d of rainDrops) {
        d.y += (600 + d.s * 500) * 0.016; d.x += windX * 0.4 + 60 * 0.016;
        if (d.y > H) { d.y = -20; d.x = Math.random() * W; }
        if (d.x > W) d.x -= W; if (d.x < 0) d.x += W;
        ctx.moveTo(d.x, d.y); ctx.lineTo(d.x - windX * 0.02 - 2, d.y - 12 - d.s * 6);
      }
      ctx.stroke();
    } else if (wtype === "snow") {
      if (!snowFlakes) { snowFlakes = []; for (let i = 0; i < 70; i++) snowFlakes.push({ x: Math.random() * 2000, y: Math.random() * 1200, s: 0.4 + Math.random() * 0.8, ph: Math.random() * 10 }); }
      ctx.fillStyle = "rgba(235,240,248,0.75)";
      for (const f of snowFlakes) {
        f.y += (40 + f.s * 50) * 0.016;
        f.x += Math.sin(time * 1.2 + f.ph) * 18 * 0.016 + world.wind * 8 * 0.016;
        if (f.y > H) { f.y = -10; f.x = Math.random() * W; }
        if (f.x > W) f.x -= W; if (f.x < 0) f.x += W;
        ctx.beginPath(); ctx.arc(f.x, f.y, f.s * 1.6, 0, U.TAU); ctx.fill();
      }
    } else if (wtype === "ash") {
      if (!ashFlakes) { ashFlakes = []; for (let i = 0; i < 70; i++) ashFlakes.push({ x: Math.random() * 2000, y: Math.random() * 1200, s: 0.4 + Math.random() * 0.9, ph: Math.random() * 10, ember: i % 3 === 0 }); }
      for (const f of ashFlakes) {
        f.y -= (25 + f.s * 35) * 0.016;
        f.x += Math.sin(time * 1.7 + f.ph) * 24 * 0.016 + world.wind * 18 * 0.016;
        if (f.y < -10) { f.y = H + 10; f.x = Math.random() * W; }
        if (f.x > W) f.x -= W; if (f.x < 0) f.x += W;
        ctx.fillStyle = f.ember
          ? `rgba(255,${120 + (Math.sin(time * 8 + f.ph) * 50 | 0)},30,0.85)`
          : "rgba(150,140,130,0.45)";
        ctx.beginPath(); ctx.arc(f.x, f.y, f.s * (f.ember ? 1.8 : 1.4), 0, U.TAU); ctx.fill();
      }
    }

    // 强风风线(让风力方向与强度肉眼可见)
    if (Math.abs(world.wind) > 1.5) {
      if (!windLines) { windLines = []; for (let i = 0; i < 24; i++) windLines.push({ x: Math.random() * 2000, y: Math.random() * 1200, len: 35 + Math.random() * 55 }); }
      const alpha = U.clamp((Math.abs(world.wind) - 1.5) * 0.14, 0.05, 0.35);
      ctx.strokeStyle = `rgba(220,230,240,${alpha.toFixed(2)})`; ctx.lineWidth = 1.4;
      ctx.beginPath();
      for (const wl of windLines) {
        wl.x += world.wind * 220 * 0.016;
        if (wl.x > W + 80) { wl.x = -80; wl.y = Math.random() * H; }
        if (wl.x < -80) { wl.x = W + 80; wl.y = Math.random() * H; }
        ctx.moveTo(wl.x, wl.y); ctx.lineTo(wl.x + Math.sign(world.wind) * wl.len, wl.y + 4);
      }
      ctx.stroke();
    }

    // 阵风预警横幅
    if ((world.gustWarn || 0) > 0 && world.gust) {
      const pulse = 0.55 + 0.45 * Math.sin(time * 16);
      const dirLeft = world.gust.amp < 0;
      const msg = (dirLeft ? "⟵⟵  狂风将至！按住「蹲」撑稳" : "狂风将至！按住「蹲」撑稳  ⟶⟶");
      ctx.save();
      ctx.fillStyle = `rgba(30,20,10,${0.75 * pulse})`;
      ctx.strokeStyle = `rgba(232,176,74,${0.9 * pulse})`;
      ctx.lineWidth = 1.5;
      const bw = 310, bh = 34, bx = W / 2 - bw / 2, by = H * 0.13;
      ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, 8); ctx.fill(); ctx.stroke();
      ctx.fillStyle = `rgba(248,200,90,${0.95 * pulse})`;
      ctx.font = "bold 14px sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(msg, W / 2, by + bh / 2);
      ctx.restore();
    }
  }

  return { draw, THEMES, PPM };
})();
if (typeof window !== "undefined") window.RENDER = RENDER;
