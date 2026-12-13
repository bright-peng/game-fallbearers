"use strict";
/* ================= 程序化音频 =================
 * 全部用 WebAudio 合成，零素材：风声/脚步/木头吱呀/闷响/碎裂/心跳/暗色氛围音乐。
 */
const AUDIO = (() => {
  let ctx = null, master = null, comp = null;
  let ambGain = null, musicGain = null, sfxGain = null;
  let noiseBuf = null;
  let windSrc = null, windFilter = null, windLfo = null;
  let droneOscs = [];
  let started = false;
  let lastStep = 0, lastCreak = 0, lastHeart = 0;

  function ensure() {
    if (ctx) { if (ctx.state === "suspended") ctx.resume(); return true; }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      ctx = new AC();
      comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -18; comp.ratio.value = 6;
      master = ctx.createGain(); master.gain.value = 0.8;
      ambGain = ctx.createGain(); ambGain.gain.value = 0.5;
      musicGain = ctx.createGain(); musicGain.gain.value = 0.4;
      sfxGain = ctx.createGain(); sfxGain.gain.value = 0.9;
      ambGain.connect(master); musicGain.connect(master); sfxGain.connect(master);
      master.connect(comp); comp.connect(ctx.destination);
      // 噪声 buffer (2秒白噪)
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      return true;
    } catch (e) { return false; }
  }

  function noise(dur, filterType, f0, f1, gain, dest) {
    if (!ctx) return;
    const src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
    const flt = ctx.createBiquadFilter(); flt.type = filterType;
    const g = ctx.createGain();
    const t = ctx.currentTime;
    flt.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) flt.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t + dur);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(flt); flt.connect(g); g.connect(dest || sfxGain);
    src.start(t); src.stop(t + dur + 0.05);
  }

  function tone(type, f0, f1, dur, gain, dest, attack) {
    if (!ctx) return;
    const o = ctx.createOscillator(); o.type = type;
    const g = ctx.createGain();
    const t = ctx.currentTime;
    o.frequency.setValueAtTime(f0, t);
    if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const a = attack || 0.005;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(dest || sfxGain);
    o.start(t); o.stop(t + dur + 0.05);
  }

  /* ---------- 环境层 ---------- */
  const AMBIENT = {
    cemetery: { wind: [220, 0.05], drone: 55, extra: "crow" },
    town:     { wind: [320, 0.03], drone: 65, extra: "bell" },
    country:  { wind: [400, 0.04], drone: 58, extra: "bird" },
    swamp:    { wind: [180, 0.05], drone: 49, extra: "drip" },
    forest:   { wind: [300, 0.045], drone: 55, extra: "owl" },
    mountain: { wind: [600, 0.07], drone: 62, extra: "bird" },
    desert:   { wind: [500, 0.06], drone: 70, extra: "bird" },
    snow:     { wind: [700, 0.08], drone: 58, extra: "owl" },
    rocks:    { wind: [450, 0.05], drone: 55, extra: "drip" },
    night:    { wind: [260, 0.05], drone: 52, extra: "crow" },
    storm:    { wind: [900, 0.12], drone: 46, extra: "thunder" },
    cliff:    { wind: [800, 0.1], drone: 60, extra: "bird" },
    ice:      { wind: [750, 0.09], drone: 57, extra: "drip" },
    tunnel:   { wind: [150, 0.04], drone: 44, extra: "drip" },
    scorched: { wind: [380, 0.06], drone: 50, extra: "fire" },
    highway:  { wind: [550, 0.06], drone: 63, extra: "bird" },
    hell:     { wind: [650, 0.09], drone: 41, extra: "fire" },
  };

  function startAmbient(theme) {
    if (!ensure()) return;
    stopAmbient();
    const cfg = AMBIENT[theme] || AMBIENT.cemetery;
    // 风: 循环噪声 + 带通 + LFO
    windSrc = ctx.createBufferSource(); windSrc.buffer = noiseBuf; windSrc.loop = true;
    windFilter = ctx.createBiquadFilter(); windFilter.type = "bandpass";
    windFilter.frequency.value = cfg.wind[0]; windFilter.Q.value = 0.6;
    const wg = ctx.createGain(); wg.gain.value = cfg.wind[1];
    windLfo = ctx.createOscillator(); windLfo.frequency.value = 0.13;
    const lfoG = ctx.createGain(); lfoG.gain.value = cfg.wind[0] * 0.4;
    windLfo.connect(lfoG); lfoG.connect(windFilter.frequency);
    windSrc.connect(windFilter); windFilter.connect(wg); wg.connect(ambGain);
    windSrc.start(); windLfo.start();
    // 低音氛围 drone (暗色)
    const base = cfg.drone;
    [[base, "sine", 0.16], [base * 1.5, "sine", 0.07], [base * 2.02, "triangle", 0.03]].forEach(([f, t, g]) => {
      const o = ctx.createOscillator(); o.type = t; o.frequency.value = f;
      const og = ctx.createGain(); og.gain.value = g;
      const lfo = ctx.createOscillator(); lfo.frequency.value = 0.05 + Math.random() * 0.08;
      const lg = ctx.createGain(); lg.gain.value = g * 0.5;
      lfo.connect(lg); lg.connect(og.gain);
      o.connect(og); og.connect(musicGain);
      o.start(); lfo.start();
      droneOscs.push(o, lfo);
    });
    started = true;
    scheduleExtra(cfg.extra);
  }

  let extraTimer = null;
  function scheduleExtra(kind) {
    if (extraTimer) clearTimeout(extraTimer);
    const loop = () => {
      if (!ctx) return;
      switch (kind) {
        case "crow": tone("sawtooth", 620, 380, 0.28, 0.05, ambGain, 0.02);
          setTimeout(() => tone("sawtooth", 560, 340, 0.22, 0.04, ambGain, 0.02), 320); break;
        case "owl": tone("sine", 380, 360, 0.5, 0.05, ambGain, 0.08);
          setTimeout(() => tone("sine", 340, 320, 0.6, 0.045, ambGain, 0.08), 700); break;
        case "bird": tone("sine", 2400, 3200, 0.09, 0.03, ambGain);
          setTimeout(() => tone("sine", 2600, 3400, 0.07, 0.025, ambGain), 150); break;
        case "drip": tone("sine", 1200, 500, 0.12, 0.05, ambGain); break;
        case "bell": tone("sine", 660, 655, 1.6, 0.05, ambGain, 0.01);
          tone("sine", 1320, 1310, 0.9, 0.02, ambGain, 0.01); break;
        case "thunder": noise(1.4, "lowpass", 300, 60, 0.16, ambGain); break;
        case "fire": noise(0.8, "bandpass", 900, 500, 0.03, ambGain); break;
      }
      extraTimer = setTimeout(loop, 3000 + Math.random() * 7000);
    };
    extraTimer = setTimeout(loop, 2000 + Math.random() * 3000);
  }

  function stopAmbient() {
    if (extraTimer) { clearTimeout(extraTimer); extraTimer = null; }
    try { if (windSrc) windSrc.stop(); if (windLfo) windLfo.stop(); } catch (e) {}
    windSrc = null; windLfo = null;
    droneOscs.forEach(o => { try { o.stop(); } catch (e) {} });
    droneOscs = [];
    started = false;
  }

  /* ---------- 音效 ---------- */
  const SFX = {
    step(surface, vol) {
      if (!ctx) return;
      const now = ctx.currentTime;
      if (now - lastStep < 0.09) return;
      lastStep = now;
      vol = vol === undefined ? 1 : vol;
      switch (surface) {
        case "snow": noise(0.12, "highpass", 900, 1400, 0.1 * vol); break;
        case "ice": tone("sine", 300, 200, 0.06, 0.05 * vol); break;
        case "mud": noise(0.16, "lowpass", 500, 200, 0.14 * vol); break;
        case "water": noise(0.3, "bandpass", 1200, 400, 0.16 * vol); break;
        case "gravel": noise(0.09, "highpass", 1500, 2500, 0.08 * vol); break;
        case "wood": tone("sine", 180, 120, 0.08, 0.1 * vol); noise(0.05, "bandpass", 800, 600, 0.05 * vol); break;
        case "sand": noise(0.14, "lowpass", 700, 400, 0.08 * vol); break;
        case "ember": noise(0.08, "bandpass", 1800, 900, 0.1 * vol); break;
        default: noise(0.08, "lowpass", 900, 500, 0.09 * vol); // dirt
      }
    },
    creak(intensity) { // 木头吱呀
      if (!ctx) return;
      const now = ctx.currentTime;
      if (now - lastCreak < 0.25) return;
      lastCreak = now;
      const f = 90 + Math.random() * 60;
      tone("sawtooth", f, f * (0.7 + Math.random() * 0.5), 0.3 + intensity * 0.3,
        0.03 + intensity * 0.05, sfxGain, 0.06);
      noise(0.2, "bandpass", 400, 250, 0.02 + intensity * 0.03);
    },
    thud(power) { // 棺材撞地/落地
      if (!ctx) return;
      const p = U.clamp(power, 0.2, 1);
      tone("sine", 90, 38, 0.25, 0.3 * p);
      noise(0.12, "lowpass", 400, 120, 0.2 * p);
    },
    land(power) {
      if (!ctx) return;
      tone("sine", 120, 50, 0.15, 0.2 * U.clamp(power, 0.2, 1));
      noise(0.08, "lowpass", 600, 200, 0.12 * power);
    },
    jump() { if (ctx) { tone("sine", 200, 340, 0.12, 0.06); noise(0.08, "highpass", 1200, 2000, 0.04); } },
    superJump() {
      if (!ctx) return;
      tone("sine", 220, 520, 0.22, 0.1);
      noise(0.25, "bandpass", 800, 2400, 0.08);
    },
    squish(power) { // 尸体砸地/碎裂
      if (!ctx) return;
      const p = U.clamp(power, 0.3, 1);
      noise(0.25, "lowpass", 800, 150, 0.3 * p);
      tone("sine", 140, 45, 0.2, 0.25 * p);
      setTimeout(() => noise(0.15, "bandpass", 500, 200, 0.15 * p), 40);
    },
    boneCrack() {
      if (!ctx) return;
      for (let i = 0; i < 3; i++)
        setTimeout(() => { noise(0.05, "highpass", 2000, 3000, 0.12); tone("square", 300 + Math.random() * 200, 100, 0.05, 0.05); }, i * 45);
    },
    splat() { if (ctx) { noise(0.3, "lowpass", 600, 100, 0.25); tone("sine", 100, 40, 0.25, 0.2); } },
    grab() { if (ctx) { noise(0.1, "bandpass", 600, 900, 0.08); tone("sine", 240, 320, 0.1, 0.05); } },
    splash() { if (ctx) noise(0.35, "bandpass", 1000, 300, 0.14); },
    stagger() { if (ctx) { tone("sawtooth", 160, 70, 0.3, 0.08); noise(0.2, "lowpass", 500, 200, 0.1); } },
    heartbeat(strong) {
      if (!ctx) return;
      const now = ctx.currentTime;
      if (now - lastHeart < 0.18) return;
      lastHeart = now;
      tone("sine", 65, 40, 0.1, strong ? 0.3 : 0.2);
      setTimeout(() => tone("sine", 55, 35, 0.09, strong ? 0.22 : 0.13), 140);
    },
    win() {
      if (!ctx) return;
      [220, 262, 330, 440].forEach((f, i) =>
        setTimeout(() => tone("triangle", f, f, 0.4, 0.12, sfxGain, 0.02), i * 160));
    },
    fail() {
      if (!ctx) return;
      [330, 277, 220, 165].forEach((f, i) =>
        setTimeout(() => tone("sawtooth", f, f * 0.97, 0.5, 0.09, sfxGain, 0.02), i * 200));
      setTimeout(() => SFX.splat(), 500);
    },
    ui() { if (ctx) tone("sine", 500, 420, 0.06, 0.06); },
    checkpoint() { if (ctx) { tone("triangle", 392, 392, 0.15, 0.08); setTimeout(() => tone("triangle", 523, 523, 0.2, 0.08), 130); } },
    gust() { if (ctx) { noise(0.75, "bandpass", 260, 780, 0.16); tone("sine", 140, 210, 0.5, 0.05); } },
    sizzle() { if (ctx) noise(0.18, "highpass", 2600, 1800, 0.09); },
    fallPit() { if (ctx) { tone("sawtooth", 320, 85, 0.45, 0.12); noise(0.35, "lowpass", 600, 150, 0.12); } },
  };

  return {
    ensure, startAmbient, stopAmbient,
    get ready() { return started; },
    sfx: SFX,
    setMusicVolume(v) { if (musicGain) musicGain.gain.value = v; },
    suspend() { if (ctx && ctx.state === "running") ctx.suspend(); },
    resume() { if (ctx && ctx.state === "suspended") ctx.resume(); },
  };
})();
if (typeof window !== "undefined") window.AUDIO = AUDIO;