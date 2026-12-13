// 标定: 不同沟宽下 AI 双人能否通过(单人跳 / 合力跳)
import fs from "node:fs"; import vm from "node:vm"; import path from "node:path"; import { fileURLToPath } from "node:url";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ctx = { console, Math }; ctx.window = ctx; vm.createContext(ctx);
for (const f of ["util", "levels", "terrain", "physics", "ai"]) vm.runInContext(fs.readFileSync(`${root}/js/${f}.js`, "utf8"), ctx);
ctx.AUDIO = null;
const { TERRAIN, PHYS, AI } = vm.runInContext("({TERRAIN,PHYS,AI})", ctx);

for (const gw of [0.75, 1.0, 1.25, 1.5, 1.75, 2.0, 2.25, 2.5]) {
  const hf = new TERRAIN.Heightfield().build([["flat", 12], ["gap", gw, 7], ["flat", 20]], 1);
  const w = PHYS.create({ theme: "cliff", seed: 1, segs: [] }, hf);
  const s1 = AI.makeState(), s2 = AI.makeState();
  let resp = 0, sj = 0;
  for (let t = 0; t < 120 * 25; t++) {
    PHYS.step(w, 1 / 120, { p1: AI.input(w, 0, s1, 1 / 120), p2: AI.input(w, 1, s2, 1 / 120) });
    for (const e of w.events) { if (e.type === "respawn") resp++; if (e.type === "superjump") sj++; }
    w.events.length = 0;
    if (w.carriers[0].x > 12 + gw + 3 || w.over) break;
  }
  console.log(`gap ${gw}: rearX=${w.carriers[0].x.toFixed(1)} resp=${resp} superjumps=${sj} dmg=${w.damage.toFixed(1)} corpse=${w.corpse.state} t=${w.time.toFixed(1)}`);
}
