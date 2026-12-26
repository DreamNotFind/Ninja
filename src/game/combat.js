// 命中检测：射线（线段）与矩形/玩家的相交测试。纯函数，无 DOM 依赖，之后服务端可复用。

// 线段 (x0,y0)->(x1,y1) 与轴对齐矩形 r={x,y,w,h} 的首次相交参数 t ∈ [0,1]；不相交返回 -1
export function segmentRect(x0, y0, x1, y1, r) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  let tmin = 0;
  let tmax = 1;

  // X 轴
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

  // Y 轴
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

  return tmin;
}

// 线段与所有实体（含单向平台板）求最近命中：返回 {t, x, y} 或 null
export function raycastSolids(x0, y0, x1, y1, solids) {
  let best = null;
  let bestT = Infinity;
  for (const s of solids) {
    // 粗筛：包围盒
    if (x0 > s.x + s.w && x1 > s.x + s.w) continue;
    if (x0 < s.x && x1 < s.x) continue;
    if (y0 > s.y + s.h && y1 > s.y + s.h) continue;
    if (y0 < s.y && y1 < s.y) continue;
    const t = segmentRect(x0, y0, x1, y1, s);
    if (t >= 0 && t < bestT) {
      bestT = t;
      best = { t, x: x0 + (x1 - x0) * t, y: y0 + (y1 - y0) * t };
    }
  }
  return best;
}

// 线段与存活玩家碰撞盒求最近命中：返回 {t, x, y, player}（x/y 为命中点，用于判定爆头/飘字位置）或 null
export function raycastPlayers(x0, y0, x1, y1, players, excludeId) {
  let best = null;
  let bestT = Infinity;
  for (const p of players) {
    if (!p.alive || p.id === excludeId) continue;
    const half = p.width / 2;
    const box = { x: p.x - half, y: p.y - p.height, w: p.width, h: p.height };
    const t = segmentRect(x0, y0, x1, y1, box);
    if (t >= 0 && t < bestT) {
      bestT = t;
      best = { t, x: x0 + (x1 - x0) * t, y: y0 + (y1 - y0) * t, player: p };
    }
  }
  return best;
}
