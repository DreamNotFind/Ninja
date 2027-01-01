// 程序化火柴人忍者：没有贴图/骨骼资源，全部由当前状态实时算出关节位置再画出来
// 本地坐标以脚底为原点（脚底 y=0，向上为负；+x 为角色前方，绘制时按 facing 镜像）
// 姿态：站立/奔跑/下蹲/趴下（含喷气俯冲）、翻滚（绕身体中心前翻）、喷气背包火焰
import { TAU, clamp, lerp, lerp2 } from '../core/math.js';
import { NINJA_SCALE, PHYS } from '../game/player.js';
import { WEAPONS } from '../game/weapons.js';
import { HIT_FLASH_TIME } from '../game/match.js';
import { drawGun, reloadDip, reloadGunRot } from './gun.js';

// 颜色混合：受击闪白用（把角色配色往高亮色拽）
function parseHex(h) {
  let s = h;
  if (s.length === 4) s = '#' + s[1] + s[1] + s[2] + s[2] + s[3] + s[3];
  const n = parseInt(s.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function mixHex(a, b, t) {
  const A = parseHex(a);
  const B = parseHex(b);
  return `rgb(${Math.round(A[0] + (B[0] - A[0]) * t)}, ${Math.round(A[1] + (B[1] - A[1]) * t)}, ${Math.round(A[2] + (B[2] - A[2]) * t)})`;
}

const DEFAULT_PALETTE = {
  front: '#f7f2e6', // 受光侧身体
  back: '#a8a5bd', // 背光侧（冷暖对比做出前后层次）
  accent: '#ff4d5e', // 头带
  accentDark: '#c72c44', // 飘带背面
  eye: '#141a33',
  gunBody: '#10142a',
  gunEdge: '#4b5b8f',
  gunAccent: '#5eead4',
};

// 两段骨骼 IK：给定根、目标、两段长度和弯曲朝向（极向量），求中间关节
function solve2(root, target, l1, l2, poleX, poleY) {
  let dx = target.x - root.x;
  let dy = target.y - root.y;
  let d = Math.hypot(dx, dy);
  const maxD = l1 + l2 - 0.01;
  let ex = target.x;
  let ey = target.y;
  if (d > maxD) {
    const k = maxD / d;
    dx *= k;
    dy *= k;
    d = maxD;
    ex = root.x + dx;
    ey = root.y + dy;
  }
  if (d < 0.001) {
    d = 0.001;
    dx = 0;
    dy = 0.001;
  }
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  const ux = dx / d;
  const uy = dy / d;
  let px = -uy;
  let py = ux;
  if (px * poleX + py * poleY < 0) {
    px = -px;
    py = -py;
  }
  return {
    j: { x: root.x + ux * a + px * h, y: root.y + uy * a + py * h },
    e: { x: ex, y: ey },
  };
}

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

function stroke(ctx, pts, width, color) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.stroke();
}

// 水滴形火焰：底在 (x,y)，朝 (dx,dy) 方向，长 len、半宽 half
function flame(ctx, x, y, dx, dy, len, half, color) {
  const px = -dy;
  const py = dx;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x + px * half, y + py * half);
  ctx.quadraticCurveTo(x + dx * len * 0.55 + px * half * 0.7, y + dy * len * 0.55 + py * half * 0.7, x + dx * len, y + dy * len);
  ctx.quadraticCurveTo(x + dx * len * 0.55 - px * half * 0.7, y + dy * len * 0.55 - py * half * 0.7, x - px * half, y - py * half);
  ctx.closePath();
  ctx.fill();
}

