// 装饰模型绘制（树、箱子、路灯、水晶...）：纯程序化矢量造型，无贴图
// 坐标系：以模型底部落地点为原点 (0,0)，向上为负 y；包围盒见 game/props.js。
// 对局场景、编辑器画布、编辑器调色板、主页预览共用。
import { TAU } from '../core/math.js';
import { propSize } from '../game/props.js';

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

function circle(ctx, x, y, r, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
}

function ell(ctx, x, y, rx, ry, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, TAU);
  ctx.fill();
}

function poly(ctx, pts, fill, stroke, lw = 1.5) {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }
}

// 地面接触阴影
function groundShadow(ctx, rx) {
  ctx.fillStyle = 'rgba(4, 8, 20, 0.3)';
  ctx.beginPath();
  ctx.ellipse(0, -1, rx, rx * 0.22, 0, 0, TAU);
  ctx.fill();
}

// 树冠：一组圆形色块（先深后浅、最后高光）
function canopy(ctx, blobs, dark, mid, light, hi, sway) {
  ctx.save();
  ctx.translate(sway, 0);
  for (const [x, y, r] of blobs) circle(ctx, x + 3, y + 5, r, dark);
  for (const [x, y, r] of blobs) circle(ctx, x - 2, y - 2, r * 0.88, mid);
  for (const [x, y, r] of blobs) circle(ctx, x - r * 0.3, y - r * 0.34, r * 0.46, light);
  for (const [x, y, r] of blobs) circle(ctx, x - r * 0.42, y - r * 0.46, r * 0.2, hi);
  ctx.restore();
}

const PROPBG = { 'crate': 1, 'barrel': 1, 'lamp': 1, 'crystal': 1, 'sign': 1 };

