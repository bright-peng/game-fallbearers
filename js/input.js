"use strict";
/* ================= 输入 =================
 * 键盘: P1 = WASD(+S撑), P2 = 方向键(+↓撑)
 * 触屏: 左半屏按钮=P1, 右半屏=P2 (多点触控)
 * 输出统一格式 inputs = { p1:{dir,jump,brace}, p2:{...} }
 */
const INPUT = (() => {
  const keys = {};
  const touch = { p1l: 0, p1r: 0, p1j: 0, p1b: 0, p2l: 0, p2r: 0, p2j: 0, p2b: 0 };
  let jumpEdge1 = false, jumpEdge2 = false; // 上升沿(按下瞬间)
  let prevJump1 = false, prevJump2 = false;
  let lastKeys = {};

  const KEYMAP_P1 = { KeyA: "l", KeyD: "r", KeyW: "j", KeyS: "b" };
  const KEYMAP_P2 = { ArrowLeft: "l", ArrowRight: "r", ArrowUp: "j", ArrowDown: "b" };

  function init() {
    window.addEventListener("keydown", e => {
      if (e.code === "ArrowUp" || e.code === "ArrowDown" || e.code === "Space") e.preventDefault();
      if (!keys[e.code]) {
        keys[e.code] = true;
        if (KEYMAP_P1[e.code] === "j") jumpEdge1 = true;
        if (KEYMAP_P2[e.code] === "j") jumpEdge2 = true;
      }
      if (window.GAME && GAME.onKey) GAME.onKey(e.code);
    });
    window.addEventListener("keyup", e => { keys[e.code] = false; });
    window.addEventListener("blur", () => { for (const k in keys) keys[k] = false; });

    // 触屏按钮
    document.querySelectorAll(".tbtn").forEach(el => {
      const k = el.dataset.k;
      const on = e => {
        e.preventDefault();
        touch[k] = 1; el.classList.add("active");
        if (k.endsWith("j")) { if (k.startsWith("p1")) jumpEdge1 = true; else jumpEdge2 = true; }
        if (window.AUDIO) AUDIO.ensure();
      };
      const off = e => { e.preventDefault(); touch[k] = 0; el.classList.remove("active"); };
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
      jump: !!(keys["KeyW"] || touch.p1j),
      brace: !!(keys["KeyS"] || touch.p1b),
    };
    let p2 = {
      dir: (k2r ? 1 : 0) - (k2l ? 1 : 0),
      jump: !!(keys["ArrowUp"] || touch.p2j),
      brace: !!(keys["ArrowDown"] || touch.p2b),
    };
    // 单人模式: 方向键也控制 P1
    if (soloMode) {
      p1.dir = U.clamp(p1.dir + (k2r ? 1 : 0) - (k2l ? 1 : 0), -1, 1);
      p1.jump = p1.jump || !!(keys["ArrowUp"] || touch.p2j);
      p1.brace = p1.brace || !!(keys["ArrowDown"] || touch.p2b);
      p2 = null; // 由 AI 接管
    }
    // 跳跃上升沿(只在本帧首次按下生效)
    const j1 = p1.jump, j2 = p2 ? p2.jump : false;
    p1.jumpEdge = j1 && !prevJump1;
    p2 && (p2.jumpEdge = j2 && !prevJump2);
    prevJump1 = j1; prevJump2 = j2;
    return { p1, p2, solo: soloMode };
  }

  return { init, read };
})();
if (typeof window !== "undefined") window.INPUT = INPUT;