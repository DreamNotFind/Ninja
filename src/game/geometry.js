// 实体的几何判定（纯函数，无 DOM 依赖）：支持三种形状
//   rect    —— 轴对齐矩形 { x, y, w, h }
//   ellipse —— 椭圆 { cx, cy, rx, ry }
//   poly    —— 任意多边形 { points: [{x,y}, ...] }（even-odd 填充规则）
// 每个实体同时带有包围盒 x/y/w/h，方便粗筛与旧逻辑（人机、视野裁剪等）复用。

// 线段 (x0,y0)->(x1,y1) 与轴对齐矩形 r={x,y,w,h} 的首次相交参数 t ∈ [0,1]；不相交返回 -1
export function segmentRect(x0, y0, x1, y1, r) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  let tmin = 0;
  let tmax = 1;

  if (Math.abs(dx) < 1e-9) {
    if (x0 < r.x || x0 > r.x + r.w) return -1;
  } else {
    let t1 = (r.x - x0) / dx;
    let t2 = (r.x + r.w - x0) / dx;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return -1;
  }

  if (Math.abs(dy) < 1e-9) {
    if (y0 < r.y || y0 > r.y + r.h) return -1;
  } else {
    let t1 = (r.y - y0) / dy;
    let t2 = (r.y + r.h - y0) / dy;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return -1;
  }

  // 仅起点贴在实体边界上、线段随即离开实体（tmax 为 0 / -0）不算相交：
  // 否则从地面 / 墙面表面出发的射线（如爆炸范围判定）会被起点所在的实体误挡住
  if (tmax <= 0) return -1;
  return tmin;
}

export function pointInPoly(pts, px, py) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x;
    const yi = pts[i].y;
    const xj = pts[j].x;
    const yj = pts[j].y;
    if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// 多边形有向面积的绝对值（编辑器判断退化多边形用）
export function polygonArea(pts) {
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    a += pts[j].x * pts[i].y - pts[i].x * pts[j].y;
  }
  return Math.abs(a) / 2;
}

// 形状包围盒（不依赖实体上缓存的 x/y/w/h）
export function shapeBounds(s) {
  if (s.shape === 'ellipse') {
    return { x: s.cx - s.rx, y: s.cy - s.ry, w: s.rx * 2, h: s.ry * 2 };
  }
  if (s.shape === 'poly') {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of s.points) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
  }
  return { x: s.x, y: s.y, w: s.w, h: s.h };
}

// 点是否在实心形状内（编辑器拾取用，边界算在内）
export function solidContainsPoint(s, px, py) {
  if (s.shape === 'ellipse') {
    const dx = (px - s.cx) / s.rx;
    const dy = (py - s.cy) / s.ry;
    return dx * dx + dy * dy <= 1 + 1e-9;
  }
  if (s.shape === 'poly') {
    return pointInPoly(s.points, px, py);
  }
  return px >= s.x && px <= s.x + s.w && py >= s.y && py <= s.y + s.h;
}

// 实心形状与盒子（x0<=x1, y0<=y1）是否严格重叠（只接触边界不算）
export function solidIntersectsBox(s, x0, y0, x1, y1) {
  if (x1 <= s.x || x0 >= s.x + s.w || y1 <= s.y || y0 >= s.y + s.h) return false;
  const shape = s.shape || 'rect';
  if (shape === 'rect') return true;

  if (shape === 'ellipse') {
    // 仿射缩放到单位圆：问题变成"单位圆与矩形是否重叠" = 原点到矩形最近点距离 < 1
    const ax0 = (x0 - s.cx) / s.rx;
    const ax1 = (x1 - s.cx) / s.rx;
    const ay0 = (y0 - s.cy) / s.ry;
    const ay1 = (y1 - s.cy) / s.ry;
    const qx = ax0 > 0 ? ax0 : ax1 < 0 ? ax1 : 0;
    const qy = ay0 > 0 ? ay0 : ay1 < 0 ? ay1 : 0;
    return qx * qx + qy * qy < 1 - 1e-9;
  }

  // poly：盒子任一角落在多边形内 / 多边形任一边穿过盒子内部
  const pts = s.points;
  if (pointInPoly(pts, x0, y0) || pointInPoly(pts, x1, y0) || pointInPoly(pts, x0, y1) || pointInPoly(pts, x1, y1)) {
    return true;
  }
  const eps = 1e-6;
  const inner = { x: x0 + eps, y: y0 + eps, w: x1 - x0 - eps * 2, h: y1 - y0 - eps * 2 };
  const n = pts.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const a = pts[j];
    const b = pts[i];
    if (Math.max(a.x, b.x) <= inner.x || Math.min(a.x, b.x) >= inner.x + inner.w) continue;
    if (Math.max(a.y, b.y) <= inner.y || Math.min(a.y, b.y) >= inner.y + inner.h) continue;
    if (segmentRect(a.x, a.y, b.x, b.y, inner) >= 0) return true;
  }
  return false;
}

