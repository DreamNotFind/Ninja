// 玩家主题色与阵营配色（纯数据，无 DOM 依赖，服务端 / 客户端 / 渲染共用）
// 主题色同时用于：头巾与飘带、头顶名牌 / 血条旁标识、阵亡粒子、地图标记。
// 自由击杀：每位玩家分配一个互不相同的主题色；组队战斗：红队 / 蓝队各用一种阵营色。

export const TEAM_RED = '#ff4d5e';
export const TEAM_BLUE = '#4da3ff';

// 自由击杀主题色池（最多 8 个房间容量，留 2 个余量；顺序保证相邻颜色对比明显）
export const THEME_COLORS = [
  { id: 'red', name: '赤红', color: '#ff4d5e' },
  { id: 'blue', name: '天蓝', color: '#4da3ff' },
  { id: 'amber', name: '琥珀', color: '#ffb347' },
  { id: 'green', name: '翠绿', color: '#3ddc84' },
  { id: 'violet', name: '紫罗兰', color: '#a78bfa' },
  { id: 'cyan', name: '青碧', color: '#22d3ee' },
  { id: 'pink', name: '樱粉', color: '#ff6fb5' },
  { id: 'lime', name: '青柠', color: '#a3e635' },
  { id: 'orange', name: '暖橙', color: '#ff8a4c' },
  { id: 'teal', name: '松石', color: '#2dd4bf' },
];

export const MAX_ROOM_PLAYERS = 8;
export const MIN_ROOM_PLAYERS = 2;

export const TEAMS = {
  red: { id: 'red', name: '红队', color: TEAM_RED },
  blue: { id: 'blue', name: '蓝队', color: TEAM_BLUE },
};

export const GAME_MODES = {
  ffa: { id: 'ffa', name: '自由击杀', short: '自由', desc: '每人拥有不同的主题色与头巾颜色，各自为战' },
  teams: { id: 'teams', name: '组队战斗', short: '组队', desc: '分为红、蓝两队，同队免伤，头巾与名牌使用阵营色' },
};

function parseHex(hex) {
  let s = String(hex || '').replace('#', '').trim();
  if (s.length === 3) s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
  const n = parseInt(s, 16);
  if (!Number.isFinite(n) || s.length !== 6) return [255, 77, 94];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function toHex(rgb) {
  return '#' + rgb.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
}

// 两个颜色按比例混合：t=0 取 a，t=1 取 b
export function mixColor(a, b, t) {
  const A = parseHex(a);
  const B = parseHex(b);
  return toHex([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t]);
}

export function darken(hex, amount) {
  return mixColor(hex, '#000000', amount);
}

export function lighten(hex, amount) {
  return mixColor(hex, '#ffffff', amount);
}

const paletteCache = new Map();

/**
 * 由主题色生成完整角色配色。
 * 身体保留米白 / 灰紫的明暗对比，但会轻微染上主题色，方便远距离分辨阵营/个人；
 * 头巾（accent / accentDark）、名牌（tag）、枪械/喷气背包点缀色都使用主题色。
 * @param {string} color 主题色（hex）
 */
export function paletteForTheme(color) {
  const accent = color || TEAM_RED;
  const hit = paletteCache.get(accent);
  if (hit) return hit;
  const palette = {
    front: mixColor('#f7f2e6', accent, 0.2), // 受光侧身体（带一点主题色）
    back: mixColor('#a8a5bd', accent, 0.42), // 背光侧身体
    accent, // 头巾主色 = 主题色
    accentDark: darken(accent, 0.26), // 飘带背面 = 主题色压暗
    eye: '#141a33',
    gunBody: '#10142a',
    gunEdge: '#4b5b8f',
    gunAccent: lighten(accent, 0.12),
    tag: accent, // 头顶名牌 / 血条标识 / 地图标记
  };
  Object.freeze(palette);
  paletteCache.set(accent, palette);
  return palette;
}

// 归一化队伍 id：非法值按自由击杀处理
export function normalizeMode(mode) {
  return mode === 'teams' ? 'teams' : 'ffa';
}

// 取队伍配色 / 名称（mode 非组队时返回 null）
export function teamTheme(team) {
  return TEAMS[team] || null;
}

// 给房间里的新玩家分配主题色：自由击杀取尚未使用的最小颜色下标；组队取阵营色
export function pickFreeColor(usedColors) {
  const used = usedColors instanceof Set ? usedColors : new Set(usedColors || []);
  for (const c of THEME_COLORS) {
    if (!used.has(c.color)) return { color: c.color, colorId: c.id, colorName: c.name };
  }
  // 颜色池耗尽（理论上最大 8 人不会发生）：退回按哈希挑一个
  const c = THEME_COLORS[used.size % THEME_COLORS.length];
  return { color: c.color, colorId: c.id, colorName: c.name };
}

// 房间新玩家颜色方案：返回 { color, colorId, colorName, team }
export function assignPlayerTheme(mode, members) {
  const list = [...(members || [])];
  if (mode === 'teams') {
    let red = 0;
    let blue = 0;
    for (const m of list) {
      if (m.team === 'red') red++;
      else if (m.team === 'blue') blue++;
    }
    const team = red <= blue ? 'red' : 'blue';
    const t = TEAMS[team];
    return { color: t.color, colorId: team, colorName: t.name, team };
  }
  const used = new Set(list.map((m) => m.color));
  const c = pickFreeColor(used);
  return { color: c.color, colorId: c.colorId, colorName: c.colorName, team: null };
}

// 模式展示名
export function modeName(mode) {
  return (GAME_MODES[mode] || GAME_MODES.ffa).name;
}
