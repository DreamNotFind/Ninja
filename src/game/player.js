import { clamp, lerp, moveToward, damp } from '../core/math.js';
import { WEAPONS } from './weapons.js';
import { solidIntersectsBox, solidBounds } from './geometry.js';

// 火柴人模型缩放：绘制、碰撞盒高度、肩部/枪口坐标都以它为准
export const NINJA_SCALE = 0.78;

// 未缩放模型尺寸（本地坐标，脚底为 0；趴姿本地 +x 为朝向）
const MODEL = {
  hipStand: -40,
  hipCrouch: -27,
  torsoStand: 29,
  torsoCrouch: 25,
  shoulderToGrip: 21, // 握把相对肩部沿瞄准方向的距离（未缩放）
  proneShoulder: { x: 11, y: -15.5 },
};

// 手感参数（单位：像素、秒）
export const PHYS = {
  GRAVITY: 2400,
  MOVE_SPEED: 420,
  CROUCH_SPEED: 140,
  PRONE_SPEED: 95, // 趴着地面爬行速度
  JUMP_V: -1050, // 起跳初速，最高跳约 229px
  JUMP_CUT: -300, // 提前松开跳跃键时的最小上升速度（矮跳）
  MAX_FALL: 1500,
  ACCEL_GROUND: 5200,
  ACCEL_AIR: 3000,
  FRICTION_GROUND: 4800,
  FRICTION_AIR: 400,
  COYOTE: 0.1, // 离开地面后的宽容起跳时间
  JUMP_BUFFER: 0.12, // 落地前的预输入时间
  MAX_SLOPE: 0.75, // 可直接走上去的最大坡度（tan≈37°，约 37° 以内的缓坡；更陡的坡仍会挡人）
  STAND_H: Math.round(92 * NINJA_SCALE), // 72
  CROUCH_H: Math.round(60 * NINJA_SCALE), // 47
  PRONE_H: Math.round(38 * NINJA_SCALE), // 30
  WIDTH: 20,
  BOUND_MARGIN: 26,
  TOP_MARGIN: 10, // 头顶不能飞出世界顶部

  // ---- 喷气背包 / 能量 ----
  ENERGY_MAX: 100,
  JET_DRAIN: 30, // 喷射时每秒消耗
  JET_REGEN: 26, // 每秒自动回复
  JET_REGEN_DELAY: 0.35, // 停止喷射后多久开始回复
  JET_UP_SPEED: 520, // 上升最高速度
  JET_UP_ACCEL: 5200, // 向上加速（起手不拖沓）
  JET_MOVE_SPEED: 440, // 喷气时横向最高速度
  JET_MOVE_ACCEL: 3400,
  JET_AIR_DRAG: 1.5, // 喷气时松开方向键的横向阻尼（每秒）
  JET_PRONE_SPEED: 650, // 趴姿喷气前飞速度
  JET_PRONE_UP: 95, // 趴姿喷气时略微上浮的速度
  JET_PRONE_ACCEL: 5600,
  // ---- 翻滚：喷气中同时按 W + A/D，一次喷气只能用一次 ----
  ROLL_SPEED: 820,
  ROLL_TIME: 0.28,
  ROLL_COST: 16,
  ROLL_UP: 0.36, // 翻滚方向上扬比例（相对横向）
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
    crouchK: 0, // 主动下蹲意愿 0..1
    crouchT: 0, // 实际蹲姿权重 0..1（趴下时会被压到 0）
    proneT: 0, // 趴姿权重 0..1
    forcedLow: false, // 头顶空间不足被压着：想站也站不起来
    airBlend: 0, // 0 着地姿态 -> 1 空中姿态
    runPhase: 0, // 跑步动画相位（前进递增、后退递减）
    crouchMove: 0, // 蹲走动画权重 0..1（速度平滑，停步后回落为静态蹲姿）
    coyote: 0,
    jumpBuffer: 0,
    jumpHeld: false,
    // 喷气
    energy: PHYS.ENERGY_MAX,
    energyIdle: 0, // 距上次喷射的时间（用于回能延迟）
    jetting: false,
    jetPower: 0, // 视觉火焰强度 0..1（平滑）
    jetWX: 0, // 推力方向（世界空间，供火焰/粒子用）
    jetWY: 1,
    // 翻滚
    rollT: 0, // 剩余翻滚时间
    rollUsed: false, // 本次喷气是否已用过翻滚
    rollDirX: 0,
    rollDirY: 0,
    // 冰系减速状态（被冰冻枪命中）
    slowT: 0, // 剩余减速时间
    slowAmt: 0, // 减速比例 0..1
    // 燃烧状态（被喷火器火焰命中 / 踩到地面火团）：每 1 秒造成 1 点伤害
    burnT: 0, // 剩余燃烧时间
    burnTick: 0, // 距下一次燃烧结算的倒计时
    burnBy: 0, // 施加燃烧的玩家 id（阵亡归属）
  };
}

