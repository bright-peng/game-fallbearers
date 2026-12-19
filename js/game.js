"use strict";
/* ================= 游戏主体 =================
 * 状态机 + 固定步长物理循环 + 相机 + HUD + 存档 + AI队友 + 事件→音效/特效
 */
const GAME = (() => {
  const SAVE_KEY = "fallbearers_save_v1";
  let state = "menu"; // menu | levels | playing | paused | result
  let world = null, level = null;
  let cam = { x: 0, y: 0, zoom: 1 };
  let mode = "coop"; // coop | solo
  let soloInput = null;
  let acc = 0, lastT = 0, raf = 0;
  let flash = 0, lastSizzle = -9;
  let hintTimer = 0;
  let canvas, ctx, W = 0, H = 0, dpr = 1;
  let save = { unlocked: 1, stars: {} };
  let resultInfo = null;
  let aiState = null;

  const $ = id => document.getElementById(id);

  /* ---------- 存档 ---------- */
  function loadSave() {
    try {
      const s = JSON.parse(localStorage.getItem(SAVE_KEY));
      if (s && s.unlocked) save = s;
    } catch (e) {}
  }
  function writeSave() {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) {}
  }

  /* ---------- 关卡加载 ---------- */
  function loadLevel(idx) {
    level = LEVELS[idx];
    const hf = new TERRAIN.Heightfield().build(level.segs, level.seed);
    world = PHYS.create(level, hf);
    world.props = TERRAIN.decorate(level, hf);
    world.level.weather = level.weather || null;
    // 相机初始
    cam.x = world.carriers[0].x + 2; cam.y = hf.at(cam.x) + 1.5; cam.zoom = 1;
    acc = 0; flash = 0; lastSizzle = -9; resultInfo = null;
    aiState = AI.makeState();
    hintTimer = 5.5;
    // 主题环境音
    AUDIO.startAmbient(level.theme);
    updateHUDStatic();
  }

  function startLevel(idx) {
    INPUT.reset();
    loadLevel(idx);
    state = "playing";
    show("hud", true); show("menu-title", false); show("menu-levels", false);
    show("menu-help", false); show("overlay-pause", false); show("overlay-result", false);
    if (isTouch()) show("touch", true); else show("touch", false);
    setHint(level.hint || "");
  }

  /* ---------- UI ---------- */
  function show(id, on) { $(id).classList.toggle("hidden", !on); }
  function isTouch() {
    return ("ontouchstart" in window) || navigator.maxTouchPoints > 0;
  }
  function setHint(text) {
    const el = $("hud-hint");
    el.textContent = text; el.style.opacity = 1;
    hintTimer = 5.5;
  }
  let toastTimer = null;
  function toast(text, ms) {
    const el = $("toast");
    el.textContent = text; el.classList.remove("hidden");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add("hidden"), ms || 2200);
  }
  function updateHUDStatic() {
    $("hud-level-name").textContent = `第 ${level.id} 关 · ${level.name}`;
  }

  function buildLevelGrid() {
    const grid = $("level-grid");
    grid.innerHTML = "";
    LEVELS.forEach((lv, i) => {
      const unlocked = lv.id <= save.unlocked;
      const stars = save.stars[lv.id] || 0;
      const div = document.createElement("button");
      div.type = "button"; div.disabled = !unlocked;
      div.className = "lv" + (unlocked ? "" : " locked");
      div.setAttribute("aria-label", `第 ${lv.id} 关 · ${lv.name} · ${unlocked ? stars + " 星" : "尚未解锁"}`);
      div.innerHTML = `<span class="no">LEVEL ${String(lv.id).padStart(2, "0")}</span>
        <span class="nm">${lv.name}</span>
        <span class="th">${lv.en}</span>
        <span class="st">${"★".repeat(stars)}${"☆".repeat(3 - stars)}</span>`;
      if (unlocked) div.addEventListener("click", () => { AUDIO.ensure(); AUDIO.sfx.ui(); startLevel(i); });
      grid.appendChild(div);
    });
  }

  /* ---------- 物理事件 → 音效/特效 ---------- */
  function consumeEvents() {
    const w = world;
    for (const ev of w.events) {
      switch (ev.type) {
        case "step": AUDIO.sfx.step(ev.surface, 0.8); break;
        case "jump": AUDIO.sfx.jump(); break;
        case "superjump": AUDIO.sfx.superJump(); toast("合力跳！", 900); break;
        case "land": AUDIO.sfx.land(ev.power); if (ev.power > 0.5) cam.shakeT = 0.2; break;
        case "thud": AUDIO.sfx.thud(ev.power); break;
        case "creak": AUDIO.sfx.creak(ev.i); break;
        case "squish": AUDIO.sfx.squish(ev.power); break;
        case "shatter": AUDIO.sfx.squish(1); AUDIO.sfx.boneCrack(); AUDIO.sfx.splat();
          toast("尸体四分五裂！", 2000); break;
        case "eject": break; // alert 处理
        case "grab": AUDIO.sfx.grab(); break;
        case "splash": AUDIO.sfx.splash(); break;
        case "stagger": AUDIO.sfx.stagger(); break;
        case "checkpoint": AUDIO.sfx.checkpoint(); toast("检查点 ✓", 1200); break;
        case "respawn": AUDIO.sfx.fallPit && AUDIO.sfx.fallPit(); break;
        case "gustWarn": AUDIO.sfx.gust && AUDIO.sfx.gust(); break;
        case "damage":
          if (ev.reason === "burn" && w.time - lastSizzle > 0.35) {
            lastSizzle = w.time;
            AUDIO.sfx.sizzle && AUDIO.sfx.sizzle();
          }
          if (ev.amt >= 4) { $("hud-integrity-fill").style.filter = "brightness(1.6)";
            setTimeout(() => { if ($("hud-integrity-fill")) $("hud-integrity-fill").style.filter = ""; }, 180); }
          break;
        case "alert": setHint(ev.text); break;
        case "win": onWin(); break;
        case "fail": onFail(ev.reason); break;
      }
    }
    w.events.length = 0;
  }

  /* ---------- 结算 ---------- */
  function calcStars() {
    const d = world.damage;
    if (d <= 10) return 3;
    if (d <= 40) return 2;
    return 1;
  }
  function onWin() {
    state = "result";
    AUDIO.sfx.win();
    const stars = calcStars();
    const lvId = level.id;
    save.stars[lvId] = Math.max(save.stars[lvId] || 0, stars);
    save.unlocked = Math.max(save.unlocked, Math.min(20, lvId + 1));
    writeSave();
    resultInfo = { stars, time: world.time, damage: world.damage };
    $("result-title").textContent = "下葬完成";
    $("result-stars").innerHTML =
      `<span class="${stars >= 1 ? "on" : ""}">★</span><span class="${stars >= 2 ? "on" : ""}">★</span><span class="${stars >= 3 ? "on" : ""}">★</span>`;
    const respText = world.respawns > 0 ? ` · 坠崖重来 <b>${world.respawns} 次</b>` : "";
    const causes = {pit:"坠崖，靠近沟沿再跳", scrape:"抢救摩擦，挂沿时按蹲加快", burn:"余烬，尽快穿过热地", fall:"遗体着地，落地前稳棺", bump:"棺内碰撞，减少急停", slam:"棺材撞地，下坡放慢", eject:"颠出，注意两端高差", shatter:"撞碎，避免重摔"};
    const main = Object.keys(world.losses).sort((a,b)=>world.losses[b]-world.losses[a])[0];
    const limit = stars === 1 ? 40 : 10;
    const loss = world.damage < limit + 0.05 ? "略高于 " + limit : world.damage.toFixed(1);
    $("result-stats").innerHTML =
      `用时 <b>${U.fmtTime(world.time)}</b> · 尸体完整度 <b>${Math.round(100 - world.damage)}%</b>${respText}<br>` +
      (stars === 3 ? "完美送达，尸尽其用。" : `损耗 ${loss} · ${stars+1} 星需 ≤${limit}`) +
      (main && causes[main] ? "<br>主要损耗来自" + causes[main] : "");
    $("btn-next").style.display = lvId < 20 ? "" : "none";
    show("overlay-result", true); show("touch", false);
  }
  function onFail(reason) {
    state = "result";
    AUDIO.sfx.fail();
    resultInfo = { fail: true };
    $("result-title").textContent = reason === "corpse_destroyed" ? "尸体四分五裂" : "任务失败";
    $("result-stars").innerHTML = `<span>☆☆☆</span>`;
    $("result-stats").innerHTML =
      reason === "corpse_destroyed"
        ? `尸体完整度归零。<br>坚持了 <b>${U.fmtTime(world.time)}</b>。<br>下次对它温柔一点。`
        : "再试一次。";
    $("btn-next").style.display = "none";
    show("overlay-result", true); show("touch", false);
  }

  /* ---------- HUD 更新 ---------- */
  function updateHUD() {
    const w = world;
    const prog = U.clamp(w.coffin.x / w.finishX, 0, 1);
    $("hud-progress-fill").style.width = (prog * 100).toFixed(1) + "%";
    $("hud-progress-coffin").style.left = (prog * 100).toFixed(1) + "%";
    $("hud-timer").textContent = U.fmtTime(w.time);
    const integ = Math.max(0, Math.round(100 - w.damage));
    $("hud-integrity-fill").style.width = integ + "%";
    $("hud-integrity-num").textContent = integ + "%";
    // 危险提示
    const alertEl = $("hud-alert");
    let alertText = "";
    if (w.corpse.state === "hang" || w.corpse.state === "free") alertText = PHYS.rescueHint(w, mode === "solo");
    else if (w.gustWarn > 0) alertText = "⚠ 狂风将至！按住「蹲」撑稳！";
    else if (w.hf.surfaceAt(w.coffin.x) === "ember") alertText = "🔥 脚下余烬灼热！别停留！";
    else if (Math.abs(w.coffin.a) > 0.45) alertText = "⚠ 棺材快翻了！高侧按「蹲」端平！";
    else if (w.damage > 75) alertText = "⚠ 尸体快散架了！";
    alertEl.textContent = alertText;
    alertEl.style.opacity = alertText ? 1 : 0;
  }

  /* ---------- 主循环 ---------- */
  function frame(t) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (t - lastT) / 1000 || 0.016);
    lastT = t;

    if (state === "playing" || state === "result") {
      // 固定步长物理
      acc += dt;
      const STEP = 1 / 120;
      let n = 0;
      while (acc >= STEP && n < 6) {
        acc -= STEP; n++;
        if (state === "playing") {
          // 闪电(风场交由 PHYS.step 的 updateWind 统一驱动)
          if (level.weather === "rain" && Math.random() < 0.0008) {
            flash = 1; AUDIO.sfx.thud(0.45);
          }
          const inp = INPUT.read(mode === "solo");
          const p2 = mode === "solo" ? AI.input(world, 1, aiState, STEP) : inp.p2;
          // 跳跃上升沿处理: 用 edge 触发一次性跳跃已由 physics 的 grounded 检查覆盖;
          // 这里把 jump 传下去(physics 内部按 grounded 消耗)
          PHYS.step(world, STEP, { p1: inp.p1, p2 });
          consumeEvents();
        } else {
          PHYS.step(world, STEP, { p1: { dir: 0 }, p2: { dir: 0 } });
          world.events.length = 0;
        }
      }
      flash = Math.max(0, flash - dt * 3);

      // 相机
      const [a, b] = world.carriers;
      const midX = (a.x + b.x + world.coffin.x) / 3;
      const spread = Math.abs(a.x - b.x) + Math.abs(world.coffin.x - midX) * 2;
      const targetZoom = U.clamp(9 / (spread + 6.5), 0.62, 1.25);
      cam.zoom += (targetZoom - cam.zoom) * U.clamp(dt * 2, 0, 1);
      const groundY = PHYS.groundY ? PHYS.groundY(world, midX) : world.hf.at(midX);
      cam.x += (midX - cam.x) * U.clamp(dt * 5, 0, 1);
      cam.y += (groundY + 1.6 - cam.y) * U.clamp(dt * 4, 0, 1);

      if (state === "playing") updateHUD();
      if (hintTimer > 0) { hintTimer -= dt; if (hintTimer <= 0) $("hud-hint").style.opacity = 0; }

      // 心跳(紧张感): 尸体悬挂/掉落/高损坏
      const tension = (world.corpse.state === "hang" || world.corpse.state === "free") ? 1
        : world.damage > 70 ? 0.7 : Math.abs(world.coffin.a) > 0.45 ? 0.6 : 0;
      if (tension > 0 && Math.sin(t * 0.001 * (4 + tension * 4)) > 0.96)
        AUDIO.sfx.heartbeat(tension > 0.8);

      RENDER.draw(ctx, W, H, world, cam, t / 1000, { flash });
    }
  }

  /* ---------- 尺寸 ---------- */
  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = W * dpr; canvas.height = H * dpr;
    canvas.style.width = W + "px"; canvas.style.height = H + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  /* ---------- 按键(全局) ---------- */
  function onKey(code) {
    if (code === "Escape" || code === "KeyP") {
      if (state === "playing") pause();
      else if (state === "paused") resume();
    }
    if (code === "KeyR" && (state === "playing" || state === "paused" || state === "result")) {
      const idx = LEVELS.indexOf(level);
      startLevel(idx);
    }
  }
  function pause() { INPUT.reset(); state = "paused"; show("overlay-pause", true); show("touch", false); AUDIO.sfx.ui(); }
  function resume() { INPUT.reset(); state = "playing"; show("overlay-pause", false); if (isTouch()) show("touch", true); AUDIO.resume(); AUDIO.sfx.ui(); }
  function toMenu() {
    state = "menu"; AUDIO.stopAmbient();
    show("overlay-pause", false); show("overlay-result", false); show("hud", false); show("touch", false);
    show("menu-title", true);
  }

  /* ---------- 启动 ---------- */
  function boot() {
    canvas = $("game"); ctx = canvas.getContext("2d");
    loadSave();
    INPUT.init();
    resize();
    window.addEventListener("resize", resize);
    window.addEventListener("orientationchange", () => setTimeout(resize, 300));

    // 保留菜单按钮原生空格激活，不交给窗口级游戏快捷键。
    document.addEventListener("keydown", e => {
      if (state !== "playing" && e.code === "Space" && e.target.closest?.("button")) e.stopPropagation();
    });
    // 菜单绑定
    $("btn-start").addEventListener("click", () => { AUDIO.ensure(); AUDIO.sfx.ui(); startLevel(Math.min(save.unlocked, 20) - 1); });
    $("btn-levels").addEventListener("click", () => { AUDIO.ensure(); AUDIO.sfx.ui(); buildLevelGrid(); show("menu-title", false); show("menu-levels", true); $("level-grid").querySelector("button:not(:disabled)")?.focus(); });
    $("btn-help").addEventListener("click", () => { AUDIO.sfx.ui(); show("menu-title", false); show("menu-help", true); });
    $("btn-help-back").addEventListener("click", () => { AUDIO.sfx.ui(); show("menu-help", false); show("menu-title", true); });
    $("btn-levels-back").addEventListener("click", () => { AUDIO.sfx.ui(); show("menu-levels", false); show("menu-title", true); $("btn-levels").focus(); });
    $("btn-pause").addEventListener("click", pause);
    $("btn-resume").addEventListener("click", resume);
    $("btn-retry-p").addEventListener("click", () => startLevel(LEVELS.indexOf(level)));
    $("btn-quit").addEventListener("click", toMenu);
    $("btn-retry-r").addEventListener("click", () => startLevel(LEVELS.indexOf(level)));
    $("btn-quit2").addEventListener("click", toMenu);
    $("btn-next").addEventListener("click", () => {
      const idx = LEVELS.indexOf(level) + 1;
      if (idx < LEVELS.length) startLevel(idx); else toMenu();
    });
    $("btn-mode").addEventListener("click", () => {
      mode = mode === "coop" ? "solo" : "coop";
      $("btn-mode").textContent = "双人模式：" + (mode === "coop" ? "本地双人" : "单人 + AI 队友");
      AUDIO.sfx.ui();
    });

    // 首次交互解锁音频
    const unlock = () => { AUDIO.ensure(); window.removeEventListener("touchstart", unlock); window.removeEventListener("keydown", unlock); };
    window.addEventListener("touchstart", unlock);
    window.addEventListener("keydown", unlock);

    // 失焦自动暂停
    document.addEventListener("visibilitychange", () => {
      if (document.hidden && state === "playing") pause();
    });

    lastT = performance.now();
    raf = requestAnimationFrame(frame);

    // 标题界面背景: 静态渲染一关做背景
    loadLevel(0);
    state = "menu";
    show("menu-title", true);
  }

  return { boot, onKey, get state() { return state; }, get world() { return world; }, pause, resume, toMenu, startLevel };
})();
if (typeof window !== "undefined") window.GAME = GAME;
