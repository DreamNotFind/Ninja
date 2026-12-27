// 单人配置只保存在本机；多人对局使用独立的服务器规则。
// F2 打开面板，可开关各项增益、拖滑杆调倍率、选主副武器、套用预设；数据保存在本地 localStorage。
import { WEAPONS } from './weapons.js';

export const LAB_DEFAULTS = Object.freeze({
  guard: false,   // 锁定生命：免受伤害与减速
  ammo: false,    // 无限弹药：双槽满弹，免换弹
  jet: false,     // 无限喷气：喷气与翻滚不耗能
  steady: false,  // 精准射击：零散布，无枪械后坐
  auto: false,    // 全自动：长按左键，单发变连发
  target: false,  // 固定人机：原地停留，停止射击
  damage: 1,      // 伤害倍率
  rate: 1,        // 射速倍率
  speed: 1,       // 移速倍率
  jump: 1,        // 跳跃初速倍率
  botPrimary: -1, // 人机固定主武器下标；-1 表示每命随机
  botSecondary: -1, // 人机固定副武器下标；-1 表示每命随机
});

const LAB_KEY = 'ninja.offline.lab.v1';

export const LAB_SWITCHES = [
  ['guard', '锁定生命', '免受伤害与减速'],
  ['ammo', '无限弹药', '双槽满弹，免换弹'],
  ['jet', '无限喷气', '喷气与翻滚不耗能'],
  ['steady', '精准射击', '零散布，无枪械后坐'],
  ['auto', '全自动', '长按左键，单发变连发'],
  ['target', '固定人机', '原地停留，停止射击'],
];

export const LAB_SLIDERS = [
  ['damage', '伤害', 0.5, 10, 0.5],
  ['rate', '射速', 0.5, 4, 0.25],
  ['speed', '移速', 0.5, 2.5, 0.1],
  ['jump', '跳跃初速', 0.5, 2, 0.1],
];

export const LAB_PRESETS = [
  ['自由练习', { guard: true, ammo: true, jet: true }],
  ['定点试枪', { ammo: true, steady: true, target: true }],
  ['火力全开', { guard: true, ammo: true, jet: true, steady: true, auto: true, rate: 3, damage: 5 }],
];

// 当前生效的修改器状态（模块级单例，改动即写回 localStorage）
export const lab = { ...LAB_DEFAULTS };

function loadLab() {
  try {
    const s = JSON.parse(localStorage.getItem(LAB_KEY) || '{}');
    for (const [id] of LAB_SWITCHES) if (s[id] === true) lab[id] = true;
    for (const [id, , min, max] of LAB_SLIDERS) {
      if (Number.isFinite(s[id]) && s[id] >= min && s[id] <= max) lab[id] = s[id];
    }
    for (const [id, slot] of [['botPrimary', 'primary'], ['botSecondary', 'secondary']]) {
      const index = s[id];
      if (Number.isInteger(index) && WEAPONS[index]?.slot === slot) lab[id] = index;
    }
  } catch {
    /* 忽略损坏的本地存储 */
  }
}

export function saveLab() {
  try {
    localStorage.setItem(LAB_KEY, JSON.stringify(lab));
  } catch {
    /* 忽略 */
  }
}

// 修改器生效：把 lab 引用挂到单机主角上（联机玩家不会有 lab，服务器 headless 也不读它）
export function applyLabToHero(hero) {
  if (hero) hero.lab = lab;
}

// 生效项数量（用于面板摘要）
export function labActiveCount() {
  return Object.keys(LAB_DEFAULTS).filter((k) => LAB_DEFAULTS[k] !== lab[k]).length;
}

loadLab();
