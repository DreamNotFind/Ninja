// 场景渲染：按镜头变换画世界、角色、子弹与粒子，再叠加屏幕空间的准星反馈和大地图
import { TAU, clamp } from '../core/math.js';
import { PILLARS, PILLAR_TOP } from '../game/world.js';
import { raycastSolids } from '../game/combat.js';
import { createBackground, drawBackdrop } from './background.js';
import { drawNinja } from './stickman.js';
import { drawSolid } from './solidart.js';
import { drawProp, PROP_ALPHA } from './propart.js';
import { drawMapOverlay } from './mapview.js';

const FONT = '"Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';

export class Renderer {
  constructor(canvas, ctx) {
    this.canvas = canvas;
    this.ctx = ctx;
    this.bgId = null;
    this.bg = createBackground('night');
  }

  // 按世界的背景主题懒加载背景数据（星星/粒子布局）
  backgroundFor(id) {
    if (this.bgId !== id) {
      this.bgId = id;
      this.bg = createBackground(id || 'night');
    }
    return this.bg;
  }

  // state: { world, match, camera, view, time, mapOpen, mouse:{x,y} }
  render(state) {
    const { world, match, camera, view, time } = state;
    const ctx = this.ctx;

    // ---- 屏幕空间：背景（按地图选择的主题） ----
    ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    drawBackdrop(ctx, view, camera, time, this.backgroundFor(world.bg));

    // ---- 世界空间：镜头变换（叠加受击/击杀时的震动偏移） ----
    ctx.save();
    ctx.translate(view.cssW / 2, view.cssH / 2);
    ctx.scale(view.scale, view.scale);
    ctx.translate(-(camera.x + (camera.shakeX || 0)), -(camera.y + (camera.shakeY || 0)));

    const vx0 = camera.x - view.viewW / 2 - 80;
    const vx1 = camera.x + view.viewW / 2 + 80;
    const vy0 = camera.y - view.viewH / 2 - 80;
    const vy1 = camera.y + view.viewH / 2 + 80;

    if (world.builtin) drawPillars(ctx, vy0, vy1);

    for (const s of world.solids) {
      if (s.x + s.w + 30 < vx0 || s.x - 30 > vx1) continue;
      if (s.y + s.h + 30 < vy0 || s.y - 30 > vy1) continue;
      drawSolid(ctx, s);
    }

    // 装饰模型（树、箱子、路灯...）：纯视觉、不参与碰撞；以 50% 透明度显示（与编辑器一致）
    if (world.props && world.props.length) {
      for (const pr of world.props) {
        if (pr.x + 170 < vx0 || pr.x - 170 > vx1) continue;
        if (pr.y + 20 < vy0 || pr.y - 260 > vy1) continue;
        drawProp(ctx, pr, time, { alpha: PROP_ALPHA });
      }
    }

    drawLanterns(ctx, world, time);

    // 子弹与地面火团画在地形之上、角色之下
    drawBullets(ctx, match, time);
    drawFires(ctx, match, time);

    // 角色：先影子，再本体，最后血条/名字
    for (const p of match.players) {
      if (!p.alive) continue;
      drawPlayerShadow(ctx, p, world);
      drawNinja(ctx, p, time);
      if (p.shielded && p.alive) {
        ctx.save();
        ctx.beginPath();
        ctx.ellipse(p.x, p.y - p.height / 2, 35, p.height / 2 + 10, 0, 0, TAU);
        ctx.fillStyle = 'rgba(255,200,50,0.14)';
        ctx.fill();
        ctx.shadowColor = '#ffbf30';
        ctx.shadowBlur = 12;
        ctx.strokeStyle = '#ffe589';
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.restore();
      }
      if (p.slowT > 0) drawFrost(ctx, p, time);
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

// 脚下影子：从脚底向下打一条竖直射线，找最近的可站立表面（对任意形状通用）
function drawPlayerShadow(ctx, p, world) {
  const hit = raycastSolids(p.x, p.y - 1, p.x, p.y + 279, world.solids);
  if (!hit) return;
  const drop = Math.max(0, hit.y - p.y);
  if (drop > 280) return;
  const k = 1 - clamp(drop / 280, 0, 1);
  ctx.fillStyle = `rgba(2, 4, 14, ${0.1 + 0.3 * k})`;
  ctx.beginPath();
  ctx.ellipse(p.x, hit.y + 2.2, 10 + 9 * k, 3.2 + 1.6 * k, 0, 0, TAU);
  ctx.fill();
}

// 被冰冻减速：脚下冰环 + 环绕的冰晶碎点
function drawFrost(ctx, p, time) {
  const cx = p.x;
  const cy = p.y - p.height * 0.45;
  const pulse = 0.7 + 0.3 * Math.sin(time * 9 + p.x * 0.05);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.strokeStyle = `rgba(143, 232, 255, ${0.55 * pulse})`;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(cx, p.y - 3, 17, 6, 0, 0, TAU);
  ctx.stroke();
  for (let i = 0; i < 4; i++) {
    const a = time * 2.6 + (i / 4) * TAU;
    const x = cx + Math.cos(a) * 18;
    const y = cy + Math.sin(a) * p.height * 0.55;
    ctx.fillStyle = `rgba(200, 245, 255, ${0.6 + 0.35 * Math.sin(a * 2)})`;
    ctx.beginPath();
    ctx.moveTo(x, y - 4);
    ctx.lineTo(x + 2.4, y);
    ctx.lineTo(x, y + 4);
    ctx.lineTo(x - 2.4, y);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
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

function hexToRgb(hex) {
  const s = String(hex || '').replace('#', '');
  if (s.length === 3) return [parseInt(s[0] + s[0], 16), parseInt(s[1] + s[1], 16), parseInt(s[2] + s[2], 16)];
  return [parseInt(s.slice(0, 2), 16) || 255, parseInt(s.slice(2, 4), 16) || 200, parseInt(s.slice(4, 6), 16) || 120];
}
function hexA(hex, a) {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

// 普通弹道拖尾
function drawTracer(ctx, b, nx, ny, len, lw, glowW) {
  const tx = b.x - nx * len;
  const ty = b.y - ny * len;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.strokeStyle = b.color;
  ctx.globalAlpha = 0.28;
  ctx.lineWidth = glowW;
  ctx.beginPath();
  ctx.moveTo(tx, ty);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.moveTo(tx, ty);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(b.x, b.y, Math.max(1.4, lw * 0.86), 0, TAU);
  ctx.fill();
  ctx.restore();
}

// 地面火团（喷火器灼烧地面留下的小团火焰）：贴地暖光 + 多簇摇摆火舌 + 升腾火星
function drawFires(ctx, match, time) {
  const fires = match.fires;
  if (!fires || !fires.length) return;
  for (const f of fires) {
    const age = f.maxLife - f.life;
    const a = clamp(Math.min(age / 0.1, f.life / 0.32), 0, 1);
    if (a <= 0.01) continue;
    const seed = (f.id || 0) * 1.7 + f.x * 0.013 + f.y * 0.021;
    const r = f.r || 26;
    ctx.save();
    ctx.translate(f.x, f.y);
    ctx.globalCompositeOperation = 'lighter';

    // 地面暖光
    const gg = ctx.createRadialGradient(0, -5, 0, 0, -5, r * 1.25);
    gg.addColorStop(0, `rgba(255,150,60,${0.42 * a})`);
    gg.addColorStop(0.5, `rgba(255,110,40,${0.16 * a})`);
    gg.addColorStop(1, 'rgba(255,90,30,0)');
    ctx.fillStyle = gg;
    ctx.beginPath();
    ctx.ellipse(0, -2, r * 1.25, r * 0.58, 0, 0, TAU);
    ctx.fill();

    // 火舌：几簇高低错落、随时间摇摆的小火苗
    const tongues = [
      [-0.62, 18], [-0.3, 24], [0.02, 30], [0.34, 22], [0.66, 16],
    ];
    for (let i = 0; i < tongues.length; i++) {
      const [ox, hh] = tongues[i];
      const ph = time * (7.5 + i * 0.9) + seed + i * 1.3;
      const sway = Math.sin(ph) * 3.4;
      const h = hh * (0.78 + 0.22 * Math.sin(ph * 1.7 + 0.6)) * a;
      const baseX = ox * r * 0.72;
      const w = (5.2 + (i === 2 ? 1.6 : 0)) * (0.6 + 0.4 * a);
      const tipX = baseX + sway;
      const tipY = -h;
      // 外焰（橙红）
      ctx.fillStyle = `rgba(255,104,32,${0.72 * a})`;
      ctx.beginPath();
      ctx.moveTo(baseX - w, 0);
      ctx.quadraticCurveTo(baseX - w * 0.9, -h * 0.5, tipX, tipY);
      ctx.quadraticCurveTo(baseX + w * 0.9, -h * 0.5, baseX + w, 0);
      ctx.closePath();
      ctx.fill();
      // 内焰（亮黄）
      ctx.fillStyle = `rgba(255,206,96,${0.85 * a})`;
      ctx.beginPath();
      ctx.moveTo(baseX - w * 0.55, 0);
      ctx.quadraticCurveTo(baseX - w * 0.45, -h * 0.36, baseX + sway * 0.55, -h * 0.62);
      ctx.quadraticCurveTo(baseX + w * 0.45, -h * 0.36, baseX + w * 0.55, 0);
      ctx.closePath();
      ctx.fill();
      // 焰心（近白）
      ctx.fillStyle = `rgba(255,246,214,${0.75 * a})`;
      ctx.beginPath();
      ctx.ellipse(baseX, -h * 0.16, w * 0.32, h * 0.16, 0, 0, TAU);
      ctx.fill();
    }

    // 升腾的火星
    for (let i = 0; i < 4; i++) {
      const t = (time * (0.8 + i * 0.17) + seed * 0.37 + i * 0.29) % 1;
      const fx = Math.sin(seed + i * 2.1) * 0.5 * r * 1.2 + Math.sin(t * 6.2 + i) * 3;
      const fy = -8 - t * 26;
      const rr = 1.7 * (1 - t) * a + 0.4;
      ctx.fillStyle = `rgba(255,${i % 2 ? 190 : 150},${i % 2 ? 90 : 50},${(1 - t) * 0.85 * a})`;
      ctx.beginPath();
      ctx.arc(fx, fy, rr, 0, TAU);
      ctx.fill();
    }

    ctx.restore();
  }
}

function drawBullets(ctx, match, time = 0) {
  for (const b of match.bullets) {
    const kind = b.kind || 'bullet';
    const sp = Math.hypot(b.vx, b.vy) || 1;
    const nx = b.vx / sp;
    const ny = b.vy / sp;

    if (kind === 'rocket') {
      const ang = Math.atan2(b.vy, b.vx);
      // 尾焰
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate(ang);
      ctx.globalCompositeOperation = 'lighter';
      const g = ctx.createLinearGradient(-36, 0, 4, 0);
      g.addColorStop(0, 'rgba(255, 110, 40, 0)');
      g.addColorStop(0.55, 'rgba(255, 150, 60, 0.62)');
      g.addColorStop(1, 'rgba(255, 236, 170, 0.95)');
      ctx.fillStyle = g;
      const fl = 0.85 + 0.3 * Math.sin(time * 40 + b.x * 0.05);
      ctx.beginPath();
      ctx.moveTo(-36 * fl, 0);
      ctx.lineTo(-4, -5);
      ctx.lineTo(2, 0);
      ctx.lineTo(-4, 5);
      ctx.closePath();
      ctx.fill();
      // 弹体
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = '#343d58';
      rr(ctx, -12, -4.2, 20, 8.4, 3);
      ctx.fill();
      ctx.fillStyle = '#ff7a45';
      ctx.beginPath();
      ctx.moveTo(7, -4.2);
      ctx.lineTo(16, 0);
      ctx.lineTo(7, 4.2);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ffd166';
      rr(ctx, -12, -5.8, 4.6, 11.6, 1.4);
      ctx.fill();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.6)';
      rr(ctx, -3, -3, 7, 1.8, 0.9);
      ctx.fill();
      ctx.restore();
      continue;
    }

    if (kind === 'beam') {
      drawTracer(ctx, b, nx, ny, Math.min(110, sp * 0.012 + 16), 2.8, 9);
      continue;
    }

    if (kind === 'flame') {
      const t = b.maxLife ? clamp(b.life / b.maxLife, 0, 1) : 0.6;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.2 + 0.45 * t;
      ctx.fillStyle = b.color;
      ctx.beginPath();
      ctx.arc(b.x, b.y, 3 + 5 * t, 0, TAU);
      ctx.fill();
      ctx.globalAlpha = 0.85 * t;
      ctx.fillStyle = '#fff1c4';
      ctx.beginPath();
      ctx.arc(b.x, b.y, 1.4 + 2.2 * t, 0, TAU);
      ctx.fill();
      ctx.restore();
      continue;
    }

    if (kind === 'cryo') {
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate(Math.atan2(b.vy, b.vx));
      ctx.globalAlpha = 0.92;
      ctx.fillStyle = b.color;
      ctx.beginPath();
      ctx.moveTo(8, 0);
      ctx.lineTo(0, -2.8);
      ctx.lineTo(-6, 0);
      ctx.lineTo(0, 2.8);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
      ctx.beginPath();
      ctx.moveTo(5.4, 0);
      ctx.lineTo(0, -1.4);
      ctx.lineTo(-4, 0);
      ctx.lineTo(0, 1.4);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      continue;
    }

    const len = Math.min(34, sp * 0.007 + 8);
    drawTracer(ctx, b, nx, ny, len, 2.2, 6.5);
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

// 冲击波圆环（击杀 / 爆头）与爆炸闪光：从 r0 扩散到 r1，加色混合带发光
function drawEffects(ctx, match) {
  for (const e of match.effects) {
    const a = clamp(e.life / e.maxLife, 0, 1);
    if (e.type === 'flash') {
      const r = e.r * (1.25 - 0.25 * a);
      const g = ctx.createRadialGradient(e.x, e.y, 0, e.x, e.y, r);
      g.addColorStop(0, `rgba(255, 250, 232, ${0.92 * a})`);
      g.addColorStop(0.32, hexA(e.color, 0.78 * a));
      g.addColorStop(0.7, hexA(e.color, 0.28 * a));
      g.addColorStop(1, hexA(e.color, 0));
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(e.x, e.y, r, 0, TAU);
      ctx.fill();
      ctx.restore();
      continue;
    }
    if (e.type !== 'ring') continue;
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
