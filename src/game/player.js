import { clamp, clamp01, lerp, moveToward, damp } from '../core/math.js';

// 火柴人模型缩放：绘制、碰撞盒高度、肩部/枪口坐标都以它为准
export const NINJA_SCALE = 0.78;

// 未缩放模型尺寸（本地坐标，脚底为 0）：站立总高约 92，蹲姿约 76
const MODEL = {
  hipStand: -40,
  hipCrouch: -27,
  torsoStand: 29,
  torsoCrouch: 25,
  shoulderToMuzzle: 21 + 34,
};

// 手感参数（单位：像素、秒）
export const PHYS = {
  GRAVITY: 2400,
  MOVE_SPEED: 420,
  CROUCH_SPEED: 140,
  JUMP_V: -1050, // 起跳初速，最高跳约 229px
  JUMP_CUT: -300, // 提前松开跳跃键时的最小上升速度（矮跳）
  MAX_FALL: 1500,
  ACCEL_GROUND: 5200,
  ACCEL_AIR: 3000,
  FRICTION_GROUND: 4800,
  FRICTION_AIR: 400,
  COYOTE: 0.1, // 离开平台后的宽容起跳时间
  JUMP_BUFFER: 0.12, // 落地前的预输入时间
  STAND_H: Math.round(92 * NINJA_SCALE), // 72
  CROUCH_H: Math.round(60 * NINJA_SCALE), // 47 → 实取 47，略低于蹲姿视觉高度
  WIDTH: 20,
  BOUND_MARGIN: 26,
};

export function createPlayer(x, y) {
  return {
    x,
    y, // 脚底中心
    vx: 0,
    vy: 0,
    width: PHYS.WIDTH,
    height: PHYS.STAND_H,
    onGround: true,
    standingOn: null,
    aim: -Math.PI / 2, // 瞄准角（弧度），0 为水平向右
    facing: 1, // 1 朝右，-1 朝左
    crouchT: 0, // 0 站立 -> 1 全蹲
    airBlend: 0, // 0 着地姿态 -> 1 空中姿态
    runPhase: 0, // 跑步动画相位
    coyote: 0,
    jumpBuffer: 0,
    dropTimer: 0, // 下穿单向平台的忽略计时
    jumpHeld: false,
  };
}

// 肩部世界坐标（瞄准射线起点、子弹起点基准）。与 stickman.js 的模型参数保持一致。
export function getShoulderPoint(p) {
  const hipY = p.y + lerp(MODEL.hipStand, MODEL.hipCrouch, p.crouchT) * NINJA_SCALE;
  const torsoLen = lerp(MODEL.torsoStand, MODEL.torsoCrouch, p.crouchT) * NINJA_SCALE;
  return { x: p.x, y: hipY - torsoLen };
}

// 枪口世界坐标（子弹出生点）
export function getMuzzle(p) {
  const s = getShoulderPoint(p);
  const reach = MODEL.shoulderToMuzzle * NINJA_SCALE;
  return {
    x: s.x + Math.cos(p.aim) * reach,
    y: s.y + Math.sin(p.aim) * reach + 3 * NINJA_SCALE,
  };
}

// 用鼠标的世界坐标更新瞄准方向：身体朝鼠标一侧
export function updateAim(p, mouseWorld) {
  const s = getShoulderPoint(p);
  p.aim = Math.atan2(mouseWorld.y - s.y, mouseWorld.x - s.x);
  p.facing = Math.cos(p.aim) >= 0 ? 1 : -1;
}

