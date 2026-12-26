// 场景渲染：把世界坐标按镜头变换画到 2D Canvas 上
import { TAU, clamp } from '../core/math.js';
import { PILLARS, PILLAR_TOP } from '../game/world.js';
import { createBackground, drawBackdrop } from './background.js';
import { drawNinja } from './stickman.js';

export class Renderer {
  constructor(canvas, ctx) {
    this.canvas = canvas;
    this.ctx = ctx;
    this.bg = createBackground();
  }

  render(state) {
    const { world, player, camera, view, time } = state;
    const ctx = this.ctx;

    // ---- 屏幕空间：背景 ----
    ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    drawBackdrop(ctx, view, camera, time, this.bg);

    // ---- 世界空间：镜头变换 ----
    ctx.save();
    ctx.translate(view.cssW / 2, view.cssH / 2);
    ctx.scale(view.scale, view.scale);
    ctx.translate(-camera.x, -camera.y);

    const vx0 = camera.x - view.viewW / 2 - 80;
    const vx1 = camera.x + view.viewW / 2 + 80;
    const vy0 = camera.y - view.viewH / 2 - 80;
    const vy1 = camera.y + view.viewH / 2 + 80;

    drawPillars(ctx, vy0, vy1);

    for (const s of world.solids) {
      if (s.x + s.w + 30 < vx0 || s.x - 30 > vx1) continue;
      if (s.y + s.h + 30 < vy0 || s.y - 30 > vy1) continue;
      switch (s.kind) {
        case 'ground':
          drawGround(ctx, s, vx0, vx1);
          break;
        case 'block':
          drawBlock(ctx, s);
          break;
        case 'crate':
          drawCrate(ctx, s);
          break;
        case 'plat':
          drawPlat(ctx, s);
          break;
        default:
          break;
      }
    }

    drawLanterns(ctx, world, time);
    drawPlayerShadow(ctx, player, world);
    drawNinja(ctx, player, time);

    ctx.restore();
  }
}

// ---------- 通用小工具 ----------

// 霓虹高光条：两层描边模拟发光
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

function rr(ctx, x, y, w, h, r) {
  const rr2 = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr2, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr2);
  ctx.arcTo(x + w, y + h, x, y + h, rr2);
  ctx.arcTo(x, y + h, x, y, rr2);
  ctx.arcTo(x, y, x + w, y, rr2);
  ctx.closePath();
}

