// 武器表：数据与行为参数。开火/弹药/换弹逻辑在 match.js 里统一处理（本地玩家和人机共用）
// muzzle / muzzleY：枪口相对握把（枪身绘制原点）的模型坐标（未缩放），需与 render/gun.js 的模型一致
export const WEAPONS = [
  {
    id: 'rifle',
    name: '突击步枪',
    short: '步枪',
    auto: true, // 按住连发
    interval: 0.11,
    damage: 9,
    headshot: 1.5, // 爆头倍率（命中头部的伤害倍率）
    pellets: 1,
    spread: 0.045, // 弧度
    speed: 4200, // 子弹速度 px/s
    range: 1250, // 最大飞行距离 px
    knock: 26, // 后坐/击退强度
    mag: 30, // 弹夹容量
    reload: 1.6, // 换弹耗时（秒）
    muzzle: 35,
    muzzleY: -0.5,
    color: '#5eead4',
  },
  {
    id: 'shotgun',
    name: '霰弹枪',
    short: '霰弹',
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
  },
  {
    id: 'pistol',
    name: '手枪',
    short: '手枪',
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
  },
  {
    id: 'sniper',
    name: '狙击枪',
    short: '狙击',
    auto: false,
    interval: 1.15,
    damage: 80,
    headshot: 1.75, // 80 × 1.75 = 140，满血一枪爆头击杀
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
  },
];
