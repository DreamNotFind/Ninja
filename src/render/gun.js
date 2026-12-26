// 枪械模型绘制：四把枪各自独立的程序化造型（无贴图）
// 本地坐标：握把为原点，+x 沿瞄准方向，+y 向下；与 weapons.js 的 muzzle / muzzleY 对应
import { TAU } from '../core/math.js';
import { WEAPONS } from '../game/weapons.js';

const WOOD = '#7a4a2c';
const WOOD_HI = '#a86a40';
const WOOD_DK = '#4f2e1b';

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

// ---------- 突击步枪：长枪管 + 弧形弹匣 + 伸缩托 ----------
function drawRifle(ctx, pal) {
  const { gunBody: body, gunEdge: edge, gunAccent: acc } = pal;
  // 枪托
  ctx.fillStyle = body;
  rr(ctx, -20, -3.4, 12, 6.8, 2.2);
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1;
  rr(ctx, -20, -3.4, 12, 6.8, 2.2);
  ctx.stroke();
  ctx.fillStyle = edge;
  rr(ctx, -21, -3.9, 3, 7.8, 1.4);
  ctx.fill();
  // 机匣
  ctx.fillStyle = body;
  rr(ctx, -9, -4.4, 26, 8.8, 2.2);
  ctx.fill();
  // 护木
  ctx.fillStyle = edge;
  rr(ctx, 16, -3.8, 11, 7, 1.8);
  ctx.fill();
  // 散热槽
  ctx.fillStyle = 'rgba(6, 10, 26, 0.55)';
  for (let i = 0; i < 3; i++) {
    rr(ctx, 18 + i * 3, -2.2, 1.8, 4, 0.8);
    ctx.fill();
  }
  // 枪管
  ctx.fillStyle = body;
  rr(ctx, 26, -1.9, 10, 3.8, 1.2);
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1;
  rr(ctx, 26, -1.9, 10, 3.8, 1.2);
  ctx.stroke();
  // 准星
  ctx.fillStyle = edge;
  rr(ctx, 27, -4.8, 3.2, 3, 0.8);
  ctx.fill();
  // 弹匣（弧形）
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(3.5, 4);
  ctx.lineTo(10.5, 4);
  ctx.lineTo(8.2, 13.6);
  ctx.quadraticCurveTo(7.4, 15, 5.8, 14.4);
  ctx.lineTo(1.6, 12.8);
  ctx.quadraticCurveTo(1.2, 12.4, 1.6, 11.4);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = acc;
  rr(ctx, 2.2, 12.2, 5.6, 1.6, 0.8);
  ctx.fill();
  // 握把
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(-5, 4);
  ctx.lineTo(2.2, 4);
  ctx.lineTo(-1, 11.8);
  ctx.lineTo(-6, 10.8);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1;
  ctx.stroke();
  // 扳机护圈
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(2.4, 5.4);
  ctx.lineTo(3.4, 5.4);
  ctx.quadraticCurveTo(3.8, 8, 1.2, 8);
  ctx.stroke();
  // 顶部导轨 + 点缀
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(-6, -4.3);
  ctx.lineTo(24, -4.3);
  ctx.stroke();
  ctx.fillStyle = acc;
  rr(ctx, -1, -3.9, 9, 1.8, 0.9);
  ctx.fill();
}