// 肩部世界坐标（瞄准射线起点、子弹起点基准）。与 stickman.js 的模型参数保持一致。
export function getShoulderPoint(p) {
  const pr = p.proneT || 0;
  // 站/蹲：髋部 + 躯干
  const hipY = p.y + lerp(MODEL.hipStand, MODEL.hipCrouch, p.crouchT) * NINJA_SCALE;
  const torsoLen = lerp(MODEL.torsoStand, MODEL.torsoCrouch, p.crouchT) * NINJA_SCALE;
  const standX = p.x;
  const standY = hipY - torsoLen;
  // 趴：肩部在身体前侧贴近地面
  const proneX = p.x + p.facing * MODEL.proneShoulder.x * NINJA_SCALE;
  const proneY = p.y + MODEL.proneShoulder.y * NINJA_SCALE;
  return { x: lerp(standX, proneX, pr), y: lerp(standY, proneY, pr) };
}

// 枪口世界坐标（子弹出生点），枪口长度随武器模型变化
export function getMuzzle(p) {
  const s = getShoulderPoint(p);
  const w = WEAPONS[p.weapon] || WEAPONS[0];
  const reach = (MODEL.shoulderToGrip + w.muzzle) * NINJA_SCALE;
  return {
    x: s.x + Math.cos(p.aim) * reach,
    y: s.y + Math.sin(p.aim) * reach + w.muzzleY * NINJA_SCALE,
  };
}

// 用鼠标的世界坐标更新瞄准方向：身体朝鼠标一侧
export function updateAim(p, mouseWorld) {
  const s = getShoulderPoint(p);
  p.aim = Math.atan2(mouseWorld.y - s.y, mouseWorld.x - s.x);
  p.facing = Math.cos(p.aim) >= 0 ? 1 : -1;
}

// 头部命中区：碰撞盒顶部这一截算头部（站立约 22px，蹲约 14px，趴约 10px）；子弹落点在此区间内即爆头
export const HEAD_ZONE_RATIO = 0.3;
export function headZone(p) {
  const top = p.y - p.height;
  return { top, bottom: top + Math.max(10, p.height * HEAD_ZONE_RATIO) };
}

// 头顶净空：脚底到上方最近实体底面的可用高度（无遮挡返回脚底到世界顶的距离，至少给到趴姿高度）
// 对任意形状通用：在 [0, maxRoom] 上二分"以当前脚底为底、高度为 h 的盒子是否顶到实体"
// 用于起立检测：趴/蹲着在板子下面时，空间不够就强制保持低姿态，不会顶进板子被挤到侧面
export function ceilingRoom(p, world) {
  const half = p.width / 2;
  const maxRoom = Math.max(PHYS.PRONE_H, p.y - PHYS.TOP_MARGIN);
  const hitsAt = (h) => {
    if (h <= 0.5) return false;
    const topY = p.y - h;
    for (const s of world.solids) {
      const b = solidBounds(s);
      if (p.x + half <= b.x || p.x - half >= b.x + b.w) continue;
      if (p.y <= b.y || topY >= b.y + b.h) continue;
      if (solidIntersectsBox(s, p.x - half, topY, p.x + half, p.y)) return true;
    }
    return false;
  };
  if (!hitsAt(maxRoom)) return maxRoom;
  let lo = 0.5;
  let hi = maxRoom;
  for (let i = 0; i < 16; i++) {
    const mid = (lo + hi) / 2;
    if (hitsAt(mid)) hi = mid;
    else lo = mid;
  }
  return Math.max(PHYS.PRONE_H, lo);
}