// 喷气背包 + 尾焰。tdir 为躯干方向（髋 -> 肩，单位向量）；facing 用于把世界推力换算到本地左右
function drawJetpack(ctx, p, pal, shoulder, hip, tdir, facing, time) {
  // 背包中心：躯干中上段靠背（-tdir 方向）
  const bx = hip.x + (shoulder.x - hip.x) * 0.66 - tdir.x * 5.2;
  const by = hip.y + (shoulder.y - hip.y) * 0.66 - tdir.y * 5.2;
  // 沿躯干向下（肩 -> 髋）的本地方向
  const vx = -tdir.x;
  const vy = -tdir.y;
  const theta = Math.atan2(-vx, vy);
  const pw = p.jetPower || 0;

  ctx.save();
  ctx.translate(bx, by);
  ctx.rotate(theta);
  // 包体
  ctx.fillStyle = pal.gunBody;
  rr(ctx, -3.6, -6.5, 7.2, 12.5, 2.6);
  ctx.fill();
  ctx.strokeStyle = pal.gunEdge;
  ctx.lineWidth = 1.1;
  rr(ctx, -3.6, -6.5, 7.2, 12.5, 2.6);
  ctx.stroke();
  // 能量条点缀
  ctx.fillStyle = pal.gunAccent;
  rr(ctx, -2.1, -4.8, 4.2, 1.8, 0.9);
  ctx.fill();
  // 喷口
  ctx.fillStyle = '#0b1024';
  rr(ctx, -2.9, 5.2, 5.8, 2.8, 1.3);
  ctx.fill();
  // 喷口发光
  if (pw > 0.05) {
    ctx.fillStyle = `rgba(255, 214, 120, ${0.6 * pw})`;
    ctx.beginPath();
    ctx.arc(0, 6.6, 4.2 * pw + 1, 0, TAU);
    ctx.fill();
  }
  ctx.restore();

  // 尾焰：方向 = 推力反方向（本地坐标）
  if (pw > 0.04) {
    let tx = (p.jetWX || 0) * facing;
    let ty = p.jetWY || 0;
    const tl = Math.hypot(tx, ty);
    if (tl < 0.01) {
      tx = 0;
      ty = 1;
    } else {
      tx /= tl;
      ty /= tl;
    }
    const fx = -tx;
    const fy = -ty;
    const flick =
      0.84 + 0.16 * Math.sin(time * 46 + bx * 0.7) * Math.sin(time * 17.3) + 0.06 * Math.sin(time * 73);
    // 趴姿/横向喷气时火焰沿身后拉长，避免被拖在后面的腿挡住
    const horiz = Math.abs(fx) > 0.7;
    const len = (11 + 13 * pw) * flick * (horiz ? 1.8 : 1);
    const spread = 4.0 + 1.8 * pw;
    const ox = bx + fx * 4.5;
    const oy = by + fy * 4.5;
    flame(ctx, ox, oy, fx, fy, len * 1.3, spread * 1.25, 'rgba(255, 118, 56, 0.48)');
    flame(ctx, ox, oy, fx, fy, len, spread, 'rgba(255, 198, 98, 0.86)');
    flame(ctx, ox, oy, fx, fy, len * 0.55, spread * 0.55, 'rgba(255, 250, 228, 0.95)');
  }
}

/**
 * 双腿目标点（本地坐标，脚底中心为原点，+x 为面朝方向）。
 * runPhase 在 player.js 中按"移动方向相对朝向"带符号推进，配合这里的抬脚相位：
 *  - 前进（相位递增）：抬脚发生在 sin(ph) < 0 的半周，此时 x 由后往前摆；支撑半周 x 由前向后蹬；
 *  - 后退（相位递减）：同一公式自然反过来（支撑脚相对身体向前、抬起的脚向后摆）。
 * 蹲姿行走：crouchMove 平滑权重驱动，双脚在静态蹲位附近交替抬起迈步，步幅/抬脚按蹲行速度缩放。
 */
