// 场景背景：按背景主题（game/backgrounds.js）绘制天空、星点、日月、极光、云、远山、雾与飘浮粒子
import { mod, mulberry32, clamp } from '../core/math.js';
import { getBackground, DEFAULT_BACKGROUND } from '../game/backgrounds.js';

const TAU = Math.PI * 2;

function seedFrom(id) {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function createBackground(themeId = DEFAULT_BACKGROUND) {
  const theme = getBackground(themeId);
  const rng = mulberry32(seedFrom(theme.id));
  const stars = [];
  if (theme.stars) {
    for (let i = 0; i < theme.stars.count; i++) {
      stars.push({
        u: rng(),
        v: rng(),
        r: 0.5 + rng() * 1.3,
        tw: 0.6 + rng() * 2.2,
        ph: rng() * TAU,
      });
    }
  }
  const particles = [];
  const pt = theme.particles;
  if (pt) {
    for (let i = 0; i < pt.count; i++) {
      particles.push({
        u: rng(),
        v: rng(),
        sz: rng(),
        sp: rng(),
        ph: rng() * TAU,
        ci: Math.floor(rng() * (pt.colors.length || 1)),
        alpha: 0.42 + rng() * 0.45,
      });
    }
  }
  const clouds = [];
  if (theme.clouds) {
    for (let i = 0; i < theme.clouds.count; i++) {
      clouds.push({
        u: (i + rng() * 0.7) / theme.clouds.count,
        v: 0.08 + rng() * 0.34,
        s: 0.65 + rng() * 0.75,
        sp: 0.6 + rng() * 0.8,
        seed: rng(),
      });
    }
  }
  return { theme, stars, particles, clouds };
}

const lerpRange = (r, k) => r[0] + (r[1] - r[0]) * k;

// 屏幕空间绘制，必须在镜头变换之前调用
export function drawBackdrop(ctx, view, camera, time, bg) {
  const W = view.cssW;
  const H = view.cssH;
  const th = bg.theme;
  const k = H / 720;

  // 1. 天空渐变
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, th.sky[0]);
  sky.addColorStop(0.45, th.sky[1]);
  sky.addColorStop(0.78, th.sky[2]);
  sky.addColorStop(1, th.sky[3]);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);

  // 2. 星点（微弱视差 + 闪烁）
  if (th.stars) {
    const starH = H * 0.82;
    for (const s of bg.stars) {
      const x = mod(s.u * W - camera.x * 0.045, W);
      const y = mod(s.v * starH - camera.y * 0.02, starH);
      const twinkle = 0.5 + 0.5 * Math.sin(time * s.tw + s.ph);
      ctx.globalAlpha = (0.3 + 0.5 * twinkle) * (1 - y / (H * 0.95)) * (th.stars.alpha || 1);
      ctx.fillStyle = th.stars.color;
      ctx.beginPath();
      ctx.arc(x, y, s.r, 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // 3. 极光（极光主题）
  if (th.aurora) drawAurora(ctx, W, H, camera, time, th, k);

  // 4. 日月 / 星球
  if (th.orb) drawOrb(ctx, W, H, camera, th, k);

  // 5. 云（在远山后面）
  if (bg.clouds && bg.clouds.length) drawClouds(ctx, W, H, k, camera, time, th.clouds, bg.clouds);

  // 6. 远山（多层视差）
  for (const layer of th.ridges) drawRidge(ctx, view, camera, layer);

  // 7. 地平线雾气
  const fog = ctx.createLinearGradient(0, H * 0.4, 0, H);
  fog.addColorStop(0, th.fog[0]);
  fog.addColorStop(0.5, th.fog[1]);
  fog.addColorStop(1, th.fog[2]);
  ctx.fillStyle = fog;
  ctx.fillRect(0, H * 0.4, W, H * 0.6);

  // 8. 飘浮粒子
  if (th.particles) drawParticles(ctx, W, H, k, time, th.particles, bg.particles);
}

function drawOrb(ctx, W, H, camera, th, k) {
  const o = th.orb;
  const mx = W * o.u - (camera.x - 1800) * 0.045;
  const my = H * o.v - (camera.y - 1200) * 0.035;
  const R = o.r * k;
  const glowA = o.glowA ?? 0.3;

  // 光晕
  const halo = ctx.createRadialGradient(mx, my, R * 0.4, mx, my, R * 4.8);
  halo.addColorStop(0, `rgba(${o.glow}, ${glowA})`);
  halo.addColorStop(0.4, `rgba(${o.glow}, ${glowA * 0.34})`);
  halo.addColorStop(1, `rgba(${o.glow}, 0)`);
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(mx, my, R * 4.8, 0, TAU);
  ctx.fill();

  // 圆盘
  ctx.fillStyle = o.color;
  ctx.beginPath();
  ctx.arc(mx, my, R, 0, TAU);
  ctx.fill();

  if (o.type === 'moon' && o.spot) {
    ctx.fillStyle = o.spot;
    for (const [dx, dy, rr] of [[-0.28, -0.18, 0.2], [0.3, 0.22, 0.14], [0.12, -0.42, 0.09], [-0.34, 0.3, 0.08]]) {
      ctx.beginPath();
      ctx.arc(mx + dx * R, my + dy * R, R * rr, 0, TAU);
      ctx.fill();
    }
  }

  // 霓虹落日条纹
  if (o.stripes) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(mx, my, R - 0.5, 0, TAU);
    ctx.clip();
    ctx.fillStyle = o.stripesColor;
    for (let i = 0; i < 7; i++) {
      const y = my + R * (0.02 + i * 0.155);
      const hgt = R * (0.025 + i * 0.022);
      ctx.fillRect(mx - R, y, R * 2, hgt);
    }
    ctx.restore();
  }
}

function drawAurora(ctx, W, H, camera, time, th, k) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const colors = th.aurora;
  const parallax = (camera.x - 1800) * 0.02;
  for (let b = 0; b < colors.length; b++) {
    const top = H * (0.1 + b * 0.075);
    const ribbonH = H * (0.2 + b * 0.03);
    const f1 = 0.0034 + b * 0.0007;
    const f2 = 0.0085 + b * 0.0012;
    const sp = 0.22 + b * 0.07;
    const step = 24;
    ctx.beginPath();
    for (let sx = -step; sx <= W + step; sx += step) {
      const wx = sx + parallax;
      const y =
        top +
        Math.sin(wx * f1 + time * sp + b * 1.7) * H * 0.055 +
        Math.sin(wx * f2 - time * sp * 1.4 + b) * H * 0.024;
      if (sx === -step) ctx.moveTo(sx, y);
      else ctx.lineTo(sx, y);
    }
    for (let sx = W + step; sx >= -step; sx -= step) {
      const wx = sx + parallax;
      const y =
        top +
        ribbonH +
        Math.sin(wx * f1 + time * sp + b * 1.7 + 0.6) * H * 0.02;
      ctx.lineTo(sx, y);
    }
    ctx.closePath();
    const g = ctx.createLinearGradient(0, top - H * 0.04, 0, top + ribbonH);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(0.35, colors[b]);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fill();
  }
  ctx.restore();
}