// 每帧推进玩家物理。
// ctl: { left, right, jumpHeld, jumpPressed, crouch }
// 注意：这里不读鼠标/键盘原始状态，方便之后替换成网络输入包。
export function updatePlayer(p, ctl, dt, world) {
  const P = PHYS;

  // ---- 状态计时 ----
  if (p.onGround) p.coyote = P.COYOTE;
  else p.coyote = Math.max(0, p.coyote - dt);
  p.airBlend += ((p.onGround ? 0 : 1) - p.airBlend) * damp(14, dt);
  p.dropTimer = Math.max(0, p.dropTimer - dt);

  // ---- 下蹲：只在地面生效，碰撞盒高度平滑变化 ----
  const wantCrouch = !!ctl.crouch && p.onGround;
  const targetH = wantCrouch ? P.CROUCH_H : P.STAND_H;
  p.height += clamp(targetH - p.height, -360 * dt, 360 * dt);
  p.crouchT = clamp01((P.STAND_H - p.height) / (P.STAND_H - P.CROUCH_H));

  // ---- 水平移动 ----
  const wish = (ctl.right ? 1 : 0) - (ctl.left ? 1 : 0);
  const maxSpeed = wantCrouch ? P.CROUCH_SPEED : P.MOVE_SPEED;
  let rate;
  if (p.onGround) {
    if (wish !== 0) {
      const turning = Math.sign(p.vx) !== wish && Math.abs(p.vx) > 40;
      rate = turning ? P.ACCEL_GROUND * 1.35 : P.ACCEL_GROUND;
    } else {
      rate = P.FRICTION_GROUND;
    }
  } else {
    rate = wish !== 0 ? P.ACCEL_AIR : P.FRICTION_AIR;
  }
  p.vx = moveToward(p.vx, wish * maxSpeed, rate * dt);

  // ---- 跳跃 ----
  if (ctl.jumpPressed) p.jumpBuffer = P.JUMP_BUFFER;
  else p.jumpBuffer = Math.max(0, p.jumpBuffer - dt);

  if (p.jumpBuffer > 0 && p.coyote > 0) {
    const onOneWay = p.standingOn && p.standingOn.kind === 'plat';
    if (wantCrouch && onOneWay) {
      // 蹲在单向平台上按跳：向下穿过去
      p.dropTimer = 0.22;
      p.onGround = false;
      p.coyote = 0;
      p.jumpBuffer = 0;
      p.y += 2;
    } else {
      p.vy = P.JUMP_V;
      p.onGround = false;
      p.coyote = 0;
      p.jumpBuffer = 0;
      p.standingOn = null;
    }
  }
  // 松开跳跃键 -> 矮跳
  if (!ctl.jumpHeld && p.vy < P.JUMP_CUT) p.vy = P.JUMP_CUT;
  p.vy = Math.min(p.vy + P.GRAVITY * dt, P.MAX_FALL);

  // ---- 碰撞：先 X 后 Y，分轴处理 ----
  const half = P.WIDTH / 2;

  // X 轴：只和实体碰撞（单向平台横向不阻挡）
  p.x += p.vx * dt;
  {
    const top = p.y - p.height;
    for (const s of world.solids) {
      if (s.kind === 'plat') continue;
      const overlap = p.x + half > s.x && p.x - half < s.x + s.w && p.y > s.y && top < s.y + s.h;
      if (!overlap) continue;
      const fromLeft = p.vx > 0 || (p.vx === 0 && p.x < s.x + s.w / 2);
      p.x = fromLeft ? s.x - half : s.x + s.w + half;
      p.vx = 0;
    }
  }

  // 世界左右边界
  const minX = half + P.BOUND_MARGIN;
  const maxX = world.w - half - P.BOUND_MARGIN;
  if (p.x < minX) { p.x = minX; if (p.vx < 0) p.vx = 0; }
  if (p.x > maxX) { p.x = maxX; if (p.vx > 0) p.vx = 0; }

  // Y 轴
  const prevBottom = p.y;
  p.y += p.vy * dt;
  p.onGround = false;
  p.standingOn = null;
  for (const s of world.solids) {
    if (p.x + half <= s.x || p.x - half >= s.x + s.w) continue;

    if (s.kind === 'plat') {
      // 单向平台：下落中、上一帧还在平台面之上、且没有处于下穿状态才踩住
      if (p.vy < 0 || p.dropTimer > 0) continue;
      if (prevBottom <= s.y + 0.6 && p.y >= s.y) {
        p.y = s.y;
        p.vy = 0;
        p.onGround = true;
        p.standingOn = s;
      }
      continue;
    }

    // 实体：检查竖直方向是否真的重叠
    const top = p.y - p.height;
    if (p.y <= s.y || top >= s.y + s.h) continue;
    if (p.vy >= 0 && prevBottom <= s.y + 0.6) {
      p.y = s.y;
      p.vy = 0;
      p.onGround = true;
      p.standingOn = s;
    } else if (p.vy < 0) {
      // 撞头
      p.y = s.y + s.h + p.height;
      p.vy = 0;
    }
  }

  // 掉出世界兜底回出生点
  if (p.y > world.h + 200) {
    p.x = world.spawn.x;
    p.y = world.spawn.y;
    p.vx = 0;
    p.vy = 0;
  }

  // 跑步动画相位：只在地面且确实在移动时推进
  if (p.onGround && Math.abs(p.vx) > 24) {
    p.runPhase += dt * (4 + Math.abs(p.vx) * 0.03);
  }

  p.jumpHeld = !!ctl.jumpHeld;
  return p;
}
