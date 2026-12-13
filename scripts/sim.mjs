// 无头仿真评测台：在 Node 中加载游戏物理，用不同水平的"机器人玩家"跑全部关卡，
// 量化每关难度（胜率 / 完整度损失 / 用时 / 掉尸次数）。
// 用法：node scripts/sim.mjs [bot名...]   bot: naive | careful | skilled | all
import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ctx = { console, Math, performance: { now: () => 0 } };
ctx.window = ctx;
vm.createContext(ctx);
for (const f of ["util", "levels", "terrain", "physics", "ai"]) {
  const p = path.join(root, "js", f + ".js");
  if (!fs.existsSync(p)) continue;
  vm.runInContext(fs.readFileSync(p, "utf8"), ctx, { filename: p });
}
ctx.AUDIO = null;
const { U, LEVELS, TERRAIN, PHYS } = vm.runInContext("({U, LEVELS, TERRAIN, PHYS})", ctx);
const AI = vm.runInContext("typeof AI !== 'undefined' ? AI : null", ctx);

/* ---------- 机器人 ----------
 * naive  : 两人一直按右，遇墙就跳（"无脑莽"——好的设计里它应该经常失败）
 * careful: 用游戏内 AI 驱动双方（如果有 AI 模块），否则 naive + 撑
 */
function naiveBot(w) {
  const mk = (c) => {
    const ahead = w.hf.at(c.x + 0.7);
    return { dir: 1, jump: c.grounded && ahead - c.y > 0.32, brace: false };
  };
  return { p1: mk(w.carriers[0]), p2: mk(w.carriers[1]) };
}
// 双方都由 AI 控制（AI 为 P2 编写，这里镜像给 P1 用）
function makeAIBot() {
  if (!AI) return null;
  const s1 = AI.makeState(), s2 = AI.makeState();
  return (w, dt) => ({ p1: AI.input(w, 0, s1, dt), p2: AI.input(w, 1, s2, dt) });
}

function runLevel(idx, botName, seed) {
  const lv = LEVELS[idx];
  const hf = new TERRAIN.Heightfield().build(lv.segs, lv.seed);
  const w = PHYS.create(lv, hf);
  if (PHYS.setupLevel) PHYS.setupLevel(w, lv);
  let rs = seed >>> 0 || 1;
  const rand = () => { rs = (rs * 1664525 + 1013904223) >>> 0; return rs / 4294967296; };
  const oldRandom = Math.random;
  ctx.Math.random = rand; // 让物理里的随机可复现
  const dt = 1 / 120;
  const bot = botName === "naive" ? naiveBot : makeAIBot();
  let ejects = 0, hangs = 0, respawns = 0, maxA = 0;
  const T = 420;
  let t = 0;
  for (; t < T * 120; t++) {
    const inp = bot(w, dt);
    PHYS.step(w, dt, inp);
    for (const e of w.events) {
      if (e.type === "eject") ejects++;
      if (e.type === "alert" && /挂在/.test(e.text)) hangs++;
      if (e.type === "respawn") respawns++;
    }
    w.events.length = 0;
    maxA = Math.max(maxA, Math.abs(w.coffin.a));
    if (w.over) break;
  }
  ctx.Math.random = oldRandom;
  const prog = Math.min(1, w.coffin.x / w.finishX);
  return {
    id: lv.id, won: w.won, fail: w.over && !w.won ? w.failReason : (w.over ? "" : "timeout"),
    dmg: w.damage, time: w.time, prog, ejects, hangs, respawns, maxA,
  };
}

const bots = process.argv.slice(2).filter(a => !a.startsWith("--"));
const runs = Number((process.argv.find(a => a.startsWith("--runs=")) || "--runs=3").split("=")[1]);
const only = (process.argv.find(a => a.startsWith("--lv=")) || "").split("=")[1];
const list = bots.length ? bots : ["naive", "ai"];
for (const b of list) {
  if (b === "ai" && !AI) { console.log("(无 AI 模块，跳过 ai bot)"); continue; }
  console.log(`\n===== bot: ${b}  (每关 ${runs} 次) =====`);
  console.log("关  胜率   平均损失  平均用时  进度   掉尸  挂沿  重生  失败原因");
  let totWin = 0, totN = 0;
  const ids = only ? only.split(",").map(n => Number(n) - 1) : LEVELS.map((_, i) => i);
  for (const i of ids) {
    const rs = [];
    for (let k = 0; k < runs; k++) rs.push(runLevel(i, b, 1234 + k * 977));
    const win = rs.filter(r => r.won).length;
    totWin += win; totN += rs.length;
    const avg = (f) => rs.reduce((s, r) => s + f(r), 0) / rs.length;
    const reasons = [...new Set(rs.filter(r => !r.won).map(r => r.fail))].join(",");
    console.log(
      String(LEVELS[i].id).padStart(2), " ",
      `${win}/${rs.length}`.padEnd(5),
      avg(r => r.dmg).toFixed(1).padStart(7), "  ",
      avg(r => r.time).toFixed(0).padStart(6) + "s", " ",
      (avg(r => r.prog) * 100).toFixed(0).padStart(4) + "%", " ",
      avg(r => r.ejects).toFixed(1).padStart(4), " ",
      avg(r => r.hangs).toFixed(1).padStart(4), " ",
      avg(r => r.respawns).toFixed(1).padStart(4), "  ",
      reasons,
    );
  }
  console.log(`总胜率 ${totWin}/${totN}`);
}