// 线段与实心形状的首次相交参数 t ∈ [0,1]，不相交返回 -1（起点在形状内返回 0）
export function segmentSolid(s, x0, y0, x1, y1) {
  const shape = s.shape || 'rect';
  if (shape === 'rect') return segmentRect(x0, y0, x1, y1, s);

  if (shape === 'ellipse') {
    const px = (x0 - s.cx) / s.rx;
    const py = (y0 - s.cy) / s.ry;
    const c = px * px + py * py - 1;
    if (c <= 0) return 0;
    const dx = (x1 - x0) / s.rx;
    const dy = (y1 - y0) / s.ry;
    const a = dx * dx + dy * dy;
    if (a < 1e-12) return -1;
    const b = 2 * (px * dx + py * dy);
    const disc = b * b - 4 * a * c;
    if (disc < 0) return -1;
    const t = (-b - Math.sqrt(disc)) / (2 * a);
    return t >= 0 && t <= 1 ? t : -1;
  }

  const pts = s.points;
  if (pointInPoly(pts, x0, y0)) return 0;
  const rx = x1 - x0;
  const ry = y1 - y0;
  let best = -1;
  const n = pts.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const a = pts[j];
    const b = pts[i];
    const sx = b.x - a.x;
    const sy = b.y - a.y;
    const den = rx * sy - ry * sx;
    if (Math.abs(den) < 1e-12) continue;
    const qx = a.x - x0;
    const qy = a.y - y0;
    const t = (qx * sy - qy * sx) / den;
    const u = (qx * ry - qy * rx) / den;
    if (t >= -1e-9 && t <= 1 + 1e-9 && u >= -1e-9 && u <= 1 + 1e-9) {
      const tc = t < 0 ? 0 : t;
      if (best < 0 || tc < best) best = tc;
    }
  }
  return best;
}

// 在横坐标 x 处，形状的最上表面 y（不在横向范围内返回 null）。人机找落脚面/探路用。
export function shapeTopAt(s, x) {
  if (x < s.x || x > s.x + s.w) return null;
  const shape = s.shape || 'rect';
  if (shape === 'rect') return s.y;
  if (shape === 'ellipse') {
    if (x < s.cx - s.rx || x > s.cx + s.rx) return null;
    const dx = (x - s.cx) / s.rx;
    return s.cy - s.ry * Math.sqrt(Math.max(0, 1 - dx * dx));
  }
  let top = Infinity;
  const pts = s.points;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[j];
    const b = pts[i];
    if ((a.x <= x && b.x >= x) || (b.x <= x && a.x >= x)) {
      if (Math.abs(b.x - a.x) < 1e-9) {
        top = Math.min(top, a.y, b.y);
      } else {
        const t = (x - a.x) / (b.x - a.x);
        if (t >= -1e-9 && t <= 1 + 1e-9) top = Math.min(top, a.y + (b.y - a.y) * t);
      }
    }
  }
  return top === Infinity ? null : top;
}

// 平移形状（原地修改并返回），同时更新包围盒 x/y
export function translateShape(s, dx, dy) {
  if (dx === 0 && dy === 0) return s;
  s.x += dx;
  s.y += dy;
  if (s.shape === 'ellipse') {
    s.cx += dx;
    s.cy += dy;
  } else if (s.shape === 'poly') {
    for (const p of s.points) {
      p.x += dx;
      p.y += dy;
    }
  }
  return s;
}
