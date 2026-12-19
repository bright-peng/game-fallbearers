"use strict";
/* ================= 输入 =================
 * 键盘: P1 = WASD(+S撑), P2 = 方向键(+↓撑)
 * 触屏: 左半屏按钮=P1, 右半屏=P2 (多点触控)
 * 输出统一格式 inputs = { p1:{dir,jump,brace}, p2:{...} }
 */
const INPUT = (() => {
  const keys = {};
  const touch = { p1l: 0, p1r: 0, p1j: 0, p1b: 0, p2l: 0, p2r: 0, p2j: 0, p2b: 0 };
  // 每个来源独立锁存到下一次固定步长采样；键盘松开不应吞掉已经发生的短按。
  const pendingJump = new Set();
  function reset() {
    pendingJump.clear();
    for (const k in keys) keys[k] = false;
    for (const k in touch) touch[k] = 0;
    document.querySelectorAll(".tbtn.active").forEach(el => el.classList.remove("active"));
  }

  const KEYMAP_P1 = { KeyA: "l", KeyD: "r", KeyW: "j", KeyS: "b" };
  const KEYMAP_P2 = { ArrowLeft: "l", ArrowRight: "r", ArrowUp: "j", ArrowDown: "b" };

  function init() {
    window.addEventListener("keydown", e => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (window.GAME?.state === "playing" && (e.code.startsWith("Arrow") || e.code === "Space")) e.preventDefault();
      if (e.repeat) return;
      if (!keys[e.code]) {
        keys[e.code] = true;
        if (KEYMAP_P1[e.code] === "j" || KEYMAP_P2[e.code] === "j") pendingJump.add(e.code);
      }
      if (window.GAME && GAME.onKey) GAME.onKey(e.code);
    });
    window.addEventListener("keyup", e => { keys[e.code] = false; });
    window.addEventListener("blur", reset);

    // 触屏按钮
    document.querySelectorAll(".tbtn").forEach(el => {
      const k = el.dataset.k;
      const on = e => {
        e.preventDefault();
        touch[k] = 1; el.classList.add("active");
        if (k.endsWith("j")) pendingJump.add(k);
        if (window.AUDIO) AUDIO.ensure();
      };
      const off = e => {
        e.preventDefault();
        if (e.targetTouches?.length) return;
        if (e.type === "touchcancel") pendingJump.delete(k);
        touch[k] = 0; el.classList.remove("active");
      };
      el.addEventListener("touchstart", on, { passive: false });
      el.addEventListener("touchend", off, { passive: false });
      el.addEventListener("touchcancel", off, { passive: false });
      el.addEventListener("mousedown", on);
      el.addEventListener("mouseup", off);
      el.addEventListener("mouseleave", off);
    });
  }

  function read(soloMode) {
    const k1l = keys["KeyA"] || touch.p1l, k1r = keys["KeyD"] || touch.p1r;
    const k2l = keys["ArrowLeft"] || touch.p2l, k2r = keys["ArrowRight"] || touch.p2r;
    let p1 = {
      dir: (k1r ? 1 : 0) - (k1l ? 1 : 0),
      jump: !!(keys["KeyW"] || touch.p1j || pendingJump.has("KeyW") || pendingJump.has("p1j")),
      brace: !!(keys["KeyS"] || touch.p1b),
    };
    let p2 = {
      dir: (k2r ? 1 : 0) - (k2l ? 1 : 0),
      jump: !!(keys["ArrowUp"] || touch.p2j || pendingJump.has("ArrowUp") || pendingJump.has("p2j")),
      brace: !!(keys["ArrowDown"] || touch.p2b),
    };
    // 单人模式: 方向键也控制 P1
    if (soloMode) {
      p1.dir = U.clamp(p1.dir + (k2r ? 1 : 0) - (k2l ? 1 : 0), -1, 1);
      p1.jump = p1.jump || p2.jump;
      p1.brace = p1.brace || !!(keys["ArrowDown"] || touch.p2b);
      p2 = null; // 由 AI 接管
    }
    // 跳跃上升沿(只在本帧首次按下生效)
    const edge1 = pendingJump.has("KeyW") || pendingJump.has("p1j");
    const edge2 = pendingJump.has("ArrowUp") || pendingJump.has("p2j");
    p1.jumpEdge = edge1 || (soloMode && edge2);
    if (p2) p2.jumpEdge = edge2;
    pendingJump.clear();
    return { p1, p2, solo: soloMode };
  }

  return { init, read, reset };
})();
if (typeof window !== "undefined") window.INPUT = INPUT;