// ---------- 霰弹枪：双管 + 木托 + 泵动护木 ----------
function drawShotgun(ctx, pal) {
  const { gunBody: body, gunEdge: edge, gunAccent: acc } = pal;
  // 木托（含握颈）
  ctx.fillStyle = WOOD;
  ctx.beginPath();
  ctx.moveTo(-21, -4.4);
  ctx.lineTo(-6, -4.4);
  ctx.lineTo(-2.5, 1);
  ctx.lineTo(-5, 6.6);
  ctx.lineTo(-21, 7.6);
  ctx.quadraticCurveTo(-22.5, 1.4, -21, -4.4);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = WOOD_DK;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.strokeStyle = WOOD_HI;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(-19, -3);
  ctx.lineTo(-7.5, -3);
  ctx.stroke();
  // 托底垫
  ctx.fillStyle = '#2a1a12';
  rr(ctx, -22.4, -4.6, 3, 12.4, 1.5);
  ctx.fill();
  // 机匣
  ctx.fillStyle = body;
  rr(ctx, -8, -5, 15, 9.6, 2.2);
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1;
  rr(ctx, -8, -5, 15, 9.6, 2.2);
  ctx.stroke();
  // 枪管
  ctx.fillStyle = body;
  rr(ctx, 5, -4.2, 31, 4.6, 1.6);
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1;
  rr(ctx, 5, -4.2, 31, 4.6, 1.6);
  ctx.stroke();
  // 弹仓管
  ctx.fillStyle = edge;
  rr(ctx, 8, 0.8, 25, 3.4, 1.5);
  ctx.fill();
  // 泵动护木（木）
  ctx.fillStyle = WOOD;
  rr(ctx, 14, -1.2, 13, 6.8, 2.4);
  ctx.fill();
  ctx.strokeStyle = WOOD_DK;
  ctx.lineWidth = 1;
  rr(ctx, 14, -1.2, 13, 6.8, 2.4);
  ctx.stroke();
  ctx.strokeStyle = WOOD_HI;
  ctx.lineWidth = 1.1;
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    ctx.moveTo(16.5 + i * 3.4, -0.2);
    ctx.lineTo(16.5 + i * 3.4, 4.6);
    ctx.stroke();
  }
  // 准星珠
  ctx.fillStyle = acc;
  ctx.beginPath();
  ctx.arc(34.4, -5.2, 1.5, 0, TAU);
  ctx.fill();
  // 机匣点缀
  ctx.fillStyle = acc;
  rr(ctx, -4.5, -3.8, 7, 1.8, 0.9);
  ctx.fill();
}

// ---------- 手枪：短套筒 + 斜握把 ----------
function drawPistol(ctx, pal) {
  const { gunBody: body, gunEdge: edge, gunAccent: acc } = pal;
  // 握把
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(-5.6, 1);
  ctx.lineTo(2.4, 1);
  ctx.lineTo(-0.4, 12.2);
  ctx.lineTo(-6.4, 11.4);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1;
  ctx.stroke();
  // 握把侧板
  ctx.fillStyle = acc;
  ctx.globalAlpha = 0.55;
  rr(ctx, -4.2, 3.6, 3.4, 5.4, 1.2);
  ctx.fill();
  ctx.globalAlpha = 1;
  // 扳机护圈
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(2.2, 5.6);
  ctx.lineTo(6.8, 5.6);
  ctx.quadraticCurveTo(7.4, 3, 6.2, 1);
  ctx.stroke();
  // 套筒
  ctx.fillStyle = body;
  rr(ctx, -7.5, -5.4, 26.5, 7, 1.8);
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1;
  rr(ctx, -7.5, -5.4, 26.5, 7, 1.8);
  ctx.stroke();
  // 枪口
  ctx.fillStyle = edge;
  rr(ctx, 17.6, -4.2, 2.8, 3.8, 0.8);
  ctx.fill();
  // 防滑纹
  ctx.strokeStyle = 'rgba(6, 10, 26, 0.6)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    ctx.moveTo(-5.4 + i * 2.2, -4.4);
    ctx.lineTo(-5.9 + i * 2.2, 0.6);
    ctx.stroke();
  }
  // 照门 / 准星
  ctx.fillStyle = acc;
  rr(ctx, -6.6, -6.9, 3, 1.8, 0.7);
  ctx.fill();
  rr(ctx, 14.4, -6.9, 3, 1.8, 0.7);
  ctx.fill();
  // 套筒高光
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(-6, -5.2);
  ctx.lineTo(16.5, -5.2);
  ctx.stroke();
}

