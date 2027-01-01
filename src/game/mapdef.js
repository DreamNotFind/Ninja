// 地图定义（纯数据，无 DOM 依赖）：校验/规范化、新建模板与深拷贝。
// 支持更大的地图（最宽 12000、最高 6000）、23 种材质、8 种背景主题、装饰模型 props（不参与碰撞）、
// 旋转矩形 / 椭圆（rot）、自定义重生点 spawns（自由击杀 ffa / 组队蓝队 blue / 红队 red）。
import { clamp } from '../core/math.js';
import { normalizeMaterial } from './materials.js';
import { normalizeBackground, DEFAULT_BACKGROUND } from './backgrounds.js';
import { PROP_IDS } from './props.js';

export const MAP_W = 5600; // 新建地图默认尺寸（比内置地图更大）
export const MAP_H = 2400;
export const MAP_MIN_W = 800;
export const MAP_MIN_H = 600;
export const MAP_MAX_W = 12000;
export const MAP_MAX_H = 6000;
export const MAX_SOLIDS = 600;
export const MAX_PROPS = 300;
export const MAX_SPAWNS = 16; // 每类重生点（自由击杀 / 蓝队 / 红队）最多数量
export const MIN_SHAPE_SIZE = 6; // 实体包围盒最小边长（世界单位）
export const MAX_POLY_POINTS = 64;
export const NAME_MAX = 24;
export const BUILTIN_ID = 'builtin';

// 编辑器「地图尺寸」里的快捷档位
export const MAP_PRESETS = [
  { id: 'standard', name: '标准', w: 3600, h: 1600 },
  { id: 'large', name: '大', w: 5600, h: 2400 },
  { id: 'huge', name: '超大', w: 8400, h: 3200 },
  { id: 'mega', name: '巨型', w: 12000, h: 4800 },
];

const num = (v, fb) => (typeof v === 'number' && Number.isFinite(v) ? v : fb);
const r2 = (v) => Math.round(v * 100) / 100;
const PROP_SET = new Set(PROP_IDS);

// 旋转角规范到 (-π, π]，保留 4 位小数；0 视为不旋转
function sanitizeAngle(v) {
  if (!Number.isFinite(v)) return 0;
  let a = Math.round(Math.atan2(Math.sin(v), Math.cos(v)) * 10000) / 10000;
  if (a <= -Math.PI + 0.0001) a = Math.round(Math.PI * 10000) / 10000; // 归一到 (-π, π]
  return Math.abs(a) < 1e-4 ? 0 : a;
}

function sanitizeRect(it, mat) {
  let x = num(it.x, NaN);
  let y = num(it.y, NaN);
  let w = num(it.w, NaN);
  let h = num(it.h, NaN);
  if (![x, y, w, h].every(Number.isFinite)) return null;
  if (w < 0) { x += w; w = -w; }
  if (h < 0) { y += h; h = -h; }
  if (w < MIN_SHAPE_SIZE || h < MIN_SHAPE_SIZE) return null;
  const out = { shape: 'rect', mat, x: r2(x), y: r2(y), w: r2(w), h: r2(h) };
  const rot = sanitizeAngle(num(it.rot, 0));
  if (rot) out.rot = rot;
  return out;
}

function sanitizeEllipse(it, mat) {
  const cx = num(it.cx, NaN);
  const cy = num(it.cy, NaN);
  let rx = num(it.rx, NaN);
  let ry = num(it.ry, NaN);
  if (![cx, cy, rx, ry].every(Number.isFinite)) return null;
  rx = Math.abs(rx);
  ry = Math.abs(ry);
  if (rx * 2 < MIN_SHAPE_SIZE || ry * 2 < MIN_SHAPE_SIZE) return null;
  rx = r2(rx); ry = r2(ry);
  const x = r2(cx - rx), y = r2(cy - ry);
  const out = { shape: 'ellipse', mat, cx: r2(cx), cy: r2(cy), rx, ry, x, y, w: r2(rx * 2), h: r2(ry * 2) };
  const rot = sanitizeAngle(num(it.rot, 0));
  if (rot) out.rot = rot;
  return out;
}

function sanitizePoly(it, mat) {
  if (!Array.isArray(it.points) || it.points.length < 3) return null;
  const points = [];
  for (const p of it.points) {
    if (points.length >= MAX_POLY_POINTS) break;
    if (!p || typeof p !== 'object') continue;
    const x = num(p.x, NaN);
    const y = num(p.y, NaN);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    points.push({ x: r2(x), y: r2(y) });
  }
  if (points.length < 3) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const w = r2(maxX - minX);
  const h = r2(maxY - minY);
  if (w < MIN_SHAPE_SIZE || h < MIN_SHAPE_SIZE) return null;
  return { shape: 'poly', mat, points, x: r2(minX), y: r2(minY), w, h };
}

