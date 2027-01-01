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

  deadTree(ctx) {
    groundShadow(ctx, 36);
    // 树根
    poly(ctx, [[-28, 0], [-13, -12], [-6, -28], [6, -28], [13, -12], [28, 0]], '#4d3526');
    poly(ctx, [[-28, 0], [-13, -12], [-6, -28], [-1, -28], [-3, -12], [-12, 0]], '#6a4a34');
    // 主干
    poly(ctx, [[-10, -24], [-8, -88], [-3, -152], [4, -152], [8, -90], [11, -24]], '#60422f');
    poly(ctx, [[-10, -24], [-8, -88], [-3, -152], [-0.5, -152], [-1, -88], [-3, -24]], '#856346');
    // 枝条
    const branch = (pts, w, col) => {
      ctx.strokeStyle = col;
      ctx.lineWidth = w;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.stroke();
    };
    branch([[-2, -104], [-34, -128], [-52, -158], [-62, -178]], 8, '#5c3f2c');
    branch([[-52, -158], [-44, -182], [-50, -194]], 4, '#5c3f2c');
    branch([[2, -126], [30, -144], [46, -170], [56, -180]], 8, '#5c3f2c');
    branch([[40, -160], [54, -152], [62, -156]], 4, '#5c3f2c');
    branch([[-1, -142], [-10, -166], [-20, -176]], 5, '#5c3f2c');
    branch([[2, -150], [10, -178], [6, -192]], 5, '#5c3f2c');
    // 树纹
    ctx.strokeStyle = 'rgba(40, 24, 14, 0.55)';
    ctx.lineWidth = 1.5;
    for (const [dx, y0, y1] of [[-3, -34, -90], [3, -56, -116], [-1, -100, -144]]) {
      ctx.beginPath();
      ctx.moveTo(dx, y0);
      ctx.lineTo(dx + 1, y1);
      ctx.stroke();
    }
    // 树洞
    ell(ctx, 0, -76, 4, 6.5, 'rgba(28, 16, 10, 0.75)');
  },

  mushroom(ctx) {
    groundShadow(ctx, 24);
    const cap = (x, y, r, col, dark) => {
      // 菌柄
      ctx.fillStyle = '#efe3cc';
      ctx.fillRect(x - r * 0.28, y, r * 0.56, -y - 2);
      ctx.fillStyle = 'rgba(150, 128, 96, 0.5)';
      ctx.fillRect(x + r * 0.08, y, r * 0.2, -y - 2);
      // 菌盖
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.ellipse(x, y - r * 0.9, r, r * 0.72, 0, Math.PI, TAU);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = dark;
      ctx.beginPath();
      ctx.ellipse(x, y - r * 0.9, r, r * 0.24, 0, 0, Math.PI);
      ctx.fill();
      // 白点
      ctx.fillStyle = 'rgba(255, 246, 232, 0.92)';
      for (const [ox, oy, rr2] of [[-0.45, -0.28, 0.18], [0.1, -0.52, 0.2], [0.5, -0.2, 0.14], [-0.12, -0.16, 0.12]]) {
        ctx.beginPath();
        ctx.arc(x + ox * r, y - r * 0.9 + oy * r * 0.72, rr2 * r, 0, TAU);
        ctx.fill();
      }
    };
    cap(-12, -2, 15, '#d64a3e', '#9c2f28');
    cap(13, 0, 11, '#e0604a', '#a4382c');
    cap(25, 0, 8, '#c84036', '#8f2a24');
  },

  tent(ctx) {
    groundShadow(ctx, 66);
    // 地钉与营绳
    ctx.strokeStyle = 'rgba(210, 200, 170, 0.6)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-62, -78);
    ctx.lineTo(-76, 0);
    ctx.moveTo(62, -78);
    ctx.lineTo(76, 0);
    ctx.stroke();
    // 帐篷主体
    poly(ctx, [[-62, -4], [0, -104], [62, -4]], '#d98c4a', '#7a431c', 2.4);
    // 受光面
    poly(ctx, [[-62, -4], [0, -104], [-4, -4]], 'rgba(255, 210, 150, 0.35)');
    // 入口
    poly(ctx, [[-2, -4], [0, -66], [24, -4]], '#3a2416', '#7a431c', 1.8);
    poly(ctx, [[-2, -4], [0, -66], [6, -4]], '#5a3a24');
    // 帐篷布纹
    ctx.strokeStyle = 'rgba(120, 66, 26, 0.4)';
    ctx.lineWidth = 1.4;
    for (const k of [0.72, 0.46]) {
      ctx.beginPath();
      ctx.moveTo(-62 * k, -4 + (1 - k) * (-100) * 0.0 - 0);
      ctx.lineTo(0, -104);
      ctx.stroke();
    }
    // 顶杆与小旗
    ctx.strokeStyle = '#6b4a2c';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(0, -102);
    ctx.lineTo(0, -114);
    ctx.stroke();
    ctx.fillStyle = '#ff6b5e';
    poly(ctx, [[0, -114], [16, -109], [0, -104]], '#ff6b5e');
  },

  arch(ctx) {
    groundShadow(ctx, 74);
    // 两侧石柱
    for (const sx of [-1, 1]) {
      const x0 = sx * 70;
      ctx.fillStyle = '#8f9ab4';
      rr(ctx, x0 - 18, -146, 36, 146, 5);
      ctx.fill();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
      ctx.fillRect(x0 - 18, -146, 10, 146);
      ctx.fillStyle = 'rgba(40, 50, 76, 0.4)';
      ctx.fillRect(x0 + 8, -146, 10, 146);
      // 石块横缝
      ctx.strokeStyle = 'rgba(50, 62, 92, 0.55)';
      ctx.lineWidth = 1.6;
      for (let yy = -120; yy < -6; yy += 30) {
        ctx.beginPath();
        ctx.moveTo(x0 - 18, yy);
        ctx.lineTo(x0 + 18, yy);
        ctx.stroke();
      }
      // 柱础
      ctx.fillStyle = '#77829c';
      rr(ctx, x0 - 24, -14, 48, 16, 3);
      ctx.fill();
    }
    // 拱券
    ctx.strokeStyle = '#8f9ab4';
    ctx.lineWidth = 30;
    ctx.beginPath();
    ctx.arc(0, -146, 52, Math.PI, TAU);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(0, -146, 62, Math.PI * 1.08, Math.PI * 1.9);
    ctx.stroke();
    // 拱顶石
    ctx.fillStyle = '#a8b2c9';
    poly(ctx, [[-10, -200], [10, -200], [13, -178], [-13, -178]], '#a8b2c9', 'rgba(50, 62, 92, 0.5)', 1.6);
    // 藤蔓
    ctx.strokeStyle = 'rgba(72, 132, 86, 0.85)';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-72, -20);
    ctx.bezierCurveTo(-84, -70, -58, -110, -70, -152);
    ctx.bezierCurveTo(-78, -176, -46, -196, -24, -190);
    ctx.stroke();
    ctx.fillStyle = 'rgba(110, 178, 110, 0.9)';
    for (const [lx, ly, ang] of [[-78, -58, -0.6], [-66, -102, 0.5], [-74, -150, -0.4], [-42, -192, 0.4], [-32, -196, -0.5]]) {
      ctx.save();
      ctx.translate(lx, ly);
      ctx.rotate(ang);
      ctx.beginPath();
      ctx.ellipse(0, 0, 7, 3.6, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
    // 小花
    circle(ctx, -76, -132, 3, '#ffd166');
    circle(ctx, -40, -192, 2.6, '#ff9cc0');
  },

  statue(ctx) {
    groundShadow(ctx, 40);
    // 基座
    ctx.fillStyle = '#5b6782';
    rr(ctx, -36, -22, 72, 24, 3);
    ctx.fill();
    ctx.fillStyle = '#7b8aa8';
    rr(ctx, -36, -22, 72, 7, 3);
    ctx.fill();
    ctx.fillStyle = 'rgba(30, 38, 60, 0.35)';
    ctx.fillRect(-28, -8, 56, 2);
    // 身体（石像）
    const stone = '#98a5c0';
    const shade = '#6a7896';
    // 腿
    poly(ctx, [[-18, -22], [-10, -74], [-2, -74], [-4, -22]], shade);
    poly(ctx, [[4, -22], [2, -74], [10, -74], [18, -22]], stone);
    // 躯干
    poly(ctx, [[-14, -74], [-18, -116], [-4, -122], [4, -122], [18, -116], [14, -74]], stone);
    poly(ctx, [[-14, -74], [-18, -116], [-4, -122], [-4, -74]], shade);
    // 腰带
    ctx.fillStyle = '#4c5878';
    ctx.fillRect(-16, -82, 32, 7);
    ctx.fillStyle = '#c9a86a';
    ctx.fillRect(-4, -82, 8, 7);
    // 头 + 面罩
    circle(ctx, 0, -138, 15, stone);
    circle(ctx, 4, -138, 15, shade);
    ctx.fillStyle = '#4c5878';
    rr(ctx, -15, -144, 30, 10, 4);
    ctx.fill();
    // 眼睛发光
    ctx.fillStyle = 'rgba(255, 220, 130, 0.9)';
    ctx.fillRect(-9, -140, 5, 2.4);
    ctx.fillRect(3, -140, 5, 2.4);
    // 飘带
    poly(ctx, [[14, -142], [30, -134], [24, -122], [12, -132]], '#7f8cab');
    // 交叉的手臂
    poly(ctx, [[-20, -112], [6, -96], [4, -88], [-22, -102]], shade);
    poly(ctx, [[20, -112], [-4, -98], [-2, -90], [22, -104]], stone);
    // 刀（斜背）
    ctx.strokeStyle = '#d8e2f5';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-20, -72);
    ctx.lineTo(2, -166);
    ctx.stroke();
    ctx.strokeStyle = '#4c5878';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(-22, -64);
    ctx.lineTo(-16, -84);
    ctx.stroke();
    // 石纹
    ctx.strokeStyle = 'rgba(40, 50, 76, 0.3)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-6, -112);
    ctx.lineTo(2, -100);
    ctx.lineTo(-2, -90);
    ctx.stroke();
  },

  fountain(ctx, t) {
    groundShadow(ctx, 62);
    // 水池底座
    ctx.fillStyle = '#7e8aa6';
    ell(ctx, 0, -14, 64, 18, '#7e8aa6');
    ctx.fillStyle = '#5d6984';
    rr(ctx, -64, -34, 128, 20, 6);
    ctx.fill();
    ctx.fillStyle = '#96a3c0';
    ell(ctx, 0, -34, 64, 15, '#96a3c0');
    // 水面
    ell(ctx, 0, -34, 56, 11, '#4fb3e8');
    ctx.fillStyle = 'rgba(190, 236, 255, 0.4)';
    ell(ctx, -16, -37, 26, 4, 'rgba(190, 236, 255, 0.4)');
    // 中柱
    ctx.fillStyle = '#8f9cb8';
    ctx.fillRect(-9, -84, 18, 50);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
    ctx.fillRect(-9, -84, 5, 50);
    // 上层小盆
    ell(ctx, 0, -86, 34, 9, '#a7b4cf');
    ctx.fillStyle = '#6f7c99';
    rr(ctx, -30, -92, 60, 8, 4);
    ctx.fill();
    ell(ctx, 0, -92, 30, 6, '#4fb3e8');
    // 顶部喷头
    ctx.fillStyle = '#c4cfe6';
    rr(ctx, -4, -116, 8, 26, 3);
    ctx.fill();
    circle(ctx, 0, -118, 6, '#d8e2f5');
    // 水流（随时间波动）
    const flow = (t * 2.2) % 1;
    ctx.strokeStyle = 'rgba(170, 228, 255, 0.85)';
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(dir * 4, -120);
      ctx.quadraticCurveTo(dir * 36, -132, dir * 44, -96 + Math.sin(t * 4 + dir) * 2);
      ctx.stroke();
      // 水滴
      for (let i = 0; i < 3; i++) {
        const ph = (flow + i / 3) % 1;
        ctx.fillStyle = `rgba(190, 236, 255, ${0.75 * (1 - ph)})`;
        ctx.beginPath();
        ctx.arc(dir * (14 + ph * 34), -122 + ph * ph * 28, 2.2, 0, TAU);
        ctx.fill();
      }
    }
    // 水面涟漪
    const rr2 = 10 + ((t * 18) % 30);
    ctx.strokeStyle = `rgba(210, 244, 255, ${0.5 * (1 - rr2 / 42)})`;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.ellipse(0, -34, rr2, rr2 * 0.24, 0, 0, TAU);
    ctx.stroke();
  },

  balloon(ctx, t, x) {
    const sway = Math.sin(t * 0.8 + (x || 0) * 0.01) * 3;
    groundShadow(ctx, 30);
    ctx.save();
    ctx.translate(sway, 0);
    // 吊篮与绳索
    ctx.strokeStyle = 'rgba(60, 44, 28, 0.85)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(-14, -42);
    ctx.lineTo(-10, -62);
    ctx.moveTo(14, -42);
    ctx.lineTo(10, -62);
    ctx.stroke();
    ctx.fillStyle = '#8a5f33';
    rr(ctx, -13, -44, 26, 18, 3);
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 220, 170, 0.35)';
    ctx.fillRect(-13, -44, 26, 4);
    ctx.strokeStyle = 'rgba(60, 44, 28, 0.7)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-13, -35);
    ctx.lineTo(13, -35);
    ctx.stroke();
    // 气球球囊（水滴形）
    const g = ctx.createLinearGradient(-44, -190, 44, -60);
    g.addColorStop(0, '#ff8f6b');
    g.addColorStop(0.45, '#ff6b81');
    g.addColorStop(1, '#a044ff');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(0, -190);
    ctx.bezierCurveTo(42, -188, 54, -140, 44, -108);
    ctx.bezierCurveTo(36, -82, 16, -70, 6, -58);
    ctx.lineTo(-6, -58);
    ctx.bezierCurveTo(-16, -70, -36, -82, -44, -108);
    ctx.bezierCurveTo(-54, -140, -42, -188, 0, -190);
    ctx.closePath();
    ctx.fill();
    // 分瓣竖条
    ctx.strokeStyle = 'rgba(255, 226, 190, 0.35)';
    ctx.lineWidth = 2;
    for (const k of [-0.55, 0, 0.55]) {
      ctx.beginPath();
      ctx.moveTo(0, -190);
      ctx.bezierCurveTo(k * 46, -186, k * 62, -120, k * 10, -58);
      ctx.stroke();
    }
    // 高光
    ctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
    ctx.beginPath();
    ctx.ellipse(-20, -154, 8, 22, 0.35, 0, TAU);
    ctx.fill();
    // 底部收口
    ctx.fillStyle = '#7a3a8c';
    rr(ctx, -7, -60, 14, 5, 2);
    ctx.fill();
    ctx.restore();
  },

  sunflower(ctx, t, x) {
    const sway = Math.sin(t * 1.1 + (x || 0) * 0.013) * 2.2;
    groundShadow(ctx, 20);
    ctx.save();
    ctx.translate(sway, 0);
    // 茎
    ctx.strokeStyle = '#4f8a3a';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-8, 0);
    ctx.quadraticCurveTo(-12, -46, -4, -96);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(8, 0);
    ctx.quadraticCurveTo(14, -30, 14, -64);
    ctx.stroke();
    // 叶子
    const leaf = (lx, ly, ang, col) => {
      ctx.save();
      ctx.translate(lx, ly);
      ctx.rotate(ang);
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.ellipse(0, 0, 15, 6.5, 0, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = 'rgba(28, 68, 26, 0.5)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-12, 0);
      ctx.lineTo(12, 0);
      ctx.stroke();
      ctx.restore();
    };
    leaf(-13, -38, -0.5, '#4f9a42');
    leaf(4, -24, 0.55, '#62b052');
    leaf(15, -50, 0.4, '#5aa54a');
    // 花朵
    const flower = (fx, fy, r, rot) => {
      ctx.save();
      ctx.translate(fx, fy);
      ctx.rotate(rot);
      for (let i = 0; i < 10; i++) {
        ctx.save();
        ctx.rotate((i / 10) * TAU);
        ctx.fillStyle = i % 2 ? '#ffd23e' : '#ffbe2a';
        ctx.beginPath();
        ctx.ellipse(0, -r * 0.72, r * 0.24, r * 0.46, 0, 0, TAU);
        ctx.fill();
        ctx.restore();
      }
      circle(ctx, 0, 0, r * 0.42, '#6b3f1c');
      circle(ctx, 0, 0, r * 0.26, '#4f2c12');
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU;
        circle(ctx, Math.cos(a) * r * 0.2, Math.sin(a) * r * 0.2, 1.2, '#c98a3c');
      }
      ctx.restore();
    };
    flower(-4, -102, 24, Math.sin(t * 0.9) * 0.08);
    flower(15, -68, 15, 0.3 + Math.sin(t * 1.1 + 1) * 0.08);
    ctx.restore();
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
