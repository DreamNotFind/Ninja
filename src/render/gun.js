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
  smg: { r: 9.5, spikes: 6 },
  lmg: { r: 13.5, spikes: 8 },
  shotgun: { r: 14, spikes: 6, mode: 'fan' },
  sniper: { r: 10, spikes: 6, mode: 'lance' },
  railgun: { r: 16, spikes: 8, mode: 'rail', rgb: '192, 132, 252', glow: '150, 90, 240' },
  rocket: { r: 18, spikes: 7, mode: 'blast', rgb: '255, 160, 90', glow: '255, 120, 60' },
  flamer: { r: 8, spikes: 5, mode: 'flame', rgb: '255, 170, 80', glow: '255, 120, 40' },
  pistol: { r: 7.5, spikes: 5 },
  magnum: { r: 14, spikes: 6, rgb: '255, 196, 128', glow: '255, 150, 80' },
  pulse: { r: 8.5, spikes: 5, rgb: '196, 181, 253', glow: '150, 120, 255' },
  leech: { r: 9.5, spikes: 6, mode: 'halo', rgb: '125, 255, 168', glow: '80, 230, 140' },
  cryo: { r: 11.5, spikes: 8, mode: 'frost', rgb: '170, 236, 255', glow: '110, 200, 255' },
};

function drawMuzzleFlash(ctx, id, k) {
  const w = WEAPONS.find((x) => x.id === id) || WEAPONS[0];
  const f = FLASH[id] || FLASH.rifle;
  const fx = w.muzzle;
  const fy = w.muzzleY || 0;
  const r = f.r * (0.8 + 0.2 * k);
  const rgb = f.rgb || '255, 232, 160';
  const grgb = f.glow || '255, 205, 110';

  // 光晕
  ctx.fillStyle = `rgba(${grgb}, ${0.32 * k})`;
  ctx.beginPath();
  ctx.arc(fx, fy, r * 1.55 * k, 0, TAU);
  ctx.fill();

  const star = (n, inner, color) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    for (let i = 0; i < n * 2; i++) {
      const ang = (i / (n * 2)) * TAU;
      const isSpike = i % 2 === 0;
      const len = isSpike ? r * (0.78 + 0.34 * (((i * 37) % 5) / 4)) * k : r * inner * k;
      const px = fx + Math.cos(ang) * len;
      const py = fy + Math.sin(ang) * len;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  };

  if (f.mode === 'fan') {
    // 广角扇形
    ctx.fillStyle = `rgba(${rgb}, ${0.72 * k})`;
    for (const s of [-0.45, 0, 0.45]) {
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      ctx.lineTo(fx + Math.cos(s) * 23 * k, fy + Math.sin(s) * 23 * k);
      ctx.lineTo(fx + Math.cos(s * 0.45) * 13 * k, fy + Math.sin(s * 0.45) * 13 * k);
      ctx.closePath();
      ctx.fill();
    }
  } else if (f.mode === 'lance') {
    // 长条枪焰
    ctx.fillStyle = `rgba(${rgb}, ${0.88 * k})`;
    ctx.beginPath();
    ctx.moveTo(fx, fy - 2.8 * k);
    ctx.lineTo(fx + 31 * k, fy);
    ctx.lineTo(fx, fy + 2.8 * k);
    ctx.closePath();
    ctx.fill();
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(fx + 2, fy + s * 4.6 * k);
      ctx.lineTo(fx + 13 * k, fy + s * 8 * k);
      ctx.lineTo(fx + 9 * k, fy + s * 1 * k);
      ctx.closePath();
      ctx.fill();
    }
  } else if (f.mode === 'rail') {
    // 轨道炮：细长电磁束 + 双轨火花环
    ctx.fillStyle = `rgba(${rgb}, ${0.9 * k})`;
    ctx.beginPath();
    ctx.moveTo(fx, fy - 3.4 * k);
    ctx.lineTo(fx + 46 * k, fy);
    ctx.lineTo(fx, fy + 3.4 * k);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = `rgba(255, 255, 255, ${0.9 * k})`;
    ctx.fillRect(fx + 2, fy - 1 * k, 34 * k, 2 * k);
    ctx.strokeStyle = `rgba(${rgb}, ${0.85 * k})`;
    ctx.lineWidth = 1.8;
    for (const rad of [r * 1.05 * k, r * 0.62 * k]) {
      ctx.beginPath();
      ctx.ellipse(fx + 3, fy, rad * 0.55, rad, 0, 0, TAU);
      ctx.stroke();
    }
    ctx.fillStyle = `rgba(${rgb}, ${0.7 * k})`;
    for (const [dx, dy] of [[10, -8], [16, 9], [24, -6], [8, 8]]) {
      ctx.fillRect(fx + dx * k, fy + dy * k, 2.2, 2.2);
    }
  } else if (f.mode === 'blast') {
    // 火箭筒：大团爆焰 + 烟圈
    star(f.spikes, 0.42, `rgba(${rgb}, ${0.95 * k})`);
    star(f.spikes - 2, 0.3, `rgba(255, 244, 214, ${0.85 * k})`);
    ctx.strokeStyle = `rgba(${rgb}, ${0.55 * k})`;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(fx, fy, r * 1.7 * k, 0, TAU);
    ctx.stroke();
    ctx.fillStyle = `rgba(120, 124, 140, ${0.35 * k})`;
    for (const [dx, dy, rr] of [[-12, -9, 5], [-15, 6, 4], [-7, 12, 3.6]]) {
      ctx.beginPath();
      ctx.arc(fx + dx, fy + dy, rr * k, 0, TAU);
      ctx.fill();
    }
  } else if (f.mode === 'flame') {
    // 喷火器：短促火舌
    ctx.fillStyle = `rgba(${rgb}, ${0.8 * k})`;
    for (const s of [-0.32, 0, 0.32]) {
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      ctx.lineTo(fx + Math.cos(s) * 17 * k, fy + Math.sin(s) * 17 * k);
      ctx.lineTo(fx + Math.cos(s * 0.3) * 9 * k, fy + Math.sin(s * 0.3) * 9 * k);
      ctx.closePath();
      ctx.fill();
    }
  } else if (f.mode === 'halo') {
    // 噬能射线：绿色能量环
    star(f.spikes, 0.34, `rgba(${rgb}, ${0.85 * k})`);
    ctx.strokeStyle = `rgba(${rgb}, ${0.8 * k})`;
    ctx.lineWidth = 2;
    for (const rad of [r * 1.25 * k, r * 0.75 * k]) {
      ctx.beginPath();
      ctx.arc(fx, fy, rad, 0, TAU);
      ctx.stroke();
    }
  } else if (f.mode === 'frost') {
    // 冰冻枪：雪花星芒 + 小冰晶
    star(f.spikes, 0.3, `rgba(${rgb}, ${0.92 * k})`);
    ctx.strokeStyle = `rgba(255, 255, 255, ${0.85 * k})`;
    ctx.lineWidth = 1.4;
    for (const a of [0.4, 1.5, 2.6]) {
      ctx.beginPath();
      ctx.moveTo(fx + Math.cos(a) * r * 0.5 * k, fy + Math.sin(a) * r * 0.5 * k);
      ctx.lineTo(fx + Math.cos(a) * r * 1.1 * k, fy + Math.sin(a) * r * 1.1 * k);
      ctx.stroke();
    }
    ctx.fillStyle = `rgba(${rgb}, ${0.8 * k})`;
    for (const [dx, dy] of [[7, -7], [10, 5], [5, 8]]) {
      ctx.beginPath();
      ctx.arc(fx + dx * k, fy + dy * k, 1.6 * k, 0, TAU);
      ctx.fill();
    }
  } else {
    // 星芒
    star(f.spikes, 0.36, `rgba(${rgb}, ${0.92 * k})`);
  }
  // 核心
  ctx.fillStyle = `rgba(255, 252, 235, ${0.95 * k})`;
  ctx.beginPath();
  ctx.arc(fx, fy, Math.max(1.5, r * 0.26 * k), 0, TAU);
  ctx.fill();
}

