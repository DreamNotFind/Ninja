// 程序化火柴人忍者：没有贴图/骨骼资源，全部由当前状态实时算出关节位置再画出来
import { TAU, clamp, lerp, lerp2 } from '../core/math.js';

const C = {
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
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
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

/**
 * 画一个火柴人忍者。
 * 约定：p.x, p.y 是脚底中心；本地坐标 x 向身体前方，y 向下为正，脚底在 y=0。
 * 身体各部位尺寸（总高约 92px）：
 *   髋 -40 / 肩 -69 / 头心 -83 / 头半径 9.5 / 腿 21+21 / 臂 15.5+15.5
 */
export function drawNinja(ctx, p, time) {
  const facing = p.facing >= 0 ? 1 : -1;
  const crouch = p.crouchT;
  const air = p.airBlend;
  const speedN = clamp(Math.abs(p.vx) / 420, 0, 1);
  const localVx = p.vx * facing;

  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.scale(facing, 1);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // ---- 1. 躯干骨架 ----
  const breath = Math.sin(time * 2.3) * (1 - speedN * 0.7) * (1 - air);
  const hip = { x: 0, y: lerp(-40, -27, crouch) + breath * 0.6 };

  const lean = clamp(localVx / 420, -1, 1) * 7 * (1 - air * 0.5) + crouch * 9 + air * 2.5;
  const torsoLen = lerp(29, 25, crouch);
  const tl = Math.hypot(lean, torsoLen);
  const tdir = { x: lean / tl, y: -torsoLen / tl };
  const shoulder = { x: hip.x + tdir.x * torsoLen, y: hip.y + tdir.y * torsoLen + breath * 0.8 };
  const head = { x: shoulder.x + tdir.x * 14, y: shoulder.y + tdir.y * 14 };

  // ---- 2. 脚的目标位置：地面姿态 ↔ 空中姿态 ----
  const ph = p.runPhase;
  const stride = 15 * speedN;
  const lift = 14 * speedN;

  const runA = { x: Math.cos(ph) * stride, y: -Math.max(0, Math.sin(ph)) * lift };
  const runB = { x: Math.cos(ph + Math.PI) * stride, y: -Math.max(0, Math.sin(ph + Math.PI)) * lift };
  const idleA = { x: 6, y: 0 };
  const idleB = { x: -6, y: 0 };
  const crouchA = { x: 12, y: 0 };
  const crouchB = { x: -11, y: 0 };

  const gA = lerp2(lerp2(idleA, runA, speedN), crouchA, crouch);
  const gB = lerp2(lerp2(idleB, runB, speedN), crouchB, crouch);

  // vy < 0 上升（收腿），vy > 0 下落（伸腿准备落地）
  const rise = clamp(p.vy / 650, -1, 1);
  const upK = (1 - rise) / 2;
  const airA = { x: lerp(17, 12, upK), y: lerp(-6, -21, upK) };
  const airB = { x: lerp(-15, -10, upK), y: lerp(-3, -15, upK) };

  const footA = lerp2(gA, airA, air);
  const footB = lerp2(gB, airB, air);

  // ---- 3. 四肢 IK ----
  const legLen = 21;
  const legA = solve2(hip, footA, legLen, legLen, 1, 0.25);
  const legB = solve2({ x: hip.x - 0.8, y: hip.y }, footB, legLen, legLen, 1, 0.25);

  // 瞄准方向换算到本地坐标（ctx 可能被水平镜像）
  const ax = Math.cos(p.aim) * facing;
  const ay = Math.sin(p.aim);
  const grip = { x: shoulder.x + ax * 21 + tdir.x * 2, y: shoulder.y + ay * 21 + 3 };
  const handFront = { x: grip.x + ax * 7.5, y: grip.y + ay * 7.5 };
  const handBack = { x: grip.x - ax * 1.5, y: grip.y - ay * 1.5 };
  const armLen = 15.5;
  const armFront = solve2({ x: shoulder.x, y: shoulder.y + 1.5 }, handFront, armLen, armLen, 0.35, 1);
  const armBack = solve2({ x: shoulder.x - 1.5, y: shoulder.y + 1.5 }, handBack, armLen, armLen, 0.1, 1);

  // ---- 4. 按前后层次绘制 ----
  // 后臂
  stroke(ctx, [{ x: shoulder.x - 1.5, y: shoulder.y + 1.5 }, armBack.j, armBack.e], 5.2, C.back);

  // 后腿 + 后脚
  stroke(ctx, [{ x: hip.x - 0.8, y: hip.y }, legB.j, legB.e], 6, C.back);
  stroke(ctx, [legB.e, { x: legB.e.x + 5.5, y: legB.e.y + 0.8 }], 5, C.back);

  // 躯干
  stroke(ctx, [hip, shoulder], 8, C.front);

  // 前腿 + 前脚
  stroke(ctx, [hip, legA.j, legA.e], 6.5, C.front);
  stroke(ctx, [legA.e, { x: legA.e.x + 6, y: legA.e.y + 0.8 }], 5.5, C.front);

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
    ctx.strokeStyle = i === 0 ? C.accent : C.accentDark;
    ctx.lineWidth = 3.2 - i * 0.5;
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.quadraticCurveTo(x1, y1, x2, y2);
    ctx.stroke();
  }

  // 头
  ctx.fillStyle = C.front;
  ctx.beginPath();
  ctx.arc(head.x, head.y, 9.5, 0, TAU);
  ctx.fill();

  // 眼睛（每 3.7 秒眨一次）
  const blinkPhase = time % 3.7;
  const eyeK = blinkPhase > 3.56 ? 0.15 : 1;
  ctx.fillStyle = C.eye;
  ctx.beginPath();
  ctx.ellipse(head.x + 3.6, head.y + 0.6, 1.5, 2.1 * eyeK, 0, 0, TAU);
  ctx.fill();

  // 红色头带
  ctx.strokeStyle = C.accent;
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(head.x - 8.4, head.y - 3.2);
  ctx.lineTo(head.x + 8.4, head.y - 3.2);
  ctx.stroke();

  // 枪（沿瞄准方向）
  ctx.save();
  ctx.translate(grip.x, grip.y);
  ctx.rotate(Math.atan2(ay, ax));
  ctx.fillStyle = C.gunBody;
  rr(ctx, -7, -4, 27, 8, 2.5); // 枪身
  ctx.fill();
  rr(ctx, 16, -2.4, 17, 4.8, 1.8); // 枪管
  ctx.fill();
  ctx.beginPath(); // 握把
  ctx.moveTo(-3, 3);
  ctx.lineTo(3.5, 3);
  ctx.lineTo(1.5, 11.5);
  ctx.lineTo(-4.5, 10.5);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = C.gunEdge; // 顶部描边
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(-5.5, -3.6);
  ctx.lineTo(18, -3.6);
  ctx.stroke();
  ctx.fillStyle = C.gunAccent; // 青色点缀
  rr(ctx, 2, -3.6, 8, 1.6, 0.8);
  ctx.fill();
  ctx.restore();

  // 前臂（压在枪身上，形成双手握持感）
  stroke(ctx, [{ x: shoulder.x, y: shoulder.y + 1.5 }, armFront.j, armFront.e], 5.6, C.front);

  ctx.restore();
}

// 枪口世界坐标（供之后发射子弹/联机同步使用）
export function getMuzzle(p) {
  const facing = p.facing >= 0 ? 1 : -1;
  const crouch = p.crouchT;
  const hipY = p.y + lerp(-40, -27, crouch);
  const torsoLen = lerp(29, 25, crouch);
  const shoulderY = hipY - torsoLen;
  const len = 21 + 32;
  return {
    x: p.x + Math.cos(p.aim) * len,
    y: shoulderY + Math.sin(p.aim) * len + 3,
  };
}