// 装饰模型：{ type, x, y, flip }；(x,y) 是底部落地点，夹在地图范围内
function sanitizeProps(list, w, h) {
  const out = [];
  if (!Array.isArray(list)) return out;
  for (const it of list) {
    if (out.length >= MAX_PROPS) break;
    if (!it || typeof it !== 'object') continue;
    if (typeof it.type !== 'string' || !PROP_SET.has(it.type)) continue;
    const x = num(it.x, NaN);
    const y = num(it.y, NaN);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    out.push({
      type: it.type,
      x: r2(clamp(x, 0, w)),
      y: r2(clamp(y, 0, h)),
      flip: !!it.flip,
    });
  }
  return out;
}

// 重生点：{ ffa:[{x,y}], blue:[{x,y}], red:[{x,y}] }
// ffa = 自由击杀；blue / red = 组队战斗蓝队 / 红队（地图左侧给蓝队、右侧给红队，可自定义）
function sanitizeSpawnList(list, w, h) {
  const out = [];
  if (!Array.isArray(list)) return out;
  for (const it of list) {
    if (out.length >= MAX_SPAWNS) break;
    if (!it || typeof it !== 'object') continue;
    const x = num(it.x, NaN);
    const y = num(it.y, NaN);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    out.push({ x: r2(clamp(x, 0, w)), y: r2(clamp(y, 0, h)) });
  }
  return out;
}

function sanitizeSpawns(raw, w, h) {
  const s = raw && typeof raw === 'object' ? raw : {};
  return {
    ffa: sanitizeSpawnList(s.ffa, w, h),
    blue: sanitizeSpawnList(s.blue, w, h),
    red: sanitizeSpawnList(s.red, w, h),
  };
}

// 把一个（可能来自 localStorage/旧数据的）对象规范化成合法地图定义；非法形状/模型会被丢弃
export function normalizeMapDef(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const w = Math.round(clamp(num(r.w, MAP_W), MAP_MIN_W, MAP_MAX_W));
  const h = Math.round(clamp(num(r.h, MAP_H), MAP_MIN_H, MAP_MAX_H));
  const rawName = typeof r.name === 'string' ? r.name.replace(/\s+/g, ' ').trim() : '';
  const name = (rawName || '未命名地图').slice(0, NAME_MAX);

  const solids = [];
  const list = Array.isArray(r.solids) ? r.solids : [];
  for (const it of list) {
    if (solids.length >= MAX_SOLIDS) break;
    if (!it || typeof it !== 'object') continue;
    const mat = normalizeMaterial(it.mat || it.kind);
    const shape = it.shape === 'ellipse' ? 'ellipse' : it.shape === 'poly' ? 'poly' : 'rect';
    const s =
      shape === 'ellipse' ? sanitizeEllipse(it, mat) : shape === 'poly' ? sanitizePoly(it, mat) : sanitizeRect(it, mat);
    if (s) solids.push(s);
  }

  const out = {
    id: typeof r.id === 'string' && r.id ? r.id : null,
    name,
    w,
    h,
    bg: normalizeBackground(r.bg),
    solids,
    props: sanitizeProps(r.props, w, h),
    spawns: sanitizeSpawns(r.spawns, w, h),
  };
  if (r.builtin === true) out.builtin = true;
  if (Number.isFinite(r.updatedAt)) out.updatedAt = r.updatedAt;
  return out;
}

export function cloneMapDef(def) {
  return normalizeMapDef(JSON.parse(JSON.stringify(def)));
}

// 新建空白地图：默认 5600×2400，自带一条地面（地面材质），可直接开始绘制或删掉重画
export function createBlankMap(name = '我的地图', w = MAP_W, h = MAP_H) {
  const W = Math.round(clamp(num(w, MAP_W), MAP_MIN_W, MAP_MAX_W));
  const H = Math.round(clamp(num(h, MAP_H), MAP_MIN_H, MAP_MAX_H));
  const gh = Math.min(360, Math.max(120, Math.round(H * 0.18)));
  return normalizeMapDef({
    id: null,
    name,
    w: W,
    h: H,
    bg: DEFAULT_BACKGROUND,
    solids: [{ shape: 'rect', mat: 'ground', x: 0, y: H - gh, w: W, h: gh }],
    props: [],
  });
}
