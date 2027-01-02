// 武器表：数据与行为参数。开火 / 弹药 / 换弹 / 命中逻辑在 match.js 里统一处理（本地玩家和人机共用）。
//
// 普通字段（每把武器都有）：
//   id        唯一标识（字符串）：存档、武器库、阵亡选枪、选枪切换都按它查找；同时对应 render/gun.js 的绘制分支与 BOUNDS / FLASH 表，新增武器需同步
//   name      显示名（武器库、阵亡选枪、HUD 大图旁）
//   short     短名（HUD 左下角两个武器槽位等窄位置）
//   slot      'primary' 主武器（按 1 或点主槽切到）| 'secondary' 副武器（按 2 或点副槽切到）；按 Q 在两个槽位之间切换当前激活槽
//   typeLabel 类型副标题（武器库卡片、悬停详情里的小标签，如「全自动步枪」）
//   desc      一句话定位 / 特点说明（武器库与悬停详情显示）
//   kind      弹道外观：'bullet' 普通曳光 | 'beam' 能量光束 | 'rocket' 火箭弹（带尾焰拖尾）| 'flame' 火焰 | 'cryo' 冰晶弹丸 | 'net' 刀片刺网弹
//   auto      true 按住连发（每隔 interval 秒一发）| false 单发（每次点击打一发，带预输入缓冲，冷却中点击不丢）
//   interval  两次开火的最小间隔（秒）；连发时即射速，UI 显示 60 / interval 发/分
//   damage    单发 / 单颗弹丸命中躯干的伤害（多弹丸武器为每颗伤害；爆头再乘 headshot；爆炸弹另有爆风伤害见 explode）
//   headshot  爆头伤害倍率：命中头部时伤害 ×该值（1 表示无加成）
//   pellets   一次开火同时射出的弹丸数（1 为单发；多颗时在扇形内铺开，每颗独立判定命中 / 爆头）
//   spread    散布（弧度）：单颗在 ±spread 内随机偏转；多颗在 ±spread 扇形内均匀排布再叠少量随机
//   speed     弹速（px/s）：子弹每帧沿方向移动 speed * dt，越快越难躲
//   range     最大飞行距离（px，按飞过的路程计，不是秒）；到程消失（带 explode 的到程爆炸）
//   knock     开火后坐强度：开火瞬间把人往瞄准反方向推（位移 = knock * 0.3，趴姿衰减 40%），枪身同时回弹；不作用于被击中的敌人
//   mag       弹夹容量（发）：打空后换弹，重生时两个槽位都补满
//   reload    换弹耗时（秒）：期间不能开火，切枪会打断换弹（已装填进度作废）
//   muzzle    枪口在模型横轴上的位置（未缩放的模型坐标，握把为原点、朝右为正）：决定子弹出生点、枪口火光位置，需与 render/gun.js 的模型一致
//   muzzleY   枪口在模型纵轴上的偏移（未缩放，负数向上）：同上，需与 render/gun.js 的模型一致
//   color     主题色（hex）：弹道 / 命中特效 / 武器库与 HUD 槽位的强调色
//   tracer    弹道描边配色（可选，仅普通曳光弹 / 能量束 / 冰晶弹丸用）：{ core 亮芯色, edge 暗描边色 }
//             亮芯沿用主题色（深色背景靠它 + 外发光看清），暗描边是同色系的深色（浅色背景靠它出轮廓），
//             未填时由 color 自动推导深色描边
//
// 特殊字段（可选，只有部分武器带；缺省即不触发对应机制）：
//   pierce    可额外穿透的敌人数量（穿透子弹不会消失，从命中点继续，每穿过一个敌人减 1）
//   explode   { radius 爆风半径, damage 中心爆风伤害, min 边缘伤害, selfMult 自伤倍率, knock 爆风击退 }；爆风伤害在 min~damage 间按距离衰减
//   heal      命中敌人时给自己回复的生命，不超过生命上限
//   slow      { amount 减速比例, time 持续秒数 }；重复命中取更强效果并刷新时长
//   burn      true = 命中敌人 / 落地的火焰接触敌人时挂上燃烧状态（每秒 1 点伤害，持续数秒，重复施加刷新时长）
//   gravity   子弹飞行中受到的重力加速度（px/s²，向下为正）：弹道下坠成抛物线，缺省 0 为直线弹道
//   net       { life 落地持续秒数, tick 结算间隔, damage 每次割伤, radius 半径, height 伤害区高度 }；弹丸命中朝上的地面时铺开一张刀片刺网
export const WEAPONS = [
  // ==================== 主武器 ====================
  {
    id: 'rifle',
    name: '突击步枪',
    short: '步枪',
    slot: 'primary',
    typeLabel: '全自动步枪',
    desc: '均衡可靠的全自动步枪，中距离万金油',
    kind: 'bullet',
    auto: true,
    interval: 0.11,
    damage: 9,
    headshot: 1.5,
    pellets: 1,
    spread: 0.045,
    speed: 4200,
    range: 1250,
    knock: 26,
    mag: 30,
    reload: 1.6,
    muzzle: 35,
    muzzleY: -0.5,
    color: '#5eead4',
    tracer: { core: '#5eead4', edge: '#0a4f48' },
  },
  {
    id: 'smg',
    name: '冲锋枪',
    short: '冲锋枪',
    slot: 'primary',
    typeLabel: '全自动冲锋枪',
    desc: '高射速、换弹快，近距离压制力强，远距离吃力',
    kind: 'bullet',
    auto: true,
    interval: 0.075,
    damage: 7,
    headshot: 1.4,
    pellets: 1,
    spread: 0.065,
    speed: 3900,
    range: 920,
    knock: 16,
    mag: 32,
    reload: 1.4,
    muzzle: 26,
    muzzleY: -1.4,
    color: '#7dd3fc',
    tracer: { core: '#7dd3fc', edge: '#0b4a78' },
  },
  {
    id: 'shotgun',
    name: '霰弹枪',
    short: '霰弹',
    slot: 'primary',
    typeLabel: '泵动霰弹枪',
    desc: '一次喷出 8 颗弹丸，贴脸爆发极高，击退强',
    kind: 'bullet',
    auto: false,
    interval: 0.72,
    damage: 7,
    headshot: 1.35,
    pellets: 8,
    spread: 0.17,
    speed: 3000,
    range: 520,
    knock: 150,
    mag: 6,
    reload: 2.1,
    muzzle: 36,
    muzzleY: -0.6,
    color: '#ffb86b',
    tracer: { core: '#ffb86b', edge: '#7a3a08' },
  },
  {
    id: 'lmg',
    name: '轻机枪',
    short: '机枪',
    slot: 'primary',
    typeLabel: '全自动机枪',
    desc: '80 发大弹箱持续火力，散布大、换弹慢',
    kind: 'bullet',
    auto: true,
    interval: 0.0909, // 660 发/分
    damage: 8,
    headshot: 1.4,
    pellets: 1,
    spread: 0.1,
    speed: 3900,
    range: 1400,
    knock: 22,
    mag: 80,
    reload: 3.6,
    muzzle: 45,
    muzzleY: -0.8,
    color: '#facc15',
    tracer: { core: '#facc15', edge: '#6d4a00' },
  },
  {
    id: 'sniper',
    name: '狙击步枪',
    short: '狙击',
    slot: 'primary',
    typeLabel: '栓动狙击枪',
    desc: '单发 80 伤害，爆头 140 一枪毙命，射程极远',
    kind: 'bullet',
    auto: false,
    interval: 1.15,
    damage: 80,
    headshot: 1.75,
    pellets: 1,
    spread: 0.004,
    speed: 6500,
    range: 2600,
    knock: 240,
    mag: 5,
    reload: 2.3,
    muzzle: 48,
    muzzleY: -1.5,
    color: '#8fb7ff',
    tracer: { core: '#8fb7ff', edge: '#173a7a' },
  },
  {
    id: 'railgun',
    name: '电磁轨道炮',
    short: '轨道炮',
    slot: 'primary',
    typeLabel: '穿透轨道炮',
    desc: '一束高速电磁弹可贯穿 3 个敌人，开火间隔长',
    kind: 'beam',
    auto: false,
    interval: 1.5,
    damage: 68,
    headshot: 1.5,
    pellets: 1,
    spread: 0.002,
    speed: 12000,
    range: 3200,
    knock: 200,
    mag: 4,
    reload: 2.7,
    muzzle: 52,
    muzzleY: -0.8,
    color: '#c084fc',
    tracer: { core: '#c084fc', edge: '#4a1a80' },
    pierce: 2,
  },
  {
    id: 'rocket',
    name: '火箭筒',
    short: '火箭筒',
    slot: 'primary',
    typeLabel: '爆炸火箭筒',
    desc: '火箭弹命中即爆炸，直击加爆风必杀、范围杀伤，可借爆风火箭跳',
    kind: 'rocket',
    auto: false,
    interval: 1.15,
    damage: 55,
    headshot: 1,
    pellets: 1,
    spread: 0.008,
    speed: 1500,
    range: 2400,
    knock: 180,
    mag: 2,
    reload: 2.5,
    muzzle: 44,
    muzzleY: -3.2,
    color: '#ff7a45',
    explode: { radius: 165, damage: 55, min: 14, selfMult: 0.35, knock: 560 },
  },
  {
    id: 'flamer',
    name: '烈焰喷射器',
    short: '喷火器',
    slot: 'primary',
    typeLabel: '近距离喷火器',
    desc: '喷射大片火焰，贴脸持续灼烧并点燃敌人（每秒 1 点），射程只有 300',
    kind: 'flame',
    auto: true,
    interval: 0.05,
    damage: 2.2,
    headshot: 1.05,
    pellets: 5,
    spread: 0.22,
    speed: 1250,
    range: 300,
    knock: 6,
    mag: 100,
    reload: 2.2,
    muzzle: 39,
    muzzleY: 0.2,
    color: '#ff9d3c',
    burn: true,
  },

  // ==================== 副武器 ====================
  {
    id: 'pistol',
    name: '手枪',
    short: '手枪',
    slot: 'secondary',
    typeLabel: '半自动手枪',
    desc: '精准可靠的副武器，爆头 2 倍伤害，换弹快',
    kind: 'bullet',
    auto: false,
    interval: 0.22,
    damage: 17,
    headshot: 2,
    pellets: 1,
    spread: 0.025,
    speed: 3900,
    range: 1000,
    knock: 50,
    mag: 12,
    reload: 1.25,
    muzzle: 20,
    muzzleY: -2.2,
    color: '#ffe08a',
    tracer: { core: '#ffe08a', edge: '#6b4500' },
  },
  {
    id: 'magnum',
    name: '重型左轮',
    short: '左轮',
    slot: 'secondary',
    typeLabel: '半自动左轮',
    desc: '手炮级左轮：36 伤害、爆头 2 倍、强击退，射速慢',
    kind: 'bullet',
    auto: false,
    interval: 0.5,
    damage: 36,
    headshot: 2,
    pellets: 1,
    spread: 0.02,
    speed: 4700,
    range: 1300,
    knock: 110,
    mag: 6,
    reload: 1.6,
    muzzle: 24,
    muzzleY: -2.4,
    color: '#ffb454',
    tracer: { core: '#ffb454', edge: '#7a3600' },
  },
  {
    id: 'pulse',
    name: '脉冲手枪',
    short: '脉冲',
    slot: 'secondary',
    typeLabel: '全自动手枪',
    desc: '全自动小口径脉冲手枪：按住连发、后坐小，适合中近距离补枪',
    kind: 'bullet',
    auto: true,
    interval: 0.085,
    damage: 6,
    headshot: 1.45,
    pellets: 1,
    spread: 0.075,
    speed: 3800,
    range: 800,
    knock: 8,
    mag: 20,
    reload: 1.3,
    muzzle: 24,
    muzzleY: -1.4,
    color: '#c4b5fd',
    tracer: { core: '#c4b5fd', edge: '#35267a' },
  },
  {
    id: 'leech',
    name: '噬能射线',
    short: '噬能',
    slot: 'secondary',
    typeLabel: '吸血能量束',
    desc: '持续能量束，每命中一次回复 2 点生命，越打越耐打',
    kind: 'beam',
    auto: true,
    interval: 0.15,
    damage: 5,
    headshot: 1.25,
    pellets: 1,
    spread: 0.02,
    speed: 8000,
    range: 1000,
    knock: 12,
    mag: 20,
    reload: 1.7,
    muzzle: 26,
    muzzleY: -1.6,
    color: '#7dffa8',
    tracer: { core: '#7dffa8', edge: '#0a5a2e' },
    heal: 3,
  },
  {
    id: 'cryo',
    name: '冰冻枪',
    short: '冰冻枪',
    slot: 'secondary',
    typeLabel: '减速冰枪',
    desc: '扇形冰晶弹丸，命中使敌人减速 40% 持续 1.5 秒',
    kind: 'cryo',
    auto: false,
    interval: 0.34,
    damage: 6,
    headshot: 1.05,
    pellets: 5,
    spread: 0.11,
    speed: 3200,
    range: 560,
    knock: 30,
    mag: 7,
    reload: 1.8,
    muzzle: 28,
    muzzleY: -0.8,
    color: '#8fe8ff',
    tracer: { core: '#8fe8ff', edge: '#0b4a63' },
    slow: { amount: 0.4, time: 1.5 },
  },
  {
    id: 'razornet',
    name: '刀片刺网',
    short: '刺网',
    slot: 'secondary',
    typeLabel: '刀片刺网发射器',
    desc: '抛射刀片刺网：直击 22 伤害；落在地面铺开 5 秒，踩中立刻并每 0.5 秒受 5 点割伤（自己也会中招）',
    kind: 'net',
    auto: false,
    interval: 0.55,
    damage: 22,
    headshot: 1.25,
    pellets: 1,
    spread: 0.012,
    speed: 800,
    gravity: 900, // 刀片刺网弹受重力下坠，弹道呈抛物线
    range: 2000,
    knock: 70,
    mag: 5,
    reload: 1.5,
    muzzle: 30,
    muzzleY: -1,
    color: '#ff6b81',
    // 落地刺网：持续 5 秒，同一张网对同一人 0.5 秒结算一次 5 点（首次碰到立刻结算）；相邻刺网合并刷新
    net: { life: 5, tick: 0.5, damage: 5, radius: 34, height: 30 },
  },
];

