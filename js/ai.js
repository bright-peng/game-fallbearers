"use strict";
/* ================= AI 抬棺人 =================
 * 与侧别无关的通用 AI：既用于单人模式的队友(控制 carriers[1])，
 * 也用于无头评测台里"两个熟练玩家"的基准(scripts/sim.mjs)。
 * 它只读世界状态、输出与真人相同的输入 {dir, jump, brace} —— 不作弊。
 *
 * 行为要点(也就是"会玩"的人在做的事)：
 *  - 端平棺材：棺材下方地形一端高，就让高的那端的人蹲(上坡前蹲、下坡后蹲)
 *  - 稳住节奏：棺材剧烈晃动时短暂停顿；队友踉跄/弯腰时等他；过沟时绝不停
 *  - 坎前起跳；窄沟(<=1.25m)全速单人跳；宽沟在沟前 0.55m 等队友起跳后冲刺起跳 = 合力跳
 *  - 队友(真人)冲向宽沟或等待合力时，提前起跳给他合力
 *  - 阵风预警时蹲下撑稳；余烬上不停留
 *  - 尸体掉了：离得近的人去捡(走过去按住蹲)，另一个人把棺材挪过去
 */
const AI = (() => {
  const SINGLE_GAP = 1.25; // 单人跳能稳过的沟宽(由 scripts/gaptest.mjs 标定)

  function makeState() {
    return { pause: 0, syncCd: 0, nagCd: 0, commit: 0 };
  }

  function input(w, idx, st, dt) {
    const me = w.carriers[idx], other = w.carriers[1 - idx];
    const c = w.coffin, cp = w.corpse, hf = w.hf;
    const side = me.side;
    const inp = { dir: 0, jump: false, brace: false };
    st.pause -= dt; st.syncCd -= dt; st.nagCd -= dt; st.commit -= dt;
    me.wantSync = false;

    let dir = 1;
    let rescuing = false;

    /* ---- 1. 尸体回收 ---- */
    if (cp.state === "hang" || cp.state === "free") {
      const dMe = Math.abs(cp.x - me.x), dOt = Math.abs(cp.x - other.x);
      const lead = PHYS.rescueLead(w);
      const iAmRescuer = lead ? lead === me : dMe < dOt || (dMe === dOt && idx === 0);
      rescuing = true;
      if (iAmRescuer) {
        const dx = cp.x - me.x;
        const settled = cp.state === "hang" || (Math.abs(cp.vy) < 0.5 && Math.abs(cp.vx) < 0.8);
        // 带回差: 靠到 0.65m 内就停下蹲着捡; 只有被拉开 > 0.85m 才追, 避免边界抖动清零 pickT
        if (Math.abs(dx) > (me.bracing || me.lifting ? 0.85 : 0.65)) {
          dir = Math.sign(dx);
          if (dir < 0 && hf.gapAhead(me.x, -1, 0.7)) dir = 0; // 别倒退进身后的断崖
        } else { dir = 0; if (settled) inp.brace = true; }
      } else {
        // 把棺材挪到尸体旁边(同样别倒退掉下断崖)
        const dc = cp.x - c.x;
        dir = Math.abs(dc) > 1.3 ? Math.sign(dc) : 0;
        if (dir < 0 && hf.gapAhead(me.x, -1, 0.7)) dir = 0;
      }
    } else {
      /* ---- 2. 正常行进 ---- */
      const sep = Math.abs(me.x - other.x);
      const onEmber = hf.surfaceAt(me.x) === "ember" || hf.surfaceAt(other.x) === "ember" || hf.surfaceAt(c.x) === "ember";
      if (!onEmber) {
        if (side > 0 && sep > 2.55) dir = 0;         // 前面的人等后面的人
        if (side < 0 && sep < 1.55) dir = 0;         // 后面的人距离过近才略让
        if (other.stagger > 0 || other.lifting) dir = 0;
      }
      // 过沟/队友腾空时绝不能停(停下会通过棺材把空中的队友拽回沟里)
      const crossing = !other.grounded || !me.grounded || hf.gapAhead(other.x, 1, 1.4) || hf.gapAt(other.x)
        || hf.gapAhead(me.x, 1, 1.4) || hf.gapAt(c.x);
      // 棺材剧烈晃动 → 停一下让它稳住(余烬上/过沟时不停)
      if (!onEmber && !crossing && (Math.abs(c.va) > 2.2 || Math.abs(c.a) > 0.45)) st.pause = 0.25;
      if (st.pause > 0 && !onEmber && !crossing) dir = 0;
      if (crossing && side < 0 && !other.grounded) dir = 1;               // 前面的人在空中 → 后面的人继续送
      if (crossing && side > 0 && !other.grounded && sep < 2.35) dir = 1; // 后面的人在空中 → 前面的人让出落点

      // 端平(看棺材下方地形坡度 + 当前倾角): 自己这端偏高 → 蹲, 但保持前进不停步
      const xr = Math.min(me.x, other.x), xf = Math.max(me.x, other.x);
      const terrSlope = (hf.at(xf) - hf.at(xr)) / Math.max(0.5, xf - xr);
      let brace = (side * terrSlope > 0.12) || (side * c.a > 0.14);
      if (w.gustWarn > 0 || Math.abs(w.wind) > 2.4) brace = true;
      const nearGap = hf.gapAhead(me.x, 1, 1.6) || hf.gapAt(me.x) || hf.gapAt(other.x);
      if (nearGap || onEmber) brace = false;
      // 冰面逆风走不动时暂起立冲刺
      if (hf.surfaceAt(me.x) === "ice" && dir > 0 && me.vx < 0.8 && Math.abs(c.a) < 0.2) brace = false;
      inp.brace = brace;
    }

    /* ---- 3. 跳跃: 坎 / 沟 / 合力跳 ---- */
    const fdir = Math.sign(dir);
    if ((me.grounded || me.coyote > 0) && fdir !== 0) {
      let rise = 0;
      for (const d of [0.08, 0.18, 0.32, 0.48]) rise = Math.max(rise, PHYS.groundY(w, me.x + fdir * d) - me.y);
      if (rise > 0.31) inp.jump = true;
      const ga = hf.gapAhead(me.x, fdir, 1.5);
      if (ga) {
        if (ga.w <= SINGLE_GAP) {
          if (ga.d <= 0.28) inp.jump = true;
        } else {
          // 宽沟: 在沟前 ~0.55m 处短暂停住; 队友跳起的瞬间立刻助跑冲到沟边起跳
          // (0.21s 即可加速到满速 2.45m/s 并跑过 0.26m 到达沟沿, 正好落在 syncWin=0.28s 窗口内)
          if (w.time - other.lastJump < 0.08 && other.lastJump > 0) st.commit = 0.85;
          if (st.commit > 0) {
            if (ga.d <= 0.26) inp.jump = true;
          } else if (ga.d <= 0.65 && ga.d >= 0.15) {
            me.wantSync = true; dir = 0;
            if (st.nagCd <= 0) {
              st.nagCd = 4;
              PHYS.emit(w, "alert", { text: "沟太宽！起跳间隔小于 0.28 秒可合力跳" });
            }
          }
        }
      }
    }
    // 队友在宽沟前等合力跳 → 我在安全实地上原地起跳配合
    if (!rescuing && other.wantSync && me.grounded && other.grounded && st.syncCd <= 0
      && !hf.gapAhead(me.x, 1, 0.7) && !hf.gapAt(me.x)) {
      // 如果我刚跳过宽沟站在对岸边缘, 先给对岸留一点落脚余量再起跳
      const prevGap = hf.gapAhead(me.x, -1, 0.55);
      if (!prevGap) {
        inp.jump = true; dir = 0; st.syncCd = 1.4;
      }
    }
    // 队友(可能是真人)正冲向宽沟 → 提前起跳让他吃到合力跳
    if (!rescuing && me.grounded && st.syncCd <= 0 && !hf.gapAt(me.x) && !hf.gapAhead(me.x, 1, 0.7)) {
      const og = hf.gapAhead(other.x, 1, 0.75);
      if (og && og.w > SINGLE_GAP && og.d > 0.20 && other.vx > 1.6 && other.grounded) {
        inp.jump = true; st.syncCd = 1.4;
      }
    }

    inp.dir = dir;
    return inp;
  }

  return { makeState, input, SINGLE_GAP };
})();
if (typeof window !== "undefined") window.AI = AI;