const DRAW = {
  tree(ctx, t, x) {
    groundShadow(ctx, 44);
    const sway = Math.sin(t * 0.8 + x * 0.01) * 2.4;
    // 树干
    poly(ctx, [[-15, 0], [-8, -58], [-6, -128], [6, -128], [8, -58], [15, 0]], '#5b3a22');
    poly(ctx, [[-15, 0], [-8, -58], [-6, -128], [-2, -128], [-3, -58], [-7, 0]], '#7c5430');
    ctx.strokeStyle = 'rgba(34, 20, 12, 0.7)';
    ctx.lineWidth = 1.6;
    for (const [dx, y0, y1] of [[-1, -20, -70], [4, -40, -100], [-4, -84, -122]]) {
      ctx.beginPath();
      ctx.moveTo(dx, y0);
      ctx.lineTo(dx + 0.5, y1);
      ctx.stroke();
    }
    // 枝杈
    ctx.strokeStyle = '#5b3a22';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, -104);
    ctx.lineTo(-28, -130);
    ctx.moveTo(2, -112);
    ctx.lineTo(30, -138);
    ctx.stroke();
    // 树冠
    const blobs = [[-36, -148, 40], [34, -154, 42], [0, -186, 46], [-20, -122, 30], [26, -120, 30], [0, -146, 38]];
    canopy(ctx, blobs, '#173f2c', '#256342', '#3f8f5a', '#7dc785', sway);
    // 点缀果实
    ctx.save();
    ctx.translate(sway, 0);
    for (const [dx, dy] of [[-34, -150], [18, -170], [34, -136], [-6, -128], [6, -196]]) circle(ctx, dx, dy, 3, '#ffcf70');
    ctx.restore();
  },

  pine(ctx, t, x) {
    groundShadow(ctx, 38);
    const sway = Math.sin(t * 0.7 + x * 0.01) * 1.4;
    poly(ctx, [[-9, 0], [-6, -66], [6, -66], [9, 0]], '#54361f');
    poly(ctx, [[-9, 0], [-6, -66], [-1, -66], [-2, 0]], '#77502d');
    const layers = [
      { y0: -58, y1: -128, hw: 48, dark: '#153d3a', mid: '#1e564f', light: '#2b7667' },
      { y0: -100, y1: -170, hw: 40, dark: '#153d3a', mid: '#215c53', light: '#30806f' },
      { y0: -144, y1: -222, hw: 31, dark: '#153d3a', mid: '#246457', light: '#368b77' },
    ];
    ctx.save();
    ctx.translate(sway, 0);
    for (const L of layers) {
      poly(ctx, [[-L.hw, L.y0], [L.hw, L.y0], [6, L.y1 + 8], [0, L.y1], [-6, L.y1 + 8]], L.dark);
      poly(ctx, [[-L.hw * 0.86, L.y0 - 4], [-2, L.y0 - 4], [-4, L.y1 + 10], [-1, L.y1 + 4]], L.mid);
      poly(ctx, [[-L.hw * 0.62, L.y0 - 10], [-6, L.y0 - 10], [-5, L.y1 + 22]], L.light);
      // 层底阴影
      ctx.strokeStyle = 'rgba(4, 16, 18, 0.4)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-L.hw + 4, L.y0 + 1);
      ctx.lineTo(L.hw - 4, L.y0 + 1);
      ctx.stroke();
    }
    ctx.restore();
  },

  sakura(ctx, t, x) {
    groundShadow(ctx, 44);
    const sway = Math.sin(t * 0.8 + x * 0.013) * 2.2;
    // 弯曲的深色树干
    ctx.fillStyle = '#4b2c3c';
    ctx.beginPath();
    ctx.moveTo(-14, 0);
    ctx.quadraticCurveTo(-8, -44, -12, -86);
    ctx.lineTo(-3, -128);
    ctx.lineTo(8, -124);
    ctx.quadraticCurveTo(4, -70, 11, -30);
    ctx.quadraticCurveTo(14, -12, 16, 0);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(26, 14, 22, 0.6)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-4, -20);
    ctx.quadraticCurveTo(-1, -56, -4, -92);
    ctx.stroke();
    ctx.strokeStyle = '#4b2c3c';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-2, -104);
    ctx.lineTo(-32, -132);
    ctx.moveTo(4, -110);
    ctx.lineTo(34, -136);
    ctx.stroke();
    const blobs = [[-38, -146, 42], [36, -150, 44], [0, -184, 46], [-22, -118, 30], [26, -116, 30], [0, -146, 40]];
    canopy(ctx, blobs, '#b9568a', '#e57fae', '#ffa7cb', '#ffe0ee', sway);
    // 飘落花瓣
    ctx.save();
    ctx.translate(sway, 0);
    for (const [dx, dy, r] of [[-48, -100, 3], [42, -84, 2.6], [20, -64, 2.4], [-24, -70, 2.8], [54, -120, 2.2], [-6, -46, 2]]) {
      ctx.fillStyle = 'rgba(255, 190, 214, 0.85)';
      ctx.beginPath();
      ctx.ellipse(dx, dy + Math.sin(t * 1.6 + dx) * 2, r, r * 0.6, 0.6, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  },

  bush(ctx, t, x) {
    groundShadow(ctx, 34);
    const sway = Math.sin(t * 0.9 + x * 0.02) * 1.2;
    ctx.save();
    ctx.translate(sway, 0);
    const blobs = [[-26, -20, 22], [0, -28, 28], [26, -20, 22], [14, -12, 16], [-14, -12, 16]];
    for (const [bx, by, r] of blobs) circle(ctx, bx + 2, by + 3, r, '#1b4a33');
    for (const [bx, by, r] of blobs) circle(ctx, bx - 1, by - 2, r * 0.86, '#2b6e49');
    for (const [bx, by, r] of blobs) circle(ctx, bx - r * 0.3, by - r * 0.34, r * 0.44, '#479063');
    for (const [bx, by, r] of blobs) circle(ctx, bx - r * 0.42, by - r * 0.46, r * 0.18, '#86cf90');
    for (const [bx, by] of [[-20, -30], [10, -42], [26, -24], [-4, -18]]) circle(ctx, bx, by, 3, '#ff7b8a');
    ctx.restore();
  },

  crate(ctx) {
    groundShadow(ctx, 44);
    const box = (x, y, w, h, base, hi, seed) => {
      ctx.fillStyle = base;
      rr(ctx, x, y, w, h, 3);
      ctx.fill();
      ctx.fillStyle = hi;
      ctx.fillRect(x + 3, y + 3, w - 6, 4);
      ctx.strokeStyle = 'rgba(58, 32, 14, 0.82)';
      ctx.lineWidth = 2.4;
      rr(ctx, x, y, w, h, 3);
      ctx.stroke();
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x + 5, y + 5);
      ctx.lineTo(x + w - 5, y + h - 5);
      ctx.moveTo(x + w - 5, y + 5);
      ctx.lineTo(x + 5, y + h - 5);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255, 232, 190, 0.22)';
      ctx.lineWidth = 1.2;
      for (let yy = y + 18 + seed; yy < y + h - 8; yy += 18) {
        ctx.beginPath();
        ctx.moveTo(x + 4, yy);
        ctx.lineTo(x + w - 4, yy);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(48, 26, 12, 0.7)';
      for (const [nx, ny] of [[x + 7, y + 7], [x + w - 7, y + 7], [x + 7, y + h - 7], [x + w - 7, y + h - 7]]) {
        ctx.beginPath();
        ctx.arc(nx, ny, 1.8, 0, TAU);
        ctx.fill();
      }
    };
    box(-42, -56, 58, 56, '#a06b3a', '#d5a163', 0);
    box(12, -38, 32, 38, '#8b5a2e', '#c08c50', 4);
    box(-26, -90, 46, 34, '#b57b45', '#e3b274', 8);
  },

  barrel(ctx) {
    groundShadow(ctx, 24);
    // 桶身
    const g = ctx.createLinearGradient(-19, 0, 19, 0);
    g.addColorStop(0, '#8e3528');
    g.addColorStop(0.35, '#d35c44');
    g.addColorStop(0.6, '#e9795b');
    g.addColorStop(1, '#8a3326');
    ctx.fillStyle = g;
    rr(ctx, -19, -58, 38, 58, 9);
    ctx.fill();
    // 桶箍
    for (const yy of [-46, -16]) {
      ctx.fillStyle = 'rgba(28, 34, 52, 0.85)';
      ctx.fillRect(-19, yy, 38, 5);
      ctx.fillStyle = 'rgba(190, 205, 235, 0.3)';
      ctx.fillRect(-18, yy + 0.6, 36, 1.4);
    }
    // 桶顶
    ell(ctx, 0, -57, 18.5, 6, '#3c4358');
    ell(ctx, 0, -58, 16.5, 4.6, '#8d96ad');
    ell(ctx, 3, -56.5, 3.2, 1.4, '#2c3244');
    // 警示标识
    poly(ctx, [[0, -40], [11, -31], [0, -22], [-11, -31]], '#ffd166', 'rgba(40, 28, 6, 0.7)', 1.6);
    ctx.fillStyle = '#2c2412';
    ctx.fillRect(-1.4, -35, 2.8, 6);
    ctx.beginPath();
    ctx.arc(0, -26.6, 1.5, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = 'rgba(20, 10, 8, 0.55)';
    ctx.lineWidth = 2;
    rr(ctx, -19, -58, 38, 58, 9);
    ctx.stroke();
  },

  rock(ctx) {
    groundShadow(ctx, 46);
    const g = ctx.createLinearGradient(0, -62, 0, 0);
    g.addColorStop(0, '#9aa6c2');
    g.addColorStop(1, '#4d5875');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(-52, 0);
    ctx.lineTo(-46, -24);
    ctx.lineTo(-28, -50);
    ctx.lineTo(-4, -60);
    ctx.lineTo(18, -48);
    ctx.lineTo(36, -22);
    ctx.lineTo(50, 0);
    ctx.closePath();
    ctx.fill();
    // 受光面
    poly(ctx, [[-28, -50], [-4, -60], [-10, -36], [-34, -22]], 'rgba(214, 224, 246, 0.4)');
    poly(ctx, [[-4, -60], [18, -48], [10, -30], [-10, -36]], 'rgba(190, 204, 232, 0.28)');
    poly(ctx, [[-34, -22], [-10, -36], [-14, -10], [-32, 0], [-46, -10]], 'rgba(30, 38, 60, 0.35)');
    ctx.strokeStyle = 'rgba(24, 30, 50, 0.55)';
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(-46, -24);
    ctx.lineTo(-28, -50);
    ctx.lineTo(-4, -60);
    ctx.lineTo(18, -48);
    ctx.lineTo(36, -22);
    ctx.lineTo(50, 0);
    ctx.stroke();
    // 青苔
    for (const [mx, my, rx, ry] of [[-24, -48, 12, 5], [-40, -24, 9, 4], [22, -44, 8, 4], [6, -58, 9, 3]]) {
      ell(ctx, mx, my, rx, ry, 'rgba(98, 150, 90, 0.75)');
    }
    // 小石头
    poly(ctx, [[22, 0], [26, -18], [40, -26], [52, -14], [56, 0]], '#5a6684', 'rgba(24, 30, 50, 0.55)', 1.8);
    poly(ctx, [[26, -18], [40, -26], [38, -14], [28, -8]], 'rgba(200, 212, 240, 0.34)');
  },

  lamp(ctx, t) {
    groundShadow(ctx, 18);
    // 地面光斑 + 灯泡光晕
    const pulse = 0.85 + 0.15 * Math.sin(t * 2.2);
    const halo = ctx.createRadialGradient(24, -142, 2, 24, -142, 50);
    halo.addColorStop(0, `rgba(255, 226, 150, ${0.55 * pulse})`);
    halo.addColorStop(0.35, `rgba(255, 206, 120, ${0.22 * pulse})`);
    halo.addColorStop(1, 'rgba(255, 200, 110, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(24, -142, 50, 0, TAU);
    ctx.fill();
    ell(ctx, 22, 0, 34, 7, `rgba(255, 214, 120, ${0.16 * pulse})`);
    // 底座
    poly(ctx, [[-11, 0], [-7, -12], [7, -12], [11, 0]], '#242c48');
    ctx.fillStyle = 'rgba(140, 160, 220, 0.28)';
    ctx.fillRect(-5, -11, 2, 10);
    // 灯杆
    ctx.fillStyle = '#2b3554';
    ctx.fillRect(-3.5, -150, 7, 140);
    ctx.fillStyle = 'rgba(150, 172, 230, 0.35)';
    ctx.fillRect(-3.5, -150, 2, 140);
    // 弯臂
    ctx.strokeStyle = '#2b3554';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, -150);
    ctx.quadraticCurveTo(2, -168, 24, -164);
    ctx.stroke();
    // 灯罩
    poly(ctx, [[12, -164], [36, -164], [31, -150], [17, -150]], '#1e2744', 'rgba(140, 168, 235, 0.4)', 1.4);
    // 灯泡
    circle(ctx, 24, -146, 6, '#fff6d0');
    circle(ctx, 24, -146, 3.4, '#ffffff');
  },

  flag(ctx, t, x) {
    groundShadow(ctx, 16);
    // 基座
    poly(ctx, [[-12, 0], [-8, -10], [8, -10], [12, 0]], '#3a4260');
    // 旗杆
    ctx.fillStyle = '#c8d2ea';
    ctx.fillRect(-2.6, -168, 5.2, 160);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
    ctx.fillRect(-2.6, -168, 1.6, 160);
    ctx.fillStyle = 'rgba(30, 40, 70, 0.35)';
    ctx.fillRect(1.2, -168, 1.4, 160);
    circle(ctx, 0, -170, 4.6, '#ffd166');
    circle(ctx, -1.4, -171.4, 1.6, '#fff3c4');
    // 旗面（波动）
    const top = -160;
    const bot = -120;
    const len = 66;
    const segs = 10;
    const ph = t * 3.4 + x * 0.02;
    const wave = (u) => Math.sin(ph + u * 4.6) * 5 * u + Math.sin(ph * 0.6 + u * 2.1) * 2 * u;
    ctx.beginPath();
    ctx.moveTo(2.6, top + wave(0));
    for (let i = 1; i <= segs; i++) {
      const u = i / segs;
      ctx.lineTo(2.6 + u * len, top + wave(u) - u * 3);
    }
    for (let i = segs; i >= 0; i--) {
      const u = i / segs;
      ctx.lineTo(2.6 + u * len, bot + wave(u) - u * 3);
    }
    ctx.closePath();
    const g = ctx.createLinearGradient(0, top, 0, bot);
    g.addColorStop(0, '#ef5a6e');
    g.addColorStop(1, '#b82a44');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = 'rgba(60, 12, 24, 0.55)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    // 旗面金色横条与圆徽
    ctx.strokeStyle = '#ffd166';
    ctx.lineWidth = 3.4;
    ctx.beginPath();
    ctx.moveTo(6, top + 11 + wave(0.06));
    ctx.lineTo(6 + len * 0.78, top + 11 + wave(0.78) - 2);
    ctx.stroke();
    ctx.fillStyle = '#ffe9b0';
    ctx.beginPath();
    ctx.arc(2.6 + len * 0.36, (top + bot) / 2 + wave(0.36) - 1, 6.5, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#c72c44';
    ctx.beginPath();
    ctx.arc(2.6 + len * 0.36 + 1, (top + bot) / 2 + wave(0.36), 3.2, 0, TAU);
    ctx.fill();
    // 布面褶皱
    ctx.strokeStyle = 'rgba(70, 14, 28, 0.3)';
    ctx.lineWidth = 1.4;
    for (const u of [0.24, 0.5, 0.76]) {
      ctx.beginPath();
      ctx.moveTo(2.6 + len * u, top + 3 + wave(u) - u * 2);
      ctx.lineTo(2.6 + len * u, bot - 3 + wave(u) - u * 2);
      ctx.stroke();
    }
  },

  crystal(ctx, t, x) {
    const pulse = 0.8 + 0.2 * Math.sin(t * 2.4 + x * 0.02);
    const halo = ctx.createRadialGradient(0, -50, 4, 0, -50, 62);
    halo.addColorStop(0, `rgba(130, 235, 255, ${0.32 * pulse})`);
    halo.addColorStop(0.5, `rgba(150, 190, 255, ${0.12 * pulse})`);
    halo.addColorStop(1, 'rgba(130, 220, 255, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(0, -50, 62, 0, TAU);
    ctx.fill();
    groundShadow(ctx, 36);
    const shard = (pts, c0, c1, hi) => {
      const tipX = pts[pts.length - 1][0];
      const g = ctx.createLinearGradient(pts[0][0], 0, tipX, -100);
      g.addColorStop(0, c1);
      g.addColorStop(1, c0);
      poly(ctx, pts, g, 'rgba(20, 50, 86, 0.55)', 1.6);
      // 受光棱面
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.closePath();
      ctx.clip();
      ctx.fillStyle = hi;
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      ctx.lineTo(pts[0][0] + (tipX - pts[0][0]) * 0.55, pts[pts.length - 2][1] * 0.7 + pts[0][1] * 0.3);
      ctx.lineTo(tipX, pts[pts.length - 1][1]);
      ctx.lineTo(pts[0][0] + 2, pts[0][1]);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };
    // 两侧紫水晶
    shard([[-34, 0], [-36, -26], [-24, -54], [-14, 0]], '#b7a0ff', '#6c58c8', 'rgba(255, 255, 255, 0.28)');
    shard([[12, 0], [20, -34], [32, -28], [30, 0]], '#c0a8ff', '#725ccf', 'rgba(255, 255, 255, 0.25)');
    // 主水晶
    shard([[-14, 0], [-20, -50], [0, -100], [16, -48], [12, 0]], '#a5f1ff', '#2f8fd6', 'rgba(255, 255, 255, 0.42)');
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-9, -12);
    ctx.lineTo(-4, -58);
    ctx.lineTo(0, -92);
    ctx.stroke();
    // 星芒
    for (const [sx, sy, r] of [[-2, -72, 6], [24, -40, 3.6], [-28, -36, 3]]) {
      const a = 0.5 + 0.5 * Math.sin(t * 3 + sx);
      ctx.strokeStyle = `rgba(255, 255, 255, ${0.45 + 0.45 * a})`;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(sx - r, sy);
      ctx.lineTo(sx + r, sy);
      ctx.moveTo(sx, sy - r);
      ctx.lineTo(sx, sy + r);
      ctx.stroke();
    }
  },

  cactus(ctx, t, x) {
    groundShadow(ctx, 30);
    const body = '#3f8c5c';
    const hi = '#72c489';
    const dark = '#2a6743';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    // 手臂
    const arm = (pts, w) => {
      ctx.strokeStyle = dark;
      ctx.lineWidth = w + 4;
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.stroke();
      ctx.strokeStyle = body;
      ctx.lineWidth = w;
      ctx.stroke();
      ctx.strokeStyle = hi;
      ctx.lineWidth = w * 0.28;
      ctx.beginPath();
      ctx.moveTo(pts[0][0] - w * 0.24, pts[0][1]);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0] - w * 0.24, pts[i][1]);
      ctx.stroke();
    };
    arm([[-4, -44], [-30, -44], [-30, -68]], 15);
    arm([[4, -38], [27, -38], [27, -60]], 14);
    // 主干
    arm([[0, -2], [0, -88]], 24);
    // 棱线
    ctx.strokeStyle = 'rgba(22, 62, 40, 0.5)';
    ctx.lineWidth = 1.6;
    for (const dx of [-6, 1, 7]) {
      ctx.beginPath();
      ctx.moveTo(dx, -8);
      ctx.lineTo(dx, -82);
      ctx.stroke();
    }
    // 刺
    ctx.fillStyle = 'rgba(240, 250, 225, 0.85)';
    for (let i = 0; i < 9; i++) {
      const y = -12 - i * 8.4;
      ctx.fillRect(-13, y, 2, 2);
      ctx.fillRect(11, y - 4, 2, 2);
    }
    for (const [sx, sy] of [[-38, -48], [-38, -60], [34, -44], [34, -54]]) ctx.fillRect(sx - 1, sy, 2, 2);
    // 顶部小花
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * TAU + 0.3;
      circle(ctx, Math.cos(a) * 6, -94 + Math.sin(a) * 5, 4.2, i % 2 ? '#ff7aa8' : '#ff9cc0');
    }
    circle(ctx, 0, -94, 3.4, '#ffe08a');
  },

  sign(ctx) {
    groundShadow(ctx, 18);
    // 土堆与木桩
    ell(ctx, 0, -2, 22, 6, 'rgba(40, 30, 18, 0.5)');
    ctx.fillStyle = '#7a5230';
    ctx.fillRect(-4.5, -90, 9, 90);
    ctx.fillStyle = 'rgba(210, 168, 112, 0.55)';
    ctx.fillRect(-4.5, -90, 2.6, 90);
    ctx.fillStyle = 'rgba(40, 24, 10, 0.5)';
    ctx.fillRect(2, -90, 2.5, 90);
    // 指向牌
    poly(ctx, [[-34, -90], [20, -90], [36, -74], [20, -58], [-34, -58]], '#c9995c', '#4c2e14', 2.4);
    // 木纹
    ctx.strokeStyle = 'rgba(92, 56, 22, 0.4)';
    ctx.lineWidth = 1.4;
    for (const yy of [-82, -74, -66]) {
      ctx.beginPath();
      ctx.moveTo(-30, yy);
      ctx.lineTo(24, yy);
      ctx.stroke();
    }
    // 字迹横线 + 箭头
    ctx.fillStyle = '#4c2e14';
    rr(ctx, -26, -81, 34, 4.4, 2);
    ctx.fill();
    rr(ctx, -26, -71, 24, 4.4, 2);
    ctx.fill();
    poly(ctx, [[13, -80], [22, -74], [13, -68]], '#4c2e14');
    // 钉帽
    ctx.fillStyle = 'rgba(40, 24, 10, 0.85)';
    for (const yy of [-86, -62]) {
      ctx.beginPath();
      ctx.arc(0, yy, 2, 0, TAU);
      ctx.fill();
    }
  },
};