// ---------- 冲锋枪：紧凑机匣 + 直弹匣 + 折叠托 ----------
function drawSmg(ctx, pal) {
  const { gunBody: body, gunEdge: edge, gunAccent: acc } = pal;
  // 折叠枪托（金属丝）
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(-9, -2.4);
  ctx.lineTo(-16.5, -2.4);
  ctx.lineTo(-16.5, 2.8);
  ctx.lineTo(-9, 2.8);
  ctx.stroke();
  ctx.fillStyle = edge;
  rr(ctx, -18, -3.6, 2.6, 7.2, 1.2);
  ctx.fill();
  // 机匣
  ctx.fillStyle = body;
  rr(ctx, -10, -4.6, 26, 9.2, 2.2);
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1;
  rr(ctx, -10, -4.6, 26, 9.2, 2.2);
  ctx.stroke();
  // 顶部导轨 + 红点镜
  ctx.fillStyle = edge;
  rr(ctx, -5, -7.6, 11, 3.2, 1.2);
  ctx.fill();
  ctx.fillStyle = acc;
  ctx.beginPath();
  ctx.arc(1, -5.9, 1.3, 0, TAU);
  ctx.fill();
  // 护木
  ctx.fillStyle = edge;
  rr(ctx, 11, -3.9, 8, 7.8, 1.6);
  ctx.fill();
  ctx.fillStyle = 'rgba(6, 10, 26, 0.55)';
  for (let i = 0; i < 2; i++) {
    rr(ctx, 12.6 + i * 3, -2.4, 1.6, 4.8, 0.8);
    ctx.fill();
  }
  // 枪管
  ctx.fillStyle = body;
  rr(ctx, 16, -2.2, 9.4, 4.4, 1.2);
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1;
  rr(ctx, 16, -2.2, 9.4, 4.4, 1.2);
  ctx.stroke();
  // 枪口
  ctx.fillStyle = edge;
  rr(ctx, 23.6, -2.8, 2.6, 5.6, 1);
  ctx.fill();
  // 直弹匣
  ctx.fillStyle = body;
  rr(ctx, 6.2, 4.2, 5.4, 10.4, 1.2);
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1;
  rr(ctx, 6.2, 4.2, 5.4, 10.4, 1.2);
  ctx.stroke();
  ctx.fillStyle = acc;
  rr(ctx, 6.6, 12.4, 4.6, 1.6, 0.7);
  ctx.fill();
  // 握把
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(-5.6, 4.2);
  ctx.lineTo(0.6, 4.2);
  ctx.lineTo(-2.6, 12.4);
  ctx.lineTo(-7.6, 11.4);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1;
  ctx.stroke();
  // 扳机护圈
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(0.8, 5.2);
  ctx.lineTo(4.4, 5.2);
  ctx.quadraticCurveTo(4.6, 7.8, 1.4, 7.8);
  ctx.stroke();
  // 机匣点缀
  ctx.fillStyle = acc;
  rr(ctx, -7.6, -3.6, 7, 1.8, 0.9);
  ctx.fill();
}