export const DEFAULT_PRIMARY = 'rifle';
export const DEFAULT_SECONDARY = 'pistol';

// 按主题色查弹道描边配色（子弹只带 color，网络同步也不必额外传字段）
const TRACER_BY_COLOR = new Map(WEAPONS.filter((w) => w.tracer).map((w) => [w.color, w.tracer]));

// 主题色 → 同色系深色（暗描边兜底）：压暗亮度并略微提高饱和度，保证在浅色背景上有清晰轮廓
function deepShade(hex) {
  const s = String(hex || '').replace('#', '');
  const full = s.length === 3 ? s[0] + s[0] + s[1] + s[1] + s[2] + s[2] : s;
  const r = parseInt(full.slice(0, 2), 16) || 255;
  const g = parseInt(full.slice(2, 4), 16) || 255;
  const b = parseInt(full.slice(4, 6), 16) || 255;
  const rr = Math.round(r * 0.22);
  const gg = Math.round(g * 0.22);
  const bb = Math.round(b * 0.22);
  const h = (n) => n.toString(16).padStart(2, '0');
  return `#${h(rr)}${h(gg)}${h(bb)}`;
}

export function tracerFor(color) {
  const hit = TRACER_BY_COLOR.get(color);
  if (hit) return hit;
  return { core: color || '#ffffff', edge: deepShade(color) };
}

