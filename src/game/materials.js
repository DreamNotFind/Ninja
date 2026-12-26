// 地图材质表：编辑器调色板、渲染与小地图共用。纯数据，无 DOM 依赖。
// 材质只影响外观（全部为实心实体，碰撞规则一致）。
export const MATERIALS = [
  {
    id: 'ground', name: '地面', desc: '厚重地块，带岩层纹理与霓虹地表',
    light: '#1c2448', dark: '#0a0e22', rim: '#8cf5e6', mapColor: '#1c2650',
  },
  {
    id: 'block', name: '塔楼', desc: '建筑墙体，窗户会透出暖色灯光',
    light: '#26305a', dark: '#0f152f', rim: '#8cf5e6', mapColor: '#36467e',
  },
  {
    id: 'crate', name: '木箱', desc: '箱体，带交叉木撑与亮边',
    light: '#26315c', dark: '#141b3a', rim: '#7fb0ea', mapColor: '#485b9c',
  },
  {
    id: 'plat', name: '霓虹板', desc: '薄板，顶部亮青色，适合搭平台',
    light: '#2a3560', dark: '#151b3a', rim: '#8cf5e6', mapColor: '#86ece0',
  },
  {
    id: 'stone', name: '岩石', desc: '蓝灰岩石，表面有碎裂纹理',
    light: '#48597d', dark: '#222c47', rim: '#9db4e0', mapColor: '#3a4a6b',
  },
  {
    id: 'metal', name: '金属', desc: '装甲钢板，带铆钉与斜向高光',
    light: '#7f90ad', dark: '#39445c', rim: '#ffd166', mapColor: '#5b6c88',
  },
];

export const DEFAULT_MATERIAL = 'stone';

const BY_ID = new Map(MATERIALS.map((m) => [m.id, m]));

export function getMaterial(id) {
  return BY_ID.get(id) || BY_ID.get(DEFAULT_MATERIAL);
}

export function normalizeMaterial(id, fallback = DEFAULT_MATERIAL) {
  const k = id || fallback;
  return BY_ID.has(k) ? k : BY_ID.has(fallback) ? fallback : DEFAULT_MATERIAL;
}

export const MATERIAL_IDS = MATERIALS.map((m) => m.id);