export function legTargets(p) {
  const pr = p.proneT || 0;
  const c = p.crouchT || 0;
  const air = p.airBlend || 0;
  const speedN = clamp(Math.abs(p.vx) / PHYS.MOVE_SPEED, 0, 1);
  const ph = p.runPhase || 0;
  const stride = 15 * speedN;
  const lift = 14 * speedN;

  const runA = { x: Math.cos(ph) * stride, y: -Math.max(0, -Math.sin(ph)) * lift };
  const runB = { x: Math.cos(ph + Math.PI) * stride, y: -Math.max(0, Math.sin(ph)) * lift };
  const idleA = { x: 6, y: 0 };
  const idleB = { x: -6, y: 0 };

  // 蹲走：静态蹲位为 +12 / -11，走起来后向中间收一点并交替抬起
  const cMove = clamp(p.crouchMove || 0, 0, 1) * (1 - air);
  const cStride = 10 * cMove;
  const cLift = 7 * cMove;
  const crouchA = { x: lerp(12, 2, cMove) + Math.cos(ph) * cStride, y: -Math.max(0, -Math.sin(ph)) * cLift };
  const crouchB = { x: lerp(-11, -2, cMove) - Math.cos(ph) * cStride, y: -Math.max(0, Math.sin(ph)) * cLift };

  const gA = lerp2(lerp2(idleA, runA, speedN), crouchA, c);
  const gB = lerp2(lerp2(idleB, runB, speedN), crouchB, c);

  // vy < 0 上升（收腿），vy > 0 下落（伸腿准备落地）
  const rise = clamp(p.vy / 650, -1, 1);
  const upK = (1 - rise) / 2;
  const airA = { x: lerp(17, 12, upK), y: lerp(-6, -21, upK) };
  const airB = { x: lerp(-15, -10, upK), y: lerp(-3, -15, upK) };

  let footA = lerp2(gA, airA, air);
  let footB = lerp2(gB, airB, air);

  // 趴姿双脚：拖在身后；空中（俯冲）再抬高一些，腿几乎伸直
  const crawl = Math.sin(ph * 1.4) * speedN * 1.2;
  const crawlA = { x: -34, y: -3 - crawl };
  const crawlB = { x: -32, y: -8 + crawl };
  const diveA = { x: -35, y: -9 };
  const diveB = { x: -33, y: -14 };
  const proneFootA = lerp2(crawlA, diveA, air);
  const proneFootB = lerp2(crawlB, diveB, air);
  footA = lerp2(footA, proneFootA, pr);
  footB = lerp2(footB, proneFootB, pr);

  return { footA, footB };
}

// 换弹时辅助手（前手）的移动轨迹（按换弹进度 k 插值）：
// 护木 → 弹匣口（卸下旧弹匣）→ 腰间弹匣包（取新弹匣）→ 弹匣口（推入）→ 机匣顶部（上膛）→ 回护木
const RELOAD_HAND_KEYS = [
  [0.0, 'fg'], [0.12, 'mw'], [0.16, 'mw'], [0.3, 'pouch'], [0.46, 'pouch'],
  [0.66, 'mw'], [0.74, 'mw'], [0.86, 'rack'], [0.9, 'rack'], [1.0, 'fg'],
];

function reloadHandTarget(k, pts) {
  const pos = (id) => {
    if (id === 'fg') return pts.foregrip;
    if (id === 'mw') {
      return {
        x: pts.grip.x + pts.gu.x * 4.5 + pts.gd.x * 6.8,
        y: pts.grip.y + pts.gu.y * 4.5 + pts.gd.y * 6.8,
      };
    }
    if (id === 'rack') {
      return {
        x: pts.grip.x + pts.gu.x * 9 - pts.gd.x * 5.2,
        y: pts.grip.y + pts.gu.y * 9 - pts.gd.y * 5.2,
      };
    }
    // 腰间弹匣包（身体前侧、腰带位置）
    return { x: pts.hip.x + 10, y: pts.hip.y - 11 };
  };
  const ease = (t) => {
    const c = clamp(t, 0, 1);
    return c * c * (3 - 2 * c);
  };
  for (let i = 0; i < RELOAD_HAND_KEYS.length - 1; i++) {
    const [t0, a] = RELOAD_HAND_KEYS[i];
    const [t1, b] = RELOAD_HAND_KEYS[i + 1];
    if (k <= t1 || i === RELOAD_HAND_KEYS.length - 2) {
      if (a === b) return pos(a);
      const u = ease((k - t0) / Math.max(1e-5, t1 - t0));
      const pa = pos(a);
      const pb = pos(b);
      return { x: pa.x + (pb.x - pa.x) * u, y: pa.y + (pb.y - pa.y) * u };
    }
  }
  return pts.foregrip;
}