// ---------- 狙击枪：长枪管 + 瞄准镜 + 制退器 + 两脚架 ----------
function drawSniper(ctx, pal) {
  const { gunBody: body, gunEdge: edge, gunAccent: acc } = pal;
  // 枪托
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(-23, -4.2);
  ctx.lineTo(-6.5, -4.2);
  ctx.lineTo(-4.5, 0.6);
  ctx.lineTo(-4.5, 6.8);
  ctx.lineTo(-22, 9);
  ctx.quadraticCurveTo(-23.8, 2.4, -23, -4.2);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1;
  ctx.stroke();
  // 托腮板
  ctx.fillStyle = edge;
  rr(ctx, -19, -6.2, 11, 2.6, 1.2);
  ctx.fill();
  ctx.fillStyle = '#2a1a12';
  rr(ctx, -24.2, -4.4, 2.8, 13.8, 1.4);
  ctx.fill();
  // 机匣
  ctx.fillStyle = body;
  rr(ctx, -8, -4.6, 17, 8.6, 2);
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1;
  rr(ctx, -8, -4.6, 17, 8.6, 2);
  ctx.stroke();
  // 枪管
  ctx.fillStyle = body;
  rr(ctx, 9, -2.2, 35, 3.4, 1.2);
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1;
  rr(ctx, 9, -2.2, 35, 3.4, 1.2);
  ctx.stroke();
  // 制退器
  ctx.fillStyle = edge;
  rr(ctx, 42, -3.4, 5.8, 5.8, 1.4);
  ctx.fill();
  ctx.fillStyle = acc;
  rr(ctx, 43, -2.2, 3.8, 1.4, 0.6);
  ctx.fill();
  // 瞄准镜
  ctx.fillStyle = '#0c1128';
  rr(ctx, -4.5, -10.4, 21, 5.2, 2.4);
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1.1;
  rr(ctx, -4.5, -10.4, 21, 5.2, 2.4);
  ctx.stroke();
  ctx.fillStyle = edge;
  rr(ctx, -1.5, -5.6, 3, 1.8, 0.6);
  ctx.fill();
  rr(ctx, 9.5, -5.6, 3, 1.8, 0.6);
  ctx.fill();
  // 物镜
  ctx.fillStyle = acc;
  ctx.beginPath();
  ctx.arc(14.6, -7.8, 1.8, 0, TAU);
  ctx.fill();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
  ctx.beginPath();
  ctx.arc(13.9, -8.4, 0.6, 0, TAU);
  ctx.fill();
  // 弹匣
  ctx.fillStyle = body;
  rr(ctx, 1, 3.6, 6, 6.4, 1.4);
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1;
  rr(ctx, 1, 3.6, 6, 6.4, 1.4);
  ctx.stroke();
  // 握把
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(-5, 3.8);
  ctx.lineTo(0.8, 3.8);
  ctx.lineTo(-2.4, 11.4);
  ctx.lineTo(-6.6, 10.4);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1;
  ctx.stroke();
  // 两脚架（折叠）
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(25, 1.2);
  ctx.lineTo(31, 8.4);
  ctx.moveTo(29, 1.2);
  ctx.lineTo(34.5, 8.4);
  ctx.stroke();
}

// ---------- 枪口火光 ----------
const FLASH = {
  rifle: { r: 12.5, spikes: 7 },
  shotgun: { r: 14, spikes: 6 },
  pistol: { r: 7.5, spikes: 5 },
  sniper: { r: 10, spikes: 6 },
};

