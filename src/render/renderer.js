// 场景渲染：按镜头变换画世界、角色、子弹与粒子，再叠加屏幕空间的准星反馈和大地图
import { TAU, clamp } from '../core/math.js';
import { PILLARS, PILLAR_TOP } from '../game/world.js';
import { raycastSolids } from '../game/combat.js';
import { solidBounds } from '../game/geometry.js';
import { tracerFor } from '../game/weapons.js';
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
      const b = solidBounds(s);
      if (b.x + b.w + 30 < vx0 || b.x - 30 > vx1) continue;
      if (b.y + b.h + 30 < vy0 || b.y - 30 > vy1) continue;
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

    // 子弹与地面火团 / 刀片刺网画在地形之上、角色之下
    drawBullets(ctx, match, time);
    drawFires(ctx, match, time);
    drawNets(ctx, match, time);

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
      if (p.burnT > 0) drawBurn(ctx, p, time);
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

// 燃烧状态（喷火器点燃 / 踩到火团）：角色身上窜起的火苗与火星，快熄灭时淡出
function drawBurn(ctx, p, time) {
  const k = clamp((p.burnT || 0) / 0.5, 0, 1);
  if (k <= 0) return;
  const h = p.height || 72;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 6; i++) {
    const ph = (time * 1.35 + i * 0.37) % 1;
    const fx = p.x + Math.sin(time * 7.5 + i * 1.9) * (6 + i * 1.3);
    const fy = p.y - h * (0.08 + ph * 0.95) - 4;
    const a = Math.sin(Math.PI * Math.min(1, ph * 1.15)) * 0.62 * k;
    if (a <= 0.01) continue;
    const r = 7 + (1 - ph) * 5;
    const g = ctx.createRadialGradient(fx, fy, 0, fx, fy, r);
    g.addColorStop(0, `rgba(255, 240, 185, ${a})`);
    g.addColorStop(0.45, `rgba(255, 150, 55, ${a * 0.72})`);
    g.addColorStop(1, 'rgba(255, 70, 20, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(fx, fy, r, 0, TAU);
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

// 普通弹道拖尾：外层柔光（深色背景发光）+ 暗色描边（浅色背景对比轮廓）+ 亮芯（沿用武器主题色）+ 弹头亮点
function drawTracer(ctx, b, nx, ny, len, lw, glowW) {
  const tx = b.x - nx * len;
  const ty = b.y - ny * len;
  const pal = tracerFor(b.color);
  ctx.save();
  ctx.lineCap = 'round';
  // 外层柔光：深色背景上的光晕（宽度把暗描边也算进去，保持原来的外发光范围）
  ctx.strokeStyle = pal.core;
  ctx.globalAlpha = 0.28;
  ctx.lineWidth = glowW + 2.4;
  ctx.beginPath();
  ctx.moveTo(tx, ty);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
  // 暗色描边：浅色背景上的轮廓（宽于亮芯，两边各露出约 1.2px）
  ctx.globalAlpha = 0.95;
  ctx.strokeStyle = pal.edge;
  ctx.lineWidth = lw + 2.4;
  ctx.beginPath();
  ctx.moveTo(tx, ty);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
  // 亮芯：原主题色
  ctx.globalAlpha = 1;
  ctx.strokeStyle = pal.core;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.moveTo(tx, ty);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
  // 弹头：白点 + 暗色外圈（浅色背景上白点也看得见）
  const hr = Math.max(1.4, lw * 0.86);
  ctx.fillStyle = pal.edge;
  ctx.beginPath();
  ctx.arc(b.x, b.y, hr + 1.3, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(b.x, b.y, hr, 0, TAU);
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
    const gg = ctx.createRadialGradient(0, -8, 0, 0, -8, r * 1.3);
    gg.addColorStop(0, `rgba(255,150,60,${0.42 * a})`);
    gg.addColorStop(0.5, `rgba(255,110,40,${0.16 * a})`);
    gg.addColorStop(1, 'rgba(255,90,30,0)');
    ctx.fillStyle = gg;
    ctx.beginPath();
    ctx.ellipse(0, -3, r * 1.3, r * 0.66, 0, 0, TAU);
    ctx.fill();

    // 火舌：几簇高低错落、随时间摇摆的小火苗
    const tongues = [
      [-0.62, 25], [-0.3, 34], [0.02, 42], [0.34, 31], [0.66, 23],
    ];
    for (let i = 0; i < tongues.length; i++) {
      const [ox, hh] = tongues[i];
      const ph = time * (7.5 + i * 0.9) + seed + i * 1.3;
      const sway = Math.sin(ph) * 4.2;
      const h = hh * (0.78 + 0.22 * Math.sin(ph * 1.7 + 0.6)) * a;
      const baseX = ox * r * 0.72;
      const w = (6.4 + (i === 2 ? 2.0 : 0)) * (0.6 + 0.4 * a);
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
      const fy = -10 - t * 38;
      const rr = 1.7 * (1 - t) * a + 0.4;
      ctx.fillStyle = `rgba(255,${i % 2 ? 190 : 150},${i % 2 ? 90 : 50},${(1 - t) * 0.85 * a})`;
      ctx.beginPath();
      ctx.arc(fx, fy, rr, 0, TAU);
      ctx.fill();
    }

    ctx.restore();
  }
}

// 刀片刺网（刺网发射器落地铺开）：贴地的螺旋钢丝卷 + 绯红刀片刺 + 呼吸警示光晕；快熄灭时闪烁提示
function drawNets(ctx, match, time) {
  const nets = match.nets;
  if (!nets || !nets.length) return;
  for (const n of nets) {
    const age = n.maxLife - n.life;
    const pop = clamp(age / 0.16, 0, 1); // 落地展开
    const fade = clamp(n.life / 0.45, 0, 1); // 熄灭前淡出
    const a = Math.min(pop, fade);
    if (a <= 0.01) continue;
    const seed = (n.id || 0) * 1.9 + n.x * 0.011;
    const r = (n.r || 34) * (0.55 + 0.45 * pop);
    const blink = n.life < 1.2 ? 0.62 + 0.38 * Math.sin(time * 20 + seed) : 1;
    const alpha = a * blink;
    ctx.save();
    ctx.translate(n.x, n.y);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // 贴地警示光晕（呼吸）
    ctx.globalCompositeOperation = 'lighter';
    const pulse = 0.6 + 0.4 * Math.sin(time * 4.6 + seed);
    const gg = ctx.createRadialGradient(0, -6, 0, 0, -6, r * 1.3);
    gg.addColorStop(0, `rgba(255,96,120,${0.3 * alpha * pulse})`);
    gg.addColorStop(0.55, `rgba(255,70,100,${0.12 * alpha})`);
    gg.addColorStop(1, 'rgba(255,70,100,0)');
    ctx.fillStyle = gg;
    ctx.beginPath();
    ctx.ellipse(0, -4, r * 1.3, r * 0.68, 0, 0, TAU);
    ctx.fill();
    ctx.globalCompositeOperation = 'source-over';

    // 贴地暗影
    ctx.fillStyle = `rgba(6, 10, 22, ${0.55 * alpha})`;
    ctx.beginPath();
    ctx.ellipse(0, 0.5, r * 1.02, 5.6, 0, 0, TAU);
    ctx.fill();

    // 螺旋钢丝卷：一排重叠的倾斜线圈（先画深色描边再叠亮钢丝）
    const loops = Math.max(3, Math.round((r * 2) / 11));
    for (let pass = 0; pass < 2; pass++) {
      ctx.strokeStyle = pass === 0 ? `rgba(40, 48, 72, ${0.95 * alpha})` : `rgba(210, 220, 238, ${alpha})`;
      ctx.lineWidth = pass === 0 ? 3.6 : 1.7;
      for (let i = 0; i < loops; i++) {
        const cx = -r * 0.9 + ((i + 0.5) / loops) * r * 1.8;
        ctx.beginPath();
        ctx.ellipse(cx, -8.5, 6.4, 11.2 - (i % 2) * 1.2, 0.22, Math.PI * 0.62, Math.PI * 2.38);
        ctx.stroke();
      }
    }

    // 底部拉紧的钢丝与两端地钉
    ctx.strokeStyle = `rgba(214, 222, 238, ${0.9 * alpha})`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(-r, -1.5);
    ctx.lineTo(r, -1.5);
    ctx.stroke();
    ctx.fillStyle = `rgba(126, 138, 164, ${alpha})`;
    for (const sx of [-r * 0.94, r * 0.94]) {
      ctx.beginPath();
      ctx.arc(sx, -2, 2.4, 0, TAU);
      ctx.fill();
    }

    // 刀片刺：线圈顶部的绯红菱形刀片，高光随时间闪烁
    for (let i = 0; i < loops; i++) {
      const cx = -r * 0.9 + ((i + 0.5) / loops) * r * 1.8;
      const gy = -19.5 - (i % 2) * 1.2;
      const gl = 0.5 + 0.5 * Math.sin(time * 7 + i * 1.9 + seed);
      ctx.save();
      ctx.translate(cx, gy);
      ctx.rotate((i % 2 ? 0.5 : -0.5) + Math.sin(time * 2.2 + i + seed) * 0.12);
      ctx.fillStyle = `rgba(255, 107, 129, ${alpha})`;
      ctx.beginPath();
      ctx.moveTo(0, -7);
      ctx.lineTo(3.4, 0);
      ctx.lineTo(0, 5);
      ctx.lineTo(-3.4, 0);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = `rgba(255, 232, 236, ${0.9 * alpha})`;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = `rgba(255, 255, 255, ${0.85 * gl * alpha})`;
      ctx.beginPath();
      ctx.moveTo(0, -7);
      ctx.lineTo(1.4, -1);
      ctx.lineTo(0, 1);
      ctx.lineTo(-1.4, -1);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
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

    if (kind === 'net') {
      // 刺网弹：旋转的圆形刀盘 + 抖动的钢丝尾迹
      ctx.save();
      ctx.translate(b.x, b.y);
      const ang = Math.atan2(b.vy, b.vx);
      ctx.strokeStyle = b.color;
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 1.6;
      for (const s of [-3.5, 0, 3.5]) {
        const wob = Math.sin(time * 34 + s * 2.1 + b.x * 0.05) * 2.4;
        ctx.beginPath();
        ctx.moveTo(-4, s * 0.6);
        ctx.quadraticCurveTo(-16, s + wob, -30, s * 0.4 - wob * 0.6);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      ctx.rotate(ang + time * 26);
      // 三片弯刃
      ctx.fillStyle = b.color;
      for (let i = 0; i < 3; i++) {
        ctx.rotate(TAU / 3);
        ctx.beginPath();
        ctx.moveTo(0, -2.2);
        ctx.quadraticCurveTo(8.5, -9, 12.5, -1.5);
        ctx.quadraticCurveTo(7.5, -4.2, 2.2, 0.8);
        ctx.closePath();
        ctx.fill();
      }
      // 钢盘 + 轴心
      ctx.fillStyle = '#2b3247';
      ctx.beginPath();
      ctx.arc(0, 0, 5.2, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = '#d7deea';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(0, 0, 5.2, 0, TAU);
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(0, 0, 1.7, 0, TAU);
      ctx.fill();
      ctx.restore();
      continue;
    }

    if (kind === 'cryo') {
      const pal = tracerFor(b.color);
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate(Math.atan2(b.vy, b.vx));
      ctx.globalAlpha = 0.95;
      // 暗色描边菱形（浅色背景保证清晰轮廓）
      ctx.fillStyle = pal.edge;
      ctx.beginPath();
      ctx.moveTo(9.8, 0);
      ctx.lineTo(0, -3.8);
      ctx.lineTo(-7.4, 0);
      ctx.lineTo(0, 3.8);
      ctx.closePath();
      ctx.fill();
      // 冰晶主体：原主题色
      ctx.globalAlpha = 0.92;
      ctx.fillStyle = pal.core;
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