// 换弹进度环（世界坐标，套在角色躯干周围）：底环 + 按进度的武器主题色弧
function drawReloadRing(ctx, x, y, k, color, r, lw = 1) {
  const p = clamp(k, 0, 1);
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineWidth = 5 * lw;
  ctx.strokeStyle = 'rgba(6, 10, 24, 0.42)';
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.stroke();
  if (p > 0.002) {
    ctx.lineWidth = 3.2 * lw;
    ctx.strokeStyle = color || '#5eead4';
    ctx.beginPath();
    ctx.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + TAU * p);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * 画一个火柴人忍者。
 * 约定：p.x, p.y 是脚底中心；p.palette 可选（用于区分玩家/人机配色）；
 * p.muzzleFlash > 0 时在枪口画火光；p.recoil (0..1) 控制枪身后坐位移；p.reloadT > 0 时播放换弹动作。
 */
export function drawNinja(ctx, p, time) {
  const basePal = p.palette || DEFAULT_PALETTE;
  // 受击闪白：整个角色往高亮白/粉红拽，命中反馈一眼可见
  const flash = clamp((p.hitFlash || 0) / HIT_FLASH_TIME, 0, 1);
  const pal = flash > 0.01
    ? {
        ...basePal,
        front: mixHex(basePal.front, '#ffffff', flash * 0.85),
        back: mixHex(basePal.back, '#ffdbe0', flash * 0.85),
        accent: mixHex(basePal.accent, '#ffffff', flash * 0.65),
        accentDark: mixHex(basePal.accentDark, '#ff9aa6', flash * 0.65),
        eye: mixHex(basePal.eye, '#ff4d5e', flash * 0.6),
      }
    : basePal;
  const facing = p.facing >= 0 ? 1 : -1;
  const pr = p.proneT || 0;
  const c = p.crouchT || 0;
  const air = p.airBlend || 0;
  const speedN = clamp(Math.abs(p.vx) / 420, 0, 1);
  const localVx = p.vx * facing;
  const weaponId = (WEAPONS[p.weapon] || WEAPONS[0]).id;

  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.scale(facing * NINJA_SCALE, NINJA_SCALE);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // 翻滚：绕身体中心空翻一周；移动方向与面朝方向相反时改为后空翻（反向旋转）
  if (p.rollT > 0) {
    const k = 1 - p.rollT / PHYS.ROLL_TIME;
    const dir = (p.rollDirX || 0) * facing < 0 ? -1 : 1;
    ctx.translate(0, -28);
    ctx.rotate(TAU * k * dir);
    ctx.translate(0, 28);
  }

  // ---- 1. 躯干骨架：站/蹲 ↔ 趴 ----
  const breath = Math.sin(time * 2.3) * (1 - speedN * 0.7) * (1 - air) * (1 - pr);
  const hipS = { x: 0, y: lerp(-40, -27, c) + breath * 0.6 };
  const lean = clamp(localVx / 420, -1, 1) * 7 * (1 - air * 0.5) + c * 9 + air * 2.5;
  const torsoLen = lerp(29, 25, c);
  const tl = Math.hypot(lean, torsoLen);
  const tdir = { x: lean / tl, y: -torsoLen / tl };
  const shoulderS = { x: hipS.x + tdir.x * torsoLen, y: hipS.y + tdir.y * torsoLen + breath * 0.8 };
  const headS = { x: shoulderS.x + tdir.x * 14, y: shoulderS.y + tdir.y * 14 };

  // 趴姿（本地 +x 为前方）
  const pbob = Math.sin(time * 2.3) * 0.5 * (1 - air * 0.3);
  const hipP = { x: -9, y: -9.5 + pbob };
  const shoulderP = { x: 11, y: -15.5 + pbob * 0.5 };
  const headP = { x: 22.5, y: -17.5 + pbob * 0.5 };

  const hip = lerp2(hipS, hipP, pr);
  const shoulder = lerp2(shoulderS, shoulderP, pr);
  const head = lerp2(headS, headP, pr);

  // 躯干实际方向（髋 -> 肩）
  const tdx = shoulder.x - hip.x;
  const tdy = shoulder.y - hip.y;
  const tdl = Math.hypot(tdx, tdy) || 1;
  const tdirEff = { x: tdx / tdl, y: tdy / tdl };

  // ---- 2. 脚的目标位置：地面姿态 ↔ 空中姿态 ↔ 趴姿 ----
  const { footA, footB } = legTargets(p);

  // ---- 3. 四肢 IK ----
  const legLen = 21;
  const poleX = lerp(1, 0.05, pr);
  const poleY = lerp(0.25, 1, pr);
  const legA = solve2(hip, footA, legLen, legLen, poleX, poleY);
  const legB = solve2({ x: hip.x - 0.8, y: hip.y }, footB, legLen, legLen, poleX, poleY);

  // 脚尖方向：站立朝前，趴下垂直向下（脚背贴地方向）
  const toeX = lerp(6, 1.5, pr);
  const toeY = lerp(0.8, 3.0, pr);

  // 瞄准方向换算到本地坐标（ctx 已按 facing 镜像）
  const ax = Math.cos(p.aim) * facing;
  const ay = Math.sin(p.aim);
  const kick = (p.recoil || 0) * 3.2; // 开火后坐
  // 当前武器与换弹进度（0..1；未在换弹为 null）
  const curW = WEAPONS[p.weapon] || WEAPONS[0];
  const reloading = p.reloadT > 0 && curW.reload > 0;
  const rk = reloading ? clamp(1 - p.reloadT / curW.reload, 0, 1) : null;
  const rDip = rk != null ? reloadDip(rk) : 0;
  // 握把基准点：肩前 21 + 开火后坐；换弹下沉位移与 drawGun 内部变换保持一致
  const gripBase = {
    x: shoulder.x + ax * (21 - kick) + tdirEff.x * 2,
    y: shoulder.y + ay * (21 - kick) + tdirEff.y * 2,
  };
  const grip = {
    x: gripBase.x - 1.6 * rDip * ax - 2.2 * rDip * ay,
    y: gripBase.y - 1.6 * rDip * ay + 2.2 * rDip * ax,
  };
  // 枪口方向（换弹时随枪身下压旋转）与枪身下方垂线，供手部目标跟随
  const ga = Math.atan2(ay, ax) + (rk != null ? reloadGunRot(rk) : 0);
  const gu = { x: Math.cos(ga), y: Math.sin(ga) };
  const gd = { x: -gu.y, y: gu.x };
  const foregrip = { x: grip.x + gu.x * 7.5, y: grip.y + gu.y * 7.5 };
  // 持枪分工（角色面向 +x，靠近观众的前侧肢体是右手）：右手握握把、扣扳机；左手托护木，换弹时由左手操作弹匣
  const handGrip = { x: grip.x - gu.x * 1.5, y: grip.y - gu.y * 1.5 };
  const handSupport = rk != null
    ? reloadHandTarget(rk, { grip, gu, gd, foregrip, hip, shoulder })
    : foregrip;
  const armLen = 15.5;
  const armFront = solve2({ x: shoulder.x, y: shoulder.y + 1.5 }, handGrip, armLen, armLen, 0.35, 1);
  const armBack = solve2({ x: shoulder.x - 1.5, y: shoulder.y + 1.5 }, handSupport, armLen, armLen, 0.1, 1);

  // ---- 4. 按前后层次绘制 ----
  // 后腿 + 后脚
  stroke(ctx, [{ x: hip.x - 0.8, y: hip.y }, legB.j, legB.e], 6, pal.back);
  stroke(ctx, [legB.e, { x: legB.e.x + toeX, y: legB.e.y + toeY }], 5, pal.back);

  // 躯干
  stroke(ctx, [hip, shoulder], 8, pal.front);

  // 喷气背包与尾焰
  drawJetpack(ctx, p, pal, shoulder, hip, tdirEff, facing, time);

  // 前腿 + 前脚
  stroke(ctx, [hip, legA.j, legA.e], 6.5, pal.front);
  stroke(ctx, [legA.e, { x: legA.e.x + toeX + 0.4, y: legA.e.y + toeY }], 5.5, pal.front);

  // 头带飘带（画在头后面，向后飘；速度越快拉得越长、越平）
  const flow = speedN * 10 + air * 5;
  for (let i = 0; i < 2; i++) {
    const bx = head.x - 7.5;
    const by = head.y - 3 + i * 1.6;
    const len = 22 + flow + i * 5;
    const x1 = bx - len * 0.5;
    const y1 = by - 2 + i * 3 + Math.sin(time * 7.5 - 0.6 + i * 0.9) * (2.2 + speedN);
    const x2 = bx - len;
    const y2 = by + 1 + i * 6 + Math.sin(time * 7.5 - 1.4 + i * 0.9) * (3.6 + speedN * 1.5) - flow * 0.15;
    ctx.strokeStyle = i === 0 ? pal.accent : pal.accentDark;
    ctx.lineWidth = 3.2 - i * 0.5;
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.quadraticCurveTo(x1, y1, x2, y2);
    ctx.stroke();
  }

  // 头
  ctx.fillStyle = pal.front;
  ctx.beginPath();
  ctx.arc(head.x, head.y, 9.5, 0, TAU);
  ctx.fill();

  // 眼睛（每 3.7 秒眨一次）
  const blinkPhase = time % 3.7;
  const eyeK = blinkPhase > 3.56 ? 0.15 : 1;
  ctx.fillStyle = pal.eye;
  ctx.beginPath();
  ctx.ellipse(head.x + 3.6, head.y + 0.6, 1.5, 2.1 * eyeK, 0, 0, TAU);
  ctx.fill();

  // 红色头带
  ctx.strokeStyle = pal.accent;
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(head.x - 8.4, head.y - 3.2);
  ctx.lineTo(head.x + 8.4, head.y - 3.2);
  ctx.stroke();

  // 枪（按当前武器切换模型，含枪口火光与换弹动画；换弹下沉 / 旋转由 drawGun 在握把坐标系内完成）
  ctx.save();
  ctx.translate(gripBase.x, gripBase.y);
  ctx.rotate(Math.atan2(ay, ax));
  drawGun(ctx, weaponId, pal, {
    flashK: clamp((p.muzzleFlash || 0) / 0.055, 0, 1),
    time,
    reloadK: rk,
  });
  ctx.restore();

  // 后臂（左手：托护木 / 换弹），画在枪之后、用背光色区分远近，这样握持与换弹动作不会被枪身完全挡住
  stroke(ctx, [{ x: shoulder.x - 1.5, y: shoulder.y + 1.5 }, armBack.j, armBack.e], 5.2, pal.back);

  // 前臂（右手握握把、压在枪身上，形成双手握持感）
  stroke(ctx, [{ x: shoulder.x, y: shoulder.y + 1.5 }, armFront.j, armFront.e], 5.6, pal.front);

  ctx.restore();

  // 换弹进度环（套在角色躯干周围，世界空间绘制，不随角色翻转 / 姿态变形）
  if (rk != null) {
    const cy = p.y - Math.max(p.height * 0.5, 22);
    const rad = Math.max(p.height * 0.66, 30);
    drawReloadRing(ctx, p.x, cy, rk, curW.color || basePal.accent, rad, 1);
  }
}
