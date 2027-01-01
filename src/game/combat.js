// 命中检测：射线（线段）与实体（矩形/椭圆/多边形）/玩家的相交测试。纯函数，无 DOM 依赖，之后服务端可复用。
import { segmentRect, segmentSolid, solidBounds } from './geometry.js';

export { segmentRect };

// 线段与所有实体（含板子、椭圆、多边形）求最近命中：返回 {t, x, y} 或 null
export function raycastSolids(x0, y0, x1, y1, solids) {
  let best = null;
  let bestT = Infinity;
  for (const s of solids) {
    // 粗筛：包围盒（旋转形状取真实轴对齐包围盒）
    const bb = solidBounds(s);
    if (x0 > bb.x + bb.w && x1 > bb.x + bb.w) continue;
    if (x0 < bb.x && x1 < bb.x) continue;
    if (y0 > bb.y + bb.h && y1 > bb.y + bb.h) continue;
    if (y0 < bb.y && y1 < bb.y) continue;
    const t = segmentSolid(s, x0, y0, x1, y1);
    if (t >= 0 && t < bestT) {
      bestT = t;
      best = { t, x: x0 + (x1 - x0) * t, y: y0 + (y1 - y0) * t };
    }
  }
  return best;
}

// 线段与存活玩家碰撞盒求最近命中：返回 {t, x, y, player}（x/y 为命中点，用于判定爆头/飘字位置）或 null
// ignore：要跳过的玩家 id 数组（穿透弹已命中的目标不会再次命中）
// ownerTeam：组队模式下的子弹所属队伍（同队玩家直接跳过，不挡子弹也不受伤害）
export function raycastPlayers(x0, y0, x1, y1, players, excludeId, ignore = null, ownerTeam = null) {
  let best = null;
  let bestT = Infinity;
  for (const p of players) {
    if (!p.alive || p.id === excludeId) continue;
    if (ownerTeam && p.team === ownerTeam) continue;
    if (ignore && ignore.length && ignore.includes(p.id)) continue;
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
