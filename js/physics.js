"use strict";
/* ================= 物理核心 =================
 * 第一性原理：
 *  - 抬棺人 = 受控质点(脚贴地形) + 程序化腿 + 到手部的力反馈
 *  - 棺材   = 2D 刚体(位置/角度)，通过"手-棺沿"软约束挂在两人手上
 *  - 尸体   = 棺内局部坐标系里的碰撞体；颠簸→滑动→翻沿→弹出→落地碎裂
 * 所有"掉尸体/四分五裂"都从约束与冲量里自然涌现，无脚本演出。
 *
 * v2 可玩性改造(详见 设计方案.md §9)：
 *  - 「蹲/撑」真正生效：压低握持点(=主动控制棺材倾角)、手更稳、落地缓冲，代价是走得慢
 *  - 墙就是墙：>0.3m 的坎必须跳；空中撞墙会被挡回(不再"瞬移"上台)
 *  - 走出边缘会真的掉下去；断崖/深沟坠落 → 回检查点(+损耗)
 *  - 抬棺人被棺材拴住(反作用力 + 牵绳)，不会把卡住的棺材丢下自己走掉
 *  - 脱手后重新抓握是"弯腰-抬起"的渐进过程，不再陷入 脱手→顶满力→再脱手 的死循环
 *  - 两人步调不一致会互相拽、掉平衡；捡尸体要弯腰(按住撑)且要松开一只手
 *  - 阵风(有预警)、余烬地面(停留烫脚、尸体被烤)
 */