const BY_ID = new Map(WEAPONS.map((w, i) => [w.id, i]));

// 按 id 取武器下标（找不到返回 fallback 下标）
export function weaponIndex(id, fallback = 0) {
  return BY_ID.has(id) ? BY_ID.get(id) : fallback;
}

export function getWeapon(id) {
  const i = weaponIndex(id, -1);
  return i >= 0 ? WEAPONS[i] : null;
}

export const PRIMARY_INDICES = WEAPONS.map((w, i) => (w.slot === 'primary' ? i : -1)).filter((i) => i >= 0);
export const SECONDARY_INDICES = WEAPONS.map((w, i) => (w.slot === 'secondary' ? i : -1)).filter((i) => i >= 0);
export const PRIMARY_IDS = PRIMARY_INDICES.map((i) => WEAPONS[i].id);
export const SECONDARY_IDS = SECONDARY_INDICES.map((i) => WEAPONS[i].id);

// 单发 / 单颗弹丸的即时数据（武器库、平衡测试用）：不含爆风的直接伤害 DPS 与含爆风的理论 DPS
export function weaponDps(w) {
  const direct = (w.damage * (w.pellets || 1)) / w.interval;
  const burst = direct + (w.explode ? w.explode.damage / w.interval : 0);
  // 持续输出：把一个弹夹打空 + 一次换弹算作一个周期
  const shots = Math.max(1, w.mag);
  const cycleTime = (shots - 1) * w.interval + w.reload;
  const sustain = ((w.damage * (w.pellets || 1) + (w.explode ? w.explode.damage : 0)) * shots) / cycleTime;
  return { direct, burst, sustain };
}

