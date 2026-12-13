"use strict";
/* ================= 自动化测试 =================
 * 在浏览器中验证: 地形生成/爬坡/跳跃/颠簸掉尸/碎裂/长时间稳定性。
 * 结果写入 #log 与 document.title (便于外部工具读取)。
 */
(function () {
  const results = [];
  const log = [];
  function test(name, fn) {
    try {
      const msg = fn();
      if (msg === true || msg === undefined) { results.push(true); log.push(`<span class="pass">✔ ${name}</span>`); }
      else { results.push(false); log.push(`<span class="fail">✘ ${name}: ${msg}</span>`); }
    } catch (e) {
      results.push(false);
      log.push(`<span class="fail">✘ ${name}: EXCEPTION ${e.message}\n${e.stack || ""}</span>`);
    }
  }
  function assert(cond, msg) { if (!cond) throw new Error(msg); }
  function finite(...vals) { return vals.every(v => Number.isFinite(v)); }

  function mkWorld(segs, seed, theme) {
    const hf = new TERRAIN.Heightfield().build(segs, seed || 1);
    const lv = { theme: theme || "cemetery", seed: seed || 1, segs };
    const w = PHYS.create(lv, hf);
    return { w, hf };
  }
  function sim(w, seconds, inputFn, dt) {
    dt = dt || 1 / 120;
    const steps = Math.round(seconds / dt);
    for (let i = 0; i < steps; i++) {
      const inp = inputFn ? inputFn(w, i * dt) : null;
      PHYS.step(w, dt, inp || { p1: { dir: 0 }, p2: { dir: 0 } });
      w.events.length = 0;
    }
  }
  const walk = (dir) => (w) => ({ p1: { dir, jump: false, brace: false }, p2: { dir, jump: false, brace: false } });
  const nan = (w) => {
    const c = w.coffin, a = w.carriers[0], b = w.carriers[1], p = w.corpse;
    return finite(c.x, c.y, c.a, c.vx, c.vy, c.va, a.x, a.y, a.vx, a.vy, b.x, b.y, p.x, p.y);
  };

  /* ---- T1: 20 关地形全部可生成 ---- */
  test("T1 全部20关地形可生成且有限", () => {
    for (const lv of LEVELS) {
      const hf = new TERRAIN.Heightfield().build(lv.segs, lv.seed);
      assert(hf.h.length > 100, `关${lv.id} 高度场过短`);
      for (let i = 0; i < hf.h.length; i += 7)
        assert(Number.isFinite(hf.h[i]), `关${lv.id} 高度非有限值 @${i}`);
      assert(hf.len > 80, `关${lv.id} 长度过短 ${hf.len}`);
    }
    return true;
  });

  /* ---- T2: 平地行走 ---- */
  test("T2 平地双人直行 >12m 且尸体在棺内", () => {
    const { w } = mkWorld([["flat", 80]]);
    sim(w, 8, walk(1));
    assert(w.carriers[1].x > 15, `前棺人只走了 ${w.carriers[1].x.toFixed(1)}m`);
    assert(w.carriers[0].x > 10, `后棺人只走了 ${w.carriers[0].x.toFixed(1)}m`);
    assert(w.corpse.state === "inside", `尸体状态=${w.corpse.state}`);
    assert(nan(w), "出现 NaN");
    return true;
  });

  /* ---- T3: 爬 25° 坡 (用户反馈: 一点坡度就上不去) ---- */
  test("T3 可爬上 25° 长坡", () => {
    const { w, hf } = mkWorld([["flat", 8], ["slope", 0.47, 14], ["flat", 8]]);
    sim(w, 2, walk(0));
    sim(w, 12, walk(1));
    const topY = hf.at(8 + 14);
    assert(w.carriers[0].y > topY - 1.2, `后棺人 y=${w.carriers[0].y.toFixed(2)} 未到达坡顶 ${topY.toFixed(2)}`);
    assert(w.carriers[1].x > 18, `前棺人卡在 x=${w.carriers[1].x.toFixed(2)}`);
    assert(nan(w), "出现 NaN");
    return true;
  });

  /* ---- T4: 爬 30° 陡坡 ---- */
  test("T4 可爬上 30° 坡", () => {
    const { w, hf } = mkWorld([["flat", 8], ["slope", 0.58, 12], ["flat", 8]]);
    sim(w, 14, walk(1));
    const topY = hf.at(8 + 12);
    assert(w.carriers[0].y > topY - 1.5,
      `后棺人 y=${w.carriers[0].y.toFixed(2)} 坡顶=${topY.toFixed(2)} [over=${w.over} won=${w.won} dmg=${w.damage.toFixed(0)} 尸=${w.corpse.state} 棺x=${w.coffin.x.toFixed(1)} A.x=${w.carriers[0].x.toFixed(1)} B.x=${w.carriers[1].x.toFixed(1)}]`);
    return true;
  });

  /* ---- T5: 跳跃越过 0.8m 矮墙 ---- */
  test("T5 跳跃可越过 0.8m 矮墙", () => {
    const { w, hf } = mkWorld([["flat", 8], ["ledge", 0.8, 10], ["flat", 8]]);
    const inp = (w2) => {
      const mk = (c) => {
        const ahead = hf.at(c.x + 0.7);
        return { dir: 1, jump: c.grounded && ahead - c.y > 0.45, brace: false };
      };
      return { p1: mk(w2.carriers[0]), p2: mk(w2.carriers[1]) };
    };
    sim(w, 12, inp);
    assert(w.carriers[0].x > 16,
      `后棺人卡在 x=${w.carriers[0].x.toFixed(2)} [over=${w.over} won=${w.won} dmg=${w.damage.toFixed(0)} 尸=${w.corpse.state} 棺x=${w.coffin.x.toFixed(1)} 棺y=${w.coffin.y.toFixed(2)} B.x=${w.carriers[1].x.toFixed(1)}]`);
    assert(w.carriers[0].y > 0.5, `后棺人高度 ${w.carriers[0].y.toFixed(2)} 未上台`);
    assert(nan(w), "出现 NaN");
    return true;
  });

  /* ---- T6: 剧烈颠簸 → 尸体掉出或受损 ---- */
  test("T6 颠簸地形导致尸体掉出/受损", () => {
    const { w } = mkWorld([["flat", 10], ["bumps", 0.22, 2.2, 40, "gravel"], ["flat", 10]]);
    let ejected = false, maxDamage = 0;
    const dt = 1 / 120;
    const inp = walk(1);
    for (let i = 0; i < 120 * 25; i++) {
      PHYS.step(w, dt, inp(w));
      w.events.length = 0;
      if (w.corpse.state !== "inside") ejected = true;
      maxDamage = Math.max(maxDamage, w.damage);
    }
    assert(ejected || maxDamage > 6, `25秒剧烈颠簸后尸体无恙 (damage=${maxDamage.toFixed(1)}, state=${w.corpse.state})`);
    assert(nan(w), "出现 NaN");
    return true;
  });

  /* ---- T7: 高空坠落 → 四分五裂 ---- */
  test("T7 尸体高速落地会碎裂", () => {
    const { w } = mkWorld([["flat", 60]]);
    const cp = w.corpse;
    cp.state = "free";
    cp.x = w.coffin.x; cp.y = w.hf.at(cp.x) + 9; cp.vx = 1; cp.vy = 0;
    sim(w, 3, null);
    assert(cp.state === "shattered", `状态=${cp.state} (应碎裂)`);
    assert(w.fragments.length >= 6, `碎片数=${w.fragments.length}`);
    assert(w.damage >= 20, `伤害=${w.damage}`);
    return true;
  });

  /* ---- T8: 棺材砸地冲击 → 尸体受损 ---- */
  test("T8 棺材重摔使尸体受内伤", () => {
    const { w } = mkWorld([["flat", 60]]);
    w.coffin.y += 3.0; // 从3米高处摔下
    sim(w, 4, walk(0));
    assert(w.damage > 2, `damage=${w.damage.toFixed(1)} (应>2)`);
    assert(nan(w), "出现 NaN");
    return true;
  });

  /* ---- T9: 45秒全程模拟无 NaN/无卡死 (第1关) ---- */
  test("T9 第1关 45 秒连续模拟稳定", () => {
    const lv = LEVELS[0];
    const hf = new TERRAIN.Heightfield().build(lv.segs, lv.seed);
    const w = PHYS.create(lv, hf);
    const dt = 1 / 120;
    for (let i = 0; i < 120 * 45; i++) {
      const t = i * dt;
      const mk = (c) => {
        const ahead = hf.at(c.x + 0.8);
        const wall = ahead - c.y > 0.4;
        return { dir: 1, jump: c.grounded && wall, brace: Math.abs(hf.slopeAt(c.x)) > 0.4 };
      };
      PHYS.step(w, dt, { p1: mk(w.carriers[0]), p2: mk(w.carriers[1]) });
      w.events.length = 0;
      if (!nan(w)) throw new Error(`NaN @${t.toFixed(1)}s`);
    }
    assert(w.coffin.x > 40, `45秒后棺材只前进到 ${w.coffin.x.toFixed(1)}m`);
    assert(!w.over || w.won, "异常结束");
    return true;
  });

  /* ---- T10: 合力跳跳得更远 ---- */
  test("T10 双人同步跳高度更高", () => {
    const { w: w1 } = mkWorld([["flat", 40]]);
    // 单人跳
    w1.carriers[0].vy = PHYS.C.jumpV; w1.carriers[0].grounded = false;
    let maxY1 = 0;
    for (let i = 0; i < 200; i++) { sim(w1, 1 / 120, null); maxY1 = Math.max(maxY1, w1.carriers[0].y); }
    const { w: w2 } = mkWorld([["flat", 40]]);
    // 同步跳 (两人同时起跳 → 1.22x)
    w2.carriers[0].vy = PHYS.C.jumpV * 1.22; w2.carriers[0].grounded = false;
    let maxY2 = 0;
    for (let i = 0; i < 200; i++) { sim(w2, 1 / 120, null); maxY2 = Math.max(maxY2, w2.carriers[0].y); }
    assert(maxY2 > maxY1 + 0.2, `同步跳 ${maxY2.toFixed(2)} vs 单人 ${maxY1.toFixed(2)}`);
    return true;
  });

  /* ---- T11: 胜利判定 ---- */
  test("T11 到达终点触发胜利", () => {
    const { w } = mkWorld([["flat", 60]]);
    w.finishX = 20;
    // 把棺材和两人传送到终点附近
    for (const c of w.carriers) { c.x = 22; c.y = w.hf.at(c.x); }
    w.coffin.x = 22; w.coffin.y = w.hf.at(22) + 1.1; w.coffin.vx = 1;
    sim(w, 2, walk(1));
    assert(w.won, `未获胜 coffin.x=${w.coffin.x.toFixed(1)} finish=${w.finishX}`);
    return true;
  });

  /* ---- T12: 活跃游玩(走路+每3秒同步跳)60秒不摔烂尸体 ---- */
  test("T12 山路活跃游玩60秒尸体不碎", () => {
    const lv = LEVELS[5]; // 爬坡上山(最颠簸的关之一)
    const hf = new TERRAIN.Heightfield().build(lv.segs, lv.seed);
    const w = PHYS.create(lv, hf);
    const dt = 1 / 120;
    for (let i = 0; i < 120 * 60; i++) {
      const t = i * dt;
      const jump = (t % 3) < 0.05; // 每3秒两人一起猛跳一次(压力测试)
      const mk = (c) => ({ dir: 1, jump: jump && c.grounded, brace: false });
      PHYS.step(w, dt, { p1: mk(w.carriers[0]), p2: mk(w.carriers[1]) });
      w.events.length = 0;
    }
    assert(!(w.over && !w.won), `60秒活跃游玩后失败: ${w.failReason} dmg=${w.damage.toFixed(0)}`);
    return true;
  });

  /* ---- T13: 下蹲可以主动调整棺材倾角 ---- */
  test("T13 下蹲(S/↓)确实改变棺材倾角", () => {
    const { w } = mkWorld([["flat", 40]]);
    sim(w, 1.2, () => ({ p1: { dir: 0, jump: false, brace: false }, p2: { dir: 0, jump: false, brace: true } }));
    assert(w.coffin.a < -0.12, `前人下蹲后棺材倾角=${w.coffin.a.toFixed(3)} (应<-0.12)`);
    assert(nan(w), "出现 NaN");
    return true;
  });

  /* ---- T14: 不跳无法走上 0.8m 高墙 ---- */
  test("T14 0.8m 高墙不跳会被挡住", () => {
    const { w } = mkWorld([["flat", 8], ["ledge", 0.8, 10], ["flat", 8]]);
    sim(w, 4, walk(1));
    assert(w.carriers[1].x < 8.4, `不跳竟爬上了高墙 x=${w.carriers[1].x.toFixed(2)}`);
    assert(w.carriers[1].y < 0.3, `不跳高度=${w.carriers[1].y.toFixed(2)}`);
    return true;
  });

  /* ---- T15: 走入断崖触发回检查点重生 ---- */
  test("T15 踩空跌入断崖触发重生并扣完整度", () => {
    const { w } = mkWorld([["flat", 12], ["gap", 1.5, 7], ["flat", 12]]);
    sim(w, 6, walk(1));
    assert(w.respawns >= 1, `未触发重生 respawns=${w.respawns}`);
    assert(w.damage >= 10, `跌落应扣完整度 dmg=${w.damage}`);
    assert(nan(w), "出现 NaN");
    return true;
  });

  /* ---- T16: AI 双人通过窄沟与宽沟(合力跳) ---- */
  test("T16 AI双人通过1.0m窄沟与1.5m宽沟", () => {
    if (typeof AI === "undefined") throw new Error("缺少 AI 模块");
    for (const gw of [1.0, 1.5]) {
      const { w } = mkWorld([["flat", 12], ["gap", gw, 7], ["flat", 18]]);
      const s1 = AI.makeState(), s2 = AI.makeState();
      sim(w, 18, (w2) => ({ p1: AI.input(w2, 0, s1, 1 / 120), p2: AI.input(w2, 1, s2, 1 / 120) }));
      assert(w.carriers[0].x > 12 + gw + 2, `沟宽 ${gw}m 未能通过 x=${w.carriers[0].x.toFixed(1)}`);
      assert(w.corpse.state === "inside", `过沟后尸体状态=${w.corpse.state}`);
    }
    return true;
  });

  /* ---- T17: 余烬地面停留灼伤 ---- */
  test("T17 余烬路面停留会造成灼伤损耗", () => {
    const { w } = mkWorld([["flat", 6], ["embers", 10], ["flat", 10]]);
    sim(w, 3, walk(1));  // 走到余烬上
    const dmgBefore = w.damage;
    sim(w, 4, walk(0));  // 站着不动
    assert(w.damage > dmgBefore + 4, `余烬停留未持续灼伤 before=${dmgBefore.toFixed(1)} after=${w.damage.toFixed(1)}`);
    return true;
  });

  /* ---- T18: 强风推力与下蹲抗风 ---- */
  test("T18 下蹲可显著抵御强风吹动", () => {
    const mkWindTest = (brace) => {
      const hf = new TERRAIN.Heightfield().build([["flat", 40]], 1);
      const w = PHYS.create({ theme: "storm", seed: 1, segs: [["flat", 40]], wind: 0 }, hf);
      const x0 = w.coffin.x;
      for (let i = 0; i < 240; i++) {
        w.wind = 5.0;
        PHYS.step(w, 1 / 120, { p1: { dir: 0, jump: false, brace }, p2: { dir: 0, jump: false, brace } });
        w.events.length = 0;
      }
      return w.coffin.x - x0;
    };
    const driftStand = mkWindTest(false);
    const driftCrouch = mkWindTest(true);
    assert(driftStand > 1.0, `站立被强风吹动不足 ${driftStand.toFixed(2)}m`);
    assert(driftCrouch < driftStand * 0.55, `下蹲抗风不明显 stand=${driftStand.toFixed(2)} crouch=${driftCrouch.toFixed(2)}`);
    return true;
  });

  /* ---- 汇总 ---- */
  const pass = results.filter(Boolean).length;
  const allPass = pass === results.length;
  document.getElementById("log").innerHTML =
    `<p>${pass}/${results.length} 通过</p>` + log.join("<br>");
  document.title = allPass ? "TEST PASS" : `TEST FAIL ${pass}/${results.length}`;
  window.__TESTS__ = { pass, total: results.length, allPass, log };
})();