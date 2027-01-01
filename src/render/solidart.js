// 实体图形与材质绘制：矩形 / 椭圆 / 多边形通用路径与程序化材质（无贴图）
// 游戏世界渲染、地图编辑器、材质色板共用这一套，保证编辑器里看到的就是游戏里的样子。
import { TAU } from '../core/math.js';
import { getMaterial } from '../game/materials.js';

// 把实体轮廓描成当前路径（不 fill/stroke），调用方按需 fill/clip/stroke
// 旋转的矩形 / 椭圆先在本地坐标建路径再通过画布变换落到世界坐标（路径点按当时变换固化）
export function traceSolidPath(ctx, s) {
  const shape = s.shape || 'rect';
  const rot = (shape === 'rect' || shape === 'ellipse') && Number.isFinite(s.rot) ? s.rot : 0;
  if (rot) {
    ctx.beginPath();
    ctx.save();
    if (shape === 'ellipse') {
      ctx.translate(s.cx, s.cy);
      ctx.rotate(rot);
      ctx.ellipse(0, 0, s.rx, s.ry, 0, 0, TAU);
    } else {
      ctx.translate(s.x + s.w / 2, s.y + s.h / 2);
      ctx.rotate(rot);
      ctx.rect(-s.w / 2, -s.h / 2, s.w, s.h);
    }
    ctx.restore();
    return;
  }
  ctx.beginPath();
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
  const rot = (shape === 'rect' || shape === 'ellipse') && Number.isFinite(s.rot) ? s.rot : 0;
  if (rot) {
    // 旋转形状：变换到以中心为原点的本地坐标系，复用同一套材质画法（纹理随形状一起旋转）
    ctx.save();
    if (shape === 'ellipse') {
      ctx.translate(s.cx, s.cy);
      ctx.rotate(rot);
      drawSolid(ctx, { ...s, shape: 'ellipse', cx: 0, cy: 0, x: -s.rx, y: -s.ry, w: s.rx * 2, h: s.ry * 2, rot: 0 }, opts);
    } else {
      ctx.translate(s.x + s.w / 2, s.y + s.h / 2);
      ctx.rotate(rot);
      drawSolid(ctx, { ...s, shape: 'rect', x: -s.w / 2, y: -s.h / 2, w: s.w, h: s.h, rot: 0 }, opts);
    }
    ctx.restore();
    return;
  }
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

  switch (m.tex || matId) {
    case 'ground': textureGround(ctx, x, y, w, h); break;
    case 'block': textureBlock(ctx, x, y, w, h); break;
    case 'crate': textureCrate(ctx, x, y, w, h); break;
    case 'plat': texturePlat(ctx, x, y, w, h); break;
    case 'metal': textureMetal(ctx, x, y, w, h); break;
    case 'brick': textureBrick(ctx, x, y, w, h); break;
    case 'wood': textureWood(ctx, x, y, w, h); break;
    case 'sand': textureSand(ctx, x, y, w, h); break;
    case 'moss': textureMoss(ctx, x, y, w, h); break;
    case 'ice': textureIce(ctx, x, y, w, h); break;
    case 'gold': textureGold(ctx, x, y, w, h); break;
    case 'obsidian': textureObsidian(ctx, x, y, w, h); break;
    case 'lava': textureLava(ctx, x, y, w, h); break;
    case 'neon': textureNeon(ctx, x, y, w, h); break;
    case 'rust': textureRust(ctx, x, y, w, h); break;
    case 'toxic': textureToxic(ctx, x, y, w, h); break;
    case 'circuit': textureCircuit(ctx, x, y, w, h); break;
    case 'cosmic': textureCosmic(ctx, x, y, w, h); break;
    case 'marble': textureMarble(ctx, x, y, w, h); break;
    case 'bamboo': textureBamboo(ctx, x, y, w, h); break;
    case 'coral': textureCoral(ctx, x, y, w, h); break;
    case 'terracotta': textureTerracotta(ctx, x, y, w, h); break;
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

// ---------- 新增材质纹理：暗色系（黑曜石 / 熔岩 / 霓虹块）与亮色系（红砖 / 木板 / 砂岩 / 苔石 / 冰晶 / 黄金） ----------

// 红砖：错缝砌筑 + 砖块明暗差异 + 灰浆缝和砖面高光
function textureBrick(ctx, x, y, w, h) {
  const bh = 22;
  const bw = 44;
  const rows = Math.min(Math.ceil(h / bh) + 1, 44);
  const cols = Math.min(Math.ceil(w / bw) + 2, 64);
  for (let r = 0; r < rows; r++) {
    const yy = y + r * bh;
    if (yy > y + h) break;
    const cut = yy + bh > y + h ? y + h - yy : bh;
    // 横缝
    ctx.fillStyle = 'rgba(58, 20, 12, 0.42)';
    ctx.fillRect(x, yy, w, 1.8);
    const off = r % 2 ? bw / 2 : 0;
    const start = x - bw + off;
    for (let c = 0; c < cols; c++) {
      const bx = start + c * bw;
      if (bx > x + w) break;
      if (bx + bw < x) continue;
      const x0 = Math.max(x, bx);
      const x1 = Math.min(x + w, bx + bw);
      if (x1 - x0 < 1) continue;
      // 竖缝
      ctx.fillStyle = 'rgba(58, 20, 12, 0.42)';
      ctx.fillRect(bx - 0.9, yy, 1.8, cut);
      const hv = hash2(Math.round(bx * 0.37), r * 7 + 3);
      if (hv > 0.52) {
        ctx.fillStyle = `rgba(255, 214, 178, ${0.05 + (hv - 0.52) * 0.34})`;
        ctx.fillRect(x0 + 1, yy + 2, x1 - x0 - 2, cut - 2);
      } else if (hv < 0.3) {
        ctx.fillStyle = 'rgba(46, 12, 10, 0.17)';
        ctx.fillRect(x0 + 1, yy + 2, x1 - x0 - 2, cut - 2);
      }
      // 砖面高光 / 底边阴影
      ctx.fillStyle = 'rgba(255, 232, 206, 0.2)';
      ctx.fillRect(x0 + 1.6, yy + 2.2, x1 - x0 - 3.2, 1.6);
      ctx.fillStyle = 'rgba(46, 12, 10, 0.2)';
      ctx.fillRect(x0 + 1.6, yy + Math.max(3, cut - 3), x1 - x0 - 3.2, 1.6);
    }
  }
}

// 木板：横向拼板 + 木纹曲线 + 接缝钉帽
function textureWood(ctx, x, y, w, h) {
  const bh = 27;
  const rows = Math.min(Math.ceil(h / bh) + 1, 42);
  for (let r = 0; r < rows; r++) {
    const yy = y + r * bh;
    if (yy > y + h) break;
    const cut = Math.min(bh, y + h - yy);
    ctx.fillStyle = 'rgba(62, 36, 12, 0.36)';
    ctx.fillRect(x, yy, w, 1.8);
    // 木纹
    ctx.strokeStyle = 'rgba(84, 48, 16, 0.24)';
    ctx.lineWidth = 1.2;
    for (let g = 0; g < 2; g++) {
      const gy = yy + 8 + g * 10 + hash2(r * 5 + g, 11) * 2;
      ctx.beginPath();
      for (let xx = x; xx <= x + w; xx += 36) {
        const oy = Math.sin(xx * 0.034 + r * 1.7 + g * 2.1) * 1.9;
        if (xx === x) ctx.moveTo(xx, gy + oy);
        else ctx.lineTo(xx, gy + oy);
      }
      ctx.stroke();
    }
    // 板缝与钉帽
    const step = 130;
    let cols = 0;
    for (let xx = x + (r % 2 ? 84 : 34); xx < x + w && cols < 28; xx += step, cols++) {
      ctx.fillStyle = 'rgba(62, 36, 12, 0.4)';
      ctx.fillRect(xx, yy, 1.6, cut);
      ctx.fillStyle = 'rgba(46, 26, 10, 0.55)';
      ctx.beginPath();
      ctx.arc(xx - 6, yy + cut / 2, 1.5, 0, TAU);
      ctx.arc(xx + 7.5, yy + cut / 2, 1.5, 0, TAU);
      ctx.fill();
      ctx.fillStyle = 'rgba(255, 236, 190, 0.5)';
      ctx.beginPath();
      ctx.arc(xx - 6.4, yy + cut / 2 - 0.5, 0.6, 0, TAU);
      ctx.arc(xx + 7.1, yy + cut / 2 - 0.5, 0.6, 0, TAU);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(255, 238, 196, 0.16)';
    ctx.fillRect(x, yy + 2, w, 1.5);
  }
  // 木节
  const knots = Math.min(5, Math.max(2, Math.round((w * h) / 90000)));
  for (let i = 0; i < knots; i++) {
    const kx = x + hash2(i + 5, Math.round(x * 0.2)) * w;
    const ky = y + hash2(i + 9, Math.round(y * 0.2)) * h;
    ctx.strokeStyle = 'rgba(84, 48, 16, 0.35)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.ellipse(kx, ky, 6, 3.2, 0, 0, TAU);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(kx, ky, 2.6, 1.4, 0, 0, TAU);
    ctx.fillStyle = 'rgba(84, 48, 16, 0.3)';
    ctx.fill();
  }
}

// 砂岩：风吹出的波浪层理 + 细沙颗粒
function textureSand(ctx, x, y, w, h) {
  const rows = Math.min(Math.ceil(h / 24) + 1, 46);
  for (let r = 0; r < rows; r++) {
    const yy = y + r * 24;
    if (yy > y + h) break;
    ctx.strokeStyle = r % 2 ? 'rgba(110, 78, 36, 0.24)' : 'rgba(255, 248, 222, 0.3)';
    ctx.lineWidth = r % 2 ? 2 : 1.4;
    ctx.beginPath();
    for (let xx = x; xx <= x + w; xx += 28) {
      const oy = Math.sin(xx * 0.026 + r * 1.3) * 5 + Math.sin(xx * 0.061 + r * 0.7) * 2;
      if (xx === x) ctx.moveTo(xx, yy + oy);
      else ctx.lineTo(xx, yy + oy);
    }
    ctx.stroke();
  }
  // 细沙颗粒
  const n = Math.min(90, Math.max(10, Math.round((w + h) / 34)));
  for (let i = 0; i < n; i++) {
    const px = x + hash2(i * 3 + 1, Math.round(x * 0.3)) * w;
    const py = y + hash2(i * 3 + 2, Math.round(y * 0.3)) * h;
    ctx.fillStyle = i % 3 ? 'rgba(120, 86, 42, 0.3)' : 'rgba(255, 250, 230, 0.5)';
    ctx.fillRect(px, py, 1.8, 1.8);
  }
}

// 苔石：圆润的浅色石块 + 青苔斑块
function textureMoss(ctx, x, y, w, h) {
  const seed = Math.round(x * 0.13) + Math.round(y * 0.29) * 7;
  const n = Math.max(5, Math.min(26, Math.round((w + h) / 90)));
  const maxR = Math.min(30, Math.max(8, Math.min(w, h) * 0.3));
  for (let i = 0; i < n; i++) {
    const cx = x + hash2(i * 3 + 1, seed) * w;
    const cy = y + hash2(i * 3 + 2, seed + 5) * h;
    const r = 8 + hash2(i * 3 + 3, seed + 11) * maxR;
    ctx.beginPath();
    ctx.ellipse(cx, cy, r * 1.2, r * 0.9, (hash2(i, seed) - 0.5) * 0.8, 0, TAU);
    ctx.fillStyle = i % 2 === 0 ? 'rgba(232, 248, 214, 0.14)' : 'rgba(40, 60, 34, 0.2)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(30, 48, 26, 0.24)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    // 石块受光高光
    ctx.strokeStyle = 'rgba(255, 255, 240, 0.28)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(cx - r * 0.15, cy - r * 0.12, r * 0.62, r * 0.4, 0, Math.PI * 1.05, Math.PI * 1.85);
    ctx.stroke();
  }
  // 青苔斑块
  const moss = Math.max(6, Math.min(40, Math.round((w + h) / 46)));
  for (let i = 0; i < moss; i++) {
    const mx = x + hash2(i * 7 + 3, seed + 17) * w;
    const my = y + hash2(i * 7 + 4, seed + 23) * h;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(120, 170, 84, 0.42)' : 'rgba(86, 138, 64, 0.34)';
    ctx.beginPath();
    ctx.ellipse(mx, my, 4 + hash2(i, seed + 3) * 7, 3 + hash2(i + 1, seed + 4) * 4, hash2(i, seed) * 3, 0, TAU);
    ctx.fill();
  }
}

// 冰晶：亮色斜向反光带 + 冰裂纹 + 闪点
function textureIce(ctx, x, y, w, h) {
  // 斜向反光带
  ctx.save();
  for (let i = 0; i < 4; i++) {
    const bx = x + w * (0.12 + i * 0.24) + hash2(i + 1, Math.round(x + y)) * 30;
    const bw = 14 + hash2(i + 5, 9) * 26;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.2)';
    ctx.beginPath();
    ctx.moveTo(bx, y);
    ctx.lineTo(bx + bw, y);
    ctx.lineTo(bx + bw - h * 0.7, y + h);
    ctx.lineTo(bx - h * 0.7, y + h);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
  // 冰裂纹
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
  ctx.lineWidth = 1.4;
  ctx.lineJoin = 'round';
  const n = Math.min(8, Math.max(3, Math.round((w + h) / 150)));
  for (let i = 0; i < n; i++) {
    const sx = x + hash2(i + 21, 7) * w;
    const sy = y + hash2(i + 31, 13) * h;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx + (hash2(i + 41, 3) - 0.5) * w * 0.45, sy + (hash2(i + 51, 5) - 0.5) * h * 0.5);
    ctx.lineTo(sx + (hash2(i + 61, 9) - 0.5) * w * 0.65, sy + (hash2(i + 71, 11) - 0.5) * h * 0.7);
    ctx.stroke();
  }
  // 闪点
  const sp = Math.min(26, Math.max(5, Math.round((w + h) / 70)));
  for (let i = 0; i < sp; i++) {
    const px = x + hash2(i * 5 + 2, 21) * w;
    const py = y + hash2(i * 5 + 3, 31) * h;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.beginPath();
    ctx.arc(px, py, 1.2 + hash2(i, 41) * 1.3, 0, TAU);
    ctx.fill();
  }
  // 底部淡蓝阴影
  const g = ctx.createLinearGradient(0, y + h * 0.55, 0, y + h);
  g.addColorStop(0, 'rgba(60, 130, 190, 0)');
  g.addColorStop(1, 'rgba(40, 100, 160, 0.34)');
  ctx.fillStyle = g;
  ctx.fillRect(x, y + h * 0.55, w, h * 0.45);
}

// 黄金：金锭分格 + 斜向耀眼高光 + 星芒闪点
function textureGold(ctx, x, y, w, h) {
  const bh = 38;
  const bw = 58;
  const rows = Math.min(Math.ceil(h / bh) + 1, 34);
  const cols = Math.min(Math.ceil(w / bw) + 1, 46);
  for (let r = 0; r < rows; r++) {
    const yy = y + r * bh;
    if (yy > y + h) break;
    for (let c = 0; c < cols; c++) {
      const bx = x + c * bw + (r % 2 ? bw / 2 : 0);
      if (bx > x + w) break;
      // 金锭内框
      ctx.strokeStyle = 'rgba(120, 76, 8, 0.42)';
      ctx.lineWidth = 1.6;
      ctx.strokeRect(bx + 1.5, yy + 1.5, bw - 3, bh - 3);
      ctx.fillStyle = 'rgba(255, 250, 214, 0.3)';
      ctx.fillRect(bx + 4, yy + 4, bw - 8, 2.2);
      ctx.fillStyle = 'rgba(120, 76, 8, 0.28)';
      ctx.fillRect(bx + 4, yy + bh - 6, bw - 8, 2.2);
    }
  }
  // 斜向高光带
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 3; i++) {
    const bx = x - h * 0.5 + (w + h) * (0.2 + i * 0.3);
    ctx.fillStyle = 'rgba(255, 246, 190, 0.22)';
    ctx.beginPath();
    ctx.moveTo(bx, y + h);
    ctx.lineTo(bx + h * 0.9, y);
    ctx.lineTo(bx + h * 0.9 + 18, y);
    ctx.lineTo(bx + 18, y + h);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
  // 星芒闪点
  const n = Math.min(18, Math.max(4, Math.round((w + h) / 90)));
  for (let i = 0; i < n; i++) {
    const px = x + hash2(i * 3 + 8, 51) * w;
    const py = y + hash2(i * 3 + 9, 61) * h;
    const r = 3 + hash2(i, 71) * 4;
    ctx.strokeStyle = 'rgba(255, 255, 240, 0.85)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(px - r, py);
    ctx.lineTo(px + r, py);
    ctx.moveTo(px, py - r);
    ctx.lineTo(px, py + r);
    ctx.stroke();
  }
}

// 黑曜石：深色玻璃质晶体，锐利多面切角与冷色高光
function textureObsidian(ctx, x, y, w, h) {
  const seed = Math.round(x * 0.21) + Math.round(y * 0.17) * 9;
  const n = Math.max(6, Math.min(30, Math.round((w + h) / 80)));
  for (let i = 0; i < n; i++) {
    const cx = x + hash2(i * 3 + 1, seed) * w;
    const cy = y + hash2(i * 3 + 2, seed + 7) * h;
    const r = 16 + hash2(i * 3 + 3, seed + 13) * Math.min(56, Math.max(18, Math.min(w, h) * 0.5));
    const sides = 3 + Math.floor(hash2(i * 5, seed + 5) * 2);
    const rot = hash2(i * 7, seed + 3) * TAU;
    const pts = [];
    for (let k = 0; k < sides; k++) {
      const a = rot + (k / sides) * TAU + (hash2(i * 11 + k, seed) - 0.5) * 0.55;
      const rr = r * (0.55 + hash2(i * 13 + k, seed + 2) * 0.6);
      pts.push([cx + Math.cos(a) * rr * 1.25, cy + Math.sin(a) * rr * 0.85]);
    }
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k][0], pts[k][1]);
    ctx.closePath();
    ctx.fillStyle = i % 3 === 0 ? 'rgba(186, 156, 255, 0.16)' : i % 3 === 1 ? 'rgba(90, 60, 150, 0.22)' : 'rgba(6, 3, 16, 0.34)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(214, 190, 255, 0.24)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    // 切面高光：从顶点到中心的一条亮线
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    ctx.lineTo(cx, cy);
    ctx.stroke();
  }
  // 竖向玻璃反光
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, 'rgba(210, 190, 255, 0.18)');
  g.addColorStop(0.3, 'rgba(210, 190, 255, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, Math.min(h, 60));
}

