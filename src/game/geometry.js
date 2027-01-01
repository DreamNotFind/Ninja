// 实体的几何判定（纯函数，无 DOM 依赖）：支持三种形状
//   rect    —— 矩形 { x, y, w, h, rot? }，rot 为绕中心旋转弧度（底盘坐标 x/y/w/h 仍为未旋转的轴对齐盒）
//   ellipse —— 椭圆 { cx, cy, rx, ry, rot? }，rot 为绕中心旋转弧度
//   poly    —— 任意多边形 { points: [{x,y}, ...] }（even-odd 填充规则；旋转直接作用在顶点上）
// 每个实体同时带有包围盒 x/y/w/h，方便粗筛与旧逻辑（人机、视野裁剪等）复用；旋转形状的轴对齐包围盒用 shapeBounds 计算。

// 形状的旋转角（仅矩形 / 椭圆；poly 旋转的是顶点本身）
export function shapeRot(s) {
  const shape = s.shape || 'rect';
  if (shape !== 'rect' && shape !== 'ellipse') return 0;
  return Number.isFinite(s.rot) && s.rot !== 0 ? s.rot : 0;
}

// 形状中心点
export function shapeCenter(s) {
  const shape = s.shape || 'rect';
  if (shape === 'ellipse') return { x: s.cx, y: s.cy };
  if (shape === 'poly') {
    const b = shapeBounds(s);
    return { x: b.x + b.w / 2, y: b.y + b.h / 2 };
  }
  return { x: s.x + s.w / 2, y: s.y + s.h / 2 };
}

// 世界坐标点 → 形状局部坐标（矩形 / 椭圆：反向旋转到轴对齐；poly 原样返回）
function toLocal(s, px, py) {
  const rot = shapeRot(s);
  if (!rot) return [px, py];
  const shape = s.shape || 'rect';
  const cx = shape === 'ellipse' ? s.cx : s.x + s.w / 2;
  const cy = shape === 'ellipse' ? s.cy : s.y + s.h / 2;
  const dx = px - cx;
  const dy = py - cy;
  const c = Math.cos(-rot);
  const sn = Math.sin(-rot);
  return [cx + dx * c - dy * sn, cy + dx * sn + dy * c];
}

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

// 形状包围盒（不依赖实体上缓存的 x/y/w/h；矩形 / 椭圆旋转后返回旋转后的轴对齐包围盒）
export function shapeBounds(s) {
  const shape = s.shape || 'rect';
  if (shape === 'ellipse') {
    const rot = shapeRot(s);
    if (!rot) return { x: s.cx - s.rx, y: s.cy - s.ry, w: s.rx * 2, h: s.ry * 2 };
    const c = Math.cos(rot);
    const sn = Math.sin(rot);
    const hw = Math.sqrt((s.rx * c) ** 2 + (s.ry * sn) ** 2);
    const hh = Math.sqrt((s.rx * sn) ** 2 + (s.ry * c) ** 2);
    return { x: s.cx - hw, y: s.cy - hh, w: hw * 2, h: hh * 2 };
  }
  if (shape === 'poly') {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of s.points) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
  }
  const rot = shapeRot(s);
  if (!rot) return { x: s.x, y: s.y, w: s.w, h: s.h };
  const cx = s.x + s.w / 2;
  const cy = s.y + s.h / 2;
  const c = Math.abs(Math.cos(rot));
  const sn = Math.abs(Math.sin(rot));
  const hw = (c * s.w + sn * s.h) / 2;
  const hh = (sn * s.w + c * s.h) / 2;
  return { x: cx - hw, y: cy - hh, w: hw * 2, h: hh * 2 };
}

// 粗筛用包围盒：未旋转的矩形 / 椭圆直接复用其 x/y/w/h 字段，旋转形状与多边形取真实包围盒
export function solidBounds(s) {
  const shape = s.shape || 'rect';
  if (shape !== 'poly' && !shapeRot(s)) return s;
  return shapeBounds(s);
}

// 点是否在实心形状内（编辑器拾取用，边界算在内）
export function solidContainsPoint(s, px, py) {
  const shape = s.shape || 'rect';
  if (shape === 'poly') {
    return pointInPoly(s.points, px, py);
  }
  const [lx, ly] = toLocal(s, px, py);
  if (shape === 'ellipse') {
    const dx = (lx - s.cx) / s.rx;
    const dy = (ly - s.cy) / s.ry;
    return dx * dx + dy * dy <= 1 + 1e-9;
  }
  return lx >= s.x && lx <= s.x + s.w && ly >= s.y && ly <= s.y + s.h;
}