function drawMuzzleFlash(ctx, id, k) {
  const w = WEAPONS.find((x) => x.id === id) || WEAPONS[0];
  const f = FLASH[id] || FLASH.rifle;
  const fx = w.muzzle;
  const fy = w.muzzleY || 0;
  const r = f.r * (0.8 + 0.2 * k);

  // 光晕
  ctx.fillStyle = `rgba(255, 205, 110, ${0.32 * k})`;
  ctx.beginPath();
  ctx.arc(fx, fy, r * 1.55 * k, 0, TAU);
  ctx.fill();

  if (id === 'shotgun') {
    // 广角扇形
    ctx.fillStyle = `rgba(255, 214, 130, ${0.72 * k})`;
    for (const s of [-0.45, 0, 0.45]) {
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      ctx.lineTo(fx + Math.cos(s) * 23 * k, fy + Math.sin(s) * 23 * k);
      ctx.lineTo(fx + Math.cos(s * 0.45) * 13 * k, fy + Math.sin(s * 0.45) * 13 * k);
      ctx.closePath();
      ctx.fill();
    }
  } else if (id === 'sniper') {
    // 长条枪焰
    ctx.fillStyle = `rgba(255, 226, 150, ${0.88 * k})`;
    ctx.beginPath();
    ctx.moveTo(fx, fy - 2.8 * k);
    ctx.lineTo(fx + 31 * k, fy);
    ctx.lineTo(fx, fy + 2.8 * k);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(fx + 2, fy - 4.6 * k);
    ctx.lineTo(fx + 13 * k, fy - 8 * k);
    ctx.lineTo(fx + 9 * k, fy - 1 * k);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(fx + 2, fy + 4.6 * k);
    ctx.lineTo(fx + 13 * k, fy + 8 * k);
    ctx.lineTo(fx + 9 * k, fy + 1 * k);
    ctx.closePath();
    ctx.fill();
  } else {
    // 星芒
    const n = f.spikes;
    ctx.fillStyle = `rgba(255, 232, 160, ${0.92 * k})`;
    ctx.beginPath();
    for (let i = 0; i < n * 2; i++) {
      const ang = (i / (n * 2)) * TAU;
      const isSpike = i % 2 === 0;
      const len = isSpike ? r * (0.78 + 0.34 * (((i * 37) % 5) / 4)) * k : r * 0.36 * k;
      const px = fx + Math.cos(ang) * len;
      const py = fy + Math.sin(ang) * len;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  }
  // 核心
  ctx.fillStyle = `rgba(255, 252, 235, ${0.95 * k})`;
  ctx.beginPath();
  ctx.arc(fx, fy, Math.max(1.5, r * 0.26 * k), 0, TAU);
  ctx.fill();
}

/**
 * 画一把枪（ctx 需已平移到握把并旋转到瞄准方向）。
 * opts: { flashK: 0..1 枪口火光强度, time }
 */
export function drawGun(ctx, id, pal, opts = {}) {
  const flashK = opts.flashK || 0;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (flashK > 0.01) drawMuzzleFlash(ctx, id, flashK);
  switch (id) {
    case 'shotgun':
      drawShotgun(ctx, pal);
      break;
    case 'pistol':
      drawPistol(ctx, pal);
      break;
    case 'sniper':
      drawSniper(ctx, pal);
      break;
    case 'rifle':
    default:
      drawRifle(ctx, pal);
      break;
  }
  ctx.restore();
}

// 模型包围盒（用于 HUD 图标自适应居中）
const BOUNDS = {
  rifle: { x0: -21.2, x1: 36.2, y0: -5.6, y1: 15.2 },
  shotgun: { x0: -22.6, x1: 36.4, y0: -6.8, y1: 9.6 },
  pistol: { x0: -7.5, x1: 20.6, y0: -7.0, y1: 12.3 },
  sniper: { x0: -24.4, x1: 47.9, y0: -10.5, y1: 11.5 },
};

// HUD 武器图标：把枪居中画进 canvas（w/h 为设备像素）
export function drawGunIcon(ctx, id, pal, w, h) {
  const b = BOUNDS[id] || BOUNDS.rifle;
  ctx.save();
  ctx.clearRect(0, 0, w, h);
  const bw = b.x1 - b.x0;
  const bh = b.y1 - b.y0;
  const s = Math.min((w - 22) / bw, (h - 14) / bh);
  ctx.translate(w / 2 - ((b.x0 + b.x1) / 2) * s, h / 2 - ((b.y0 + b.y1) / 2) * s);
  ctx.scale(s, s);
  drawGun(ctx, id, pal, { flashK: 0, time: 0 });
  ctx.restore();
}