// 理论击杀时间（TTK，武器库展示用）：满血 100 点目标，从第一发命中到击杀的时间（首发 t=0，未计换弹 / 飞行时间）
// - 躯干：多弹丸按全部命中、火箭按直击 + 爆心爆风、刺网只算直击、喷火只算直接灼焰（不含后续燃烧 / 刺网持续割伤）
// - 爆头：全部命中头部（伤害 × 爆头倍率；爆头倍率为 1 的火箭不变）
export const TTK_TARGET_HP = 100; // 与 match.js 的 MAX_HP 一致
export function weaponTtk(w) {
  const pellets = w.pellets || 1;
  const shotBody = w.explode ? w.damage + w.explode.damage : w.damage * pellets;
  const shotHead = w.explode ? shotBody : shotBody * (w.headshot || 1);
  const shots = Math.max(1, Math.ceil(TTK_TARGET_HP / shotBody));
  const headShots = Math.max(1, Math.ceil(TTK_TARGET_HP / shotHead));
  const iv = w.interval || 0;
  return {
    body: (shots - 1) * iv, // 躯干击杀时间（秒）
    head: (headShots - 1) * iv, // 全部爆头击杀时间（秒）
    shots, // 躯干击杀所需发数
    headShots, // 全部爆头击杀所需发数
    shotBody, // 单发（全部弹丸 / 直击 + 爆风）躯干伤害
    shotHead, // 单发（全部弹丸 / 直击 + 爆风）爆头伤害
  };
}
