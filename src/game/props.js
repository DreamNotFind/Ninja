// 装饰模型表（树、箱子、路灯...）：纯数据，无 DOM 依赖。
// 模型只做视觉装饰、不参与碰撞；坐标 (x, y) 是底部落地点（贴在地面/平台顶上），包围盒为 [x-w/2, x+w/2] × [y-h, y]。
// 编辑器调色板、地图校验、场景渲染共用，实际绘制在 render/propart.js。
export const PROPS = [
  { id: 'tree', name: '阔叶树', w: 150, h: 220, desc: '枝繁叶茂的大树' },
  { id: 'pine', name: '松树', w: 110, h: 220, desc: '层叠针叶的松树' },
  { id: 'sakura', name: '樱花树', w: 156, h: 220, desc: '粉色花冠的樱花树' },
  { id: 'bush', name: '灌木', w: 92, h: 56, desc: '低矮灌木丛' },
  { id: 'crate', name: '木箱堆', w: 88, h: 92, desc: '堆叠的木制货箱' },
  { id: 'barrel', name: '油桶', w: 48, h: 66, desc: '带警示条的危险品桶' },
  { id: 'rock', name: '岩石', w: 112, h: 64, desc: '一组长满青苔的岩石' },
  { id: 'lamp', name: '路灯', w: 44, h: 190, desc: '会发光的街灯' },
  { id: 'flag', name: '旗帜', w: 78, h: 172, desc: '迎风飘动的旗帜' },
  { id: 'crystal', name: '水晶簇', w: 86, h: 102, desc: '发光的科幻水晶' },
  { id: 'cactus', name: '仙人掌', w: 72, h: 122, desc: '带花的沙漠仙人掌' },
  { id: 'sign', name: '路牌', w: 72, h: 102, desc: '木质指向路牌' },
  { id: 'deadTree', name: '枯树', w: 130, h: 200, desc: '枝干虬曲的枯树' },
  { id: 'mushroom', name: '蘑菇丛', w: 70, h: 62, desc: '红伞白点的蘑菇丛' },
  { id: 'tent', name: '帐篷', w: 152, h: 110, desc: '野外扎营的三角帐篷' },
  { id: 'arch', name: '石拱门', w: 176, h: 196, desc: '藤蔓缠绕的古老石拱门' },
  { id: 'statue', name: '忍者石像', w: 92, h: 176, desc: '持刀而立的石像' },
  { id: 'fountain', name: '喷泉', w: 136, h: 148, desc: '水花潺潺的石雕喷泉' },
  { id: 'balloon', name: '热气球', w: 118, h: 200, desc: '停在低空的热气球' },
  { id: 'sunflower', name: '向日葵', w: 74, h: 136, desc: '向阳盛开的向日葵' },
];

export const DEFAULT_PROP = 'tree';
const BY_ID = new Map(PROPS.map((p) => [p.id, p]));
export const PROP_IDS = PROPS.map((p) => p.id);

export function getProp(id) {
  return BY_ID.get(id) || null;
}

export function propSize(id) {
  const p = BY_ID.get(id) || BY_ID.get(DEFAULT_PROP);
  return { w: p.w, h: p.h };
}
