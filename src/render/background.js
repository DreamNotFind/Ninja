// 夜景背景：渐变天空、星点、月亮、两层远山视差、飘落花瓣
import { mod, mulberry32 } from '../core/math.js';

export function createBackground() {
  const rng = mulberry32(20261226);

  const stars = Array.from({ length: 150 }, () => ({
    u: rng(),
    v: rng(),
    r: 0.5 + rng() * 1.3,
    tw: 0.6 + rng() * 2.2, // 闪烁速度
    ph: rng() * Math.PI * 2,
  }));

  const petals = Array.from({ length: 26 }, () => ({
    u: rng(),
    v: rng(),
    size: 2.2 + rng() * 2.6,
    fall: 14 + rng() * 30,
    drift: 16 + rng() * 36,
    sway: 14 + rng() * 30,
    rot: (rng() - 0.5) * 2.4,
    ph: rng() * Math.PI * 2,
    alpha: 0.45 + rng() * 0.35,
  }));

  return { stars, petals };
}

// 屏幕空间绘制，必须在镜头变换之前调用
export function drawBackdrop(ctx, view, camera, time, bg) {
  const W = view.cssW;
  const H = view.cssH;

  // 1. 天空渐变
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#050818');
  sky.addColorStop(0.45, '#0f1535');
  sky.addColorStop(0.78, '#241d4a');
  sky.addColorStop(1, '#3a2b5c');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);

  // 2. 星点（微弱视差 + 闪烁）
  const starH = H * 0.82;
  for (const s of bg.stars) {
    const x = mod(s.u * W - camera.x * 0.045, W);
    const y = mod(s.v * starH - camera.y * 0.02, starH);
    const twinkle = 0.5 + 0.5 * Math.sin(time * s.tw + s.ph);
    ctx.globalAlpha = (0.3 + 0.5 * twinkle) * (1 - y / (H * 0.95));
    ctx.fillStyle = '#dfe6ff';
    ctx.beginPath();
    ctx.arc(x, y, s.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // 3. 月亮
  const k = H / 720;
  const mx = W * 0.76 - (camera.x - 1800) * 0.045;
  const my = H * 0.24 - (camera.y - 1200) * 0.035;
  const R = 46 * k;

  const halo = ctx.createRadialGradient(mx, my, R * 0.4, mx, my, R * 4.6);
  halo.addColorStop(0, 'rgba(255, 214, 170, 0.30)');
  halo.addColorStop(0.4, 'rgba(255, 190, 160, 0.10)');
  halo.addColorStop(1, 'rgba(255, 190, 160, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(mx, my, R * 4.6, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#ffeccb';
  ctx.beginPath();
  ctx.arc(mx, my, R, 0, Math.PI * 2);
  ctx.fill();

  // 月面阴影斑
  ctx.fillStyle = 'rgba(212, 160, 124, 0.34)';
  ctx.beginPath();
  ctx.arc(mx - R * 0.28, my - R * 0.18, R * 0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(mx + R * 0.3, my + R * 0.22, R * 0.14, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(mx + R * 0.12, my - R * 0.42, R * 0.09, 0, Math.PI * 2);
  ctx.fill();

  // 4. 远山（两层视差）：山脚会被地面挡住一截，镜头抬高时露出更多
  drawRidge(ctx, view, camera, {
    base: H * 0.54, amp: H * 0.1, parX: 0.1, parY: 0.05,
    color: '#1a2250', f: [0.0042, 0.011, 0.024], ph: [0.3, 1.1, 2.2],
  });
  drawRidge(ctx, view, camera, {
    base: H * 0.63, amp: H * 0.12, parX: 0.2, parY: 0.08,
    color: '#0f1537', f: [0.0031, 0.0085, 0.019], ph: [2.0, 0.4, 1.3],
  });

  // 5. 地平线雾气
  const fog = ctx.createLinearGradient(0, H * 0.4, 0, H);
  fog.addColorStop(0, 'rgba(40, 32, 86, 0)');
  fog.addColorStop(0.5, 'rgba(46, 34, 92, 0.32)');
  fog.addColorStop(1, 'rgba(24, 20, 58, 0.6)');
  ctx.fillStyle = fog;
  ctx.fillRect(0, H * 0.4, W, H * 0.6);

  // 6. 花瓣
  drawPetals(ctx, view, time, bg);
}

function drawRidge(ctx, view, cam, o) {
  const W = view.cssW;
  const H = view.cssH;
  const step = 16;

  ctx.beginPath();
  ctx.moveTo(-step, H + 20);
  for (let sx = -step; sx <= W + step; sx += step) {
    // 屏幕 x 减去镜头视差位移，得到"山脊坐标系"的 x
    const wx = sx - cam.x * o.parX;
    const wy = -cam.y * o.parY;
    const h =
      Math.sin(wx * o.f[0] + o.ph[0]) * 0.55 +
      Math.sin(wx * o.f[1] + o.ph[1]) * 0.3 +
      Math.sin(wx * o.f[2] + o.ph[2]) * 0.15;
    ctx.lineTo(sx, o.base + wy - h * o.amp);
  }
  ctx.lineTo(W + step, H + 20);
  ctx.closePath();
  ctx.fillStyle = o.color;
  ctx.fill();
}

function drawPetals(ctx, view, time, bg) {
  const W = view.cssW;
  const H = view.cssH;
  const rangeX = W + 160;
  const rangeY = H + 160;

  for (const p of bg.petals) {
    const x = mod(p.u * rangeX + time * p.drift, rangeX) - 80 + Math.sin(time * 0.9 + p.ph) * p.sway;
    const y = mod(p.v * rangeY + time * p.fall, rangeY) - 80;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(time * p.rot + p.ph);
    ctx.globalAlpha = p.alpha;
    ctx.fillStyle = '#ffb9cb';
    ctx.beginPath();
    ctx.ellipse(0, 0, p.size, p.size * 0.6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}
