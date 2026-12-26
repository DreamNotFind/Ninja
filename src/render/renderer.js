// 场景渲染：按镜头变换画世界、角色、子弹与粒子，再叠加屏幕空间的准星反馈和大地图
import { TAU, clamp } from '../core/math.js';
import { PILLARS, PILLAR_TOP } from '../game/world.js';
import { createBackground, drawBackdrop } from './background.js';
import { drawNinja } from './stickman.js';
import { drawMapOverlay } from './mapview.js';

const FONT = '"Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';

export class Renderer {
  constructor(canvas, ctx) {
    this.canvas = canvas;
    this.ctx = ctx;
    this.bg = createBackground();
  }

  // state: { world, match, camera, view, time, mapOpen, mouse:{x,y} }
  render(state) {
    const { world, match, camera, view, time } = state;
    const ctx = this.ctx;

    // ---- 屏幕空间：背景 ----
    ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    drawBackdrop(ctx, view, camera, time, this.bg);

    // ---- 世界空间：镜头变换（叠加受击/击杀时的震动偏移） ----
    ctx.save();
    ctx.translate(view.cssW / 2, view.cssH / 2);
    ctx.scale(view.scale, view.scale);
    ctx.translate(-(camera.x + (camera.shakeX || 0)), -(camera.y + (camera.shakeY || 0)));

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

    // 子弹画在地形之上、角色之下
    drawBullets(ctx, match);

    // 角色：先影子，再本体，最后血条/名字
    for (const p of match.players) {
      if (!p.alive) continue;
      drawPlayerShadow(ctx, p, world);
      drawNinja(ctx, p, time);
    }
    for (const p of match.players) {
      if (!p.alive) continue;
      drawNameplate(ctx, p);
    }

    drawEffects(ctx, match);
    drawParticles(ctx, match);
    drawFloaters(ctx, match);
    ctx.restore();

    // ---- 屏幕空间叠加 ----
    if (match.hitMark > 0 && state.mouse) {
      drawHitMarker(ctx, state.mouse.x, state.mouse.y, match.hitMark, match.hitMarkMax || 0.2, match.hitKind || 'hit');
    }

    if (state.mapOpen) {
      drawMapOverlay(ctx, view, world, match, match.local, camera, time, state.mapKey || 'M');
    }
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

// ---------- 角色附属视觉 ----------

function drawPlayerShadow(ctx, p, world) {
  // 找出人物正下方最近的可站立表面
  let bestY = null;
  let bestD = 280;
  for (const s of world.solids) {
    if (p.x + 6 < s.x || p.x - 6 > s.x + s.w) continue;
    const d = s.y - p.y;
    if (d < -2 || d > bestD) continue;
    bestD = d;
    bestY = s.y;
  }
  if (bestY === null) return;

  const k = 1 - clamp(bestD / 280, 0, 1);
  ctx.fillStyle = `rgba(2, 4, 14, ${0.1 + 0.3 * k})`;
  ctx.beginPath();
  ctx.ellipse(p.x, bestY + 2.2, 10 + 9 * k, 3.2 + 1.6 * k, 0, 0, TAU);
  ctx.fill();
}

function drawNameplate(ctx, p) {
  const cx = p.x;
  const top = p.y - p.height - 15;
  const w = 42;
  const h = 4.2;
  const xx = cx - w / 2;
  const tag = (p.palette && p.palette.tag) || '#dfe6ff';

  ctx.font = `600 10.5px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = 'rgba(6, 10, 24, 0.6)';
  ctx.fillText(p.name, cx + 0.7, top - 4.3);
  ctx.fillStyle = tag;
  ctx.fillText(p.name, cx, top - 5);

  ctx.fillStyle = 'rgba(6, 10, 24, 0.72)';
  rr(ctx, xx - 1.5, top - 1.5, w + 3, h + 3, 3.6);
  ctx.fill();

  const hpK = clamp(p.hp / p.maxHp, 0, 1);
  ctx.fillStyle = hpK > 0.5 ? '#5eead4' : hpK > 0.25 ? '#ffcf80' : '#ff5d70';
  rr(ctx, xx, top, Math.max(2.5, w * hpK), h, 2.1);
  ctx.fill();
}

function drawBullets(ctx, match) {
  for (const b of match.bullets) {
    const sp = Math.hypot(b.vx, b.vy) || 1;
    const nx = b.vx / sp;
    const ny = b.vy / sp;
    const len = Math.min(34, sp * 0.007 + 8);
    const tx = b.x - nx * len;
    const ty = b.y - ny * len;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = b.color;
    ctx.globalAlpha = 0.28;
    ctx.lineWidth = 6.5;
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(b.x, b.y, 1.9, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
}

function drawParticles(ctx, match) {
  for (const q of match.particles) {
    const a = clamp(q.life / q.maxLife, 0, 1);
    ctx.globalAlpha = Math.min(1, a * 1.4);
    ctx.fillStyle = q.color;
    ctx.beginPath();
    ctx.arc(q.x, q.y, q.size * (0.45 + 0.55 * a), 0, TAU);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

// 冲击波圆环（击杀 / 爆头）：从 r0 扩散到 r1，加色混合带发光
function drawEffects(ctx, match) {
  for (const e of match.effects) {
    if (e.type !== 'ring') continue;
    const a = clamp(e.life / e.maxLife, 0, 1);
    const t = 1 - a;
    const ease = 1 - (1 - t) * (1 - t); // 先快后慢
    const r = e.r0 + (e.r1 - e.r0) * ease;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = a * 0.9;
    ctx.strokeStyle = e.color;
    ctx.lineWidth = Math.max(0.6, e.width * (0.3 + a * 0.7));
    ctx.beginPath();
    ctx.arc(e.x, e.y, r, 0, TAU);
    ctx.stroke();
    ctx.restore();
  }
}

// 世界空间飘字：伤害数字（白/金=打中敌人，红=自己挨打）、击杀文字
function drawFloaters(ctx, match) {
  for (const f of match.floaters) {
    const a = clamp(f.life / f.maxLife, 0, 1);
    const pop = 1 + (f.pop || 0) * 0.45; // 刚出现时弹一下
    const kill = f.kind === 'kill';
    const crit = !!f.crit;
    const size = (kill ? 21 : crit ? 17 : 13) * pop;
    const color = kill ? (crit ? '#ffd166' : '#ff6b7a') : crit ? '#ffd166' : f.toLocal ? '#ff7b8a' : '#ffffff';
    const text = kill ? f.text : `${f.toLocal ? '-' : ''}${Math.round(f.value)}${crit ? ' 爆头' : ''}`;

    ctx.save();
    ctx.translate(f.x, f.y);
    ctx.globalAlpha = Math.min(1, a * 3);
    ctx.font = `800 ${size}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(3, size * 0.26);
    ctx.strokeStyle = 'rgba(8, 10, 24, 0.82)';
    ctx.strokeText(text, 0, 0);
    ctx.fillStyle = color;
    ctx.fillText(text, 0, 0);
    if (kill && f.sub) {
      ctx.font = `800 ${13 * pop}px ${FONT}`;
      ctx.lineWidth = 3.4;
      ctx.strokeText(f.sub, 0, size * 1.02);
      ctx.fillStyle = '#5eead4';
      ctx.fillText(f.sub, 0, size * 1.02);
    }
    ctx.restore();
  }
}

// 准星命中反馈：普通命中白色 X；爆头金色大 X + 外圈扩散环；击杀红色大 X + 更大的扩散环
// 文字提示交给目标身上的飘字（「34 爆头」/「击杀 +1」），避免和准星文字堆在一起
function drawHitMarker(ctx, x, y, k, max, kind) {
  const a = clamp(k / max, 0, 1); // 剩余比例
  const t = 1 - a; // 进度 0 → 1
  const kill = kind === 'kill';
  const head = kind === 'head';
  const color = kill ? '#ff5d70' : head ? '#ffd166' : '#ffffff';
  const pop = 1 + (1 - Math.min(1, t * 6)) * 0.5; // 出现瞬间放大再收回
  const size = (kill ? 1.36 : head ? 1.16 : 1) * pop;
  const r1 = (kill ? 8 : head ? 7 : 5.6) * size;
  const r2 = r1 + ((kill ? 14 : head ? 11.5 : 9.5) + t * 5) * size;
  const alpha = Math.min(1, a * 2.4);
  const drawX = () => {
    ctx.beginPath();
    for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      ctx.moveTo(sx * r1, sy * r1);
      ctx.lineTo(sx * r2, sy * r2);
    }
    ctx.stroke();
  };

  ctx.save();
  ctx.translate(x, y);
  ctx.lineCap = 'round';
  // 底层发光
  ctx.strokeStyle = color;
  ctx.globalAlpha = alpha * 0.3;
  ctx.lineWidth = (kill ? 9.5 : 7) * size;
  drawX();
  // 深色描边（亮角色闪白时也能看清）+ 主体
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = 'rgba(8, 10, 24, 0.82)';
  ctx.lineWidth = (kill ? 5.6 : 4.4) * size;
  drawX();
  ctx.strokeStyle = color;
  ctx.lineWidth = (kill ? 3.2 : 2.6) * size;
  drawX();
  // 爆头 / 击杀：外圈扩散环
  if (head || kill) {
    ctx.globalAlpha = alpha * (1 - t) * 0.95;
    ctx.strokeStyle = color;
    ctx.lineWidth = kill ? 3.2 : 2.2;
    ctx.beginPath();
    ctx.arc(0, 0, (r2 + 7) * size + t * (kill ? 28 : 15), 0, TAU);
    ctx.stroke();
  }
  ctx.restore();
}