// 装饰模型在地图（游戏内）与编辑器里的统一显示透明度：50%
export const PROP_ALPHA = 0.5;

// 模型自身的绘制范围（比包围盒略宽：含树冠/摆幅、地面阴影、路灯与水晶光晕）
function propDrawBox(type) {
  const { w, h } = propSize(type);
  const halfW = Math.max(w / 2 + 16, 88);
  return { x0: -halfW, x1: halfW, y0: -(h + 28), y1: 18 };
}

// 半透明绘制：整只模型先以不透明画进离屏画布，再整体按 alpha 合成一次。
// 否则模型内部大量重叠色块各自乘 alpha 会叠加得接近不透明，达不到统一 50% 的观感。
let propScratch = null;

function drawPropGrouped(ctx, fn, prop, time, alpha, k, box) {
  if (typeof document === 'undefined') {
    // 无 DOM 环境（仅测试）退化为直接半透明绘制
    ctx.save();
    ctx.translate(prop.x, prop.y);
    if (prop.flip) ctx.scale(-1, 1);
    if (k !== 1) ctx.scale(k, k);
    ctx.globalAlpha = alpha;
    fn(ctx, time, prop.x || 0);
    ctx.restore();
    return;
  }
  const bw = box.x1 - box.x0;
  const bh = box.y1 - box.y0;
  // 离屏分辨率跟随世界 → 设备像素缩放，避免放大发虚（上限 4 倍控制内存）
  const m = ctx.getTransform ? ctx.getTransform() : null;
  const screenScale = m ? Math.hypot(m.a, m.b) : 1;
  const s = Math.min(4, Math.max(1, screenScale));
  const rw = Math.max(1, Math.ceil(bw * k * s));
  const rh = Math.max(1, Math.ceil(bh * k * s));
  if (!propScratch) propScratch = document.createElement('canvas');
  if (propScratch.width < rw || propScratch.height < rh) {
    propScratch.width = Math.max(propScratch.width, rw);
    propScratch.height = Math.max(propScratch.height, rh);
  }
  const sctx = propScratch.getContext('2d');
  sctx.setTransform(1, 0, 0, 1, 0, 0);
  sctx.clearRect(0, 0, rw, rh);
  sctx.save();
  // 沿用主画布的线帽/拐角设置，保证与不透明绘制一致
  sctx.lineCap = ctx.lineCap;
  sctx.lineJoin = ctx.lineJoin;
  sctx.lineWidth = ctx.lineWidth;
  sctx.miterLimit = ctx.miterLimit;
  sctx.font = ctx.font;
  sctx.textAlign = ctx.textAlign;
  sctx.textBaseline = ctx.textBaseline;
  sctx.setTransform(s * k, 0, 0, s * k, -box.x0 * s * k, -box.y0 * s * k);
  if (prop.flip) sctx.scale(-1, 1);
  sctx.globalAlpha = 1;
  sctx.globalCompositeOperation = 'source-over';
  fn(sctx, time, prop.x || 0);
  sctx.restore();

  ctx.save();
  ctx.globalAlpha = (ctx.globalAlpha ?? 1) * alpha;
  ctx.drawImage(propScratch, 0, 0, rw, rh, prop.x + box.x0 * k, prop.y + box.y0 * k, bw * k, bh * k);
  ctx.restore();
}

