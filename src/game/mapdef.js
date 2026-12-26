// 地图定义（纯数据，无 DOM 依赖）：校验/规范化、新建模板与深拷贝。
// 地图尺寸默认 3600×1600（与内置地图一致），可存任意数量的矩形/椭圆/多边形实体。
import { clamp } from '../core/math.js';
import { normalizeMaterial } from './materials.js';

export const MAP_W = 3600;
export const MAP_H = 1600;
export const MAX_SOLIDS = 400;
export const MIN_SHAPE_SIZE = 6; // 实体包围盒最小边长（世界单位）
export const MAX_POLY_POINTS = 64;
export const NAME_MAX = 24;
export const BUILTIN_ID = 'builtin';

const num = (v, fb) => (typeof v === 'number' && Number.isFinite(v) ? v : fb);
const r2 = (v) => Math.round(v * 100) / 100;

function sanitizeRect(it, mat) {
  let x = num(it.x, NaN);
  let y = num(it.y, NaN);
  let w = num(it.w, NaN);
  let h = num(it.h, NaN);
  if (![x, y, w, h].every(Number.isFinite)) return null;
  if (w < 0) { x += w; w = -w; }
  if (h < 0) { y += h; h = -h; }
  if (w < MIN_SHAPE_SIZE || h < MIN_SHAPE_SIZE) return null;
  x = r2(x); y = r2(y); w = r2(w); h = r2(h);
  return { shape: 'rect', mat, x, y, w, h };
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
  return { shape: 'ellipse', mat, cx: r2(cx), cy: r2(cy), rx, ry, x, y, w: r2(rx * 2), h: r2(ry * 2) };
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

// 把一个（可能来自 localStorage/旧数据的）对象规范化成合法地图定义；非法形状会被丢弃
export function normalizeMapDef(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const w = Math.round(clamp(num(r.w, MAP_W), 800, 6000));
  const h = Math.round(clamp(num(r.h, MAP_H), 600, 4000));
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
    solids,
  };
  if (r.builtin === true) out.builtin = true;
  if (Number.isFinite(r.updatedAt)) out.updatedAt = r.updatedAt;
  return out;
}

export function cloneMapDef(def) {
  return normalizeMapDef(JSON.parse(JSON.stringify(def)));
}

// 新建空白地图：自带一条地面（地面材质），可直接开始绘制或删掉重画
export function createBlankMap(name = '我的地图') {
  return normalizeMapDef({
    id: null,
    name,
    w: MAP_W,
    h: MAP_H,
    solids: [{ shape: 'rect', mat: 'ground', x: 0, y: 1240, w: MAP_W, h: 360 }],
  });
}