// 每帧推进玩家物理。
// ctl: { left, right, jumpHeld, jumpPressed, crouch, prone, jet }
// 注意：这里不读鼠标/键盘原始状态，方便之后替换成网络输入包。
export function updatePlayer(p, ctl, dt, world) {
  const P = PHYS;

  // ---- 状态计时 ----
  if (p.onGround) p.coyote = P.COYOTE;
  else p.coyote = Math.max(0, p.coyote - dt);
  p.airBlend += ((p.onGround ? 0 : 1) - p.airBlend) * damp(14, dt);
  p.rollT = Math.max(0, p.rollT - dt);
  if (!ctl.jet) p.rollUsed = false; // 松开右键结束这次喷气，下次可再翻滚
  // 减速状态（冰冻枪）：逐渐恢复
  if (p.slowT > 0) {
    p.slowT = Math.max(0, p.slowT - dt);
    if (p.slowT === 0) p.slowAmt = 0;
  }
  const slowK = 1 - (p.slowT > 0 ? p.slowAmt || 0 : 0);
  const labK = p.lab ? (p.lab.speed || 1) : 1; // 单人修改器移速倍率（联机 / 人机无 lab）

  // ---- 姿态：趴 > 蹲 > 站；起立/起身前先检测头顶空间，不够就继续趴/蹲 ----
  const room = ceilingRoom(p, world);
  const forcedProne = room < P.CROUCH_H - 0.5; // 连蹲都蹲不下：只能趴着
  const forcedCrouch = !forcedProne && room < P.STAND_H - 0.5; // 站不起来但能蹲
  const wantProne = !!ctl.prone;
  const wantCrouch = !!ctl.crouch && p.onGround;
  const effProne = wantProne || forcedProne;
  const effCrouch = !effProne && (wantCrouch || forcedCrouch);
  p.proneT = moveToward(p.proneT, effProne ? 1 : 0, dt * 8);
  p.crouchK = moveToward(p.crouchK, effCrouch ? 1 : 0, dt * 9);
  p.crouchT = p.crouchK * (1 - p.proneT);
  p.forcedLow = forcedProne || forcedCrouch; // 供 HUD/调试：被头顶空间压着站不起来
  const poseH = effProne ? P.PRONE_H : effCrouch ? P.CROUCH_H : P.STAND_H;
  const targetH = Math.min(poseH, room); // 碰撞盒高度绝不超过头顶净空
  p.height = moveToward(p.height, targetH, 400 * dt);

  const wish = (ctl.right ? 1 : 0) - (ctl.left ? 1 : 0);
  const jumpHeld = !!ctl.jumpHeld;
  const jetHeld = !!ctl.jet;

  // ---- 跳跃 ----
  if (ctl.jumpPressed) p.jumpBuffer = P.JUMP_BUFFER;
  else p.jumpBuffer = Math.max(0, p.jumpBuffer - dt);

  if (p.jumpBuffer > 0 && p.coyote > 0) {
    p.vy = P.JUMP_V * (p.lab ? (p.lab.jump || 1) : 1); // 单人修改器跳跃初速倍率
    p.onGround = false;
    p.coyote = 0;
    p.jumpBuffer = 0;
    p.standingOn = null;
  }
  if (!jumpHeld && p.vy < P.JUMP_CUT) p.vy = P.JUMP_CUT; // 矮跳

  // ---- 喷气背包 / 翻滚 ----
  const canJet = jetHeld && p.energy > 0.5 && p.rollT <= 0;
  let jetting = false;
  let skipGravity = false;

  // 翻滚：喷气中同时按 W + A/D（一次喷气只能触发一次）；人机传 roll:false 关闭，便于稳定悬停
  if (ctl.roll !== false && jetHeld && !p.rollUsed && jumpHeld && wish !== 0 && p.rollT <= 0 && p.energy >= P.ROLL_COST) {
    const len = Math.hypot(wish, P.ROLL_UP);
    p.rollDirX = wish / len;
    p.rollDirY = -P.ROLL_UP / len;
    p.rollT = P.ROLL_TIME;
    p.rollUsed = true;
    p.energy = Math.max(0, p.energy - P.ROLL_COST);
    p.energyIdle = 0;
    p.vx = p.rollDirX * P.ROLL_SPEED;
    p.vy = p.rollDirY * P.ROLL_SPEED;
    p.onGround = false;
    p.standingOn = null;
  }

  if (p.rollT > 0) {
    // 翻滚冲刺：速度随时间衰减、方向锁定、不受重力
    const k = 0.55 + 0.45 * (p.rollT / P.ROLL_TIME);
    p.vx = p.rollDirX * P.ROLL_SPEED * k;
    p.vy = p.rollDirY * P.ROLL_SPEED * k;
    skipGravity = true;
  } else if (canJet && effProne) {
    // 趴姿喷气：沿朝向（或按下的左右方向）主要往前飞，略带一点向上
    const dir = wish !== 0 ? wish : p.facing;
    p.vx = moveToward(p.vx, dir * P.JET_PRONE_SPEED * slowK, P.JET_PRONE_ACCEL * dt);
    p.vy = moveToward(p.vy, -P.JET_PRONE_UP, P.JET_PRONE_ACCEL * dt);
    p.jetWX = dir;
    p.jetWY = 0.12;
    jetting = true;
    skipGravity = true;
  } else if (canJet && (jumpHeld || wish !== 0)) {
    // 常规喷气：W 向上、A/D 左右
    if (jumpHeld) {
      // 起跳初速更快，喷气会把它平滑收到稳定上升速度
      p.vy = moveToward(p.vy, -P.JET_UP_SPEED, P.JET_UP_ACCEL * dt);
      skipGravity = true;
    }
    if (wish !== 0) {
      p.vx = moveToward(p.vx, wish * P.JET_MOVE_SPEED * slowK, P.JET_MOVE_ACCEL * dt);
    } else if (!p.onGround) {
      p.vx *= Math.exp(-P.JET_AIR_DRAG * dt);
    }
    if (jumpHeld && wish !== 0) {
      const len = Math.hypot(wish, 1);
      p.jetWX = wish / len;
      p.jetWY = -1 / len;
    } else if (jumpHeld) {
      p.jetWX = 0;
      p.jetWY = -1;
    } else {
      p.jetWX = wish;
      p.jetWY = 0;
    }
    jetting = true;
  }

  // 能量：喷射消耗；停喷片刻后自动回复
  if (jetting) {
    p.energy = Math.max(0, p.energy - P.JET_DRAIN * dt);
    p.energyIdle = 0;
  } else {
    p.energyIdle += dt;
    if (p.energyIdle > P.JET_REGEN_DELAY) p.energy = Math.min(P.ENERGY_MAX, p.energy + P.JET_REGEN * dt);
  }
  p.jetting = jetting;
  p.jetPower += ((jetting ? 1 : 0) - p.jetPower) * damp(16, dt);

  // ---- 常规水平移动（没被喷气/翻滚接管时） ----
  const horizontalHandled = p.rollT > 0 || (canJet && (effProne || wish !== 0));
  if (!horizontalHandled) {
    const maxSpeed = (effProne ? P.PRONE_SPEED : effCrouch ? P.CROUCH_SPEED : P.MOVE_SPEED) * slowK * labK;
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
  }

  // ---- 重力 ----
  if (!skipGravity) p.vy = Math.min(p.vy + P.GRAVITY * dt, P.MAX_FALL);

  // ---- 碰撞：先 X 后 Y，分轴处理；支持矩形/椭圆/多边形任意形状，四面都不能穿透 ----
  // 缓坡：着地左右移动时允许小步抬升并自动贴回坡面（坡度超过 MAX_SLOPE 的陡坡依然会被挡住）
  const half = P.WIDTH / 2;
  const wasGrounded = p.onGround;
  const dx = p.vx * dt;
  const xres = movePlayerX(p, world, dx, wasGrounded && p.vy >= 0);

  // 世界左右边界
  const minX = half + P.BOUND_MARGIN;
  const maxX = world.w - half - P.BOUND_MARGIN;
  if (p.x < minX) { p.x = minX; if (p.vx < 0) p.vx = 0; }
  if (p.x > maxX) { p.x = maxX; if (p.vx > 0) p.vx = 0; }

  // Y 轴：刚刚在地面上水平移动过（含爬坡）时，先向下探一小段贴地：
  // 上坡时落回台阶面、下坡时贴住坡面，避免在坡上一步一悬空。
  let snapped = false;
  if (wasGrounded && p.vy >= 0 && xres.moved) {
    const maxDrop = xres.lift + Math.abs(dx) * P.MAX_SLOPE + 2;
    const hit = probeLanding(p, world, maxDrop);
    if (hit) {
      p.y = hit.y;
      p.vy = 0;
      p.onGround = true;
      p.standingOn = hit.solid;
      snapped = true;
    }
  }
  if (!snapped) {
    p.onGround = false;
    p.standingOn = null;
    movePlayerY(p, world, p.vy * dt);
  }

  // 世界顶部边界：头不能飞出地图
  const topMargin = P.TOP_MARGIN;
  if (p.y - p.height < topMargin) {
    p.y = topMargin + p.height;
    if (p.vy < 0) p.vy = 0;
  }

  // 掉出世界兜底回出生点（组队时回自己队伍的重生点）
  if (p.y > world.h + 200) {
    const home = (p.team && world.teamSpawns && world.teamSpawns[p.team] && world.teamSpawns[p.team][0]) || world.spawn;
    p.x = home.x;
    p.y = home.y;
    p.vx = 0;
    p.vy = 0;
  }

  // 跑步动画相位：只在地面且确实在移动时推进。
  // 推进方向按"移动方向相对朝向"的符号：前进（与面向同向）相位递增、后退递减，
  // 这样配合抬脚相位始终是"抬起的脚向前摆、落地的脚相对身体向后蹬"。
  if (p.onGround && Math.abs(p.vx) > 24) {
    const dir = p.vx * p.facing >= 0 ? 1 : -1;
    p.runPhase += dir * dt * (4 + Math.abs(p.vx) * 0.03);
  }
  // 蹲走动画权重：按蹲行速度平滑，起步/停步时脚不会瞬间跳位
  const crouchMoveTarget = p.onGround ? clamp(Math.abs(p.vx) / P.CROUCH_SPEED, 0, 1) : 0;
  p.crouchMove += (crouchMoveTarget - p.crouchMove) * damp(12, dt);

  p.jumpHeld = jumpHeld;
  return p;
}

