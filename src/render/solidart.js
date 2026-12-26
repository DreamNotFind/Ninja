// 实体图形与材质绘制：矩形 / 椭圆 / 多边形通用路径与程序化材质（无贴图）
// 游戏世界渲染、地图编辑器、材质色板共用这一套，保证编辑器里看到的就是游戏里的样子。
import { TAU } from '../core/math.js';
import { getMaterial } from '../game/materials.js';

// 把实体轮廓描成当前路径（不 fill/stroke），调用方按需 fill/clip/stroke
export function traceSolidPath(ctx, s) {
  ctx.beginPath();
  const shape = s.shape || 'rect';
  if (shape === 'ellipse') {
    ctx.ellipse(s.cx, s.cy, s.rx, s.ry, 0, 0, TAU);
  } else if (shape === 'poly') {
    const pts = s.points;
    if (!pts || pts.length < 2) return;
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.closePath();
  } else {
    ctx.rect(s.x, s.y, s.w, s.h);
  }
}

/**
 * 画一个实体。opts.strokeScale 用于把描边加粗（编辑器缩得很小的时候保持轮廓可见）。
 */
export function drawSolid(ctx, s, opts = {}) {
  const mat = s.mat || 'stone';
  const shape = s.shape || 'rect';
  if (shape === 'rect' && LEGACY[mat]) {
    LEGACY[mat](ctx, s);
    return;
  }
  drawGeneric(ctx, s, mat, opts.strokeScale || 1);
}

// ---------- 内置矩形材质的经典画法（与旧版视觉一致） ----------

function rr(ctx, x, y, w, h, r) {
  const k = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + k, y);
  ctx.arcTo(x + w, y, x + w, y + h, k);
  ctx.arcTo(x + w, y + h, x, y + h, k);
  ctx.arcTo(x, y + h, x, y, k);
  ctx.arcTo(x, y, x + w, y, k);
  ctx.closePath();
}

function glowLine(ctx, x0, x1, y, w) {
  if (x1 - x0 < 16) return;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(140, 245, 230, 0.15)';
  ctx.lineWidth = w * 4.6;
  ctx.beginPath();
  ctx.moveTo(x0 + 8, y);
  ctx.lineTo(x1 - 8, y);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(140, 245, 230, 0.92)';
  ctx.lineWidth = w;
  ctx.beginPath();
  ctx.moveTo(x0 + 8, y);
  ctx.lineTo(x1 - 8, y);
  ctx.stroke();
  ctx.restore();
}

