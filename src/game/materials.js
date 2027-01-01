// 地图材质表：编辑器调色板、渲染与小地图共用。纯数据，无 DOM 依赖。
// 材质只影响外观（全部为实心实体，碰撞规则一致）。tone 区分暗色系 / 亮色系。
export const MATERIALS = [
  {
    id: 'ground', name: '地面', tone: 'dark', tex: 'ground',
    desc: '厚重地块，带岩层纹理与霓虹地表',
    light: '#1c2448', dark: '#0a0e22', rim: '#8cf5e6', mapColor: '#1c2650',
  },
  {
    id: 'block', name: '塔楼', tone: 'dark', tex: 'block',
    desc: '暗色建筑墙体，窗户会透出暖色灯光',
    light: '#26305a', dark: '#0f152f', rim: '#8cf5e6', mapColor: '#36467e',
  },
  {
    id: 'crate', name: '木箱', tone: 'dark', tex: 'crate',
    desc: '暗色箱体，带交叉木撑与亮边',
    light: '#26315c', dark: '#141b3a', rim: '#7fb0ea', mapColor: '#485b9c',
  },
  {
    id: 'plat', name: '霓虹板', tone: 'dark', tex: 'plat',
    desc: '薄板，顶部亮青色，适合搭平台',
    light: '#2a3560', dark: '#151b3a', rim: '#8cf5e6', mapColor: '#86ece0',
  },
  {
    id: 'stone', name: '岩石', tone: 'dark', tex: 'stone',
    desc: '蓝灰岩石，表面有碎裂纹理',
    light: '#48597d', dark: '#222c47', rim: '#9db4e0', mapColor: '#3a4a6b',
  },
  {
    id: 'metal', name: '金属', tone: 'dark', tex: 'metal',
    desc: '暗色装甲钢板，带铆钉与斜向高光',
    light: '#7f90ad', dark: '#39445c', rim: '#ffd166', mapColor: '#5b6c88',
  },
  {
    id: 'obsidian', name: '黑曜石', tone: 'dark', tex: 'obsidian',
    desc: '暗紫黑玻璃质晶体，带锐利的高光切面',
    light: '#3c2e5c', dark: '#120c24', rim: '#c39bff', mapColor: '#2c2148',
  },
  {
    id: 'lava', name: '熔岩', tone: 'dark', tex: 'lava',
    desc: '黑曜岩壳下透出炽热岩浆裂纹',
    light: '#5c2b20', dark: '#1c0c0c', rim: '#ff9b4a', mapColor: '#7a3524',
  },
  {
    id: 'neon', name: '霓虹块', tone: 'dark', tex: 'neon',
    desc: '暗紫底板上镶嵌粉青霓虹灯带',
    light: '#2c205c', dark: '#100a2a', rim: '#ff7bf0', mapColor: '#3d2c78',
  },
  {
    id: 'brick', name: '红砖', tone: 'light', tex: 'brick',
    desc: '亮色红砖墙，错缝砌筑的砖块与灰浆',
    light: '#d07454', dark: '#8f3f2c', rim: '#ffd6ba', mapColor: '#b8553a',
  },
  {
    id: 'wood', name: '木板', tone: 'light', tex: 'wood',
    desc: '亮色原木拼板，带木纹与钉帽',
    light: '#d2a465', dark: '#8a5f33', rim: '#ffe6b8', mapColor: '#a97b46',
  },
  {
    id: 'sand', name: '砂岩', tone: 'light', tex: 'sand',
    desc: '亮色砂岩，有风吹出的波浪层理',
    light: '#e8d09a', dark: '#b08f54', rim: '#fff3cf', mapColor: '#cdae74',
  },
  {
    id: 'moss', name: '苔石', tone: 'light', tex: 'moss',
    desc: '覆着青苔的亮色圆石，生机盎然',
    light: '#a8c292', dark: '#5c7550', rim: '#def5c8', mapColor: '#7f9a6c',
  },
  {
    id: 'ice', name: '冰晶', tone: 'light', tex: 'ice',
    desc: '通透的亮蓝冰层，有反光与冰裂纹',
    light: '#d6f1ff', dark: '#78b8de', rim: '#ffffff', mapColor: '#a4d8f2',
  },
  {
    id: 'gold', name: '黄金', tone: 'light', tex: 'gold',
    desc: '亮闪闪的金砖墙，带耀眼的斜向高光',
    light: '#ffe089', dark: '#c08a1e', rim: '#fff6c4', mapColor: '#e9b53d',
  },
  {
    id: 'rust', name: '锈铁', tone: 'dark', tex: 'rust',
    desc: '橙褐锈蚀铁板，剥落的漆面与铆钉',
    light: '#8a5638', dark: '#331d14', rim: '#e8a475', mapColor: '#6f4630',
  },
  {
    id: 'toxic', name: '毒沼', tone: 'dark', tex: 'toxic',
    desc: '暗绿毒池，冒出荧绿气泡与黏稠垂流',
    light: '#2f6b3a', dark: '#0c2418', rim: '#7dff8a', mapColor: '#245c34',
  },
  {
    id: 'circuit', name: '电路', tone: 'dark', tex: 'circuit',
    desc: '青色电路板，发光走线与焊点',
    light: '#124a5c', dark: '#061822', rim: '#3ff0ff', mapColor: '#155a6b',
  },
  {
    id: 'cosmic', name: '星域', tone: 'dark', tex: 'cosmic',
    desc: '深邃星空，点缀繁星与星云',
    light: '#2a2360', dark: '#080618', rim: '#c9a6ff', mapColor: '#241d55',
  },
  {
    id: 'marble', name: '大理石', tone: 'light', tex: 'marble',
    desc: '乳白大理石，带灰色与金色纹脉',
    light: '#f6f3ea', dark: '#c2bcae', rim: '#ffffff', mapColor: '#dcd7ca',
  },
  {
    id: 'bamboo', name: '竹壁', tone: 'light', tex: 'bamboo',
    desc: '青翠竹竿一节节捆成墙',
    light: '#c2de82', dark: '#6b8c3c', rim: '#f0ffd0', mapColor: '#93b45a',
  },
  {
    id: 'coral', name: '珊瑚', tone: 'light', tex: 'coral',
    desc: '粉橘珊瑚礁，多孔并伸出小枝',
    light: '#ffc0a8', dark: '#c9625c', rim: '#ffe6da', mapColor: '#e58f82',
  },
  {
    id: 'terracotta', name: '红陶', tone: 'light', tex: 'terracotta',
    desc: '红陶瓦片层叠排列，质朴温暖',
    light: '#e69163', dark: '#8e4528', rim: '#ffd4b4', mapColor: '#bf6c45',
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