// ---------- 通用形状碰撞（矩形 / 椭圆 / 多边形） ----------

// 脚底在 footY、水平中心在 x 的碰撞盒是否与任一实体重叠（通用形状）
function blockedAt(p, world, half, x, footY) {
  const top = footY - p.height;
  if (footY - top <= 0) return false;
  for (const s of world.solids) {
    const b = solidBounds(s);
    if (x + half <= b.x || x - half >= b.x + b.w) continue;
    if (footY <= b.y || top >= b.y + b.h) continue;
    if (solidIntersectsBox(s, x - half, top, x + half, footY)) return true;
  }
  return false;
}

// 在 footY 下方 probe 处支撑玩家的实体（用于落地后记录 standingOn）
function supportAt(p, world, half, footY) {
  const probeY = footY + 0.08;
  const top = probeY - p.height;
  for (const s of world.solids) {
    const b = solidBounds(s);
    if (p.x + half <= b.x || p.x - half >= b.x + b.w) continue;
    if (probeY <= b.y || top >= b.y + b.h) continue;
    if (solidIntersectsBox(s, p.x - half, top, p.x + half, probeY)) return s;
  }
  return null;
}

// 当前位置在 footY 处重叠的第一个实体（极少见：出生点/改图后被压进实体）
function firstOverlap(p, world, half, footY) {
  const top = footY - p.height;
  for (const s of world.solids) {
    const b = solidBounds(s);
    if (p.x + half <= b.x || p.x - half >= b.x + b.w) continue;
    if (footY <= b.y || top >= b.y + b.h) continue;
    if (solidIntersectsBox(s, p.x - half, top, p.x + half, footY)) return s;
  }
  return null;
}

