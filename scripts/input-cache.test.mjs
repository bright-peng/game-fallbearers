import {test} from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
const root = new URL("../", import.meta.url);
function inputEnv(){
  const target=()=>{const listeners={}; return {addEventListener(k,f){(listeners[k]??=[]).push(f)},fire(type,props={}){const e={type,preventDefault(){},...props};for(const f of listeners[type]??[])f(e)}}};
  const keys=target(),touch=Object.fromEntries(["p1j","p2j","p1l","p1r"].map(k=>{const t=target();t.dataset={k};const cls=new Set();t.classList={add:v=>cls.add(v),remove:v=>cls.delete(v),contains:v=>cls.has(v)};return[k,t]}));
  const ctx={window:keys,U:{clamp:(v,a,b)=>Math.min(b,Math.max(a,v))},document:{querySelectorAll:s=>Object.values(touch).filter(el=>s===".tbtn"||el.classList.contains("active"))}};
  ctx.GAME=keys.GAME={state:"playing",onKey(){}};
  vm.runInNewContext(fs.readFileSync(new URL("js/input.js",root),"utf8"),ctx);
  keys.INPUT.init(); return {keys,touch,read:keys.INPUT.read,reset:keys.INPUT.reset};
}
test("short keyboard taps survive one physics read only for their own player",()=>{const {keys,read}=inputEnv();keys.fire("keydown",{code:"KeyW"});keys.fire("keyup",{code:"KeyW"});assert.equal(read(false).p1.jump,true);assert.equal(read(false).p1.jump,false);keys.fire("keydown",{code:"ArrowUp"});keys.fire("keyup",{code:"ArrowUp"});assert.equal(read(true).p1.jump,true);assert.equal(read(true).p1.jump,false)});
test("simultaneous touches survive release; interrupted controls are cleared",()=>{const {touch,read,keys,reset}=inputEnv();for(const el of [touch.p1j,touch.p2j]){el.fire("touchstart");el.fire("touchend")}const first=read(false);assert(first.p1.jump&&first.p2.jump);assert(!read(false).p1.jump);touch.p1j.fire("touchstart");touch.p1j.fire("touchcancel");assert(!read(false).p1.jump);keys.fire("keydown",{code:"KeyW"});touch.p1l.fire("touchstart");keys.fire("blur");assert.equal(read(false).p1.dir,0);assert(!read(false).p1.jump);keys.fire("keydown",{code:"KeyW",repeat:true});assert(!read(false).p1.jump);touch.p2j.fire("touchstart");reset();assert(!read(false).p2.jump)});
test("holding and independent input sources preserve the existing behaviour",()=>{const {keys,touch,read}=inputEnv();keys.fire("keydown",{code:"KeyW"});assert(read(false).p1.jump);assert(read(false).p1.jump);touch.p1j.fire("touchstart");touch.p1j.fire("touchcancel");assert(read(false).p1.jump);keys.fire("keyup",{code:"KeyW"});assert(!read(false).p1.jump);touch.p1r.fire("touchstart");touch.p1r.fire("touchend",{targetTouches:[{}]});assert.equal(read(false).p1.dir,1);touch.p1r.fire("touchend",{targetTouches:[]});assert.equal(read(false).p1.dir,0)});
function swEnv() {
 const origin="https://test.example",scope=origin+"/game-fallbearers/",events={},contents=new Map(),stores=new Set(["unrelated-game","fallbearers:/demo/:v1","fallbearers-v3"]);
 const caches={keys:async()=>[...stores],delete:async k=>stores.delete(k),open:async k=>{stores.add(k);return {addAll:async arr=>arr.forEach(p=>contents.set(new URL(p,scope).href,{body:p})),match:async key=>contents.get(key),put:async(k,r)=>contents.set(k,r)}}};
 let fetchLive=async()=>{throw Error("offline")};const self={registration:{scope},clients:{claim(){}},skipWaiting(){},addEventListener:(k,f)=>events[k]=f};
 vm.runInNewContext(fs.readFileSync(new URL("sw.js",root),"utf8"),{self,caches,URL,fetch:r=>fetchLive(r)});
 async function invoke(k,request){let answer;const ps=[];events[k]({request,waitUntil:p=>ps.push(p),respondWith:p=>{answer=p}});const out=await answer;await Promise.all(ps);return out}
 return {invoke,stores,contents,scope,setNet:f=>fetchLive=f};
}
test("PWA upgrade preserves sibling projects and isolates offline asset lookups",async()=>{const {invoke,stores,contents,scope}=swEnv();await invoke("install");await invoke("activate");assert(stores.has("unrelated-game"));assert(stores.has("fallbearers:/demo/:v1"));assert(!stores.has("fallbearers-v3"));assert.equal((await invoke("fetch",{method:"GET",url:scope+"?shared=1"})).body,"./");assert.equal((await invoke("fetch",{method:"GET",url:scope+"js/input.js"})).body,"./js/input.js");assert.equal(await invoke("fetch",{method:"GET",url:scope+"missing.js"}),undefined);assert.equal(await invoke("fetch",{method:"GET",url:scope+"../cube-lab/index.html"}),undefined);contents.delete(scope+"js/input.js");await assert.rejects(invoke("fetch",{method:"GET",url:scope+"js/input.js"}),/offline/)});
