// 场景/地图数据。坐标：原点左上，x 向右，y 向下；形状用包围盒 + 具体几何表示。
// 内置关卡在这里定义；自定义地图由地图编辑器保存后经 createWorld(def) 生成可玩世界。
// 之后做联机时，地图定义可以原样放上服务端做权威碰撞。
import { cloneMapDef, normalizeMapDef, BUILTIN_ID } from './mapdef.js';
import { segmentSolid } from './geometry.js';
import { EXTRA_BUILTIN_MAPS } from './maps.js';

// 内置关卡尺寸（固定 3600×1600；自定义地图可以更大，见 mapdef.js）
export const WORLD_W = 3600;
export const WORLD_H = 1600;

export const SPAWN = { x: 1800, y: 1240 };

// 内置关卡的重生点候选（地面中央 / 左塔顶 / 右塔顶 / 顶部中央平台）
export const SPAWN_POINTS = [
  { x: 1800, y: 1240 },
  { x: 500, y: 880 },
  { x: 3160, y: 860 },
  { x: 1800, y: 560 },
];

// 默认地图的组队重生点：蓝队在地图左侧，红队在地图右侧
export const DEFAULT_TEAM_SPAWNS = {
  blue: [
    { x: 500, y: 880 },
    { x: 950, y: 1240 },
    { x: 1190, y: 920 },
    { x: 1650, y: 560 },
  ],
  red: [
    { x: 3220, y: 860 },
    { x: 2650, y: 1240 },
    { x: 2410, y: 920 },
    { x: 1950, y: 560 },
  ],
};

// 人机初始位置（左塔顶，会自己跳下来接近玩家，给玩家一点开局缓冲）
export const BOT_SPAWN = { x: 520, y: 880 };