// 向下探测 maxDrop 内最近的地面：小步下落，碰到实体后在最后一步内二分找落脚点
function probeLanding(p, world, maxDrop) {
  if (!(maxDrop > 0)) return null;
  const half = p.width / 2;
  if (blockedAt(p, world, half, p.x, p.y)) return null;
  const steps = Math.max(1, Math.ceil(maxDrop / 4));
  const step = maxDrop / steps;
  let prev = p.y;
  for (let i = 1; i <= steps; i++) {
    const y = p.y + step * i;
    if (blockedAt(p, world, half, p.x, y)) {
      let lo = 0;
      let hi = step;
      for (let k = 0; k < 12; k++) {
        const mid = (lo + hi) / 2;
        if (blockedAt(p, world, half, p.x, prev + mid)) hi = mid;
        else lo = mid;
      }
      const landY = prev + lo;
      return { y: landY, solid: supportAt(p, world, half, landY) };
    }
    prev = y;
  }
  return null;
}

// 横向扫掠：位移拆成 ≤8px 的小步，每步先测终点是否重叠，重叠则在 [起点, 终点] 上二分找最远的无碰撞位置。
// canStep 为真（着地且没在上升）时，若被缓坡挡住会尝试抬升最多 step*MAX_SLOPE 绕过；
// 抬升量随水平距离线性限制，所以缓坡（≤37° 左右）能走上去，45° 及更陡的坡/墙仍然挡住。
function movePlayerX(p, world, dx, canStep) {
  if (dx === 0) return { moved: false, lifted: false, lift: 0 };
  const half = p.width / 2;
  const steps = Math.max(1, Math.ceil(Math.abs(dx) / 8));
  const step = dx / steps;
  let liftTotal = 0;
  let anyMoved = false;
  for (let i = 0; i < steps; i++) {
    const x0 = p.x;
    const x1 = x0 + step;
    if (!blockedAt(p, world, half, x1, p.y)) {
      p.x = x1;
      anyMoved = true;
      continue;
    }
    if (blockedAt(p, world, half, x0, p.y)) {
      // 已在实体内（极少见，如出生点被改图压住）：按包围盒方向推出
      const s = firstOverlap(p, world, half, p.y);
      if (s) {
        const fromLeft = step > 0 || p.x < s.x + s.w / 2;
        p.x = fromLeft ? s.x - half : s.x + s.w + half;
      }
      p.vx = 0;
      return { moved: anyMoved, lifted: liftTotal > 0, lift: liftTotal };
    }
    if (canStep) {
      const budget = Math.abs(step) * PHYS.MAX_SLOPE + 0.3;
      const topRoom = p.y - p.height - PHYS.TOP_MARGIN - 0.02;
      const maxLift = Math.min(budget, topRoom);
      if (maxLift > 0 && !blockedAt(p, world, half, x1, p.y - maxLift)) {
        // 二分最小抬升量：lo 会撞，hi 不撞
        let lo = 0;
        let hi = maxLift;
        for (let k = 0; k < 12; k++) {
          const mid = (lo + hi) / 2;
          if (blockedAt(p, world, half, x1, p.y - mid)) lo = mid;
          else hi = mid;
        }
        p.x = x1;
        p.y -= hi;
        liftTotal += hi;
        anyMoved = true;
        continue;
      }
    }
    let lo = 0;
    let hi = 1;
    for (let k = 0; k < 12; k++) {
      const mid = (lo + hi) / 2;
      if (blockedAt(p, world, half, x0 + step * mid, p.y)) hi = mid;
      else lo = mid;
    }
    p.x = x0 + step * lo;
    p.vx = 0;
    return { moved: anyMoved || lo > 0, lifted: liftTotal > 0, lift: liftTotal };
  }
  return { moved: anyMoved, lifted: liftTotal > 0, lift: liftTotal };
}

