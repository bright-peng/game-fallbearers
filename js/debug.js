"use strict";
(function () {
  const out = [];
  const summary = [];
  function line(s) { out.push(s); }

  function mkWorld(segs, seed) {
    const hf = new TERRAIN.Heightfield().build(segs, seed || 1);
    const lv = { theme: "cemetery", seed: seed || 1, segs };
    return { w: PHYS.create(lv, hf), hf };
  }

  function snap(w, hf, t) {
    const [a, b] = w.carriers; const c = w.coffin; const p = w.corpse;
    line(`t=${t.toFixed(2)} | A x=${a.x.toFixed(2)} vx=${a.vx.toFixed(2)} g=${a.grounded ? 1 : 0} st=${a.stagger.toFixed(2)} slp=${a.slip.toFixed(2)} bal=${a.balance.toFixed(2)} ld=${a.load.toFixed(0)} fc=${a.facing} | B x=${b.x.toFixed(2)} vx=${b.vx.toFixed(2)} g=${b.grounded ? 1 : 0} | C x=${c.x.toFixed(2)} y=${c.y.toFixed(2)} a=${c.a.toFixed(2)} vy=${c.vy.toFixed(2)} | ${p.state} dmg=${w.damage.toFixed(1)}`);
  }

  function run(name, segs, phases, logEvery) {
    const { w, hf } = mkWorld(segs);
    line(`=== ${name} ===`);
    const _name = name;
    const dmgEvents = [];
    const dt = 1 / 120;
    let t = 0;
    for (const [secs, dir, jumpFn] of phases) {
      const steps = Math.round(secs / dt);
      for (let i = 0; i < steps; i++) {
        let inp;
        if (jumpFn) {
          const mk = (c) => ({ dir, jump: c.grounded && jumpFn(hf, c), brace: false });
          inp = { p1: mk(w.carriers[0]), p2: mk(w.carriers[1]) };
        } else {
          inp = { p1: { dir, jump: false, brace: false }, p2: { dir, jump: false, brace: false } };
        }
        PHYS.step(w, dt, inp);
        // 每子步报警: 捕捉速度爆炸的第一现场
        {
          const cc = w.coffin, pc = w.corpse;
          if (Math.abs(cc.va) > 4 || Math.abs(cc.vx) > 8 || Math.abs(cc.vy) > 8 ||
              Math.abs(pc.vx) > 8 || Math.abs(pc.vy) > 8) {
            line(`  [ALERT] t=${t.toFixed(3)} coffin(v=${cc.vx.toFixed(1)},${cc.vy.toFixed(1)} va=${cc.va.toFixed(1)} a=${cc.a.toFixed(2)}) corpse(${pc.state} v=${pc.vx.toFixed(1)},${pc.vy.toFixed(1)} va=${(pc.va||0).toFixed(1)})`);
          }
        }
        for (const ev of w.events) {
          if (ev.type === "stagger") line(`  !! stagger t=${t.toFixed(2)} cause=${ev.cause || "?"}`);
          if (ev.type === "damage") {
            line(`  !! dmg +${ev.amt.toFixed(1)} (${ev.reason}) t=${t.toFixed(2)} corpse=${w.corpse.state} a=${w.coffin.a.toFixed(2)}`);
            if (dmgEvents.length < 14) dmgEvents.push(`${t.toFixed(1)}s +${ev.amt.toFixed(1)}(${ev.reason}|${w.corpse.state})`);
          }
        }
        w.events.length = 0;
        t += dt;
        if (i % logEvery === 0) snap(w, hf, t);
      }
    }
    snap(w, hf, t);
    line("");
    const [fa, fb] = w.carriers;
    summary.push(`${_name}: A x=${fa.x.toFixed(1)} B x=${fb.x.toFixed(1)} | ${w.corpse.state} dmg=${w.damage.toFixed(0)} over=${w.over}`);
    if (dmgEvents.length) summary.push(`  伤害事件: ${dmgEvents.join(", ")}`);
    else summary.push("  (无伤害事件)");
  }

  // T3 复现: 平地8 + 25°坡14 + 平地8, 先站2秒再走
  run("T3复现: idle2s + walk12s", [["flat", 8], ["slope", 0.47, 14], ["flat", 8]],
    [[2, 0], [12, 1]], 30);

  // T5 复现: 平地8 + 0.8矮墙 + 平地8, 走到墙前起跳
  run("T5复现: walk12s + 自动跳", [["flat", 8], ["ledge", 0.8, 10], ["flat", 8]],
    [[12, 1, (hf, c) => hf.at(c.x + 0.7) - c.y > 0.45]], 30);

  // 对照: 纯平地走12s
  run("对照: 纯平地 walk12s", [["flat", 80]], [[12, 1]], 60);

  // T12 复现: 山路60s + 每3秒同步跳
  {
    const lv = LEVELS[5];
    const { w, hf } = mkWorld(lv.segs, lv.seed);
    line(`=== T12复现: ${lv.name} 60s+跳 ===`);
    const dmgEvents = [];
    const dt = 1 / 120;
    let t = 0;
    for (let i = 0; i < 120 * 60; i++) {
      const jump = (t % 3) < 0.05;
      const mk = (c) => ({ dir: 1, jump: jump && c.grounded, brace: false });
      PHYS.step(w, dt, { p1: mk(w.carriers[0]), p2: mk(w.carriers[1]) });
      for (const ev of w.events) {
        if (ev.type === "damage" && dmgEvents.length < 60)
          dmgEvents.push(`${t.toFixed(1)}s +${ev.amt.toFixed(1)}(${ev.reason}|${w.corpse.state})`);
      }
      w.events.length = 0;
      t += dt;
      if (i % 600 === 0) {
        line(`t=${t.toFixed(0)} A=${w.carriers[0].x.toFixed(1)} B=${w.carriers[1].x.toFixed(1)} 棺=${w.coffin.x.toFixed(1)} 尸=${w.corpse.state} dmg=${w.damage.toFixed(0)} over=${w.over}`);
      }
      if (w.over) break;
    }
    line(`结束: dmg=${w.damage.toFixed(0)} over=${w.over} won=${w.won} 尸=${w.corpse.state}`);
    summary.push(`T12复现: dmg=${w.damage.toFixed(0)} over=${w.over} won=${w.won}`);
    summary.push(`  伤害事件(${dmgEvents.length}): ${dmgEvents.slice(0, 30).join(", ")}`);
    line("");
  }

  document.getElementById("log").innerHTML =
    "<b style='color:#7dc87d'>摘要:</b><br>" + summary.join("<br>") + "<br><br>" + out.join("\n");
  document.title = "debug-done";
})();