// ---------- 轻机枪：厚重机匣 + 提把 + 两脚架 + 下挂弹箱 ----------
function drawLmg(ctx, pal) {
  const { gunBody: body, gunEdge: edge, gunAccent: acc } = pal;
  // 枪托
  ctx.fillStyle = body;
  rr(ctx, -26, -4.2, 15, 9, 2.4);
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1;
  rr(ctx, -26, -4.2, 15, 9, 2.4);
  ctx.stroke();
  ctx.fillStyle = edge;
  rr(ctx, -27.6, -4.8, 3.2, 10.2, 1.4);
  ctx.fill();
  // 提把
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(-8, -5);
  ctx.lineTo(-8, -9.4);
  ctx.lineTo(13, -9.4);
  ctx.lineTo(13, -5);
  ctx.stroke();
  // 机匣
  ctx.fillStyle = body;
  rr(ctx, -13, -5.6, 33, 11.2, 2.6);
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1;
  rr(ctx, -13, -5.6, 33, 11.2, 2.6);
  ctx.stroke();
  // 弹箱
  ctx.fillStyle = body;
  rr(ctx, -2, 5.6, 19, 10.8, 2.2);
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1;
  rr(ctx, -2, 5.6, 19, 10.8, 2.2);
  ctx.stroke();
  ctx.fillStyle = acc;
  rr(ctx, 0.4, 12.6, 14.2, 2.2, 1);
  ctx.fill();
  ctx.fillStyle = 'rgba(6, 10, 26, 0.5)';
  for (let i = 0; i < 5; i++) {
    ctx.beginPath();
    ctx.arc(2.6 + i * 3.2, 9.4, 0.9, 0, TAU);
    ctx.fill();
  }
  // 枪管护罩
  ctx.fillStyle = edge;
  rr(ctx, 19, -4.2, 20, 8.4, 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(6, 10, 26, 0.55)';
  for (let i = 0; i < 4; i++) {
    rr(ctx, 21.6 + i * 4.2, -2.2, 2.2, 4.4, 0.9);
    ctx.fill();
  }
  // 枪管
  ctx.fillStyle = body;
  rr(ctx, 37, -2.4, 9.6, 4.8, 1.4);
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1;
  rr(ctx, 37, -2.4, 9.6, 4.8, 1.4);
  ctx.stroke();
  // 准星 + 照门
  ctx.fillStyle = edge;
  rr(ctx, 42.6, -6.6, 2.6, 3.2, 0.7);
  ctx.fill();
  ctx.fillStyle = acc;
  rr(ctx, -10.5, -8.2, 4.6, 2.6, 0.8);
  ctx.fill();
  // 两脚架（折叠在枪管下）
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(38, 2.6);
  ctx.lineTo(30, 9.6);
  ctx.moveTo(42, 2.6);
  ctx.lineTo(35, 9.6);
  ctx.stroke();
  // 握把
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(-9, 5.4);
  ctx.lineTo(-3, 5.4);
  ctx.lineTo(-6, 12.8);
  ctx.lineTo(-11, 11.8);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1;
  ctx.stroke();
}

// ---------- 电磁轨道炮：双导轨 + 能量槽 + 线圈环 + 电池盒 ----------
function drawRailgun(ctx, pal) {
  const { gunBody: body, gunEdge: edge, gunAccent: acc } = pal;
  const glow = '#c084fc';
  // 枪托
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(-24, -3.4);
  ctx.lineTo(-8, -4.8);
  ctx.lineTo(-8, 4.8);
  ctx.lineTo(-22, 8);
  ctx.quadraticCurveTo(-25.6, 2.6, -24, -3.4);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1;
  ctx.stroke();
  // 后部电池
  ctx.fillStyle = edge;
  rr(ctx, -10, -8.6, 13, 4.2, 1.4);
  ctx.fill();
  ctx.fillStyle = glow;
  rr(ctx, -8.2, -7.7, 8.6, 2.4, 1);
  ctx.fill();
  // 主壳体
  ctx.fillStyle = body;
  rr(ctx, -10, -4.8, 26, 9.6, 2.2);
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1;
  rr(ctx, -10, -4.8, 26, 9.6, 2.2);
  ctx.stroke();
  // 双导轨
  ctx.fillStyle = body;
  rr(ctx, 14, -5.6, 37, 3, 1.2);
  ctx.fill();
  rr(ctx, 14, 0.6, 37, 3, 1.2);
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1;
  rr(ctx, 14, -5.6, 37, 3, 1.2);
  ctx.stroke();
  rr(ctx, 14, 0.6, 37, 3, 1.2);
  ctx.stroke();
  // 导轨之间的能量槽
  ctx.strokeStyle = glow;
  ctx.globalAlpha = 0.28;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(15, -1);
  ctx.lineTo(50, -1);
  ctx.stroke();
  ctx.globalAlpha = 0.95;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(15, -1);
  ctx.lineTo(50, -1);
  ctx.stroke();
  ctx.globalAlpha = 1;
  // 线圈环
  ctx.fillStyle = edge;
  for (const x of [22, 31, 40]) {
    rr(ctx, x, -6.6, 3.2, 10.6, 1.2);
    ctx.fill();
    ctx.fillStyle = glow;
    rr(ctx, x + 0.8, -5.4, 1.6, 2.2, 0.6);
    ctx.fill();
    ctx.fillStyle = edge;
  }
  // 枪口叉
  ctx.fillStyle = glow;
  rr(ctx, 49.6, -6.4, 3.4, 1.8, 0.7);
  ctx.fill();
  rr(ctx, 49.6, 1.6, 3.4, 1.8, 0.7);
  ctx.fill();
  // 瞄准镜
  ctx.fillStyle = edge;
  rr(ctx, 0, -8.8, 10, 3.2, 1.2);
  ctx.fill();
  ctx.fillStyle = acc;
  ctx.beginPath();
  ctx.arc(8, -7.2, 1.2, 0, TAU);
  ctx.fill();
  // 电池盒弹匣
  ctx.fillStyle = body;
  rr(ctx, 3, 4.4, 8.4, 8.6, 1.8);
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1;
  rr(ctx, 3, 4.4, 8.4, 8.6, 1.8);
  ctx.stroke();
  ctx.fillStyle = glow;
  rr(ctx, 4.4, 10.2, 5.6, 1.8, 0.8);
  ctx.fill();
  // 握把
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(-6.4, 4.4);
  ctx.lineTo(-0.4, 4.4);
  ctx.lineTo(-3.4, 12.4);
  ctx.lineTo(-8.4, 11.4);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1;
  ctx.stroke();
}

// ---------- 火箭筒：粗发射管 + 外露弹头 + 后喷口 + 瞄准镜 ----------
function drawRocket(ctx, pal) {
  const { gunBody: body, gunEdge: edge, gunAccent: acc } = pal;
  // 后喷口
  ctx.fillStyle = '#1a2038';
  ctx.beginPath();
  ctx.moveTo(-26.6, -9.8);
  ctx.lineTo(-22, -8);
  ctx.lineTo(-22, 2);
  ctx.lineTo(-26.6, 4);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1.1;
  ctx.stroke();
  ctx.fillStyle = 'rgba(255, 150, 80, 0.55)';
  ctx.fillRect(-26.2, -4.4, 1.6, 4);
  // 发射管
  const g = ctx.createLinearGradient(0, -8, 0, 2);
  g.addColorStop(0, edge);
  g.addColorStop(0.35, body);
  g.addColorStop(1, '#0c1024');
  ctx.fillStyle = g;
  rr(ctx, -22, -8, 60, 10, 4.4);
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1.2;
  rr(ctx, -22, -8, 60, 10, 4.4);
  ctx.stroke();
  // 高光
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(-17, -6.6);
  ctx.lineTo(33, -6.6);
  ctx.stroke();
  // 警示涂装
  ctx.fillStyle = acc;
  rr(ctx, -10, -6.2, 22, 1.8, 0.9);
  ctx.fill();
  rr(ctx, 26, 0, 5, 1.6, 0.8);
  ctx.fill();
  // 前口加强环
  ctx.fillStyle = edge;
  rr(ctx, 36.6, -8.8, 4.6, 11.8, 1.8);
  ctx.fill();
  ctx.fillStyle = '#0b1022';
  rr(ctx, 38.4, -6.8, 2.4, 7.8, 1);
  ctx.fill();
  // 外露弹头
  ctx.fillStyle = acc;
  ctx.beginPath();
  ctx.moveTo(41, -5);
  ctx.lineTo(46.4, -3);
  ctx.lineTo(41, -1);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
  ctx.beginPath();
  ctx.arc(43.4, -3.6, 0.8, 0, TAU);
  ctx.fill();
  // 瞄准镜
  ctx.fillStyle = '#0c1128';
  rr(ctx, -5, -12.4, 17, 4.2, 1.8);
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1.1;
  rr(ctx, -5, -12.4, 17, 4.2, 1.8);
  ctx.stroke();
  ctx.fillStyle = edge;
  rr(ctx, -1, -8.6, 3, 1.4, 0.5);
  ctx.fill();
  rr(ctx, 8, -8.6, 3, 1.4, 0.5);
  ctx.fill();
  ctx.fillStyle = acc;
  ctx.beginPath();
  ctx.arc(10.2, -10.3, 1.5, 0, TAU);
  ctx.fill();
  // 前握把
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(-2, 1.6);
  ctx.lineTo(4, 1.6);
  ctx.lineTo(1, 9.6);
  ctx.lineTo(-4, 8.8);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1;
  ctx.stroke();
  // 后握把
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(-18, 1.6);
  ctx.lineTo(-12, 1.6);
  ctx.lineTo(-15, 8.8);
  ctx.lineTo(-20, 7.8);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1;
  ctx.stroke();
  // 扳机护圈
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(-11.4, 2.2);
  ctx.lineTo(-6, 2.2);
  ctx.quadraticCurveTo(-6, 5.2, -9.6, 5.2);
  ctx.stroke();
}

// ---------- 烈焰喷射器：双燃料罐 + 长喷管 + 点火器 ----------
function drawFlamer(ctx, pal) {
  const { gunBody: body, gunEdge: edge, gunAccent: acc } = pal;
  // 燃料罐
  for (const [y0, c] of [[-6.6, '#8f3f2a'], [-0.2, '#733426']]) {
    ctx.fillStyle = c;
    rr(ctx, -24.6, y0, 17, 6.4, 3);
    ctx.fill();
    ctx.strokeStyle = edge;
    ctx.lineWidth = 1;
    rr(ctx, -24.6, y0, 17, 6.4, 3);
    ctx.stroke();
    ctx.fillStyle = acc;
    rr(ctx, -18.8, y0 + 0.6, 2.2, 5.2, 0.8);
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
    rr(ctx, -22.6, y0 + 1.2, 9, 1.4, 0.7);
    ctx.fill();
  }
  // 机匣
  ctx.fillStyle = body;
  rr(ctx, -10, -5, 22, 9.2, 2.4);
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1;
  rr(ctx, -10, -5, 22, 9.2, 2.4);
  ctx.stroke();
  // 护木
  ctx.fillStyle = edge;
  rr(ctx, 10, -4, 10, 7, 1.8);
  ctx.fill();
  // 喷管
  ctx.fillStyle = body;
  rr(ctx, 19, -2.4, 18, 4.4, 1.4);
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1;
  rr(ctx, 19, -2.4, 18, 4.4, 1.4);
  ctx.stroke();
  // 喷口喇叭
  ctx.fillStyle = edge;
  ctx.beginPath();
  ctx.moveTo(35.6, -3.8);
  ctx.lineTo(40.4, -5);
  ctx.lineTo(40.4, 5);
  ctx.lineTo(35.6, 3.8);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = acc;
  ctx.beginPath();
  ctx.moveTo(37.4, -2.6);
  ctx.lineTo(40, -3.2);
  ctx.lineTo(40, 3.2);
  ctx.lineTo(37.4, 2.6);
  ctx.closePath();
  ctx.fill();
  // 点火器
  ctx.fillStyle = acc;
  rr(ctx, 22, -5.2, 9, 2.2, 1);
  ctx.fill();
  // 输油管
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(-12, 1.6);
  ctx.quadraticCurveTo(2, 8.4, 17, 3);
  ctx.stroke();
  // 压力表
  ctx.fillStyle = edge;
  ctx.beginPath();
  ctx.arc(-3.6, -1.2, 2.6, 0, TAU);
  ctx.fill();
  ctx.fillStyle = acc;
  ctx.beginPath();
  ctx.arc(-3.6, -1.2, 1.2, 0, TAU);
  ctx.fill();
  // 握把
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(-6.6, 4.2);
  ctx.lineTo(-0.4, 4.2);
  ctx.lineTo(-3.4, 12.6);
  ctx.lineTo(-8.4, 11.6);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1;
  ctx.stroke();
  // 扳机护圈
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(-0.2, 5.2);
  ctx.lineTo(3.6, 5.2);
  ctx.quadraticCurveTo(3.8, 8, 0.6, 8);
  ctx.stroke();
}

// ---------- 重型左轮：粗转轮 + 长枪管 + 木质握把 ----------
function drawMagnum(ctx, pal) {
  const { gunBody: body, gunEdge: edge, gunAccent: acc } = pal;
  // 握把
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(-6.2, 2);
  ctx.lineTo(2.6, 2);
  ctx.lineTo(-1, 13.6);
  ctx.lineTo(-8.6, 12.2);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1;
  ctx.stroke();
  // 握把木片
  ctx.fillStyle = '#7a4a2c';
  ctx.beginPath();
  ctx.moveTo(-4.8, 4.4);
  ctx.lineTo(0, 4.4);
  ctx.lineTo(-2.6, 11.4);
  ctx.lineTo(-6.4, 10.6);
  ctx.closePath();
  ctx.fill();
  // 转轮
  ctx.fillStyle = edge;
  rr(ctx, -2.6, -6.8, 12.8, 8.6, 2.8);
  ctx.fill();
  ctx.strokeStyle = 'rgba(6, 10, 26, 0.65)';
  ctx.lineWidth = 1.2;
  for (const x of [1, 4.2, 7.4]) {
    ctx.beginPath();
    ctx.moveTo(x, -5.8);
    ctx.lineTo(x, 0.8);
    ctx.stroke();
  }
  ctx.fillStyle = acc;
  rr(ctx, -1.2, -5.6, 2, 6.2, 0.8);
  ctx.fill();
  ctx.fillStyle = body;
  rr(ctx, -3.2, -7.4, 13.8, 2, 0.8);
  ctx.fill();
  // 枪管
  ctx.fillStyle = body;
  rr(ctx, 9, -5.8, 15, 5.6, 1.6);
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1;
  rr(ctx, 9, -5.8, 15, 5.6, 1.6);
  ctx.stroke();
  // 顶部散热肋
  ctx.fillStyle = edge;
  rr(ctx, 9.4, -7, 12.6, 1.6, 0.7);
  ctx.fill();
  // 下置退壳杆
  ctx.fillStyle = edge;
  rr(ctx, 6, -0.4, 15.6, 2.6, 1.2);
  ctx.fill();
  // 枪口
  ctx.fillStyle = edge;
  rr(ctx, 22.4, -4.6, 2.4, 3.4, 0.8);
  ctx.fill();
  // 击锤
  ctx.fillStyle = edge;
  ctx.beginPath();
  ctx.moveTo(-4.8, -6.6);
  ctx.lineTo(-3.4, -8.6);
  ctx.lineTo(-1.6, -6.8);
  ctx.closePath();
  ctx.fill();
  // 照门 / 准星
  ctx.fillStyle = acc;
  rr(ctx, -1.8, -8.6, 3.2, 1.8, 0.7);
  ctx.fill();
  rr(ctx, 20.4, -8.4, 2.8, 1.8, 0.7);
  ctx.fill();
  // 扳机护圈
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(2.4, 4.4);
  ctx.lineTo(8.6, 4.4);
  ctx.quadraticCurveTo(9.4, 1.4, 8.2, 0.2);
  ctx.stroke();
}

// ---------- 脉冲手枪：紧凑全自动手枪，套筒散热槽 + 前端双能量线圈 ----------
function drawPulse(ctx, pal) {
  const { gunBody: body, gunEdge: edge, gunAccent: acc } = pal;
  // 握把（加长弹匣）
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(-6.2, 1.4);
  ctx.lineTo(2.2, 1.4);
  ctx.lineTo(-0.6, 13.2);
  ctx.lineTo(-7, 12.2);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1;
  ctx.stroke();
  // 握把能量条
  ctx.fillStyle = acc;
  ctx.globalAlpha = 0.7;
  rr(ctx, -4.8, 4, 3, 4.6, 1.2);
  ctx.fill();
  ctx.globalAlpha = 1;
  // 弹匣底
  ctx.fillStyle = edge;
  rr(ctx, -7.4, 12.2, 7.2, 2.2, 0.9);
  ctx.fill();
  // 扳机护圈
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(2, 5.6);
  ctx.lineTo(6.6, 5.6);
  ctx.quadraticCurveTo(7.2, 3, 6, 1.2);
  ctx.stroke();
  // 套筒
  ctx.fillStyle = body;
  rr(ctx, -8, -5.8, 29, 7.2, 1.8);
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1;
  rr(ctx, -8, -5.8, 29, 7.2, 1.8);
  ctx.stroke();
  // 散热槽
  ctx.fillStyle = edge;
  for (let i = 0; i < 4; i++) {
    rr(ctx, 1.5 + i * 3.4, -4.4, 1.9, 4.2, 0.8);
    ctx.fill();
  }
  // 顶部电池导轨
  ctx.fillStyle = edge;
  rr(ctx, -7, -7.8, 12, 2, 0.8);
  ctx.fill();
  ctx.fillStyle = acc;
  rr(ctx, -5.6, -7.3, 7.2, 1.1, 0.5);
  ctx.fill();
  // 枪口能量线圈（两道）
  ctx.fillStyle = edge;
  rr(ctx, 20.2, -4.8, 4.8, 5.4, 1.2);
  ctx.fill();
  ctx.fillStyle = acc;
  rr(ctx, 21.2, -3.6, 1.2, 3, 0.5);
  ctx.fill();
  rr(ctx, 23.2, -3.6, 1.2, 3, 0.5);
  ctx.fill();
  // 准星
  ctx.fillStyle = acc;
  rr(ctx, 17.4, -8, 2.4, 1.8, 0.6);
  ctx.fill();
  // 套筒高光
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(-6.6, -5.5);
  ctx.lineTo(18.4, -5.5);
  ctx.stroke();
}

// ---------- 噬能射线：能量瓶 + 双爪发射器 ----------
function drawLeech(ctx, pal) {
  const { gunBody: body, gunEdge: edge, gunAccent: acc } = pal;
  const green = '#7dffa8';
  // 握把
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(-6.4, 3.8);
  ctx.lineTo(0.4, 3.8);
  ctx.lineTo(-2.8, 12.4);
  ctx.lineTo(-8, 11.4);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1;
  ctx.stroke();
  // 主机匣
  ctx.fillStyle = body;
  rr(ctx, -8, -4.8, 16, 8.8, 2.6);
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1;
  rr(ctx, -8, -4.8, 16, 8.8, 2.6);
  ctx.stroke();
  // 能量瓶
  ctx.fillStyle = edge;
  rr(ctx, -6.6, -9.4, 11, 4.8, 2);
  ctx.fill();
  ctx.fillStyle = green;
  ctx.globalAlpha = 0.85;
  rr(ctx, -4.8, -8.4, 7.4, 2.8, 1.2);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
  ctx.beginPath();
  ctx.arc(-2.4, -7.6, 0.8, 0, TAU);
  ctx.fill();
  // 发射核心
  ctx.fillStyle = edge;
  rr(ctx, 7, -3, 10, 5.2, 2);
  ctx.fill();
  ctx.fillStyle = green;
  ctx.globalAlpha = 0.3;
  ctx.beginPath();
  ctx.arc(15.6, -0.4, 5, 0, TAU);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.beginPath();
  ctx.arc(15.6, -0.4, 2.4, 0, TAU);
  ctx.fill();
  // 双爪
  ctx.strokeStyle = edge;
  ctx.lineWidth = 2.4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(8, -3.4);
  ctx.quadraticCurveTo(19, -8.8, 25.6, -3.4);
  ctx.moveTo(8, 0.6);
  ctx.quadraticCurveTo(19, 5.8, 25.6, 1.4);
  ctx.stroke();
  ctx.fillStyle = green;
  ctx.beginPath();
  ctx.arc(25.8, -3.4, 1.5, 0, TAU);
  ctx.arc(25.8, 1.4, 1.5, 0, TAU);
  ctx.fill();
  // 能量导管
  ctx.strokeStyle = green;
  ctx.globalAlpha = 0.7;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(-4.4, 3.6);
  ctx.quadraticCurveTo(2, 7.4, 8.4, 2.6);
  ctx.stroke();
  ctx.globalAlpha = 1;
  // 点缀
  ctx.fillStyle = acc;
  rr(ctx, -6.2, -3.4, 6.4, 1.8, 0.9);
  ctx.fill();
  // 扳机护圈
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(0.8, 4.6);
  ctx.lineTo(4.6, 4.6);
  ctx.quadraticCurveTo(4.8, 7.4, 1.4, 7.4);
  ctx.stroke();
}

// ---------- 冰冻枪：冷却罐 + 喇叭喷口 + 冰棱 ----------
function drawCryo(ctx, pal) {
  const { gunBody: body, gunEdge: edge, gunAccent: acc } = pal;
  const ice = '#a6ecff';
  // 冷却罐
  ctx.fillStyle = edge;
  rr(ctx, -14.6, -6.4, 11.6, 11.6, 4);
  ctx.fill();
  ctx.strokeStyle = ice;
  ctx.globalAlpha = 0.5;
  ctx.lineWidth = 1.4;
  rr(ctx, -14.6, -6.4, 11.6, 11.6, 4);
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.fillStyle = 'rgba(166, 236, 255, 0.4)';
  rr(ctx, -12.8, -4.6, 7.6, 8, 2.6);
  ctx.fill();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
  rr(ctx, -12, -3.8, 1.6, 5.4, 0.8);
  ctx.fill();
  // 罐顶阀
  ctx.fillStyle = body;
  rr(ctx, -11.2, -8.8, 5.4, 2.8, 1.2);
  ctx.fill();
  // 机匣
  ctx.fillStyle = body;
  rr(ctx, -4.4, -4.8, 18, 8.8, 2.4);
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1;
  rr(ctx, -4.4, -4.8, 18, 8.8, 2.4);
  ctx.stroke();
  // 顶部瞄准管
  ctx.fillStyle = edge;
  rr(ctx, -1, -7.2, 8.6, 2.6, 1.1);
  ctx.fill();
  ctx.fillStyle = ice;
  rr(ctx, 5.4, -6.5, 1.6, 1.2, 0.5);
  ctx.fill();
  // 枪管
  ctx.fillStyle = body;
  rr(ctx, 12, -3, 10, 6, 2);
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1;
  rr(ctx, 12, -3, 10, 6, 2);
  ctx.stroke();
  // 霜环
  ctx.fillStyle = ice;
  rr(ctx, 17.4, -4.4, 2.6, 8.8, 1.1);
  ctx.fill();
  // 喇叭喷口
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(21.6, -4.4);
  ctx.lineTo(28.4, -6.2);
  ctx.lineTo(28.4, 5.6);
  ctx.lineTo(21.6, 3.8);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1.1;
  ctx.stroke();
  ctx.fillStyle = '#0b1022';
  ctx.beginPath();
  ctx.moveTo(24.4, -3.4);
  ctx.lineTo(28.2, -4.6);
  ctx.lineTo(28.2, 4);
  ctx.lineTo(24.4, 3);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = ice;
  ctx.globalAlpha = 0.75;
  ctx.beginPath();
  ctx.arc(26.4, -0.4, 1.6, 0, TAU);
  ctx.fill();
  ctx.globalAlpha = 1;
  // 喷口下冰棱
  ctx.fillStyle = ice;
  ctx.beginPath();
  ctx.moveTo(23, 4.8);
  ctx.lineTo(24.6, 9.4);
  ctx.lineTo(26.4, 5);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(27.6, 4.2);
  ctx.lineTo(30, 7.2);
  ctx.lineTo(30.6, 3.4);
  ctx.closePath();
  ctx.fill();
  // 握把
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(-5.6, 3.8);
  ctx.lineTo(0.4, 3.8);
  ctx.lineTo(-2.8, 12.4);
  ctx.lineTo(-7.8, 11.4);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1;
  ctx.stroke();
  // 扳机护圈
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(0.8, 4.6);
  ctx.lineTo(4.6, 4.6);
  ctx.quadraticCurveTo(4.8, 7.6, 1.4, 7.6);
  ctx.stroke();
  // 点缀
  ctx.fillStyle = acc;
  rr(ctx, -2.6, -3.4, 8, 1.8, 0.9);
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
    case 'smg': drawSmg(ctx, pal); break;
    case 'lmg': drawLmg(ctx, pal); break;
    case 'railgun': drawRailgun(ctx, pal); break;
    case 'rocket': drawRocket(ctx, pal); break;
    case 'flamer': drawFlamer(ctx, pal); break;
    case 'shotgun': drawShotgun(ctx, pal); break;
    case 'pistol': drawPistol(ctx, pal); break;
    case 'magnum': drawMagnum(ctx, pal); break;
    case 'pulse': drawPulse(ctx, pal); break;
    case 'leech': drawLeech(ctx, pal); break;
    case 'cryo': drawCryo(ctx, pal); break;
    case 'sniper': drawSniper(ctx, pal); break;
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
  smg: { x0: -18.2, x1: 26.4, y0: -7.8, y1: 15.0 },
  shotgun: { x0: -22.6, x1: 36.4, y0: -6.8, y1: 9.6 },
  lmg: { x0: -27.8, x1: 47.0, y0: -10.0, y1: 16.8 },
  sniper: { x0: -24.4, x1: 47.9, y0: -10.5, y1: 11.5 },
  railgun: { x0: -25.6, x1: 53.2, y0: -9.2, y1: 13.4 },
  rocket: { x0: -26.8, x1: 46.8, y0: -12.6, y1: 10.2 },
  flamer: { x0: -24.8, x1: 40.6, y0: -6.8, y1: 13.0 },
  pistol: { x0: -7.5, x1: 20.6, y0: -7.0, y1: 12.3 },
  magnum: { x0: -9.0, x1: 25.0, y0: -8.8, y1: 13.8 },
  pulse: { x0: -8.2, x1: 25.8, y0: -8.2, y1: 14.8 },
  leech: { x0: -8.2, x1: 27.6, y0: -9.6, y1: 12.6 },
  cryo: { x0: -14.8, x1: 30.8, y0: -9.0, y1: 12.6 },
};

// 枪械配色兜底：菜单 / 武器库只传角色配色时，补齐枪身三色，避免渐变拿到 undefined
const GUN_PALETTE_FALLBACK = { gunBody: '#10142a', gunEdge: '#4b5b8f', gunAccent: '#5eead4' };

export function gunPalette(pal, accent) {
  const p = pal || {};
  return {
    gunBody: p.gunBody || GUN_PALETTE_FALLBACK.gunBody,
    gunEdge: p.gunEdge || GUN_PALETTE_FALLBACK.gunEdge,
    gunAccent: accent || p.gunAccent || GUN_PALETTE_FALLBACK.gunAccent,
  };
}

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
  drawGun(ctx, id, gunPalette(pal), { flashK: 0, time: 0 });
  ctx.restore();
}