function hash2(a, b) {
  let h = (Math.imul(a, 374761393) + Math.imul(b, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) | 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function drawGroundLegacy(ctx, s) {
  const x0 = s.x;
  const x1 = s.x + s.w;

  const g = ctx.createLinearGradient(0, s.y, 0, s.y + 360);
  g.addColorStop(0, '#1c2448');
  g.addColorStop(1, '#0a0e22');
  ctx.fillStyle = g;
  ctx.fillRect(x0, s.y, s.w, s.h);

  ctx.strokeStyle = 'rgba(0, 0, 0, 0.28)';
  ctx.lineWidth = 2;
  const bottom = s.y + Math.min(s.h, 420);
  for (let yy = s.y + 38; yy < bottom; yy += 46) {
    ctx.beginPath();
    ctx.moveTo(x0, yy);
    ctx.lineTo(x1, yy);
    ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(120, 150, 220, 0.08)';
  ctx.lineWidth = 2;
  let row = 0;
  for (let yy = s.y + 2; yy < bottom; yy += 46, row++) {
    const offset = row % 2 === 0 ? 0 : 70;
    const base = Math.floor(x0 / 140) * 140;
    for (let xx = base + offset; xx < x1; xx += 140) {
      if (xx < x0) continue;
      ctx.beginPath();
      ctx.moveTo(xx, yy);
      ctx.lineTo(xx, yy + 44);
      ctx.stroke();
    }
  }

  glowLine(ctx, x0, x1, s.y + 1.8, 2.6);
}

function drawBlockLegacy(ctx, s) {
  const roofH = Math.min(16, s.h * 0.35);

  ctx.fillStyle = '#101632';
  ctx.fillRect(s.x - 12, s.y, s.w + 24, roofH);

  const g = ctx.createLinearGradient(0, s.y + roofH, 0, s.y + s.h);
  g.addColorStop(0, '#1f2749');
  g.addColorStop(1, '#0f152f');
  ctx.fillStyle = g;
  ctx.fillRect(s.x, s.y + roofH, s.w, s.h - roofH);

  ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
  ctx.fillRect(s.x, s.y + roofH, s.w, 9);

  ctx.strokeStyle = 'rgba(0, 0, 0, 0.22)';
  ctx.lineWidth = 2;
  for (let xx = s.x + 84; xx < s.x + s.w - 20; xx += 84) {
    ctx.beginPath();
    ctx.moveTo(xx, s.y + roofH + 9);
    ctx.lineTo(xx, s.y + s.h);
    ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(140, 170, 255, 0.06)';
  ctx.lineWidth = 1.5;
  for (let yy = s.y + roofH + 86; yy < s.y + s.h - 10; yy += 76) {
    ctx.beginPath();
    ctx.moveTo(s.x, yy);
    ctx.lineTo(s.x + s.w, yy);
    ctx.stroke();
  }

  const cols = Math.floor((s.w - 60) / 56);
  const rows = Math.floor((s.h - 96) / 70);
  if (cols > 0 && rows > 0) {
    const ox = s.x + (s.w - ((cols - 1) * 56 + 16)) / 2;
    const maxWin = 64;
    let count = 0;
    for (let r = 0; r < rows && count < maxWin; r++) {
      for (let c = 0; c < cols && count < maxWin; c++, count++) {
        const wx = ox + c * 56;
        const wy = s.y + 52 + r * 70;
        const lit = hash2(Math.round(s.x), r * 13 + c) > 0.42;
        if (lit) {
          ctx.fillStyle = 'rgba(255, 196, 110, 0.14)';
          rr(ctx, wx - 5, wy - 5, 26, 32, 6);
          ctx.fill();
          ctx.fillStyle = '#ffcf80';
          rr(ctx, wx, wy, 16, 22, 2.5);
          ctx.fill();
          ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
          rr(ctx, wx + 2, wy + 2, 5, 8, 1.5);
          ctx.fill();
        } else {
          ctx.fillStyle = 'rgba(8, 12, 30, 0.75)';
          rr(ctx, wx, wy, 16, 22, 2.5);
          ctx.fill();
        }
      }
    }
  }

  glowLine(ctx, s.x - 12, s.x + s.w + 12, s.y + 1.8, 2.4);
}

function drawCrateLegacy(ctx, s) {
  ctx.fillStyle = '#1b2447';
  rr(ctx, s.x, s.y, s.w, s.h, 3);
  ctx.fill();

  ctx.strokeStyle = 'rgba(8, 12, 30, 0.55)';
  ctx.lineWidth = 2.5;
  const inset = Math.min(7, s.w * 0.18, s.h * 0.18);
  ctx.beginPath();
  ctx.moveTo(s.x + inset, s.y + inset);
  ctx.lineTo(s.x + s.w - inset, s.y + s.h - inset);
  ctx.moveTo(s.x + s.w - inset, s.y + inset);
  ctx.lineTo(s.x + inset, s.y + s.h - inset);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(120, 170, 230, 0.24)';
  ctx.lineWidth = 2;
  rr(ctx, s.x + 1, s.y + 1, s.w - 2, s.h - 2, 3);
  ctx.stroke();

  glowLine(ctx, s.x, s.x + s.w, s.y + 1.8, 2.2);
}

function drawPlatLegacy(ctx, s) {
  ctx.fillStyle = 'rgba(3, 6, 18, 0.32)';
  rr(ctx, s.x + 12, s.y + s.h + 6, s.w - 24, 10, 5);
  ctx.fill();

  const g = ctx.createLinearGradient(0, s.y, 0, s.y + s.h);
  g.addColorStop(0, '#2a3560');
  g.addColorStop(1, '#151b3a');
  ctx.fillStyle = g;
  rr(ctx, s.x, s.y, s.w, s.h, Math.min(5, s.h / 2));
  ctx.fill();

  const cap = Math.min(13, s.w * 0.2, s.h * 0.85);
  ctx.fillStyle = '#0e1430';
  rr(ctx, s.x, s.y + 4, cap, Math.max(1, s.h - 4), 3);
  ctx.fill();
  rr(ctx, s.x + s.w - cap, s.y + 4, cap, Math.max(1, s.h - 4), 3);
  ctx.fill();

  if (s.h > 12) {
    ctx.strokeStyle = 'rgba(94, 180, 234, 0.2)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(s.x + 14, s.y + s.h - 1);
    ctx.lineTo(s.x + s.w - 14, s.y + s.h - 1);
    ctx.stroke();
  }

  glowLine(ctx, s.x + 2, s.x + s.w - 2, s.y + 1.8, 2.4);
}

const LEGACY = {
  ground: drawGroundLegacy,
  block: drawBlockLegacy,
  crate: drawCrateLegacy,
  plat: drawPlatLegacy,
};

// ---------- 通用材质画法（椭圆/多边形/新材质） ----------

function drawGeneric(ctx, s, matId, strokeScale) {
  const m = getMaterial(matId);
  const x = s.x;
  const y = s.y;
  const w = s.w;
  const h = s.h;

  // 底色渐变
  ctx.save();
  traceSolidPath(ctx, s);
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, m.light);
  g.addColorStop(1, m.dark);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.clip();

  switch (matId) {
    case 'ground': textureGround(ctx, x, y, w, h); break;
    case 'block': textureBlock(ctx, x, y, w, h); break;
    case 'crate': textureCrate(ctx, x, y, w, h); break;
    case 'plat': texturePlat(ctx, x, y, w, h); break;
    case 'metal': textureMetal(ctx, x, y, w, h); break;
    case 'stone':
    default: textureStone(ctx, x, y, w, h); break;
  }

  // 顶部受光带
  if (h > 6) {
    const band = ctx.createLinearGradient(0, y, 0, y + Math.min(18, h * 0.3));
    band.addColorStop(0, 'rgba(255, 255, 255, 0.12)');
    band.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = band;
    ctx.fillRect(x, y, w, Math.min(18, h * 0.3));
  }
  ctx.restore();

  // 轮廓：外发光 + 亮边
  ctx.save();
  ctx.lineJoin = 'round';
  traceSolidPath(ctx, s);
  ctx.strokeStyle = m.rim;
  ctx.globalAlpha = 0.2;
  ctx.lineWidth = 5 * strokeScale;
  ctx.stroke();
  ctx.globalAlpha = 0.82;
  ctx.lineWidth = 1.6 * strokeScale;
  ctx.stroke();
  ctx.restore();
}

function textureGround(ctx, x, y, w, h) {
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.28)';
  ctx.lineWidth = 2;
  const bottom = y + Math.min(h, 520);
  for (let yy = y + 38; yy < bottom; yy += 46) {
    ctx.beginPath();
    ctx.moveTo(x, yy);
    ctx.lineTo(x + w, yy);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(120, 150, 220, 0.10)';
  ctx.lineWidth = 2;
  let row = 0;
  for (let yy = y + 2; yy < bottom; yy += 46, row++) {
    const offset = row % 2 === 0 ? 0 : 70;
    for (let xx = x + offset + 10; xx < x + w; xx += 140) {
      ctx.beginPath();
      ctx.moveTo(xx, yy);
      ctx.lineTo(xx, yy + 44);
      ctx.stroke();
    }
  }
}

function textureBlock(ctx, x, y, w, h) {
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.24)';
  ctx.lineWidth = 2;
  for (let xx = x + 84; xx < x + w - 12; xx += 84) {
    ctx.beginPath();
    ctx.moveTo(xx, y);
    ctx.lineTo(xx, y + h);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(140, 170, 255, 0.08)';
  ctx.lineWidth = 1.5;
  for (let yy = y + 56; yy < y + h - 8; yy += 70) {
    ctx.beginPath();
    ctx.moveTo(x, yy);
    ctx.lineTo(x + w, yy);
    ctx.stroke();
  }
  const cols = Math.floor((w - 34) / 56);
  const rows = Math.floor((h - 30) / 70);
  if (cols > 0 && rows > 0) {
    const ox = x + (w - ((cols - 1) * 56 + 16)) / 2;
    let count = 0;
    for (let r = 0; r < rows && count < 60; r++) {
      for (let c = 0; c < cols && count < 60; c++, count++) {
        const wx = ox + c * 56;
        const wy = y + 26 + r * 70;
        const lit = hash2(Math.round(x), r * 13 + c) > 0.42;
        if (lit) {
          ctx.fillStyle = 'rgba(255, 196, 110, 0.16)';
          rr(ctx, wx - 5, wy - 5, 26, 32, 6);
          ctx.fill();
          ctx.fillStyle = '#ffcf80';
          rr(ctx, wx, wy, 16, 22, 2.5);
          ctx.fill();
          ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
          rr(ctx, wx + 2, wy + 2, 5, 8, 1.5);
          ctx.fill();
        } else {
          ctx.fillStyle = 'rgba(8, 12, 30, 0.75)';
          rr(ctx, wx, wy, 16, 22, 2.5);
          ctx.fill();
        }
      }
    }
  }
}

function textureCrate(ctx, x, y, w, h) {
  const inset = Math.min(9, w * 0.16, h * 0.16);
  ctx.strokeStyle = 'rgba(8, 12, 30, 0.55)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(x + inset, y + inset);
  ctx.lineTo(x + w - inset, y + h - inset);
  ctx.moveTo(x + w - inset, y + inset);
  ctx.lineTo(x + inset, y + h - inset);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(150, 190, 245, 0.14)';
  ctx.lineWidth = 2;
  for (let yy = y + 28; yy < y + h - 6; yy += 34) {
    ctx.beginPath();
    ctx.moveTo(x + 4, yy);
    ctx.lineTo(x + w - 4, yy);
    ctx.stroke();
  }
}

function texturePlat(ctx, x, y, w, h) {
  ctx.fillStyle = 'rgba(140, 245, 230, 0.12)';
  ctx.fillRect(x, y + 2, w, Math.min(5, Math.max(1, h * 0.22)));
  ctx.strokeStyle = 'rgba(94, 180, 234, 0.26)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(x + 6, y + h - 1.5);
  ctx.lineTo(x + w - 6, y + h - 1.5);
  ctx.stroke();
}

function textureStone(ctx, x, y, w, h) {
  const seed = Math.round(x * 0.13) + Math.round(y * 0.29) * 7;
  const n = Math.max(7, Math.min(44, Math.round((w + h) / 70)));
  const maxR = Math.min(34, Math.max(9, Math.min(w, h) * 0.28));
  for (let i = 0; i < n; i++) {
    const cx = x + hash2(i * 3 + 1, seed) * w;
    const cy = y + hash2(i * 3 + 2, seed + 5) * h;
    const r = 7 + hash2(i * 3 + 3, seed + 11) * maxR;
    const sides = 3 + Math.floor(hash2(i * 5 + 4, seed + 3) * 3);
    const rot = hash2(i * 7 + 6, seed + 9) * TAU;
    ctx.beginPath();
    for (let k = 0; k < sides; k++) {
      const a = rot + (k / sides) * TAU + (hash2(i * 11 + k, seed) - 0.5) * 0.5;
      const rr2 = r * (0.65 + hash2(i * 13 + k, seed + 2) * 0.5);
      const px = cx + Math.cos(a) * rr2 * 1.3;
      const py = cy + Math.sin(a) * rr2 * 0.85;
      if (k === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = i % 2 === 0 ? 'rgba(180, 205, 245, 0.06)' : 'rgba(4, 8, 22, 0.18)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(190, 210, 250, 0.10)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }
  // 几条细裂纹
  ctx.strokeStyle = 'rgba(8, 12, 28, 0.32)';
  ctx.lineWidth = 1.6;
  for (let i = 0; i < 3; i++) {
    const sx = x + hash2(i + 21, seed) * w;
    const sy = y + hash2(i + 31, seed) * h;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx + (hash2(i + 41, seed) - 0.5) * w * 0.4, sy + (hash2(i + 51, seed) - 0.5) * h * 0.3);
    ctx.lineTo(sx + (hash2(i + 61, seed) - 0.5) * w * 0.55, sy + (hash2(i + 71, seed) - 0.5) * h * 0.45);
    ctx.stroke();
  }
}

function textureMetal(ctx, x, y, w, h) {
  // 斜向拉丝高光
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
  ctx.lineWidth = 16;
  for (let xx = x - h; xx < x + w; xx += 64) {
    ctx.beginPath();
    ctx.moveTo(xx, y + h);
    ctx.lineTo(xx + h * 0.9, y);
    ctx.stroke();
  }
  // 铆钉：沿包围盒内圈排布，被形状裁剪后只留下轮廓附近的点
  const rx = x + 10;
  const ry = y + 10;
  const rw = w - 20;
  const rh = h - 20;
  if (rw > 4 && rh > 4) {
    const step = 34;
    const dot = (px, py) => {
      ctx.fillStyle = 'rgba(8, 12, 26, 0.55)';
      ctx.beginPath();
      ctx.arc(px, py, 2.3, 0, TAU);
      ctx.fill();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.4)';
      ctx.beginPath();
      ctx.arc(px - 0.7, py - 0.7, 0.9, 0, TAU);
      ctx.fill();
    };
    let count = 0;
    for (let xx = rx; xx <= rx + rw + 0.1 && count < 160; xx += step, count++) {
      dot(xx, ry);
      dot(xx, ry + rh);
    }
    for (let yy = ry + step; yy < ry + rh - 1 && count < 160; yy += step, count++) {
      dot(rx, yy);
      dot(rx + rw, yy);
    }
  } else {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x + 4, y + h * 0.45);
    ctx.lineTo(x + w - 4, y + h * 0.45);
    ctx.stroke();
  }
}
