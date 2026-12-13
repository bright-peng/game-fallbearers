"use strict";
/* ================= 20 个关卡 =================
 * 每关 = 主题 + 路段序列(segs) + 天气(weather) + 阵风系数(wind) + 环境音配置。
 * segs 由 TERRAIN.Heightfield.build 消费：
 *   ["flat", len, surface?]
 *   ["slope", dy/dx, len, surface?]
 *   ["bumps", amp, wl, len, surface?]
 *   ["steps", n, rise, run, surface?]
 *   ["water", len, depth]        depth<=0.85 可趟水
 *   ["ledge", h, topLen]         垂直抬升(可跳上, |h|<=1.15)
 *   ["bridge", len, drop]        弹性木板桥(踩上会下沉晃动)
 *   ["rough", len, amp?]         有界碎石乱岗(默认 amp=0.22)
 *   ["gap", width, depth?]       真断崖/深沟(<=1.25 单人可跳, >=1.4 需合力跳)
 *   ["embers", len]              灼热余烬地(停留烫脚并烤糊尸体)
 */
const LEVELS = (() => {

  const L = [];
  const add = o => L.push(o);

  /* 1 墓园小径 —— 教学: 基础移动 + 小颠簸 + 按蹲端平 */
  add({ id: 1, name: "墓园小径", en: "Cemetery Path", theme: "cemetery", seed: 101,
    desc: "深夜的墓园。学会走路与端平棺材，别让尸体翻出来。",
    segs: [["flat", 14], ["bumps", 0.09, 3.2, 18], ["flat", 10], ["slope", 0.12, 10],
           ["bumps", 0.12, 2.8, 16], ["flat", 10], ["slope", -0.10, 10], ["flat", 10]],
    hint: "A/D 或 ◀▶ 移动，S/↓ 按住「蹲」可压低那端把棺材端平" });

  /* 2 清晨小镇 —— 矮墙与台阶 */
  add({ id: 2, name: "清晨小镇", en: "Morning Town", theme: "town", seed: 202,
    desc: "早市还没开。高坎走不过去，必须起跳。",
    segs: [["flat", 12], ["ledge", 0.48, 8], ["flat", 8], ["steps", 4, 0.32, 1.2, "stone"],
           ["flat", 10], ["bumps", 0.10, 2.5, 14], ["ledge", 0.56, 7], ["slope", -0.09, 8], ["flat", 10]],
    hint: "高坎走不过去 —— 按 W / ↑ 起跳，蹲着落地能缓冲" });

  /* 3 乡间土路 —— 连续明显起伏 */
  add({ id: 3, name: "乡间土路", en: "Country Road", theme: "country", seed: 303,
    desc: "起伏的土路最晃棺材了。不端平就会把尸体颠飞。",
    segs: [["flat", 10], ["bumps", 0.21, 3.3, 26], ["slope", 0.16, 12], ["bumps", 0.24, 2.9, 24],
           ["slope", -0.17, 12], ["bumps", 0.20, 3.6, 22], ["flat", 10]],
    hint: "颠簸会让尸体翻出棺沿 —— 高的那端按住「蹲」稳住" });

  /* 4 泥泞水沟 —— 趟水与泥地 + 小坎 */
  add({ id: 4, name: "泥泞水沟", en: "Muddy Ditch", theme: "swamp", seed: 404,
    desc: "雨后的水沟。泥地陷脚，深水减速，一快一慢最容易互相拽。",
    segs: [["flat", 10], ["water", 10, 0.55], ["flat", 6], ["ledge", 0.46, 6],
           ["slope", -0.10, 8], ["water", 12, 0.72], ["flat", 6], ["bumps", 0.13, 3, 16, "mud"], ["flat", 10]],
    hint: "水里走得慢，同步节奏别互相拽倒" });

  /* 5 黑森林 —— 树根、乱石与首次窄断沟 */
  add({ id: 5, name: "黑森林", en: "Dark Forest", theme: "forest", seed: 505,
    desc: "林间雾气重。树根乱石间藏着山沟，踩空可就掉下去了。",
    segs: [["flat", 12], ["slope", 0.16, 12], ["rough", 18, 0.20], ["flat", 8],
           ["gap", 0.85, 6], ["flat", 8], ["ledge", 0.45, 6],
           ["gap", 1.0, 6], ["flat", 8], ["bumps", 0.14, 2.8, 16], ["flat", 10]],
    hint: "前方出现断沟！跑到沟沿前及时起跳（踩空会回检查点并扣完整度）" });

  /* 6 爬坡上山 —— 连续陡坡 + 端平考验 */
  add({ id: 6, name: "爬坡上山", en: "The Climb", theme: "mountain", seed: 606,
    desc: "山高坡陡。上坡时前面的人按「蹲」，才不会把尸体从后面滑出去。",
    segs: [["flat", 10], ["slope", 0.30, 20], ["flat", 6], ["slope", 0.28, 16],
           ["bumps", 0.13, 3.0, 14], ["slope", 0.34, 18], ["flat", 6], ["slope", -0.18, 12], ["flat", 10]],
    hint: "上陡坡时前人按「蹲」(↑/S) 端平棺材，否则尸体滑出后沿" });

  /* 7 独木桥 —— 弹性晃桥 + 桥中断板缺口 */
  add({ id: 7, name: "独木桥", en: "The Plank Bridge", theme: "swamp", seed: 707,
    desc: "桥板踩上去又弯又晃，中间还缺了几块板。",
    segs: [["flat", 10], ["bridge", 12, 5], ["flat", 6],
           ["bridge", 8, 6], ["gap", 0.95, 6], ["bridge", 9, 6], ["flat", 7],
           ["bridge", 10, 6], ["gap", 1.05, 6], ["bridge", 8, 6], ["flat", 10]],
    hint: "桥面会随体重下沉弹跳，注意桥中断板缺口！" });

  /* 8 烈日沙漠 —— 软沙大沙丘 */
  add({ id: 8, name: "烈日沙漠", en: "Blazing Dunes", theme: "desert", seed: 808,
    desc: "沙丘又深又陡。爬上去容易，下坡别让尸体一头栽出去。",
    segs: [["flat", 10], ["bumps", 0.20, 5.5, 28, "sand"], ["slope", 0.18, 14, "sand"],
           ["slope", -0.22, 12, "sand"], ["bumps", 0.23, 4.8, 24, "sand"], ["flat", 8],
           ["bumps", 0.18, 6, 20, "sand"], ["flat", 10]],
    hint: "下沙坡时后面的人按「蹲」压低后沿" });

  /* 9 雪原小径 —— 湿滑 + 微风 + 雪沟 */
  add({ id: 9, name: "雪原小径", en: "Frozen Trail", theme: "snow", seed: 909, weather: "snow", wind: 0.45,
    desc: "雪面滑得像抹了油，风也开始往领子里灌。",
    segs: [["flat", 10], ["slope", 0.16, 14, "snow"], ["flat", 8, "snow"],
           ["gap", 1.0, 6], ["flat", 8, "snow"], ["slope", -0.18, 12, "snow"],
           ["bumps", 0.14, 3.4, 18, "snow"], ["slope", 0.22, 14, "snow"], ["flat", 10, "snow"]],
    hint: "雪地惯性大，提前松键减速；雪沟前别犹豫" });

  /* 10 老城台阶 —— 长石阶 + 平台断口 */
  add({ id: 10, name: "老城台阶", en: "Old Town Steps", theme: "town", seed: 1010,
    desc: "三百级石阶夹着塌陷的水渠。跳不好就得磕半天。",
    segs: [["flat", 12], ["steps", 7, 0.34, 1.25, "stone"], ["flat", 7],
           ["gap", 1.1, 6], ["flat", 8], ["steps", 8, 0.32, 1.2, "stone"],
           ["slope", -0.14, 10], ["ledge", 0.65, 6], ["steps", 5, 0.34, 1.25, "stone"], ["flat", 10]],
    hint: "一级一级跳着走更稳，注意平台断口" });

  /* 11 沼泽深处 —— 泥水 + 腐朽晃桥 + 烂泥沟 */
  add({ id: 11, name: "沼泽深处", en: "Deep Bog", theme: "swamp", seed: 1111,
    desc: "泥水齐膝，木桥腐朽，稍不留神就陷进去。",
    segs: [["flat", 10], ["water", 12, 0.65], ["flat", 6], ["bridge", 10, 5],
           ["gap", 1.0, 5], ["flat", 8], ["bumps", 0.14, 2.8, 16, "mud"],
           ["water", 12, 0.78], ["flat", 6], ["rough", 16, 0.20], ["flat", 10]],
    hint: "烂泥减速、晃桥打滑，互相配合别抢步" });

  /* 12 乱石岗 —— 高强度有界乱石 + 石沟 */
  add({ id: 12, name: "乱石岗", en: "Rockfield", theme: "rocks", seed: 1212,
    desc: "遍地尖石头，一脚高一脚低。棺材板可经不起几回猛颠。",
    segs: [["flat", 10], ["rough", 22, 0.24], ["flat", 7], ["gap", 1.05, 6],
           ["flat", 7], ["rough", 20, 0.25], ["slope", 0.18, 12], ["rough", 22, 0.24], ["flat", 10]],
    hint: "乱石区起伏剧烈，高侧按「蹲」吸收颠簸" });

  /* 13 午夜街道 —— 黑夜提灯 + 街沟 + 雨 */
  add({ id: 13, name: "午夜街道", en: "Midnight Streets", theme: "night", seed: 1313, weather: "rain", wind: 0.4,
    desc: "路灯一半亮一半灭，雨水冲开了井盖。",
    segs: [["flat", 12], ["ledge", 0.55, 7], ["bumps", 0.12, 2.6, 14], ["flat", 7],
           ["gap", 1.05, 6], ["flat", 8], ["steps", 5, 0.32, 1.15, "stone"], ["flat", 7],
           ["gap", 1.15, 6], ["flat", 7], ["ledge", 0.5, 7], ["flat", 10]],
    hint: "天黑雨滑，看清提灯光圈里的断沟" });

  /* 14 暴风雨夜 —— 狂风阵风预警核心关 */
  add({ id: 14, name: "暴风雨夜", en: "Tempest", theme: "storm", seed: 1414, weather: "rain", wind: 1.15,
    desc: "狂风一阵接一阵地扑过来，不按「蹲」就会被连人带棺掀翻。",
    segs: [["flat", 12], ["bumps", 0.15, 3.0, 20], ["slope", 0.20, 14], ["flat", 7],
           ["bridge", 12, 6], ["flat", 7], ["gap", 1.05, 6], ["flat", 8],
           ["bumps", 0.16, 2.8, 18], ["water", 10, 0.55], ["flat", 10]],
    hint: "听到风啸并出现箭头预警时，立刻按住「蹲」(S/↓) 撑稳！" });

  /* 15 悬崖窄道 —— 宽断崖合力跳专项考验 */
  add({ id: 15, name: "悬崖窄道", en: "Cliff Road", theme: "cliff", seed: 1515, wind: 0.55,
    desc: "一脚踩空就是万丈深渊。宽崖必须两人前后脚「合力跳」才过得去。",
    segs: [["flat", 12], ["ledge", 0.75, 6], ["gap", 1.1, 8], ["flat", 8],
           ["ledge", -0.55, 8], ["gap", 1.38, 9], ["flat", 9],
           ["bridge", 10, 9], ["flat", 8], ["gap", 1.42, 9], ["flat", 8],
           ["ledge", 0.85, 6], ["gap", 1.15, 8], ["flat", 10]],
    hint: "宽断崖单人跳不过！两人在 0.28 秒内先后起跳触发「合力跳」" });

  /* 16 冰湖 —— 极滑冰面 + 冰裂缝 + 寒风 */
  add({ id: 16, name: "冰湖", en: "Ice Lake", theme: "ice", seed: 1616, weather: "snow", wind: 0.75,
    desc: "湖面滑得站不住脚，还裂开几道冰缝。",
    segs: [["flat", 12], ["slope", -0.08, 8, "ice"], ["flat", 20, "ice"],
           ["gap", 1.0, 7], ["flat", 12, "ice"], ["bumps", 0.11, 4.2, 18, "ice"],
           ["flat", 10, "ice"], ["gap", 1.15, 7], ["flat", 10, "ice"],
           ["slope", 0.09, 10, "ice"], ["flat", 10]],
    hint: "冰面刹车极慢！起跳和停步都要提前留距离" });

  /* 17 矿井隧道 —— 全黑 + 乱石 + 断轨矿坑 */
  add({ id: 17, name: "矿井隧道", en: "The Mineshaft", theme: "tunnel", seed: 1717,
    desc: "头顶木架吱呀作响，黑暗里全是塌方与矿坑。",
    segs: [["flat", 10], ["rough", 18, 0.23], ["slope", 0.16, 12], ["flat", 7],
           ["gap", 1.1, 7], ["flat", 8], ["bridge", 10, 7], ["rough", 16, 0.24],
           ["flat", 8], ["gap", 1.40, 7], ["flat", 8], ["slope", -0.12, 10], ["flat", 10]],
    hint: "洞里视野窄，窄坑单跳、宽坑合力跳" });

  /* 18 焦土废墟 —— 灼热余烬专项考验 */
  add({ id: 18, name: "焦土废墟", en: "Scorched Earth", theme: "scorched", seed: 1818, weather: "ash", wind: 0.5,
    desc: "地上还在冒火星。停在余烬上不光烫脚，还会把尸体烤糊！",
    segs: [["flat", 10], ["embers", 9], ["flat", 6], ["ledge", 0.55, 6],
           ["rough", 18, 0.22], ["flat", 7], ["gap", 1.1, 6], ["flat", 7],
           ["embers", 11], ["flat", 9], ["gap", 1.40, 6], ["flat", 8], ["embers", 8], ["flat", 10]],
    hint: "余烬地面别停步！一口气冲过去" });

  /* 19 废弃公路 —— 高架断桥 + 路障 */
  add({ id: 19, name: "废弃公路", en: "Dead Highway", theme: "highway", seed: 1919, wind: 0.60,
    desc: "塌了一半的高架公路。断桥、路障、乱石接连不断。",
    segs: [["flat", 14], ["bumps", 0.10, 6.5, 22], ["bridge", 12, 7], ["gap", 1.15, 7],
           ["bridge", 10, 7], ["flat", 8], ["ledge", 0.55, 7], ["rough", 16, 0.23],
           ["flat", 8], ["gap", 1.38, 7], ["flat", 8], ["slope", 0.14, 12], ["flat", 10]],
    hint: "注意高架断桥缺口，宽口用合力跳" });

  /* 20 终点送葬 —— 终极综合大考 */
  add({ id: 20, name: "终点送葬", en: "The Last Rites", theme: "hell", seed: 2020, weather: "ash", wind: 0.85,
    desc: "最后一程。陡坡、断桥、石阶、余烬、狂风与宽崖齐上，教堂就在山那边。",
    segs: [["flat", 10], ["slope", 0.28, 14], ["rough", 16, 0.24], ["flat", 7],
           ["bridge", 10, 8], ["gap", 1.05, 8], ["bridge", 8, 8], ["flat", 7],
           ["steps", 5, 0.30, 1.15, "stone"], ["embers", 9], ["flat", 10],
           ["gap", 1.38, 9], ["flat", 8], ["slope", 0.22, 12], ["ledge", 0.65, 7],
           ["flat", 7], ["gap", 1.42, 9], ["flat", 8], ["slope", -0.16, 10], ["flat", 10]],
    hint: "最终关 —— 稳住重心、迎风下蹲、合力跨崖，愿尸体与你同在" });

  // 补全：终点平台
  for (const lv of L) lv.segs.push(["flat", 14]);

  return L;
})();
if (typeof window !== "undefined") window.LEVELS = LEVELS;