// 纵向扫掠：下落接触为落地（设置 onGround / standingOn），上升接触为撞头
function movePlayerY(p, world, dy) {
  if (dy === 0) return;
  const half = p.width / 2;
  const steps = Math.max(1, Math.ceil(Math.abs(dy) / 8));
  const step = dy / steps;
  for (let i = 0; i < steps; i++) {
    const y0 = p.y;
    const y1 = y0 + step;
    if (!blockedAt(p, world, half, p.x, y1)) {
      p.y = y1;
      continue;
    }
    if (blockedAt(p, world, half, p.x, y0)) {
      // 已嵌入实体：向上/向下就近推出
      let best = null;
      for (const s of world.solids) {
        const b = solidBounds(s);
        if (p.x + half <= b.x || p.x - half >= b.x + b.w) continue;
        if (y0 <= b.y || y0 - p.height >= b.y + b.h) continue;
        if (!solidIntersectsBox(s, p.x - half, y0 - p.height, p.x + half, y0)) continue;
        const up = b.y;
        const down = b.y + b.h + p.height;
        const cand = Math.abs(y0 - up) <= Math.abs(down - y0)
          ? { y: up, s, ground: true }
          : { y: down, s, ground: false };
        if (!best || Math.abs(cand.y - y0) < Math.abs(best.y - y0)) best = cand;
      }
      if (best) {
        p.y = best.y;
        p.onGround = best.ground;
        p.standingOn = best.ground ? best.s : null;
      }
      p.vy = 0;
      return;
    }
    let lo = 0;
    let hi = 1;
    for (let k = 0; k < 12; k++) {
      const mid = (lo + hi) / 2;
      if (blockedAt(p, world, half, p.x, y0 + step * mid)) hi = mid;
      else lo = mid;
    }
    const hy = y0 + step * lo;
    p.y = hy;
    p.vy = 0;
    if (step > 0) {
      // 下落接触：记录踩在哪个实体上
      const s = supportAt(p, world, half, hy);
      if (s) {
        p.onGround = true;
        p.standingOn = s;
      }
    }
    return;
  }
}