function hash2(a, b) {
  let h = (Math.imul(a, 374761393) + Math.imul(b, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) | 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// 暖色发光圆点（窗灯/灯笼/柱灯）
function glowDot(ctx, x, y, r, pulse = 1) {
  ctx.fillStyle = `rgba(255, 200, 120, ${0.1 * pulse})`;
  ctx.beginPath();
  ctx.arc(x, y, r * 4.2, 0, TAU);
  ctx.fill();
  ctx.fillStyle = `rgba(255, 205, 130, ${0.2 * pulse})`;
  ctx.beginPath();
  ctx.arc(x, y, r * 2.2, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#ffd58a';
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
  ctx.fillStyle = 'rgba(255, 250, 235, 0.55)';
  ctx.beginPath();
  ctx.arc(x - r * 0.25, y - r * 0.3, r * 0.38, 0, TAU);
  ctx.fill();
}

// ---------- 各类地形 ----------

function drawGround(ctx, s, vx0, vx1) {
  const x0 = Math.max(s.x, vx0);
  const x1 = Math.min(s.x + s.w, vx1);
  if (x1 <= x0) return;

  const g = ctx.createLinearGradient(0, s.y, 0, s.y + 360);
  g.addColorStop(0, '#1c2448');
  g.addColorStop(1, '#0a0e22');
  ctx.fillStyle = g;
  ctx.fillRect(x0, s.y, x1 - x0, s.h);

  // 水平岩层线
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.28)';
  ctx.lineWidth = 2;
  for (let yy = s.y + 38; yy < s.y + 420; yy += 46) {
    ctx.beginPath();
    ctx.moveTo(x0, yy);
    ctx.lineTo(x1, yy);
    ctx.stroke();
  }

  // 石缝（错位短竖线）
  ctx.strokeStyle = 'rgba(120, 150, 220, 0.08)';
  ctx.lineWidth = 2;
  let row = 0;
  for (let yy = s.y + 2; yy < s.y + 420; yy += 46, row++) {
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

  // 地表霓虹高光
  glowLine(ctx, x0, x1, s.y + 1.8, 2.6);
}

function drawBlock(ctx, s) {
  const roofH = 16;

  // 屋顶檐（略宽于塔身）
  ctx.fillStyle = '#101632';
  ctx.fillRect(s.x - 12, s.y, s.w + 24, roofH);

  // 塔身
  const g = ctx.createLinearGradient(0, s.y + roofH, 0, s.y + s.h);
  g.addColorStop(0, '#1f2749');
  g.addColorStop(1, '#0f152f');
  ctx.fillStyle = g;
  ctx.fillRect(s.x, s.y + roofH, s.w, s.h - roofH);

  // 屋檐下阴影
  ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
  ctx.fillRect(s.x, s.y + roofH, s.w, 9);

  // 竖向木构接缝
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.22)';
  ctx.lineWidth = 2;
  for (let xx = s.x + 84; xx < s.x + s.w - 20; xx += 84) {
    ctx.beginPath();
    ctx.moveTo(xx, s.y + roofH + 9);
    ctx.lineTo(xx, s.y + s.h);
    ctx.stroke();
  }

  // 横向层线
  ctx.strokeStyle = 'rgba(140, 170, 255, 0.06)';
  ctx.lineWidth = 1.5;
  for (let yy = s.y + roofH + 86; yy < s.y + s.h - 10; yy += 76) {
    ctx.beginPath();
    ctx.moveTo(s.x, yy);
    ctx.lineTo(s.x + s.w, yy);
    ctx.stroke();
  }

  // 窗户（按位置哈希决定是否亮灯，每次刷新一致）
  const cols = Math.floor((s.w - 60) / 56);
  const rows = Math.floor((s.h - 96) / 70);
  if (cols > 0 && rows > 0) {
    const ox = s.x + (s.w - ((cols - 1) * 56 + 16)) / 2;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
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

  // 屋顶高光
  glowLine(ctx, s.x - 12, s.x + s.w + 12, s.y + 1.8, 2.4);
}

function drawCrate(ctx, s) {
  ctx.fillStyle = '#1b2447';
  rr(ctx, s.x, s.y, s.w, s.h, 3);
  ctx.fill();

  // 斜撑
  ctx.strokeStyle = 'rgba(8, 12, 30, 0.55)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(s.x + 7, s.y + 7);
  ctx.lineTo(s.x + s.w - 7, s.y + s.h - 7);
  ctx.moveTo(s.x + s.w - 7, s.y + 7);
  ctx.lineTo(s.x + 7, s.y + s.h - 7);
  ctx.stroke();

  // 边框
  ctx.strokeStyle = 'rgba(120, 170, 230, 0.24)';
  ctx.lineWidth = 2;
  rr(ctx, s.x + 1, s.y + 1, s.w - 2, s.h - 2, 3);
  ctx.stroke();

  glowLine(ctx, s.x, s.x + s.w, s.y + 1.8, 2.2);
}

function drawPlat(ctx, s) {
  // 底部投影
  ctx.fillStyle = 'rgba(3, 6, 18, 0.32)';
  rr(ctx, s.x + 12, s.y + s.h + 6, s.w - 24, 10, 5);
  ctx.fill();

  // 主体
  const g = ctx.createLinearGradient(0, s.y, 0, s.y + s.h);
  g.addColorStop(0, '#2a3560');
  g.addColorStop(1, '#151b3a');
  ctx.fillStyle = g;
  rr(ctx, s.x, s.y, s.w, s.h, 5);
  ctx.fill();

  // 两端端帽
  ctx.fillStyle = '#0e1430';
  rr(ctx, s.x, s.y + 4, 13, s.h - 4, 3);
  ctx.fill();
  rr(ctx, s.x + s.w - 13, s.y + 4, 13, s.h - 4, 3);
  ctx.fill();

  // 底部泛光
  ctx.strokeStyle = 'rgba(94, 180, 234, 0.2)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(s.x + 14, s.y + s.h - 1);
  ctx.lineTo(s.x + s.w - 14, s.y + s.h - 1);
  ctx.stroke();

  // 顶部高光
  glowLine(ctx, s.x + 2, s.x + s.w - 2, s.y + 1.8, 2.4);
}

function drawPillars(ctx, vy0, vy1) {
  const top = PILLAR_TOP;
  const bottom = 1240 + 20;
  if (bottom < vy0 || top > vy1) return;

  for (const p of PILLARS) {
    const g = ctx.createLinearGradient(0, top, 0, bottom);
    g.addColorStop(0, '#1a2348');
    g.addColorStop(1, '#0b1026');
    ctx.fillStyle = g;
    ctx.fillRect(p.x, top, p.w, bottom - top);

    // 朝场内一侧的轮廓光
    const inner = p.innerSide > 0 ? p.x + p.w - 1 : p.x + 1;
    ctx.strokeStyle = 'rgba(94, 234, 212, 0.32)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(inner, top + 12);
    ctx.lineTo(inner, bottom);
    ctx.stroke();

    // 柱身分段
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.28)';
    ctx.lineWidth = 2;
    for (let yy = top + 120; yy < bottom - 40; yy += 120) {
      ctx.beginPath();
      ctx.moveTo(p.x, yy);
      ctx.lineTo(p.x + p.w, yy);
      ctx.stroke();
    }

    // 柱帽与灯
    ctx.fillStyle = '#101733';
    ctx.fillRect(p.x - 4, top - 6, p.w + 8, 12);
    glowDot(ctx, p.x + p.w / 2, top - 20, 5.5, 0.9 + 0.1 * Math.sin(top));
  }
}

function drawLanterns(ctx, world, time) {
  for (const L of world.lanterns) {
    const sway = Math.sin(time * 1.4 + L.x * 0.01) * 2.5;
    const lx = L.x + sway;
    const ly = L.y + L.drop;

    // 挂绳
    ctx.strokeStyle = 'rgba(140, 160, 220, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(L.x, L.y);
    ctx.lineTo(lx, ly);
    ctx.stroke();

    // 灯檐
    ctx.fillStyle = '#1a2244';
    ctx.fillRect(lx - 7, ly - 1, 14, 4);

    // 灯光呼吸
    const pulse = 0.86 + 0.14 * Math.sin(time * 2.1 + L.x);
    glowDot(ctx, lx, ly + 8, 5, pulse);
  }
}

// ---------- 人物投影 ----------

function drawPlayerShadow(ctx, player, world) {
  // 找出人物正下方最近的可站立表面
  let bestY = null;
  let bestD = 300;
  for (const s of world.solids) {
    if (player.x + 8 < s.x || player.x - 8 > s.x + s.w) continue;
    const d = s.y - player.y;
    if (d < -2 || d > bestD) continue;
    bestD = d;
    bestY = s.y;
  }
  if (bestY === null) return;

  const k = 1 - clamp(bestD / 300, 0, 1);
  ctx.fillStyle = `rgba(2, 4, 14, ${0.1 + 0.3 * k})`;
  ctx.beginPath();
  ctx.ellipse(player.x, bestY + 2.5, 14 + 11 * k, 4 + 2 * k, 0, 0, TAU);
  ctx.fill();
}