const PHYS = (() => {
  const G = 22;
  // 抬棺人
  const C = {
    mass: 78, speed: 2.45, accel: 11.5, airAccel: 2.6, jumpV: 7.9,
    reach: 0.78, shoulderY: 1.34, hipY: 0.95,
    staggerTime: 0.85, gripFmax: 3000,
    crouchDrop: 0.40,   // 下蹲时握持点下降量(m) —— 一端蹲下 ≈ 棺材倾角改变 0.2rad
    crouchRate: 6,      // 下蹲/起身速度(1/s)
    stepUp: 0.30,       // 不用跳就能迈上的高差
    leash: 0.9,         // 抬棺人与自己那端把手的最大水平偏离(m)
    reaction: 0.18,     // 棺材对抬棺人的水平反作用系数(拽/顶的手感)
    syncWin: 0.28,      // 合力跳判定窗口(s): 两人起跳间隔小于它 → 合力跳
  };
  // 棺材 (外框 L x H)
  const K = {
    L: 2.3, H: 0.62, wallT: 0.09, floorT: 0.12,
    mass: 88, handleX: 2.3 / 2 - 0.18, handleY: 0.10,
    gripDx: 0.22, gripY: 0.95, // 握持点(相对抬棺人身体): 手向棺方向伸 0.22m, 高 0.95m
    // 刚度/阻尼: 垂直高刚度承重; 水平因人肩臂前后可自然摆动, 刚度更柔顺(防止两人略靠近就顶爆 gripFmax)
    stiff: 18000, damp: 2500,
    stiffX: 3600, dampX: 950,
    rest: 0.12, fric: 0.55,
  };
  K.inertia = K.mass * (K.L * K.L + K.H * K.H) / 12;
  // 尸体 (rest 适中 → 颠簸时尸体在棺内弹跳滑动, 这是掉出来的主要来源)
  const B = { len: 1.72, r: 0.17, mass: 62, rest: 0.32, fricFloor: 1.4 };

  const halfIntX = K.L / 2 - K.wallT;           // 棺内半长
  const floorLocalY = -K.H / 2 + K.floorT;      // 棺内地板(局部)
  const rimLocalY = K.H / 2;                    // 棺沿高度(局部)

  // 坠崖/坠沟惩罚
  const PIT_DMG_CARRIER = 12, PIT_DMG_CORPSE = 18;

  /* ---------- 工厂 ---------- */
  function makeCarrier(side) {
    return {
      side, // -1 = 后棺(左), +1 = 前棺(右)
      x: 0, y: 0, vx: 0, vy: 0, grounded: true,
      facing: 1, lean: 0, phase: Math.random(), stagger: 0,
      balance: 1, bracing: false, crouch: 0, load: 0, slip: 0, slipHold: 0,
      lastJump: -9, handX: 0, handY: 0, bob: 0,
      footL: 0, footR: 0, // 脚位置(渲染用)
      grabTimer: 0, pickT: 0, lifting: false,
      hold: null, regrip: 0, wantSync: false,
      coyote: 0, jumpBuf: 0, gripStress: 0, boosted: false,
    };
  }

  function create(level, hf) {
    const startX = 3;
    const w = {
      level, hf, time: 0, over: false, won: false, failReason: "",
      carriers: [makeCarrier(-1), makeCarrier(1)],
      coffin: {
        x: startX, y: hf.at(startX) + K.gripY - K.handleY, // 初始即处于握持平衡高度
        a: 0, vx: 0, vy: 0, va: 0,
        hands: [{ x: 0, y: 0 }, { x: 0, y: 0 }],
        lastImpact: 0, creakCd: 0,
      },
      corpse: {
        state: "inside", // inside | free | hang | shattered
        x: 0, y: 0, vx: 0, vy: 0, a: 0, va: 0,
        hangT: 0, hangPhi: 0, hangOmega: 0, hangAnchor: null, hangSlip: 3,
        lieA: 0,
      },
      fragments: [], particles: [], decals: [],
      wind: 0, damage: 0, losses: {}, events: [], shake: 0,
      finishX: hf.len - 8,
      checkpoints: [], superJumpT: -9,
      respawns: 0, pendingRespawn: null,
      // 风: level.wind = 阵风强度系数(0=无风)
      windScale: level.wind || 0, windT: 0,
      gust: {
        next: 4.5 + Math.random() * 2.5,
        dur: 2,
        amp: (Math.random() < 0.6 ? -1 : 1) * 4.0 * (level.wind || 0),
        warned: false,
      },
      gustWarn: 0, burnAcc: 0, hintCd: {},
      // 动态木桥下沉状态
      bridgeStates: (hf.pits || []).map(() => ({ sag: 0, vsag: 0 })),
    };
    // 尸体初始放进棺材
    placeCorpseInside(w, 0);
    // 检查点: 每个断崖前 4.5m 一个(确保不在断崖或余烬内) + 每 40m 一个
    const cps = [];
    const safeCp = (cx) => cx > startX + 3 && !hf.gapAt(cx) && hf.surfaceAt(cx) !== "ember";
    for (const g of hf.gaps || []) {
      const cx = g.x0 - 4.5;
      if (safeCp(cx)) cps.push(cx);
    }
    for (let cx = 35; cx < w.finishX - 15; cx += 40)
      if (safeCp(cx) && !cps.some(v => Math.abs(v - cx) < 12)) cps.push(cx);
    cps.sort((a, b) => a - b);
    for (const cx of cps) w.checkpoints.push({ x: cx, done: false });
    resetRig(w, startX);
    return w;
  }

  // 把整套(两人+棺材+尸体)摆到 x 处的平衡位
  function resetRig(w, x) {
    const c = w.coffin, hf = w.hf;
    c.x = x; c.y = hf.at(x) + K.gripY - K.handleY;
    c.a = 0; c.vx = 0; c.vy = 0; c.va = 0;
    const standD = K.handleX + K.gripDx;
    for (const car of w.carriers) {
      car.x = x + car.side * standD; car.y = hf.at(car.x);
      car.vx = 0; car.vy = 0; car.grounded = true;
      car.stagger = 0; car.slip = 0; car.slipHold = 0; car.balance = 1;
      car.crouch = 0; car.hold = null; car.regrip = 0; car.pickT = 0; car.lifting = false;
      car.lastJump = -9;
      car.wantSync = false; car.coyote = 0; car.jumpBuf = 0; car.gripStress = 0; car.boosted = false;
    }
    if (w.bridgeStates) for (const b of w.bridgeStates) { b.sag = 0; b.vsag = 0; }
    placeCorpseInside(w, 0);
  }

  /* ---------- 动态木桥地面高度 ---------- */
  function bridgeDropAt(w, x) {
    if (!w.bridgeStates || !w.hf.pitAt) return 0;
    const info = w.hf.pitAt(x);
    if (!info) return 0;
    const st = w.bridgeStates[info.idx];
    return st ? st.sag * Math.sin(Math.PI * info.u) : 0;
  }
  function groundY(w, x) {
    return w.hf.at(x) - bridgeDropAt(w, x);
  }
  function updateBridges(w, dt) {
    const pits = w.hf.pits || [];
    if (!w.bridgeStates || !pits.length) return;
    for (let i = 0; i < pits.length; i++) {
      const p = pits[i], st = w.bridgeStates[i];
      let target = 0;
      for (const car of w.carriers) {
        if (car.grounded && car.x > p.x0 && car.x < p.x1) {
          const u = (car.x - p.x0) / Math.max(0.1, p.x1 - p.x0);
          target += 0.18 * Math.sin(Math.PI * u);
        }
      }
      const acc = 42 * (target - st.sag) - 5.2 * st.vsag;
      st.vsag += acc * dt;
      st.sag = U.clamp(st.sag + st.vsag * dt, -0.08, 0.45);
    }
  }

  function placeCorpseInside(w, lx) {
    const cp = w.corpse, c = w.coffin;
    cp.state = "inside";
    for (const car of w.carriers) car.grabTimer = 0;
    cp.fromCoffin = false; // 重新抬回棺内, 清除"棺材甩出"标记
    cp.ejectGrace = 0;
    cp.spill = 0;
    const cos = Math.cos(c.a), sin = Math.sin(c.a);
    const lxx = U.clamp(lx, -halfIntX + B.r, halfIntX - B.r);
    const lyy = floorLocalY + B.r;
    cp.x = c.x + lxx * cos - lyy * sin;
    cp.y = c.y + lxx * sin + lyy * cos;
    cp.vx = c.vx; cp.vy = c.vy; cp.a = c.a; cp.va = c.va;
  }

  function coffinToWorld(c, lx, ly) {
    const cos = Math.cos(c.a), sin = Math.sin(c.a);
    return { x: c.x + lx * cos - ly * sin, y: c.y + lx * sin + ly * cos };
  }
  function worldToCoffinLocal(c, wx, wy) {
    const dx = wx - c.x, dy = wy - c.y;
    const cos = Math.cos(c.a), sin = Math.sin(c.a);
    return { x: dx * cos + dy * sin, y: -dx * sin + dy * cos };
  }
  function coffinVelAt(c, px, py) {
    const rx = px - c.x, ry = py - c.y;
    return { x: c.vx - c.va * ry, y: c.vy + c.va * rx };
  }

  function emit(w, type, data) { w.events.push(Object.assign({ type }, data || {})); }
  // 节流提示: 同一 key 在 cd 秒内只提示一次
  function hint(w, key, text, cd) {
    const t = w.hintCd[key];
    if (t !== undefined && w.time - t < (cd || 3)) return;
    w.hintCd[key] = w.time;
    emit(w, "alert", { text });
  }
  function addShake(w, amt) { w.shake = Math.min(1.2, w.shake + amt); }
  function addDamage(w, amt, reason) {
    if (w.over) return;
    w.losses[reason] = (w.losses[reason] || 0) + Math.min(amt, 100 - w.damage);
    w.damage = Math.min(100, w.damage + amt);
    emit(w, "damage", { amt, reason });
    if (w.damage >= 100 && !w.over) {
      w.over = true; w.won = false; w.failReason = "corpse_destroyed";
      emit(w, "fail", { reason: "corpse_destroyed" });
    }
  }

  function burst(w, x, y, n, type, speed) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * U.TAU, s = (0.3 + Math.random()) * (speed || 2);
      w.particles.push({
        x, y, vx: Math.cos(a) * s, vy: Math.abs(Math.sin(a)) * s * 1.2 + 0.5,
        life: 0.5 + Math.random() * 0.7, t: 0, type,
        r: type === "blood" ? 0.02 + Math.random() * 0.035 : 0.015 + Math.random() * 0.02,
      });
    }
    if (w.particles.length > 260) w.particles.splice(0, w.particles.length - 260);
  }
  function addDecal(w, x, r) {
    w.decals.push({ x, r, seed: Math.random() * 100, a: 0.5 + Math.random() * 0.3 });
    if (w.decals.length > 40) w.decals.shift();
  }

  /* ---------- 碎裂 ---------- */
  function shatter(w, x, y, power, dirX) {
    const cp = w.corpse;
    if (cp.state === "shattered") return;
    cp.state = "shattered";
    addDamage(w, 26 + power * 8, "shatter");
    const types = ["head", "torso", "armL", "armR", "legL", "legR", "ribs"];
    const pw = U.clamp(power, 1, 8);
    types.forEach((t, i) => {
      const a = Math.random() * U.TAU;
      w.fragments.push({
        type: t, x: x + (Math.random() - 0.5) * 0.5, y: y + 0.1 + Math.random() * 0.2,
        vx: Math.cos(a) * pw * (0.4 + Math.random() * 0.7) + (dirX || 0) * 0.6,
        vy: 2 + Math.random() * pw * 0.8,
        a: Math.random() * U.TAU, va: (Math.random() - 0.5) * 14,
        rest: false,
      });
    });
    burst(w, x, y, 34, "blood", 3.4);
    addDecal(w, x, 0.5 + pw * 0.08);
    addShake(w, 0.7);
    emit(w, "shatter", { power });
  }

  /* ---------- 坠崖 → 回检查点 ---------- */
  function respawn(w, why) {
    addDamage(w, why === "corpse" ? PIT_DMG_CORPSE : PIT_DMG_CARRIER, "pit");
    w.respawns++;
    emit(w, "respawn", { why });
    if (w.over) return;
    let x = 3;
    for (const cp of w.checkpoints) if (cp.done && cp.x > x) x = cp.x;
    resetRig(w, x);
    w.particles.length = 0;
    addShake(w, 0.4);
    emit(w, "alert", {
      text: why === "corpse" ? `尸体坠入深渊！从检查点重来 (+${PIT_DMG_CORPSE}% 损耗)`
        : `有人踩空掉下去了！从检查点重来 (+${PIT_DMG_CARRIER}% 损耗)`,
    });
  }

  /* ---------- 抬棺人更新 ---------- */
  function updateCarrier(w, c, inp, dt) {
    const hf = w.hf;
    const surf = hf.surfaceAt(c.x);
    const slope = hf.slopeAt(c.x);
    inp = inp || { dir: 0 };

    // --- 下蹲/撑(按住 S/↓): 压低握持点、手更稳、落地缓冲; 代价: 走得慢 ---
    c.bracing = !!inp.brace && c.grounded;
    const crouchTarget = c.bracing ? 1 : 0;
    c.crouch += (crouchTarget - c.crouch) * U.clamp(dt * C.crouchRate, 0, 1);

    // --- 水平控制 ---
    let speedMul = 1;
    if (surf === "mud" || surf === "sand") speedMul = 0.55;
    else if (surf === "snow") speedMul = 0.82;
    else if (surf === "gravel") speedMul = 0.9;
    speedMul *= 1 - 0.38 * c.crouch;
    if (c.stagger > 0) { speedMul *= 0.35; c.stagger -= dt; }
    if (c.lifting) speedMul = 0; // 弯腰捡尸体时站定
    // 负重惩罚 (静载荷≈1650/手, 超过它才说明棺材在"为难"抬棺人)
    if (c.load > 1800) speedMul *= U.clamp(1 - (c.load - 1800) / 2600, 0.4, 1);

    const dir = inp.dir;
    const targetV = dir * C.speed * speedMul;
    const slick = surf === "ice" ? 2.2 : (surf === "snow" ? 6 : C.accel);
    const acc = c.grounded ? slick : C.airAccel;
    if (Math.abs(targetV) > 0.01) {
      c.vx += U.clamp(targetV - c.vx, -acc * dt, acc * dt);
      if (Math.abs(c.vx) > 0.25) c.facing = Math.sign(c.vx);
    } else if (c.grounded) {
      const dec = surf === "ice" ? 0.6 : (surf === "snow" ? 4 : 9);
      c.vx -= U.clamp(c.vx, -dec * dt, dec * dt);
    }

    // 坡度重力分量(总是朝下坡方向; 抬棺人"发力"抵消部分坡度 → 保证缓坡可爬)
    if (c.grounded) {
      const s = slope / Math.sqrt(1 + slope * slope);
      c.vx -= G * s * dt * U.lerp(0.72, 0.5, c.crouch);
      // 陡坡下滑
      if (Math.abs(slope) > hf.slideSlope() && c.crouch < 0.5 && c.stagger <= 0)
        c.vx -= G * s * dt * 0.8;
    }
    // 风(站立不蹲会被大风吹滑, 蹲下重心低且抓地稳)
    c.vx += w.wind * dt * 2.1 * (1 - 0.65 * c.crouch);

    // --- 土狼时间 & 跳跃缓冲 ---
    if (c.grounded) c.coyote = 0.10;
    else c.coyote = Math.max(0, c.coyote - dt);
    if (inp.jump) c.jumpBuf = 0.10;
    else c.jumpBuf = Math.max(0, c.jumpBuf - dt);

    // --- 跳跃 ---
    if (c.jumpBuf > 0 && (c.grounded || c.coyote > 0) && c.stagger <= 0 && !c.lifting) {
      const other = w.carriers[c.side < 0 ? 1 : 0];
      const synced = Math.abs(w.time - other.lastJump) < C.syncWin;
      c.vy = C.jumpV * (synced ? 1.18 : 1);
      c.grounded = false;
      c.coyote = 0;
      c.jumpBuf = 0;
      c.lastJump = w.time;
      c.wantSync = false;
      const pushDir = Math.sign(inp.dir) || (Math.abs(c.vx) > 0.3 ? Math.sign(c.vx) : 0);
      if (synced && pushDir !== 0) c.vx += pushDir * 0.75;
      // 合力跳是对称的: 后起跳的人也给先起跳(仍在上升)的队友补一把力
      if (synced && !other.grounded && other.vy > 0 && !other.boosted) {
        other.vy += C.jumpV * 0.18; other.boosted = true;
        const oDir = Math.sign(other.vx) || pushDir;
        if (oDir !== 0) other.vx += oDir * 0.75;
      }
      c.boosted = synced;
      emit(w, synced ? "superjump" : "jump", {});
      if (synced) {
        w.superJumpT = w.time;
        addShake(w, 0.08);
      } else if (w.time - other.lastJump < 0.6 && w.hf.gapAhead(Math.max(c.x, other.x), 1, 1.6)?.w > 1.25) {
        hint(w, "jumpTiming", (other.side > 0 ? "前方" : "后方") + "早了半拍，靠近沟沿一起跳", 5);
      }
    }

    // --- 积分(带墙阻挡) ---
    const prevX = c.x;
    const mdir = Math.sign(c.vx);
    if (c.grounded) {
      // 前方 0.3m 内的地面高出脚下 > stepUp → 是墙, 走不过去(必须跳)
      if (mdir !== 0) {
        const rise = Math.max(groundY(w, c.x + mdir * 0.15), groundY(w, c.x + mdir * 0.3)) - c.y;
        if (rise > C.stepUp + 0.01) {
          c.vx = 0;
          if (rise < 1.4) hint(w, "wall", "前面有坎 —— 跳上去！(W / ↑)", 6);
        }
      }
      c.x += c.vx * dt;
      const gy = groundY(w, c.x);
      if (gy < c.y - 0.35) {
        // 走出边缘 → 真的掉下去
        c.grounded = false; c.vy = Math.min(0, c.vy);
      } else c.y = gy;
    } else {
      c.x += c.vx * dt;
      // 空中撞墙: 身前地面高于脚 → 挡回
      if (mdir !== 0 && groundY(w, c.x + mdir * 0.12) > c.y + 0.08) {
        c.x = prevX; c.vx = -c.vx * 0.15;
      }
      c.vy -= G * dt;
      c.y += c.vy * dt;
      const gy = groundY(w, c.x);
      if (c.y <= gy && c.vy <= 0) {
        // 落地
        const impact = -c.vy;
        c.y = gy; c.vy = 0; c.grounded = true; c.boosted = false; c.coyote = 0.10;
        const pInfo = hf.pitAt && hf.pitAt(c.x);
        if (pInfo && w.bridgeStates && w.bridgeStates[pInfo.idx]) {
          w.bridgeStates[pInfo.idx].vsag += impact * 0.08;
        }
        if (impact > 2.5) {
          emit(w, "land", { power: U.clamp(impact / 9, 0.2, 1), side: c.side });
          if (impact > 8.5 + 3 * c.crouch && c.stagger <= 0) {
            c.stagger = C.staggerTime; c.balance = 0.4;
            emit(w, "stagger", { side: c.side });
          }
          // 落地冲击传给棺材(通过手; 蹲着落地 = 膝盖缓冲)
          w.coffin.vy -= impact * 0.06 * (1 - 0.65 * c.crouch);
        }
        // 水花
        if (surf === "water" || inWater(w, c.x)) {
          emit(w, "splash", {});
          burst(w, c.x, gy + 0.05, 6, "splash", 1.6);
        }
      }
    }
    c.x = U.clamp(c.x, 0.4, hf.len - 0.4);

    // 坠入断崖/深沟
    const gap = hf.gapAt(c.x);
    if (gap && c.y < gap.y - 1.2 && !w.pendingRespawn) w.pendingRespawn = "carrier";

    // --- 步频/脚步事件 ---
    if (c.grounded && Math.abs(c.vx) > 0.3) {
      const prev = c.phase;
      c.phase += Math.abs(c.vx) / 0.62 * dt;
      if (Math.floor(prev * 2) !== Math.floor(c.phase * 2)) {
        emit(w, "step", { surface: surf, side: c.side });
        if (surf === "mud") burst(w, c.x, c.y + 0.03, 2, "splash", 0.8);
        if (surf === "ember") burst(w, c.x, c.y + 0.03, 2, "spark", 1.2);
        // 高速经过崎岖地形时的脚步颠簸(慢走或按「蹲」吸收 80% 颠簸)
        const dSlope = Math.abs(hf.slopeAt(c.x + 0.25) - hf.slopeAt(c.x - 0.25));
        if (Math.abs(c.vx) > 1.2 && (dSlope > 0.22 || surf === "gravel")) {
          const spdF = Math.min(1.2, Math.abs(c.vx) / C.speed);
          const jolt = ((surf === "gravel" ? 0.16 : 0) + Math.max(0, dSlope - 0.22) * 0.55) * spdF * spdF * (1 - 0.8 * c.crouch);
          if (jolt > 0.08) {
            const sgn = (Math.floor(c.phase * 2) % 2) ? 1 : -1;
            w.coffin.vy += sgn * jolt * 9.5;
            w.coffin.va += c.side * sgn * jolt * 11.5;
            c.balance = Math.max(0, c.balance - jolt * 0.08);
          }
        }
      }
      c.bob = Math.abs(Math.sin(c.phase * Math.PI)) * 0.045;
    } else {
      c.bob *= 0.9;
    }

    // --- 平衡 / 倾斜 ---
    let balDrain = 0;
    if (c.grounded) {
      balDrain += Math.abs(slope) * 0.16 * (1 - 0.7 * c.crouch);
      balDrain += Math.max(0, c.load - 2000) / 2600;
      if (surf === "ice") balDrain += 0.06;
      // 余烬: 站着不动会烫伤(不把人 stagger 锁死在火里, 而是扣完整度催促快走)
      if (surf === "ember" && Math.abs(c.vx) < 0.5) {
        w.burnAcc += 1.6 * dt;
        hint(w, "ember", "烫！别在余烬上停留！", 4);
      }
    }
    c.balance = U.clamp(c.balance + (balDrain > 0 ? -balDrain * dt : 0.35 * dt), 0, 1);
    if (c.balance <= 0.01 && c.stagger <= 0 && c.grounded) {
      c.stagger = C.staggerTime; c.balance = 0.65;
      emit(w, "stagger", { side: c.side });
    }
    const leanTarget = inp.dir * 0.1 + U.clamp(slope, -0.6, 0.6) * 0.22 +
      (c.stagger > 0 ? Math.sin(w.time * 18) * 0.25 : 0);
    c.lean += (leanTarget - c.lean) * U.clamp(dt * 8, 0, 1);
  }

  function inWater(w, x) {
    for (const z of w.hf.waterZones) if (x > z.x0 && x < z.x1) return true;
    return false;
  }

  /* ---------- 棺材更新 ---------- */
  function updateCoffin(w, dt) {
    const c = w.coffin, hf = w.hf;
    let fx = 0, fy = -K.mass * G, tq = 0;
    c.creakCd -= dt;
    // 尸体躺在棺底 → 它的重量是棺材的真实静载荷
    if (w.corpse.state === "inside" || w.corpse.state === "hang")
      fy -= B.mass * G;

    // 手-棺沿约束: 握持点固定在抬棺人身上, 弹簧把棺沿拉向握持点
    // (关键: 握持点不追随把手 → 弹簧始终有真实形变 → 棺材真的"挂在手上")
    for (let i = 0; i < 2; i++) {
      const car = w.carriers[i];
      const s = car.side;
      if (car.slip > 0 || car.lifting) {
        if (car.slip > 0) car.slip -= dt;
        c.hands[i].x = NaN; car.hold = null; car.load = 0; car.gripStress = 0;
        continue;
      }
      const P = coffinToWorld(c, s * K.handleX, K.handleY);
      // 理想握持点(下蹲时压低)
      const Hx = car.x - s * K.gripDx;
      let Hy = car.y + K.gripY - C.crouchDrop * car.crouch - car.bob * 0.5;
      // 跳跃时手臂会向下伸直拖住棺材: 把手最多比"站在脚下地面时"高 0.45m
      // (否则单人一跳就把棺材一端抽起 1.4m, 尸体必然翻出)
      if (!car.grounded) {
        const ref = Math.max(car.baseY === undefined ? car.y : car.baseY, groundY(w, car.x));
        Hy = Math.min(Hy, ref + K.gripY + 0.45);
      } else car.baseY = car.y;
      // 重新抓握: 从把手当前位置开始, 以有限速度把手"抬"回理想位置(弯腰→抬起),
      // 避免"握持点离把手很远 → 力瞬间顶满 → 又脱手"的死循环
      if (!car.hold) { car.hold = { x: P.x, y: P.y }; car.regrip = 0.6; }
      // 腾空时手臂作缓冲(抬升变慢), 不把起跳的冲量硬生生传给棺材
      const rate = (car.regrip > 0 ? 2.2 : (car.grounded ? 9 : 4)) * dt;
      car.hold.x += U.clamp(Hx - car.hold.x, -rate, rate);
      car.hold.y += U.clamp(Hy - car.hold.y, -rate, rate);
      if (car.regrip > 0) car.regrip -= dt;
      c.hands[i].x = P.x; c.hands[i].y = P.y; // 渲染: 手臂画向真实把手

      const stretch = { x: car.hold.x - P.x, y: car.hold.y - P.y };
      const vP = coffinVelAt(c, P.x, P.y);
      // 抬棺人在斜坡行走时身体有稳定的斜率随动速度; 蹲下时膝盖吸收大部分颠簸
      const vHy = car.grounded
        ? U.clamp(hf.slopeAt(car.x) * car.vx, -2.5, 2.5) * (1 - 0.6 * car.crouch)
        : car.vy;
      const vH = { x: car.vx, y: vHy };
      // 弹簧(拉向握持点) + 阻尼(反对把手相对手的运动; 符号必须为 -C*(vP-vH), 否则能量正反馈爆炸)
      // 下蹲撑稳 → 阻尼更大(手更稳); 水平方向采用肩臂柔顺刚度 stiffX/dampX
      const dampY = K.damp * (1 + 0.6 * car.crouch);
      const dampX = K.dampX * (1 + 0.5 * car.crouch);
      let Fx = K.stiffX * stretch.x - dampX * (vP.x - vH.x);
      let Fy = K.stiff * stretch.y - dampY * (vP.y - vH.y);
      const Fmag = Math.hypot(Fx, Fy);
      if (Fmag > C.gripFmax) {
        const sc = C.gripFmax / Fmag; Fx *= sc; Fy *= sc;
        if (car.regrip <= 0 && car.grounded) car.slipHold += dt; // 腾空时双手抓死, 不会滑脱
        if (car.slipHold > 0.18) { // 脱手!
          car.slip = 0.55; car.slipHold = 0; car.gripStress = 0;
          car.stagger = Math.max(car.stagger, 0.5);
          emit(w, "stagger", { side: car.side, cause: "slip" });
          emit(w, "creak", { i: 1 });
        }
      } else car.slipHold = Math.max(0, car.slipHold - dt * 2);
      car.gripStress = U.clamp(car.slipHold / 0.18, 0, 1);

      fx += Fx; fy += Fy;
      const rx = P.x - c.x, ry = P.y - c.y;
      tq += rx * Fy - ry * Fx;
      car.load = Math.abs(Fy);
      // 水平反作用: 棺材拽着/顶着抬棺人, 设 650N 死区避免正常微振与冰面自锁
      // 只做"刹车": 反作用力只能阻碍抬棺人的运动, 不能把脚踩地面的人拖走
      if (Math.abs(Fx) > 650) {
        const exF = (Math.abs(Fx) - 650) * Math.sign(Fx);
        const dv = U.clamp(exF * dt * C.reaction / C.mass, -0.18, 0.18);
        if (car.grounded && car.vx !== 0 && Math.sign(dv) !== Math.sign(car.vx)) {
          const nv = car.vx + dv;
          car.vx = Math.sign(nv) === Math.sign(car.vx) ? nv : 0;
        }
      }
      c.dbgF = c.dbgF || [{}, {}];
      c.dbgF[i] = { fx: Fx, fy: Fy };

      // 高负载吱呀声
      if (car.load > 1900 && c.creakCd <= 0) {
        c.creakCd = 0.4 + Math.random() * 0.5;
        emit(w, "creak", { i: U.clamp(car.load / 3000, 0.2, 1) });
      }
    }

    // 风: 推棺材 + 阵风掀动开口棺材(力矩)
    fx += w.wind * 45;
    tq += w.wind * (14 + 20 * Math.sin(w.time * 2.1));

    // 积分
    c.vx += fx / K.mass * dt;
    c.vy += fy / K.mass * dt;
    c.va += tq / K.inertia * dt;
    c.vx *= (1 - 0.02 * dt); c.va *= (1 - 0.4 * dt);
    c.va = U.clamp(c.va, -9, 9);
    c.vx = U.clamp(c.vx, -30, 30); c.vy = U.clamp(c.vy, -30, 30); // 数值安全网
    c.x += c.vx * dt; c.y += c.vy * dt; c.a += c.va * dt;

    // --- 地面碰撞(5个采样点) ---
    const pts = [
      [-K.L / 2 + 0.05, -K.H / 2], [K.L / 2 - 0.05, -K.H / 2], [0, -K.H / 2],
      [-K.L / 2 + 0.05, K.H / 2], [K.L / 2 - 0.05, K.H / 2],
    ];
    for (const [lx, ly] of pts) {
      const P = coffinToWorld(c, lx, ly);
      const gy = groundY(w, P.x);
      const pen = gy - P.y;
      if (pen > 0) {
        const slope = U.clamp(hf.slopeAt(P.x), -3, 3);
        const nl = Math.hypot(slope, 1);
        const nx = -slope / nl, ny = 1 / nl; // 地形法线
        const vP = coffinVelAt(c, P.x, P.y);
        const vn = vP.x * nx + vP.y * ny;
        const rx = P.x - c.x, ry = P.y - c.y;
        const rn = rx * ny - ry * nx;
        const denom = 1 / K.mass + rn * rn / K.inertia;
        if (vn < 0) {
          const j = -(1 + K.rest) * vn / denom;
          c.vx += j * nx / K.mass; c.vy += j * ny / K.mass;
          c.va += (rx * j * ny - ry * j * nx) / K.inertia;
          // 摩擦
          const tx = ny, ty = -nx;
          const vt = vP.x * tx + vP.y * ty;
          const jt = U.clamp(-vt / denom, -K.fric * j, K.fric * j);
          c.vx += jt * tx / K.mass; c.vy += jt * ty / K.mass;
          c.va += (rx * jt * ty - ry * jt * tx) / K.inertia;
          // 撞击事件
          if (-vn > 2.2) {
            const pw = U.clamp(-vn / 8, 0.15, 1);
            if (w.time - c.lastImpact > 0.12) {
              c.lastImpact = w.time;
              emit(w, "thud", { power: pw });
              addShake(w, pw * 0.3);
              if (-vn > 6.0) {
                addDamage(w, (-vn - 6.0) * 0.65, "slam");
                burst(w, P.x, P.y, 5, "dust", 1.5);
              }
            }
          }
        }
        // 位置修正
        const corr = Math.min(pen, 0.5) * 0.35;
        c.x += nx * corr; c.y += ny * corr;
      }
    }
    // 冲量在之前的 clamp 之后施加 → 必须再 clamp 一次, 否则棺材角速度/速度可以无限爆炸,
    // 并通过"尸体相对速度反馈环"把尸体速度也带爆 (eject/shatter 伤害上千的元凶)
    c.va = U.clamp(c.va, -9, 9);
    c.vx = U.clamp(c.vx, -30, 30); c.vy = U.clamp(c.vy, -30, 30);

    // 棺材翻转失控 → 剧烈摇晃提示
    if (Math.abs(c.a) > 1.1 && Math.abs(c.va) > 3 && c.creakCd <= 0) {
      c.creakCd = 0.5;
      emit(w, "creak", { i: 1 });
    }
  }

  /* ---------- 尸体更新 ---------- */
  function rescueLead(w) {
    const cp = w.corpse;
    let nearest = null;
    for (const car of w.carriers) {
      if (cp.state === "hang" && (!car.grounded || Math.abs(car.vx) >= 1.2 || Math.abs(car.x - cp.x) >= 1.15)) continue;
      if (cp.state === "hang" ? car.grabTimer > 0 : car.lifting) return car;
      if (!nearest || Math.abs(car.x - cp.x) < Math.abs(nearest.x - cp.x)) nearest = car;
    }
    return nearest;
  }

  function rescueHint(w, solo) {
    const cp = w.corpse, lead = rescueLead(w);
    const name = lead === w.carriers[0] ? "P1" : solo ? "AI" : "P2";
    if (cp.state === "hang") {
      if (!lead) return "靠近挂沿处，落地停稳";
      return name + (lead.bracing ? " 保持蹲姿" : " 按蹲加快") + " · 另一人稳棺";
    }
    if (Math.abs(cp.vy) >= 0.5 || Math.abs(cp.vx) >= 0.8) return "等遗体停稳";
    if (Math.abs(lead.x - cp.x) >= 0.95 || !lead.grounded) return name + " 靠近遗体并站稳";
    if (Math.abs(w.coffin.x - cp.x) >= 2.2) return "另一人把棺材移近遗体";
    return name + " 按住蹲抬回 · 另一人稳棺";
  }

  function updateCorpse(w, dt) {
    const cp = w.corpse, c = w.coffin, hf = w.hf;

    if (cp.state === "inside") {
      // v2: 先在世界系积分(重力/风), 再转到棺材局部系处理接触。
      // 旧版从不积分尸体位置(尸体在世界系里"冻住", 只靠棺材移动产生相对运动),
      // 且把世界系速度差直接当局部轴分量用 —— 起跳等剧烈动作时相对速度会悄悄累积到 -13m/s。
      cp.vy -= G * dt;
      cp.vx += w.wind * 0.35 * dt; // 风直接吹尸体(开口棺材)
      cp.x += cp.vx * dt; cp.y += cp.vy * dt;
      const lp = worldToCoffinLocal(c, cp.x, cp.y);
      const vP = coffinVelAt(c, cp.x, cp.y);
      const cosA = Math.cos(c.a), sinA = Math.sin(c.a);
      const rvx = cp.vx - vP.x, rvy = cp.vy - vP.y; // 世界系相对速度
      let lvx = rvx * cosA + rvy * sinA;             // → 棺材局部轴
      let lvy = -rvx * sinA + rvy * cosA;
      // 相对速度安全 clamp: 棺材角速度抖动会通过 "cp.v - vP" 反馈环每步累积,
      // 不 clamp 的话尸体速度可以指数爆炸 (曾见到 -640 m/s)
      lvx = U.clamp(lvx, -12, 12); lvy = U.clamp(lvy, -12, 12);

      const restY = floorLocalY + B.r;
      let contact = false, impactN = 0;

      // 地板 (注意: 必须包含 lp.y≈restY 的静息情形, 否则局部重力每步累积
      //  而法向速度永不抵消 → 尸体速度悄悄爆炸)
      if (lp.y <= restY + 0.01 && lp.y > floorLocalY - 0.3) {
        lp.y = restY;
        if (lvy < 0) {
          impactN = Math.max(impactN, -lvy);
          lvy = -lvy * B.rest;
          if (lvy < 0.15) lvy = 0; // 微弹跳不累积(防止静息抖动)
          lvx *= (1 - 0.10); // 碰撞摩擦
        }
        // 滑动摩擦: μ·N (μ≈0.20 → 超过~12°不端平就开始明显滑动)
        const fric = 0.20 * G * Math.cos(c.a) * dt + 0.3 * dt;
        if (Math.abs(lvx) <= fric) lvx = 0;
        else lvx -= Math.sign(lvx) * fric;
        contact = true;
      }
      let wallHitV = 0; // 撞端壁的速度(用于"滑出棺端"判定)
      // 两端棺壁(仅当低于棺沿时挡)
      if (lp.y - B.r < rimLocalY) {
        if (lp.x < -halfIntX + B.r) {
          lp.x = -halfIntX + B.r;
          if (lvx < 0) { wallHitV = Math.max(wallHitV, -lvx); impactN = Math.max(impactN, -lvx); lvx = -lvx * 0.4; }
          contact = true;
        } else if (lp.x > halfIntX - B.r) {
          lp.x = halfIntX - B.r;
          if (lvx > 0) { wallHitV = Math.max(wallHitV, lvx); impactN = Math.max(impactN, lvx); lvx = -lvx * 0.4; }
          contact = true;
        }
      }
      // 弹出判定(两条路, 都从物理里涌现):
      //  a) 颠簸把尸体颠得高于低端挡沿 → 翻出去
      //  b) 棺材明显倾斜时尸体被甩向低端并狠狠撞上端壁 → 滑出棺外
      const gateLift = lp.y - (floorLocalY + B.r); // 相对静息位置的抬升
      // 持续倾斜溢出: 尸体顶在低端壁上且棺材持续大角度倾斜(>0.27 rad)时, 逐渐翻出挡沿
      const atLowEnd = (c.a > 0.27 && lp.x <= -halfIntX + B.r + 0.04) ||
                       (c.a < -0.27 && lp.x >= halfIntX - B.r - 0.04);
      if (atLowEnd) cp.spill = (cp.spill || 0) + (Math.abs(c.a) - 0.25) * dt;
      else cp.spill = Math.max(0, (cp.spill || 0) - dt * 0.25);
      // a>0 时 +x 端翘起、-x 端 lowered → 尸体在 lp.x<0 端(低端)才可能被甩出
      const tiltOut = (wallHitV > 1.8 && Math.abs(c.a) > 0.22 &&
        Math.sign(lp.x || 1) === -Math.sign(c.a || 1) && Math.random() < 0.80) ||
        (cp.spill > 0.11);
      // 棺材正砸向地面(下坠太快)或明显腾空(跳跃抛动)时, 尸体飞不出去 ——
      //  1) 砸地时弹出会继承棺材全部下坠速度, 尸体被"摔"向地面当场碎裂
      //  2) 腾空时弹出 = 尸体从 1.5m+ 高空坠落, 同样必碎; 且腾空阶段抬棺人
      //     双手是紧抓棺沿的(物理上尸体翻不出去)
      const coffinAirborne = c.y > groundY(w, c.x) + 1.1;
      const noEject = c.vy < -6 || coffinAirborne;
      if (!noEject && ((gateLift > 0.10 && Math.abs(lp.x) > halfIntX - B.r * 1.2) || tiltOut)) {
        cp.spill = 0;
        // 弹出! 转回世界系
        const wp = coffinToWorld(c, lp.x, lp.y);
        const wv = coffinVelAt(c, wp.x, wp.y);
        cp.state = "free";
        cp.x = wp.x; cp.y = wp.y;
        // 弹出速度钳制: 尸体是"滚/翻"出棺材的, 不会像弹弓一样被发射 ——
        // 不钳制的话, 超级跳甩动循环会把尸体以 10+ m/s 抽飞, 落地即碎(必死 bug)
        cp.vx = U.clamp(wv.x + (lvx * cosA - lvy * sinA) * 0.8, -4, 4);
        cp.vy = U.clamp(wv.y + (lvx * sinA + lvy * cosA) * 0.8, -4, 4);
        cp.va = c.va + (Math.random() - 0.5) * 4;
        cp.ejectGrace = 0.8; // 弹出保护期: 翻滚远离棺角期间不被"压碎"
        cp.fromCoffin = true; // 被棺材甩出的尸体: 落地碎裂阈值放宽(棺材自身的抛动不该直接摔碎它)
        emit(w, "eject", {});
        emit(w, "alert", { text: "尸体掉出来了！走过去按住「蹲」(S/↓) 捡回来" });
        addDamage(w, 3, "eject");
        return;
      }
      // 近侧悬挂事件: 剧烈翻转/重击时尸体扒住近侧棺沿
      if (contact && (Math.abs(c.va) > 3.6 || impactN > 6.5) && cp.state === "inside") {
        if (Math.random() < 0.4) {
          cp.state = "hang";
          cp.hangT = 0;
          cp.hangPhi = (Math.random() - 0.5) * 0.8;
          cp.hangOmega = c.va * 0.5 + (Math.random() - 0.5) * 3;
          cp.hangSlip = 2.2 + Math.random() * 1.8;
          const anchorL = { x: U.clamp(lp.x, -halfIntX * 0.6, halfIntX * 0.6), y: rimLocalY };
          cp.hangAnchor = coffinToWorld(c, anchorL.x, anchorL.y);
          emit(w, "alert", { text: "尸体挂在棺沿上！靠近它按住「蹲」捞回来" });
          emit(w, "creak", { i: 0.8 });
          return;
        }
      }
      // 撞击伤害(带冷却: 重击磕碰会伤到尸体)
      if (impactN > 3.8 && w.time - (cp.lastBump || -9) > 0.25) {
        cp.lastBump = w.time;
        addDamage(w, (impactN - 3.8) * 0.6, "bump");
        if (impactN > 5.5) { emit(w, "squish", { power: U.clamp(impactN / 8, 0.3, 1) }); burst(w, cp.x, cp.y, 4, "blood", 1.2); }
      }
      // 写回世界坐标 (尸体的重量已通过 updateCoffin 的静载荷项传给棺材,
      //  这里不再做速度 hack —— 那个 hack 会在尸体持续微弹跳时把棺材"拖沉")
      const wp = coffinToWorld(c, lp.x, lp.y);
      const wv = coffinVelAt(c, wp.x, wp.y);
      cp.x = wp.x; cp.y = wp.y;
      cp.vx = wv.x + lvx * cosA - lvy * sinA;
      cp.vy = wv.y + lvx * sinA + lvy * cosA;
      cp.a = c.a + U.clamp(lvx * 0.02, -0.2, 0.2);

    } else if (cp.state === "hang") {
      // 单摆
      cp.hangT += dt;
      const anchor = coffinToWorld(c, U.clamp(worldToCoffinLocal(c, cp.hangAnchor.x, cp.hangAnchor.y).x, -halfIntX * 0.6, halfIntX * 0.6), rimLocalY);
      cp.hangAnchor = anchor;
      const len = 0.55;
      cp.hangOmega += (-G / len * Math.sin(cp.hangPhi) - cp.hangOmega * 0.6 + w.wind * 0.8) * dt;
      cp.hangPhi += cp.hangOmega * dt;
      cp.x = anchor.x + Math.sin(cp.hangPhi) * len;
      cp.y = anchor.y - Math.cos(cp.hangPhi) * len;
      cp.a = cp.hangPhi * 0.8;
      cp.vx = cp.hangOmega * Math.cos(cp.hangPhi) * len;
      cp.vy = cp.hangOmega * Math.sin(cp.hangPhi) * len;

      // 救援: 抬棺人靠近、站稳 → 捞回(按住蹲 0.35s / +3%; 没蹲但站稳 0.75s / +5%)
      const rescuer = rescueLead(w);
      for (const car of w.carriers) if (car !== rescuer) car.grabTimer = 0;
      if (rescuer) {
        rescuer.grabTimer += dt;
        const need = rescuer.bracing ? 0.35 : 0.75;
        if (rescuer.grabTimer > need) {
          const dmg = rescuer.bracing ? 3 : 5;
          addDamage(w, dmg, "scrape");
          emit(w, "grab", {});
          emit(w, "alert", { text: `捞回来了！(+${dmg}% 损耗)` });
          placeCorpseInside(w, U.clamp(worldToCoffinLocal(c, cp.x, cp.y).x, -halfIntX + B.r, halfIntX - B.r));
          rescuer.grabTimer = 0;
          return;
        }
      }

      // 松手掉落
      if (cp.hangT > cp.hangSlip || Math.abs(c.va) > 4.5) {
        for (const car of w.carriers) car.grabTimer = 0;
        cp.state = "free";
        cp.ejectGrace = 0.8; // 松手保护期(同上)
        cp.fromCoffin = true; // 松手掉落同样视为"棺材造成的坠落"
        emit(w, "alert", { text: "尸体松手了！走过去按住「蹲」捡回来" });
      }

    } else if (cp.state === "free") {
      if (cp.ejectGrace > 0) cp.ejectGrace -= dt;
      cp.vy -= G * dt;
      cp.vx += w.wind * dt * 0.3;
      cp.x += cp.vx * dt; cp.y += cp.vy * dt;
      cp.a += cp.va * dt;
      cp.va *= (1 - 0.5 * dt);
      cp.x = U.clamp(cp.x, 0.4, hf.len - 0.4);

      // 掉进断崖 → 回检查点
      const gap = hf.gapAt(cp.x);
      if (gap && cp.y < gap.y - 1.2) { if (!w.pendingRespawn) w.pendingRespawn = "corpse"; return; }

      const gy = groundY(w, cp.x);
      if (cp.y - B.r < gy && cp.vy < 0) {
        const impact = -cp.vy;
        cp.y = gy + B.r;
        // 摔碎阈值: 被棺材甩出来的尸体 12 (~3.3m 才碎, 棺材抛动导致的坠落不致死);
        // 其它自由坠落(悬崖/深坑) 9.0 (~1.9m 即碎)
        const shatterV = cp.fromCoffin ? 12.0 : 9.0;
        if (impact > shatterV) {
          shatter(w, cp.x, gy + 0.15, impact, Math.sign(cp.vx));
          return;
        }
        if (impact > 5.0) {
          addDamage(w, (impact - 5.0) * 1.0, "fall");
          emit(w, "squish", { power: U.clamp(impact / 8, 0.3, 1) });
          burst(w, cp.x, gy + 0.05, 8, "blood", 1.8);
          addDecal(w, cp.x, 0.25);
          addShake(w, 0.15);
        } else {
          emit(w, "thud", { power: 0.3 });
        }
        cp.vy = impact * 0.22;
        cp.vx *= 0.65;
        cp.va *= 0.5;
        if (Math.abs(cp.vy) < 0.6) { cp.vy = 0; cp.vx *= 0.8; cp.va = 0; }
      }
      // 地面上的尸体沿坡滑/滚一点(冰面更明显)
      if (cp.y - B.r <= gy + 0.01 && cp.vy === 0) {
        const sl = hf.slopeAt(cp.x);
        const ice = hf.surfaceAt(cp.x) === "ice";
        cp.vx -= G * sl / Math.sqrt(1 + sl * sl) * dt * (ice ? 0.6 : 0.25);
        cp.vx *= ice ? (1 - 0.3 * dt) : (1 - 4 * dt);
        if (Math.abs(sl) < 0.08 && Math.abs(cp.vx) < 0.05) cp.vx = 0;
        cp.y = gy + B.r;
      }
      // 尸体躺在余烬上: 被烤
      if (hf.surfaceAt(cp.x) === "ember" && cp.y - B.r < gy + 0.1) {
        w.burnAcc += 8 * dt;
        if (Math.random() < dt * 6) burst(w, cp.x, gy + 0.1, 1, "spark", 1.5);
      }
      // 棺材角砸到尸体 → 压碎 (仅当棺材明显向下砸到尸体、且已过弹出保护期才算;
      //  power 封顶防数值爆炸。语义: 棺材砸中"躺在地上的"尸体才致命)
      if ((cp.ejectGrace || 0) <= 0) {
        for (const [lx, ly] of [[-K.L / 2 + 0.05, -K.H / 2], [K.L / 2 - 0.05, -K.H / 2]]) {
          const P = coffinToWorld(w.coffin, lx, ly);
          if (U.dist(P.x, P.y, cp.x, cp.y) < B.r + 0.25) {
            const relV = Math.hypot(w.coffin.vx - cp.vx, w.coffin.vy - cp.vy);
            if (relV > 6 && w.coffin.vy < -3) { shatter(w, cp.x, cp.y, U.clamp(relV, 2, 10), 0); return; }
          }
        }
      }
      // 捡尸体: 抬棺人走到尸体旁 + 弯腰(按住撑) + 棺材就在附近; 捡的过程中这只手松开棺材
      const still = Math.abs(cp.vy) < 0.5 && Math.abs(cp.vx) < 0.8;
      let any = false;
      for (const car of w.carriers) {
        const nearCorpse = Math.abs(car.x - cp.x) < 0.95;
        const nearCoffin = Math.abs(w.coffin.x - cp.x) < 2.2;
        if (still && nearCorpse && car.grounded) {
          if (!car.bracing) { hint(w, "pick", "按住「蹲」(S/↓) 把尸体抬回棺材", 4); car.pickT = 0; car.lifting = false; continue; }
          if (!nearCoffin) { hint(w, "pickfar", "棺材离太远了 —— 让队友把棺材挪过来", 4); car.pickT = 0; car.lifting = false; continue; }
          any = true;
          car.lifting = true;
          car.pickT += dt;
          if (car.pickT > 0.55) {
            addDamage(w, 2.5, "scrape");
            emit(w, "grab", {});
            emit(w, "alert", { text: "把尸体抬回去了 (+2.5% 损耗)" });
            placeCorpseInside(w, 0);
            for (const k of w.carriers) { k.pickT = 0; k.lifting = false; }
            break;
          }
        } else { car.pickT = 0; car.lifting = false; }
      }
      if (!any) for (const car of w.carriers) if (car.lifting && cp.state === "free") { car.lifting = false; car.pickT = 0; }
    }
    if (cp.state !== "free") for (const car of w.carriers) { car.lifting = false; car.pickT = 0; }
    // shattered: 什么都不做
  }

  /* ---------- 碎片 ---------- */
  function updateFragments(w, dt) {
    const hf = w.hf;
    for (const f of w.fragments) {
      if (f.rest) continue;
      f.vy -= G * dt;
      f.x += f.vx * dt; f.y += f.vy * dt;
      f.a += f.va * dt;
      const gy = hf.at(f.x);
      if (f.y < gy + 0.05 && f.vy < 0) {
        f.y = gy + 0.05;
        if (Math.abs(f.vy) > 1.5) {
          f.vy = -f.vy * 0.3; f.vx *= 0.6; f.va *= 0.5;
          if (Math.abs(f.vy) > 2.5) emit(w, "squish", { power: 0.3 });
        } else {
          f.vy = 0; f.vx *= 0.85; f.va *= 0.8;
          if (Math.abs(f.vx) < 0.05) { f.rest = true; addDecal(w, f.x, 0.18); }
        }
      }
    }
  }

  /* ---------- 粒子/血液 ---------- */
  function updateParticles(w, dt) {
    const hf = w.hf;
    for (let i = w.particles.length - 1; i >= 0; i--) {
      const p = w.particles[i];
      p.t += dt;
      if (p.t > p.life) { w.particles.splice(i, 1); continue; }
      const g = p.type === "blood" ? G * 0.9 : (p.type === "splash" ? G * 0.7 : (p.type === "spark" ? -G * 0.08 : G * 0.15));
      p.vy -= g * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      const gy = hf.at(p.x);
      if (p.y < gy) {
        if (p.type === "blood") {
          if (Math.random() < 0.3) addDecal(w, p.x, 0.06 + Math.random() * 0.1);
          w.particles.splice(i, 1);
        } else { p.y = gy; p.vy = 0; p.vx *= 0.8; }
      }
    }
  }

  /* ---------- 抬棺人互斥 + 刚性棺长约束 + 步调拉扯 ---------- */
  function separateCarriers(w, dt) {
    const [a, b] = w.carriers;
    // 两人都正常握着棺材时, 棺长本身把两人隔开(最小 1.75m), 避免挤成一团顶脱手;
    // 救援/脱手/弯腰捡尸时放宽到 0.55m
    const bothHolding = a.slip <= 0 && b.slip <= 0 && !a.lifting && !b.lifting && w.corpse.state === "inside";
    const minD = bothHolding ? 1.75 : 0.55;
    const d = b.x - a.x;
    if (Math.abs(d) < minD) {
      const push = (minD - Math.abs(d)) / 2 * Math.sign(d || 1);
      a.x -= push; b.x += push;
      const va = a.vx, vb = b.vx;
      if ((d || 1) * (vb - va) < 0) { const m = (va + vb) / 2; a.vx = m; b.vx = m; }
      a.x = U.clamp(a.x, 0.4, w.hf.len - 0.4);
      b.x = U.clamp(b.x, 0.4, w.hf.len - 0.4);
    }
    // 刚性棺长约束: 两人抬一根棺材, 水平距离不可能拉开超过 ~2.7m
    // (棺长2.3 + 两端手臂余量; 即真实抬棺时握住棺头的站位)。
    // 位置约束保证收敛、永不死锁。
    const maxSep = 2.7;
    const sep = Math.abs(b.x - a.x);
    if (sep > maxSep) {
      const excess = (sep - maxSep) / 2;
      const dir = Math.sign(b.x - a.x) || 1;
      a.x += dir * excess; b.x -= dir * excess;
      // 抵消相互分离的速度分量(取平均)
      const va = a.vx, vb = b.vx;
      const rel = dir * (vb - va);
      if (rel > 0) {
        const m = (va + vb) / 2; a.vx = m; b.vx = m;
        // 步调不一致: 互相拽 → 两人都掉平衡(设 0.9 死区)
        if (rel > 0.9) {
          const drain = (rel - 0.9) * 0.35 * dt;
          a.balance = Math.max(0, a.balance - drain);
          b.balance = Math.max(0, b.balance - drain);
          if (rel > 1.2) hint(w, "desync", "步调不一致！两人在互相拽", 5);
        }
      }
      a.x = U.clamp(a.x, 0.4, w.hf.len - 0.4);
      b.x = U.clamp(b.x, 0.4, w.hf.len - 0.4);
    }
  }

  // 牵绳: 抬棺人不能离开自己那端把手太远(哪怕脱手, 人也守在棺材旁)
  // —— 修复"棺材卡在坑里、两人把它丢下自己走掉"的解耦 bug
  function leashCarriers(w) {
    const c = w.coffin;
    for (const car of w.carriers) {
      const P = coffinToWorld(c, car.side * K.handleX, K.handleY);
      const home = P.x + car.side * K.gripDx;
      const d = car.x - home;
      if (Math.abs(d) > C.leash) {
        car.x = home + Math.sign(d) * C.leash;
        if (Math.sign(car.vx) === Math.sign(d)) car.vx *= 0.3;
      }
    }
  }

  /* ---------- 风: 背景风 + 有预警的阵风 ---------- */
  function updateWind(w, dt) {
    if (!w.windScale) return;
    w.windT += dt;
    const t = w.windT, s = w.windScale;
    const base = Math.sin(t * 0.7) * Math.sin(t * 0.23) * 1.2 * s;
    const g = w.gust;
    let gv = 0;
    if (!g.warned && t > g.next - 1.3) {
      g.warned = true;
      w.gustWarn = 1.3;
      emit(w, "gustWarn", { dir: Math.sign(g.amp) });
      emit(w, "alert", { text: (g.amp < 0 ? "⟵" : "⟶") + " 狂风将至！按住「蹲」撑稳！" });
    }
    if (t >= g.next && t <= g.next + g.dur) {
      gv = g.amp * Math.sin(Math.PI * (t - g.next) / g.dur);
    } else if (t > g.next + g.dur) {
      g.next = t + 4.5 + Math.random() * 5;
      g.dur = 1.6 + Math.random() * 1.2;
      g.amp = (Math.random() < 0.6 ? -1 : 1) * (3.2 + Math.random() * 2.8) * s;
      g.warned = false;
    }
    if (w.gustWarn > 0) w.gustWarn -= dt;
    w.wind = base + gv;
  }

  /* ---------- 主步进 ---------- */
  function step(w, dt, inputs) {
    if (w.over) { // 结束后只演碎片/粒子
      updateFragments(w, dt); updateParticles(w, dt);
      w.shake = Math.max(0, w.shake - dt * 2);
      return;
    }
    w.time += dt;
    updateWind(w, dt);
    updateBridges(w, dt);
    updateCarrier(w, w.carriers[0], inputs.p1, dt);
    updateCarrier(w, w.carriers[1], inputs.p2, dt);
    separateCarriers(w, dt);
    updateCoffin(w, dt);
    leashCarriers(w);
    updateCorpse(w, dt);
    updateFragments(w, dt);
    updateParticles(w, dt);
    w.shake = Math.max(0, w.shake - dt * 1.8);

    // 余烬: 棺材在余烬上方时尸体被烤(开口棺材)
    if (w.corpse.state === "inside" || w.corpse.state === "hang") {
      if (w.hf.surfaceAt(w.coffin.x) === "ember") {
        w.burnAcc += 2.0 * dt;
        if (Math.random() < dt * 4) burst(w, w.coffin.x + (Math.random() - 0.5) * 2, w.hf.at(w.coffin.x) + 0.1, 1, "spark", 1.4);
      }
    }
    if (w.burnAcc >= 1) {
      const amt = Math.floor(w.burnAcc);
      w.burnAcc -= amt;
      addDamage(w, amt, "burn");
      hint(w, "burn", "尸体在冒烟！快离开余烬！", 4);
    }

    // 坠崖 → 回检查点
    if (w.pendingRespawn) {
      const why = w.pendingRespawn;
      w.pendingRespawn = null;
      respawn(w, why);
      if (w.over) return;
    }

    // 胜利判定: 棺材到达终点且尸体在棺内
    if (w.coffin.x > w.finishX && !w.won) {
      if (w.corpse.state === "inside" || w.corpse.state === "hang") {
        w.over = true; w.won = true;
        emit(w, "win", {});
      } else if (w.corpse.state === "free" || w.corpse.state === "shattered") {
        // 到终点但尸体不在 → 提示
        if (!w._nearWarn || w.time - w._nearWarn > 4) {
          w._nearWarn = w.time;
          emit(w, "alert", { text: "尸体还没抬回来！" });
        }
      }
    }
    // 检查点
    for (const cp of w.checkpoints) {
      if (!cp.done && w.carriers[0].x > cp.x && w.corpse.state === "inside") {
        cp.done = true;
        emit(w, "checkpoint", { x: cp.x });
      }
    }
  }

  return {
    create, step, shatter, emit, respawn, groundY, rescueLead, rescueHint,
    placeCorpseInside, coffinToWorld, worldToCoffinLocal,
    K, C, B, G, halfIntX, floorLocalY, rimLocalY,
  };
})();
if (typeof window !== "undefined") window.PHYS = PHYS;
