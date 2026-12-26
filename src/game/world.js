// 场景/地图数据。坐标：原点左上，x 向右，y 向下；矩形用左上角 + 宽高表示。
// 之后做联机时，这张地图定义可以原样放上服务端做权威碰撞。

export const WORLD_W = 3600;
export const WORLD_H = 1600;

export const SPAWN = { x: 1800, y: 1240 };

// 重生点候选（地面中央 / 左塔顶 / 右塔顶 / 顶部中央平台）
export const SPAWN_POINTS = [
  { x: 1800, y: 1240 },
  { x: 500, y: 880 },
  { x: 3160, y: 860 },
  { x: 1800, y: 560 },
];

// 人机初始位置（左塔顶，会自己跳下来接近玩家，给玩家一点开局缓冲）
export const BOT_SPAWN = { x: 520, y: 880 };

// kind 说明（全部为实体，四面都不能穿透，板子也不能从下方穿上去）：
//   ground —— 地面
//   block  —— 塔楼/建筑
//   crate  —— 箱子
//   plat   —— 悬空板子（薄平台，实心；想上去得靠喷气背包绕到板子上方，或者从相邻路线跳过去）
export const SOLIDS = [
  { x: -400, y: 1240, w: 4400, h: 520, kind: 'ground' },

  // 左侧塔楼 + 顶部箱子
  { x: 280, y: 880, w: 380, h: 360, kind: 'block' },
  { x: 320, y: 810, w: 70, h: 70, kind: 'crate' },
  // 右侧塔楼 + 顶部箱子
  { x: 3040, y: 860, w: 360, h: 380, kind: 'block' },
  { x: 3270, y: 790, w: 70, h: 70, kind: 'crate' },

  // 中央矮台
  { x: 1520, y: 1050, w: 560, h: 26, kind: 'plat' },
  // 左侧路线：矮台 -> 左中 -> 左上 -> 左顶过渡 -> 顶部中央
  { x: 1060, y: 920, w: 260, h: 24, kind: 'plat' },
  { x: 720, y: 720, w: 260, h: 24, kind: 'plat' },
  { x: 1220, y: 740, w: 220, h: 24, kind: 'plat' },
  // 顶部中央大平台
  { x: 1460, y: 560, w: 680, h: 28, kind: 'plat' },
  // 右侧路线（与左侧基本对称）
  { x: 2160, y: 740, w: 220, h: 24, kind: 'plat' },
  { x: 2280, y: 920, w: 260, h: 24, kind: 'plat' },
  { x: 2620, y: 720, w: 260, h: 24, kind: 'plat' },
];

// 场地两端的石柱（纯装饰，位于可活动范围之外）
export const PILLARS = [
  { x: 0, w: 24, innerSide: 1 },
  { x: WORLD_W - 24, w: 24, innerSide: -1 },
];
export const PILLAR_TOP = 300;

// 悬挂的灯笼（装饰）
const LANTERNS = [
  { x: 1500, y: 588, drop: 16 },
  { x: 2100, y: 588, drop: 16 },
];

export function createWorld() {
  return {
    w: WORLD_W,
    h: WORLD_H,
    spawn: { ...SPAWN },
    spawnPoints: SPAWN_POINTS.map((s) => ({ ...s })),
    botSpawn: { ...BOT_SPAWN },
    solids: SOLIDS.map((s) => ({ ...s })),
    lanterns: LANTERNS.map((l) => ({ ...l })),
  };
}