// 熔岩：黑岩壳 + 发光裂纹与炽热斑
function textureLava(ctx, x, y, w, h) {
  const seed = Math.round(x * 0.19) + Math.round(y * 0.23) * 11;
  const n = Math.min(14, Math.max(4, Math.round((w + h) / 110)));
  for (let i = 0; i < n; i++) {
    let px = x + hash2(i * 5 + 1, seed) * w;
    let py = y + hash2(i * 5 + 2, seed + 3) * h;
    const a0 = hash2(i * 5 + 3, seed + 5) * TAU;
    const segs = 4;
    const stepLen = Math.min(90, Math.max(26, Math.min(w, h) * 0.3));
    // 外层红光 → 中层橙光 → 亮黄芯
    for (const [col, lw] of [['rgba(255, 84, 20, 0.2)', 14], ['rgba(255, 118, 30, 0.55)', 6], ['rgba(255, 214, 122, 0.95)', 2]]) {
      ctx.strokeStyle = col;
      ctx.lineWidth = lw;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      let cx = px;
      let cy = py;
      let ang = a0;
      ctx.moveTo(cx, cy);
      for (let s = 0; s < segs; s++) {
        ang += (hash2(i * 17 + s, seed + 9) - 0.5) * 1.5;
        const len = stepLen * (0.5 + hash2(i * 19 + s, seed + 13) * 0.6);
        cx = clampN(cx + Math.cos(ang) * len, x, x + w);
        cy = clampN(cy + Math.sin(ang) * len, y, y + h);
        ctx.lineTo(cx, cy);
      }
      ctx.stroke();
    }
  }
  // 炽热斑块
  const blobs = Math.min(12, Math.max(3, Math.round((w + h) / 140)));
  for (let i = 0; i < blobs; i++) {
    const cx = x + hash2(i * 7 + 4, seed + 21) * w;
    const cy = y + hash2(i * 7 + 5, seed + 27) * h;
    const r = 6 + hash2(i, seed + 31) * 12;
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r * 2.2);
    g.addColorStop(0, 'rgba(255, 214, 122, 0.62)');
    g.addColorStop(0.45, 'rgba(255, 110, 30, 0.34)');
    g.addColorStop(1, 'rgba(255, 80, 20, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 2.2, 0, TAU);
    ctx.fill();
  }
}