// 画一个装饰模型：prop = { type, x, y, flip }
export function drawProp(ctx, prop, time = 0, opts = {}) {
  const fn = DRAW[prop.type];
  if (!fn) return;
  const k = opts.scale || 1;
  if (opts.alpha !== undefined && opts.alpha < 0.999) {
    drawPropGrouped(ctx, fn, prop, time, opts.alpha, k, propDrawBox(prop.type));
    return;
  }
  ctx.save();
  ctx.translate(prop.x, prop.y);
  if (prop.flip) ctx.scale(-1, 1);
  if (k !== 1) ctx.scale(k, k);
  if (opts.alpha !== undefined) ctx.globalAlpha = opts.alpha;
  fn(ctx, time, prop.x || 0);
  ctx.restore();
}

// 调色板 / UI 用的模型缩略图：把模型按包围盒缩放到 w×h 的 canvas 内（底部对齐）
export function drawPropIcon(ctx, type, w, h, time = 1.3, opts = {}) {
  const fn = DRAW[type];
  if (!fn) return;
  const { w: bw, h: bh } = propSize(type);
  const pad = opts.pad ?? 3;
  const s = Math.min((w - pad * 2) / bw, (h - pad * 2) / bh);
  ctx.save();
  ctx.translate(w / 2, h - pad - (h - pad * 2 - bh * s) / 2);
  ctx.scale(s, s);
  fn(ctx, time, 0);
  ctx.restore();
}

export const PROP_DRAW_TYPES = Object.keys(DRAW);