// 旋转矩形（OBB）与轴对齐盒子是否严格重叠：分离轴定理
function obbIntersectsBox(s, rot, x0, y0, x1, y1) {
  const cx = s.x + s.w / 2;
  const cy = s.y + s.h / 2;
  const hw = s.w / 2;
  const hh = s.h / 2;
  const c = Math.cos(rot);
  const sn = Math.sin(rot);
  const ux = [c, sn];
  const uy = [-sn, c];
  const bcx = (x0 + x1) / 2;
  const bcy = (y0 + y1) / 2;
  const bw = (x1 - x0) / 2;
  const bh = (y1 - y0) / 2;
  const dx = bcx - cx;
  const dy = bcy - cy;
  // 4 条候选分离轴：盒子两轴 + 矩形两轴
  const axes = [
    [1, 0, hw, hh],
    [0, 1, hw, hh],
  ];
  for (const [ax, ay] of axes) {
    const r1 = hw * Math.abs(ax * ux[0] + ay * ux[1]) + hh * Math.abs(ax * uy[0] + ay * uy[1]);
    const r2 = bw * Math.abs(ax) + bh * Math.abs(ay);
    if (Math.abs(dx * ax + dy * ay) >= r1 + r2) return false;
  }
  for (const [ax, ay] of [ux, uy]) {
    const r1 = hw * Math.abs(ax * ux[0] + ay * ux[1]) + hh * Math.abs(ax * uy[0] + ay * uy[1]);
    const r2 = bw * Math.abs(ax) + bh * Math.abs(ay);
    if (Math.abs(dx * ax + dy * ay) >= r1 + r2) return false;
  }
  return true;
}

// 旋转椭圆与轴对齐盒子是否严格重叠：把盒子逆变换到椭圆局部并归一化成单位圆空间，判定凸四边形与单位圆是否相交
function ellipseIntersectsBox(s, rot, x0, y0, x1, y1) {
  const c = Math.cos(-rot);
  const sn = Math.sin(-rot);
  const quad = [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ].map(([px, py]) => {
    const dx = px - s.cx;
    const dy = py - s.cy;
    const lx = dx * c - dy * sn;
    const ly = dx * sn + dy * c;
    return [lx / s.rx, ly / s.ry];
  });
  // 原点在四边形内（even-odd）→ 相交
  let inside = false;
  for (let i = 0, j = 3; i < 4; j = i++) {
    const [xi, yi] = quad[i];
    const [xj, yj] = quad[j];
    if ((yi > 0) !== (yj > 0) && 0 < ((xj - xi) * (0 - yi)) / (yj - yi) + xi) inside = !inside;
  }
  if (inside) return true;
  // 否则看原点到四边形任一边的最短距离是否 < 1（严格在单位圆内）
  let best = Infinity;
  for (let i = 0; i < 4; i++) {
    const [ax, ay] = quad[i];
    const [bx, by] = quad[(i + 1) % 4];
    const ex = bx - ax;
    const ey = by - ay;
    const len2 = ex * ex + ey * ey;
    let t = len2 > 1e-12 ? -(ax * ex + ay * ey) / len2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const qx = ax + ex * t;
    const qy = ay + ey * t;
    const d2 = qx * qx + qy * qy;
    if (d2 < best) best = d2;
  }
  return best < 1 - 1e-9;
}

// 实心形状与盒子（x0<=x1, y0<=y1）是否严格重叠（只接触边界不算）
export function solidIntersectsBox(s, x0, y0, x1, y1) {
  const shape = s.shape || 'rect';
  const rot = shapeRot(s);
  if (rot) {
    if (shape === 'rect') return obbIntersectsBox(s, rot, x0, y0, x1, y1);
    if (shape === 'ellipse') return ellipseIntersectsBox(s, rot, x0, y0, x1, y1);
  }
  if (x1 <= s.x || x0 >= s.x + s.w || y1 <= s.y || y0 >= s.y + s.h) return false;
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
  if (shape === 'rect') {
    const rot = shapeRot(s);
    if (rot) {
      [x0, y0] = toLocal(s, x0, y0);
      [x1, y1] = toLocal(s, x1, y1);
    }
    return segmentRect(x0, y0, x1, y1, s);
  }

  if (shape === 'ellipse') {
    const rot = shapeRot(s);
    if (rot) {
      [x0, y0] = toLocal(s, x0, y0);
      [x1, y1] = toLocal(s, x1, y1);
    }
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
  const shape = s.shape || 'rect';
  if (shapeRot(s)) {
    // 旋转后的矩形 / 椭圆：从高处竖直向下打一条射线，首次命中点即顶面
    const yTop = -100000;
    const t = segmentSolid(s, x, yTop, x, 100000);
    return t >= 0 ? yTop + t * 200000 : null;
  }
  if (x < s.x || x > s.x + s.w) return null;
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
