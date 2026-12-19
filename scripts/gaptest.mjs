// 标定: 不同沟宽下 AI 双人能否通过(单人跳 / 合力跳)
import assert from "node:assert/strict";
import fs from "node:fs"; import vm from "node:vm"; import path from "node:path"; import { fileURLToPath } from "node:url";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ctx = { console, Math }; ctx.window = ctx; vm.createContext(ctx);
for (const f of ["util", "levels", "terrain", "physics", "ai"]) vm.runInContext(fs.readFileSync(`${root}/js/${f}.js`, "utf8"), ctx);
ctx.AUDIO = null;
const { TERRAIN, PHYS, AI } = vm.runInContext("({TERRAIN,PHYS,AI})", ctx);

{
  const hf = new TERRAIN.Heightfield().build([["flat", 32]], 1);
  const w = PHYS.create({ theme: "cliff", seed: 1, segs: [] }, hf);
  const [a,b] = w.carriers;
  const x = w.coffin.x;
  Object.assign(w.corpse, {state:"hang", hangAnchor:{x,y:w.coffin.y}});
  a.x=x-0.2; b.x=x+0.5;
  const tick=()=>PHYS.step(w,1/120,{p1:{dir:0},p2:{dir:0,brace:true}});
  tick();
  assert(a.grabTimer>0 && b.grabTimer===0);
  b.x=x; tick();
  assert(a.grabTimer>0 && b.grabTimer===0);
  a.x=x-2; tick();
  assert(a.grabTimer===0 && b.grabTimer>0);
  w.corpse.hangSlip=0; tick();
  assert.equal(w.corpse.state,"free");
  assert.equal(b.grabTimer,0);
  a.grabTimer=0.1;
  PHYS.respawn(w,"carrier");
  assert.equal(a.grabTimer,0);
}
for (const first of [0,1]) for (const delay of [0.27,0.28,0.29]) {
  const hf = new TERRAIN.Heightfield().build([["flat",32]],1);
  const w = PHYS.create({theme:"cliff",seed:1,segs:[]},hf);
  w.carriers[first].lastJump = 0;
  w.time = delay - 1/120;
  PHYS.step(w,1/120,{p1:{dir:0,jump:first===1},p2:{dir:0,jump:first===0}});
  assert.equal(w.events.some(e=>e.type==="superjump"),delay<PHYS.C.syncWin);
}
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