// 内置关卡实体（材质 mat 见 materials.js）：
//   ground —— 地面
//   block  —— 塔楼/建筑
//   crate  —— 箱子
//   plat   —— 悬空板子（薄平台，实心；想上去得靠喷气背包绕到板子上方，或者从相邻路线跳过去）
export const SOLIDS = [
  { x: -400, y: 1240, w: 4400, h: 520, mat: 'ground' },

  // 左侧塔楼 + 顶部箱子
  { x: 280, y: 880, w: 380, h: 360, mat: 'block' },
  { x: 320, y: 810, w: 70, h: 70, mat: 'crate' },
  // 右侧塔楼 + 顶部箱子
  { x: 3040, y: 860, w: 360, h: 380, mat: 'block' },
  { x: 3270, y: 790, w: 70, h: 70, mat: 'crate' },

  // 中央矮台
  { x: 1520, y: 1050, w: 560, h: 26, mat: 'plat' },
  // 左侧路线：矮台 -> 左中 -> 左上 -> 左顶过渡 -> 顶部中央
  { x: 1060, y: 920, w: 260, h: 24, mat: 'plat' },
  { x: 720, y: 720, w: 260, h: 24, mat: 'plat' },
  { x: 1220, y: 740, w: 220, h: 24, mat: 'plat' },
  // 顶部中央大平台
  { x: 1460, y: 560, w: 680, h: 28, mat: 'plat' },
  // 右侧路线（与左侧基本对称）
  { x: 2160, y: 740, w: 220, h: 24, mat: 'plat' },
  { x: 2280, y: 920, w: 260, h: 24, mat: 'plat' },
  { x: 2620, y: 720, w: 260, h: 24, mat: 'plat' },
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

// 内置关卡上的装饰模型（纯视觉，不挡路）
const BUILTIN_PROPS = [
  { type: 'tree', x: 130, y: 1240 },
  { type: 'bush', x: 760, y: 1240 },
  { type: 'lamp', x: 1340, y: 1240 },
  { type: 'pine', x: 1470, y: 1240 },
  { type: 'cactus', x: 2130, y: 1240 },
  { type: 'sakura', x: 3420, y: 1240, flip: true },
  { type: 'barrel', x: 3560, y: 1240 },
  { type: 'crate', x: 700, y: 880 },
  { type: 'crystal', x: 2480, y: 1240 },
  { type: 'flag', x: 1850, y: 560 },
  { type: 'lamp', x: 1690, y: 560, flip: true },
];

// 生成内置默认地图定义（形状均为矩形，背景为星夜主题；带自由击杀与组队重生点）
export function getBuiltinMapDef(id = BUILTIN_ID) {
  if (id !== BUILTIN_ID) {
    const raw = EXTRA_BUILTIN_MAPS.find((m) => m.id === id);
    return raw ? normalizeMapDef({ ...raw, builtin: true }) : null;
  }
  return normalizeMapDef({
    id: BUILTIN_ID,
    builtin: true,
    name: '默认地图',
    w: WORLD_W,
    h: WORLD_H,
    bg: 'night',
    solids: SOLIDS,
    props: BUILTIN_PROPS,
    spawns: { ffa: SPAWN_POINTS, blue: DEFAULT_TEAM_SPAWNS.blue, red: DEFAULT_TEAM_SPAWNS.red },
  });
}

// 是否为内置地图 id（默认地图或额外精选地图）
export function isBuiltinMapId(id) {
  return id === BUILTIN_ID || EXTRA_BUILTIN_MAPS.some((m) => m.id === id);
}

// 全部内置地图定义（默认地图在最前，其余按精选顺序）
export function listBuiltinMapDefs() {
  return [getBuiltinMapDef(), ...EXTRA_BUILTIN_MAPS.map((m) => getBuiltinMapDef(m.id))];
}

// 在某一列 x 从地图顶部向下找第一个可站立的表面（返回世界 y 或 null）
function surfaceYAt(solids, x, h) {
  let best = null;
  for (const s of solids) {
    if (x <= s.x || x >= s.x + s.w) continue;
    const t = segmentSolid(s, x, -10, x, h + 10);
    if (t < 0) continue;
    const y = -10 + t * (h + 20);
    if (y < -5 || y > h + 5) continue;
    if (best === null || y < best) best = y;
  }
  return best;
}

// 自定义地图自动生成重生点：在地图横向若干列找最上面的表面
function autoSpawnPoints(def) {
  const pts = [];
  const tryX = (x) => {
    const y = surfaceYAt(def.solids, x, def.h);
    if (y === null) return false;
    for (const p of pts) {
      if (Math.abs(p.x - x) < 64 && Math.abs(p.y - y) < 40) return false;
    }
    pts.push({ x: Math.round(x), y: Math.round(y) });
    return true;
  };
  for (const f of [0.5, 0.2, 0.8, 0.35, 0.65, 0.1, 0.9, 0.27, 0.73]) {
    if (pts.length >= 6) break;
    tryX(def.w * f);
  }
  if (pts.length < 3) {
    for (let x = 90; x <= def.w - 90 && pts.length < 6; x += 130) tryX(x);
  }
  if (pts.length === 0) {
    // 空地图兜底：放在地图中上部（没有落脚点时会触发掉出世界回出生点）
    pts.push({ x: Math.round(def.w / 2), y: Math.round(def.h - 240) });
  }
  return pts;
}

// 组队模式自动生成重生点：蓝队取地图左半区落脚点、红队取右半区落脚点（各最多 4 个）
function autoTeamSpawns(def, ffa) {
  const left = ffa.filter((p) => p.x < def.w / 2).map((p) => ({ ...p }));
  const right = ffa.filter((p) => p.x >= def.w / 2).map((p) => ({ ...p }));
  const sample = (fractions) => {
    const out = [];
    for (const f of fractions) {
      if (out.length >= 4) break;
      const x = Math.round(def.w * f);
      const y = surfaceYAt(def.solids, x, def.h);
      if (y === null) continue;
      if (out.some((p) => Math.abs(p.x - x) < 64 && Math.abs(p.y - y) < 40)) continue;
      out.push({ x, y: Math.round(y) });
    }
    return out;
  };
  const blue = left.length ? left.slice(0, 4) : sample([0.18, 0.08, 0.32, 0.04, 0.42]);
  const red = right.length ? right.slice(0, 4) : sample([0.82, 0.92, 0.68, 0.96, 0.58]);
  if (blue.length === 0) blue.push({ x: Math.round(def.w * 0.1), y: Math.round(def.h - 240) });
  if (red.length === 0) red.push({ x: Math.round(def.w * 0.9), y: Math.round(def.h - 240) });
  return { blue, red };
}

// 用地图定义生成可玩世界。不传参数时生成内置默认关卡。
export function createWorld(rawDef) {
  const def = normalizeMapDef(rawDef || getBuiltinMapDef());
  const isDefaultBuiltin = def.id === BUILTIN_ID;
  let ffa = def.spawns && def.spawns.ffa.length ? def.spawns.ffa.map((p) => ({ ...p })) : null;
  if (!ffa || ffa.length === 0) {
    ffa = isDefaultBuiltin ? SPAWN_POINTS.map((p) => ({ ...p })) : autoSpawnPoints(def);
  }
  const spawn = { ...ffa[0] };
  // 人机出生点选离玩家初始点最远的那个
  let far = null;
  let farD = -1;
  for (const p of ffa.slice(1)) {
    const d = Math.hypot(p.x - spawn.x, p.y - spawn.y);
    if (d > farD) { farD = d; far = p; }
  }
  const botSpawn = far ? { ...far } : { x: Math.max(40, spawn.x - 180), y: spawn.y };

  // 组队重生点：优先使用地图里自定义的蓝 / 红队出生点；未放置的一队自动补全（蓝左红右）
  const autoTeam = autoTeamSpawns(def, ffa);
  const customBlue = def.spawns && def.spawns.blue.length ? def.spawns.blue.map((p) => ({ ...p })) : null;
  const customRed = def.spawns && def.spawns.red.length ? def.spawns.red.map((p) => ({ ...p })) : null;
  const teamSpawns = {
    blue: customBlue || (isDefaultBuiltin ? DEFAULT_TEAM_SPAWNS.blue.map((p) => ({ ...p })) : autoTeam.blue),
    red: customRed || (isDefaultBuiltin ? DEFAULT_TEAM_SPAWNS.red.map((p) => ({ ...p })) : autoTeam.red),
  };

  return {
    id: isDefaultBuiltin ? BUILTIN_ID : def.id || 'custom',
    name: def.name,
    builtin: isDefaultBuiltin,
    preset: isBuiltinMapId(def.id) || def.builtin === true,
    bg: def.bg || 'night',
    w: def.w,
    h: def.h,
    spawn,
    spawnPoints: ffa,
    teamSpawns,
    botSpawn,
    solids: cloneMapDef(def).solids,
    props: def.props.map((p) => ({ ...p })),
    lanterns: isDefaultBuiltin ? LANTERNS.map((l) => ({ ...l })) : [],
  };
}