function clampN(v, a, b) {
  return v < a ? a : v > b ? b : v;
}

// 霓虹块：暗紫底板上镶嵌粉 / 青霓虹灯带与小灯点
function textureNeon(ctx, x, y, w, h) {
  const bh = 34;
  const rows = Math.min(Math.ceil(h / bh) + 1, 40);
  for (let r = 0; r < rows; r++) {
    const yy = y + r * bh + 16;
    if (yy > y + h) break;
    const pink = r % 2 === 0;
    const core = pink ? '#ff8af0' : '#7ff3ea';
    for (const [col, lw] of [
      [pink ? 'rgba(255, 110, 230, 0.16)' : 'rgba(94, 234, 212, 0.16)', 12],
      [pink ? 'rgba(255, 110, 230, 0.4)' : 'rgba(94, 234, 212, 0.4)', 5],
      [core, 1.8],
    ]) {
      ctx.strokeStyle = col;
      ctx.lineWidth = lw;
      ctx.lineCap = 'round';
      ctx.beginPath();
      // 断续灯带：每 120px 断开 18px
      let on = true;
      let runStart = x + 8;
      for (let xx = x + 8; xx <= x + w - 8; xx += 6) {
        const phase = (xx - x + r * 53) % 120;
        const nowOn = phase < 100;
        if (nowOn !== on) {
          if (on) {
            ctx.moveTo(runStart, yy);
            ctx.lineTo(xx - 1, yy);
          } else {
            runStart = xx;
          }
          on = nowOn;
        }
      }
      if (on) {
        ctx.moveTo(runStart, yy);
        ctx.lineTo(x + w - 8, yy);
      }
      ctx.stroke();
    }
    // 灯带间的小方块灯
    for (let xx = x + 24 + (r % 2 ? 26 : 0); xx < x + w - 6; xx += 58) {
      ctx.fillStyle = pink ? 'rgba(127, 243, 234, 0.55)' : 'rgba(255, 138, 240, 0.55)';
      ctx.fillRect(xx, yy - 12, 4, 4);
    }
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

// ---------- 第二批材质纹理：暗色系（锈铁 / 毒沼 / 电路 / 星域）与亮色系（大理石 / 竹壁 / 珊瑚 / 红陶） ----------

// 锈铁：分块铁板 + 剥落锈斑 + 锈水流痕 + 四角铆钉
function textureRust(ctx, x, y, w, h) {
  const pw = 96;
  const ph = 64;
  const cols = Math.min(30, Math.ceil(w / pw) + 1);
  const rows = Math.min(24, Math.ceil(h / ph) + 1);
  for (let r = 0; r < rows; r++) {
    const yy = y + r * ph;
    if (yy > y + h) break;
    for (let c = 0; c < cols; c++) {
      const xx = x + c * pw + (r % 2 ? pw / 2 : 0);
      if (xx > x + w) break;
      // 板缝
      ctx.fillStyle = 'rgba(18, 8, 5, 0.5)';
      ctx.fillRect(xx, yy, 2, Math.min(ph, y + h - yy));
      ctx.fillStyle = 'rgba(255, 196, 140, 0.08)';
      ctx.fillRect(xx + 2, yy, 1.5, Math.min(ph, y + h - yy));
      // 铆钉
      const rx0 = xx + 8;
      const ry0 = yy + 8;
      if (rx0 > x && rx0 < x + w && ry0 < y + h) {
        ctx.fillStyle = 'rgba(24, 12, 8, 0.7)';
        ctx.beginPath();
        ctx.arc(rx0, ry0, 2.2, 0, TAU);
        ctx.fill();
        ctx.fillStyle = 'rgba(255, 210, 160, 0.45)';
        ctx.beginPath();
        ctx.arc(rx0 - 0.7, ry0 - 0.7, 0.9, 0, TAU);
        ctx.fill();
      }
    }
  }
  // 锈斑
  const seed = Math.round(x * 0.17) + Math.round(y * 0.23) * 5;
  const n = Math.min(26, Math.max(5, Math.round((w + h) / 70)));
  for (let i = 0; i < n; i++) {
    const cx = x + hash2(i * 3 + 1, seed) * w;
    const cy = y + hash2(i * 3 + 2, seed + 7) * h;
    const rad = 10 + hash2(i * 3 + 3, seed + 13) * Math.min(42, Math.max(14, Math.min(w, h) * 0.35));
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
    g.addColorStop(0, 'rgba(224, 122, 54, 0.42)');
    g.addColorStop(0.55, 'rgba(150, 66, 30, 0.28)');
    g.addColorStop(1, 'rgba(90, 36, 14, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, TAU);
    ctx.fill();
  }
  // 锈水流痕
  ctx.strokeStyle = 'rgba(255, 170, 100, 0.18)';
  ctx.lineWidth = 2;
  const drips = Math.min(12, Math.max(3, Math.round(w / 90)));
  for (let i = 0; i < drips; i++) {
    const dx = x + hash2(i * 5 + 2, seed + 3) * w;
    const dy = y + hash2(i * 5 + 4, seed + 9) * h * 0.7;
    const len = 14 + hash2(i * 5 + 5, seed + 11) * 40;
    ctx.beginPath();
    ctx.moveTo(dx, dy);
    ctx.lineTo(dx + 1, Math.min(y + h - 2, dy + len));
    ctx.stroke();
  }
}

// 毒沼：深绿毒液 + 荧绿气泡（带高光）+ 黏稠垂流
function textureToxic(ctx, x, y, w, h) {
  const seed = Math.round(x * 0.21) + Math.round(y * 0.19) * 7;
  // 毒液波纹
  ctx.strokeStyle = 'rgba(125, 255, 138, 0.14)';
  ctx.lineWidth = 2;
  for (let r = 0; r < 10; r++) {
    const yy = y + 14 + r * 26;
    if (yy > y + h) break;
    ctx.beginPath();
    for (let xx = x; xx <= x + w; xx += 26) {
      const oy = Math.sin(xx * 0.04 + r * 1.4) * 3.5;
      if (xx === x) ctx.moveTo(xx, yy + oy);
      else ctx.lineTo(xx, yy + oy);
    }
    ctx.stroke();
  }
  // 气泡
  const n = Math.min(34, Math.max(6, Math.round((w + h) / 52)));
  for (let i = 0; i < n; i++) {
    const cx = x + hash2(i * 3 + 1, seed) * w;
    const cy = y + hash2(i * 3 + 2, seed + 5) * h;
    const rad = 3 + hash2(i * 3 + 3, seed + 11) * 9;
    const g = ctx.createRadialGradient(cx - rad * 0.3, cy - rad * 0.3, 0, cx, cy, rad);
    g.addColorStop(0, 'rgba(210, 255, 170, 0.65)');
    g.addColorStop(0.45, 'rgba(125, 255, 138, 0.35)');
    g.addColorStop(1, 'rgba(30, 90, 40, 0.05)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = 'rgba(160, 255, 160, 0.4)';
    ctx.lineWidth = 1.1;
    ctx.stroke();
    ctx.fillStyle = 'rgba(255, 255, 220, 0.7)';
    ctx.beginPath();
    ctx.arc(cx - rad * 0.32, cy - rad * 0.32, Math.max(0.8, rad * 0.18), 0, TAU);
    ctx.fill();
  }
  // 垂流
  const drips = Math.min(10, Math.max(3, Math.round(w / 110)));
  for (let i = 0; i < drips; i++) {
    const dx = x + hash2(i * 7 + 3, seed + 17) * w;
    const dy = y + hash2(i * 7 + 4, seed + 23) * h * 0.6;
    const len = 18 + hash2(i * 7 + 5, seed + 29) * 46;
    ctx.fillStyle = 'rgba(125, 255, 138, 0.22)';
    rr(ctx, dx - 2.5, dy, 5, len, 2.5);
    ctx.fill();
  }
}

// 电路：暗青基板 + 折线走线 + 焊盘节点 + 芯片方框
function textureCircuit(ctx, x, y, w, h) {
  const step = 26;
  const seed = Math.round(x * 0.11) + Math.round(y * 0.13) * 5;
  const cols = Math.min(60, Math.ceil(w / step) + 1);
  const rows = Math.min(44, Math.ceil(h / step) + 1);
  ctx.lineCap = 'square';
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const hv = hash2(c * 3 + 1, r * 5 + seed);
      if (hv < 0.42) continue;
      const sx = x + c * step + 4;
      const sy = y + r * step + 4;
      if (sx > x + w || sy > y + h) continue;
      const horiz = hash2(c + 7, r + 13 + seed) > 0.5;
      const len = step * (hv > 0.8 ? 2 : 1);
      ctx.strokeStyle = hv > 0.78 ? 'rgba(110, 247, 255, 0.5)' : 'rgba(63, 240, 255, 0.28)';
      ctx.lineWidth = hv > 0.78 ? 2.2 : 1.5;
      ctx.beginPath();
      if (horiz) {
        ctx.moveTo(sx, sy);
        ctx.lineTo(Math.min(x + w, sx + len), sy);
        ctx.lineTo(Math.min(x + w, sx + len), Math.min(y + h, sy + step * 0.5));
      } else {
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx, Math.min(y + h, sy + len));
        ctx.lineTo(Math.min(x + w, sx + step * 0.5), Math.min(y + h, sy + len));
      }
      ctx.stroke();
      // 焊盘
      if (hv > 0.62) {
        ctx.fillStyle = 'rgba(160, 255, 240, 0.7)';
        ctx.beginPath();
        ctx.arc(sx, sy, 2.2, 0, TAU);
        ctx.fill();
        ctx.strokeStyle = 'rgba(10, 40, 50, 0.7)';
        ctx.lineWidth = 0.8;
        ctx.stroke();
      }
    }
  }
  // 芯片
  const chips = Math.min(6, Math.max(1, Math.round((w * h) / 120000)));
  for (let i = 0; i < chips; i++) {
    const cx = x + hash2(i + 31, seed) * w;
    const cy = y + hash2(i + 41, seed) * h;
    const cw = 26 + hash2(i + 51, seed) * 22;
    const ch = 18 + hash2(i + 61, seed) * 14;
    ctx.fillStyle = 'rgba(6, 18, 26, 0.82)';
    rr(ctx, cx, cy, cw, ch, 3);
    ctx.fill();
    ctx.strokeStyle = 'rgba(63, 240, 255, 0.45)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.fillStyle = 'rgba(63, 240, 255, 0.5)';
    for (let k = 0; k < 4; k++) {
      ctx.fillRect(cx + 4 + k * 6, cy - 2.5, 2.5, 3);
      ctx.fillRect(cx + 4 + k * 6, cy + ch - 0.5, 2.5, 3);
    }
  }
}

// 星域：深空底色 + 星云光团 + 繁星与十字星芒
function textureCosmic(ctx, x, y, w, h) {
  const seed = Math.round(x * 0.13) + Math.round(y * 0.17) * 5;
  const neb = Math.min(5, Math.max(2, Math.round((w * h) / 160000)));
  for (let i = 0; i < neb; i++) {
    const cx = x + hash2(i * 4 + 1, seed) * w;
    const cy = y + hash2(i * 4 + 2, seed + 7) * h;
    const rad = Math.min(Math.max(w, h) * 0.6, 60 + hash2(i * 4 + 3, seed + 11) * 140);
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
    const purple = i % 2 === 0;
    g.addColorStop(0, purple ? 'rgba(170, 110, 255, 0.3)' : 'rgba(80, 170, 255, 0.24)');
    g.addColorStop(0.5, purple ? 'rgba(110, 60, 200, 0.14)' : 'rgba(50, 100, 200, 0.1)');
    g.addColorStop(1, 'rgba(16, 10, 46, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, TAU);
    ctx.fill();
  }
  // 星星
  const n = Math.min(110, Math.max(14, Math.round((w + h) / 18)));
  for (let i = 0; i < n; i++) {
    const sx = x + hash2(i * 5 + 1, seed + 3) * w;
    const sy = y + hash2(i * 5 + 2, seed + 9) * h;
    const hv = hash2(i * 5 + 3, seed + 13);
    const rad = hv > 0.9 ? 2.2 : 0.7 + hv * 1.1;
    const tint = hv > 0.8 ? 'rgba(255, 226, 180, 0.95)' : hv > 0.55 ? 'rgba(190, 220, 255, 0.9)' : 'rgba(240, 235, 255, 0.8)';
    ctx.fillStyle = tint;
    ctx.beginPath();
    ctx.arc(sx, sy, rad, 0, TAU);
    ctx.fill();
    if (hv > 0.93) {
      ctx.strokeStyle = 'rgba(230, 225, 255, 0.65)';
      ctx.lineWidth = 1;
      const r2 = 5 + hv * 4;
      ctx.beginPath();
      ctx.moveTo(sx - r2, sy);
      ctx.lineTo(sx + r2, sy);
      ctx.moveTo(sx, sy - r2);
      ctx.lineTo(sx, sy + r2);
      ctx.stroke();
    }
  }
}

// 大理石：乳白底 + 灰色云纹 + 金色细脉
function textureMarble(ctx, x, y, w, h) {
  const seed = Math.round(x * 0.27) + Math.round(y * 0.31) * 3;
  // 浅灰云斑
  const mottles = Math.min(16, Math.max(4, Math.round((w + h) / 70)));
  for (let i = 0; i < mottles; i++) {
    const cx = x + hash2(i * 3 + 1, seed) * w;
    const cy = y + hash2(i * 3 + 2, seed + 5) * h;
    const rx = 30 + hash2(i * 3 + 3, seed + 9) * Math.min(90, w * 0.4);
    const ry = 12 + hash2(i * 3 + 1, seed + 13) * Math.min(40, h * 0.4);
    ctx.fillStyle = i % 2 ? 'rgba(170, 170, 165, 0.10)' : 'rgba(255, 255, 255, 0.16)';
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, hash2(i, seed) * Math.PI, 0, TAU);
    ctx.fill();
  }
  // 纹脉（灰 + 金）
  const veins = Math.min(9, Math.max(3, Math.round((w + h) / 110)));
  for (let v = 0; v < veins; v++) {
    const gold = v % 3 === 0;
    const sx = x + hash2(v * 7 + 1, seed + 21) * w;
    const sy = y + hash2(v * 7 + 2, seed + 27) * h;
    const segs = 6;
    let ang = (hash2(v * 7 + 3, seed + 33) - 0.5) * 1.4;
    let cx = sx;
    let cy = sy;
    ctx.strokeStyle = gold ? 'rgba(214, 168, 78, 0.55)' : 'rgba(110, 110, 118, 0.32)';
    ctx.lineWidth = gold ? 2 : 1.3 + hash2(v, seed) * 1.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    for (let s = 0; s < segs; s++) {
      ang += (hash2(v * 11 + s, seed + 41) - 0.5) * 0.9;
      const len = 26 + hash2(v * 13 + s, seed + 47) * 34;
      cx = clampN(cx + Math.cos(ang) * len, x, x + w);
      cy = clampN(cy + Math.sin(ang) * len * 0.6, y, y + h);
      ctx.lineTo(cx, cy);
    }
    ctx.stroke();
    if (gold) {
      ctx.strokeStyle = 'rgba(255, 240, 190, 0.55)';
      ctx.lineWidth = 0.9;
      ctx.stroke();
    }
  }
}

// 竹壁：竖向竹竿 + 竹节 + 受光条
function textureBamboo(ctx, x, y, w, h) {
  const bw = 24;
  const cols = Math.min(40, Math.ceil(w / bw) + 1);
  for (let c = 0; c < cols; c++) {
    const xx = x + c * bw;
    if (xx > x + w) break;
    // 竹竿间隔阴影
    ctx.fillStyle = 'rgba(40, 62, 20, 0.3)';
    ctx.fillRect(xx, y, 2, h);
    // 竿身受光
    ctx.fillStyle = 'rgba(255, 255, 220, 0.2)';
    ctx.fillRect(xx + 5, y, 4, h);
    ctx.fillStyle = 'rgba(40, 62, 20, 0.14)';
    ctx.fillRect(xx + bw - 6, y, 4, h);
    // 竹节
    const off = Math.round(hash2(c * 7 + 1, 13) * 30);
    for (let yy = y + 18 + off; yy < y + h; yy += 46) {
      ctx.fillStyle = 'rgba(45, 66, 22, 0.55)';
      ctx.fillRect(xx, yy, bw, 3);
      ctx.fillStyle = 'rgba(240, 255, 208, 0.5)';
      ctx.fillRect(xx + 1, yy - 1.5, bw - 2, 1.6);
    }
  }
}

// 珊瑚：粉橘底 + 多孔斑点 + 枝杈
function textureCoral(ctx, x, y, w, h) {
  const seed = Math.round(x * 0.23) + Math.round(y * 0.29) * 7;
  // 多孔斑点
  const pores = Math.min(90, Math.max(14, Math.round((w + h) / 14)));
  for (let i = 0; i < pores; i++) {
    const px = x + hash2(i * 3 + 1, seed) * w;
    const py = y + hash2(i * 3 + 2, seed + 5) * h;
    const rad = 1.2 + hash2(i * 3 + 3, seed + 11) * 2.6;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(255, 232, 220, 0.45)' : 'rgba(150, 52, 62, 0.32)';
    ctx.beginPath();
    ctx.arc(px, py, rad, 0, TAU);
    ctx.fill();
  }
  // 珊瑚枝杈
  const n = Math.min(10, Math.max(3, Math.round((w + h) / 100)));
  for (let i = 0; i < n; i++) {
    const bx = x + hash2(i * 7 + 3, seed + 17) * w;
    const by = y + hash2(i * 7 + 4, seed + 23) * h;
    const ang = -0.6 + hash2(i * 7 + 5, seed + 29) * 1.2;
    const len = 18 + hash2(i * 7 + 6, seed + 31) * Math.min(42, h * 0.4);
    ctx.strokeStyle = 'rgba(255, 214, 196, 0.42)';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.lineTo(bx + Math.sin(ang) * len, by - Math.cos(ang) * len);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(170, 64, 66, 0.35)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(bx + Math.sin(ang) * 4, by - Math.cos(ang) * 4);
    ctx.lineTo(bx + Math.sin(ang) * len, by - Math.cos(ang) * len);
    ctx.stroke();
    // 分叉小球
    ctx.fillStyle = 'rgba(255, 226, 210, 0.65)';
    ctx.beginPath();
    ctx.arc(bx + Math.sin(ang) * len, by - Math.cos(ang) * len, 3.2, 0, TAU);
    ctx.fill();
  }
}

// 红陶：层叠的弧形陶瓦
function textureTerracotta(ctx, x, y, w, h) {
  const tw = 36;
  const th = 26;
  const cols = Math.min(46, Math.ceil(w / tw) + 2);
  const rows = Math.min(40, Math.ceil(h / th) + 1);
  for (let r = 0; r < rows; r++) {
    const yy = y + r * th;
    if (yy >= y + h) break;
    const shift = r % 2 ? tw / 2 : 0;
    for (let c = 0; c < cols; c++) {
      const xx = x + c * tw + shift - tw;
      if (xx > x + w) break;
      if (xx + tw < x) continue;
      const g = ctx.createLinearGradient(xx, 0, xx + tw, 0);
      g.addColorStop(0, 'rgba(90, 34, 14, 0.35)');
      g.addColorStop(0.35, 'rgba(255, 208, 170, 0.3)');
      g.addColorStop(0.7, 'rgba(255, 190, 150, 0.08)');
      g.addColorStop(1, 'rgba(90, 34, 14, 0.38)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(xx, yy);
      ctx.lineTo(xx + tw, yy);
      ctx.lineTo(xx + tw, yy + th - 6);
      ctx.quadraticCurveTo(xx + tw / 2, yy + th + 4, xx, yy + th - 6);
      ctx.closePath();
      ctx.fill();
      // 瓦片下沿暗线
      ctx.strokeStyle = 'rgba(80, 28, 12, 0.42)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(xx + 1, yy + th - 6);
      ctx.quadraticCurveTo(xx + tw / 2, yy + th + 4, xx + tw - 1, yy + th - 6);
      ctx.stroke();
    }
  }
}