function drawClouds(ctx, W, H, k, camera, time, cfg, list) {
  const rangeX = W + 360;
  ctx.save();
  for (const c of list) {
    const speed = (cfg.speed || 5) * c.sp;
    const x = mod(c.u * rangeX + time * speed - camera.x * 0.025, rangeX) - 180;
    const y = H * (0.05 + c.v * 0.85);
    const s = c.s * k;
    // 低层云影
    ctx.fillStyle = cfg.color2;
    for (const [dx, dy, rx, ry] of [[0, 6, 46, 13], [34, 2, 34, 11], [-32, 4, 30, 10]]) {
      ctx.beginPath();
      ctx.ellipse(x + dx * s, y + dy * s, rx * s, ry * s, 0, 0, TAU);
      ctx.fill();
    }
    // 受光云团
    ctx.fillStyle = cfg.color;
    for (const [dx, dy, rx, ry] of [[-8, -2, 34, 16], [16, -7, 28, 17], [40, -1, 24, 12], [-34, 1, 22, 11]]) {
      ctx.beginPath();
      ctx.ellipse(x + dx * s, y + dy * s, rx * s, ry * s, 0, 0, TAU);
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawRidge(ctx, view, cam, o) {
  const W = view.cssW;
  const H = view.cssH;
  const step = 16;

  ctx.beginPath();
  ctx.moveTo(-step, H + 20);
  for (let sx = -step; sx <= W + step; sx += step) {
    // 屏幕 x 加上镜头视差位移，得到"山脊坐标系"的 x：镜头右移时远山同向缓移（屏幕向左），与前景运动方向一致
    const wx = sx + cam.x * o.parX;
    const wy = -cam.y * o.parY;
    const h =
      Math.sin(wx * o.f[0] + o.ph[0]) * 0.55 +
      Math.sin(wx * o.f[1] + o.ph[1]) * 0.3 +
      Math.sin(wx * o.f[2] + o.ph[2]) * 0.15;
    ctx.lineTo(sx, o.base * H + wy - h * o.amp * H);
  }
  ctx.lineTo(W + step, H + 20);
  ctx.closePath();
  ctx.fillStyle = o.color;
  ctx.fill();

  // 可选的山脊轮廓亮线（霓虹主题）
  if (o.line) {
    ctx.save();
    ctx.beginPath();
    for (let sx = -step; sx <= W + step; sx += step) {
      const wx = sx + cam.x * o.parX;
      const wy = -cam.y * o.parY;
      const h =
        Math.sin(wx * o.f[0] + o.ph[0]) * 0.55 +
        Math.sin(wx * o.f[1] + o.ph[1]) * 0.3 +
        Math.sin(wx * o.f[2] + o.ph[2]) * 0.15;
      const y = o.base * H + wy - h * o.amp * H;
      if (sx === -step) ctx.moveTo(sx, y);
      else ctx.lineTo(sx, y);
    }
    ctx.strokeStyle = o.line;
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.restore();
  }
}

function drawParticles(ctx, W, H, k, time, cfg, list) {
  const type = cfg.type;
  const rangeX = W + 160;
  const rangeY = H + 160;
  ctx.save();
  for (const p of list) {
    const fall = lerpRange(cfg.fall, p.sp);
    const drift = lerpRange(cfg.drift, p.sp);
    const sway = (cfg.sway || 0) * k;
    const size = lerpRange(cfg.size, p.sz) * k;
    const color = cfg.colors[p.ci] || cfg.colors[0];
    const x = mod(p.u * rangeX + time * drift, rangeX) - 80 + Math.sin(time * 0.9 + p.ph) * sway;
    const y = mod(p.v * rangeY + time * fall, rangeY) - 80;

    if (type === 'petal' || type === 'leaf') {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(time * (cfg.rot || 2) + p.ph);
      ctx.globalAlpha = p.alpha;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.ellipse(0, 0, size * (type === 'leaf' ? 1.25 : 1), size * (type === 'leaf' ? 0.5 : 0.6), 0, 0, TAU);
      ctx.fill();
      ctx.restore();
    } else if (type === 'snow') {
      ctx.globalAlpha = p.alpha * (0.75 + 0.25 * Math.sin(time * 1.6 + p.ph));
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x, y, size * 0.72, 0, TAU);
      ctx.fill();
    } else {
      // dust / ember：带光晕的小光点，alpha 呼吸
      const pulse = cfg.pulse ? 0.35 + 0.65 * Math.pow(0.5 + 0.5 * Math.sin(time * 2.1 + p.ph), 2) : 0.7;
      const a = p.alpha * pulse;
      ctx.globalAlpha = a * 0.22;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x, y, size * 2.8, 0, TAU);
      ctx.fill();
      ctx.globalAlpha = clamp(a + 0.15, 0, 1);
      ctx.beginPath();
      ctx.arc(x, y, size, 0, TAU);
      ctx.fill();
    }
  }
  ctx.restore();
  ctx.globalAlpha = 1;
}
