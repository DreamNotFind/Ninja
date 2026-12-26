// 人机 AI：和本地玩家共用同一套 updatePlayer 物理与武器系统，只负责"产生输入"
import { clamp, angleDiff } from '../core/math.js';
import { updatePlayer, getShoulderPoint } from './player.js';
import { raycastSolids } from './combat.js';
import { WEAPONS } from './weapons.js';

export function createBotState() {
  return {
    strafe: 1, // 横向走位方向
    strafeT: 0,
    jumpCd: 0, // 主动起跳冷却
    jumpHold: 0, // 需要保持按住跳跃的时间（避免矮跳）
    stuckT: 0, // 想走却走不动的持续时间（判断卡墙）
    aimErr: 0, // 当前瞄准误差
    aimErrT: 0,
    burstT: 0, // 点射剩余时长
    restT: 0, // 点射间隔（歇火）
    firePulse: 0, // 半自动武器点射节流
    aggroT: 1.0, // 进场/重生后的反应时间，期间只走位不开枪
  };
}

// 头顶 240px 内最近的单向平台顶面 y（没有则返回 null）
function overheadPlatTop(world, p) {
  let top = null;
  for (const s of world.solids) {
    if (s.kind !== 'plat') continue;
    if (p.x < s.x || p.x > s.x + s.w) continue;
    const dy = p.y - s.y;
    if (dy > 20 && dy < 240 && (top === null || s.y < top)) top = s.y;
  }
  return top;
}

// 从当前位置起跳能不能接近高处的目标：目标必须在头顶平台"之上或正好站在平台上"，
// 否则起跳只会落到平台顶上、和目标隔着平台板互相打不到（比如目标在平台正下方的地面）。
function canJumpUp(world, bot, target) {
  const top = overheadPlatTop(world, bot);
  return top === null || target.y <= top + 2;
}

export function updateBot(match, bot, dt) {
  const ai = bot.ai;
  if (!bot.alive) {
    bot.trigger = false;
    bot.triggerPressed = false;
    return;
  }

  const world = match.world;
  const target = match.local;
  const weapon = WEAPONS[bot.weapon];

  ai.strafeT -= dt;
  ai.jumpCd -= dt;
  ai.aimErrT -= dt;
  ai.restT -= dt;
  ai.firePulse -= dt;
  ai.aggroT -= dt;

  // 每 0.18~0.4 秒换一次瞄准误差：枪法有抖动，玩家可以靠走位躲
  if (ai.aimErrT <= 0) {
    ai.aimErr = (Math.random() * 2 - 1) * 0.14;
    ai.aimErrT = 0.18 + Math.random() * 0.22;
  }

  const bs = getShoulderPoint(bot);
  const ts = getShoulderPoint(target);
  const dx = target.x - bot.x;
  const dy = target.y - bot.y;
  const dist = Math.hypot(ts.x - bs.x, ts.y - bs.y);
  const hasLos = target.alive && !raycastSolids(bs.x, bs.y, ts.x, ts.y, world.solids);

  // 瞄准：有视野时对准目标（叠加误差），没视野时朝目标方向转
  const wantAim = hasLos
    ? Math.atan2(ts.y - bs.y, ts.x - bs.x) + ai.aimErr
    : Math.atan2(dy, dx) + ai.aimErr * 0.5;
  const diff = angleDiff(wantAim, bot.aim);
  const maxTurn = 5.0 * dt;
  bot.aim += clamp(diff, -maxTurn, maxTurn);
  bot.facing = Math.cos(bot.aim) >= 0 ? 1 : -1;

  // 走位决策
  let move = 0;
  let jump = false;
  let crouch = false;
  const absDx = Math.abs(dx);
  const dirX = Math.sign(dx) || 1;
  const overheadTop = overheadPlatTop(world, bot); // null 表示头顶没有单向平台
  const mayJumpUp = overheadTop === null || target.y <= overheadTop + 2;

  if (hasLos) {
    if (dist > 600) move = dirX; // 太远：靠近
    else if (dist < 260) move = -dirX; // 太近：拉开
    else {
      // 中距离：左右横移
      if (ai.strafeT <= 0) {
        ai.strafe = Math.random() < 0.5 ? -1 : 1;
        ai.strafeT = 0.35 + Math.random() * 0.6;
      }
      move = ai.strafe;
    }
    // 目标在高处且就在附近：起跳上平台（可能落到中间平台，再继续往上）
    if (target.y < bot.y - 90 && absDx < 190 && mayJumpUp && ai.jumpCd <= 0.7) {
      jump = true;
      ai.jumpCd = 1.0;
    }
    // 偶尔主动蹦一下（头顶无平台时）
    if (ai.jumpCd <= 0 && overheadTop === null && Math.random() < 0.012) {
      jump = true;
      ai.jumpCd = 1.4 + Math.random() * 1.5;
    }
  } else {
    // 没视野
    if (absDx > 50) {
      move = dirX;
      if (target.y < bot.y - 80 && absDx < 220 && mayJumpUp) jump = true;
      if (bot.onGround && Math.random() < 0.02 && overheadTop === null) jump = true;
    } else if (bot.onGround && bot.standingOn && bot.standingOn.kind === 'plat') {
      // 站在目标头顶的单向平台上被挡住：蹲跳下穿，回到目标那一层
      crouch = true;
      jump = true;
    } else {
      // 其他被地形挡住的情况：横向走开重新找角度
      if (ai.strafeT <= 0) {
        ai.strafe = Math.random() < 0.5 ? -1 : 1;
        ai.strafeT = 0.4 + Math.random() * 0.4;
      }
      move = ai.strafe;
    }
  }

  // 卡在障碍物前（持续想走却走不动）：起跳尝试翻越
  if (move !== 0 && Math.abs(bot.vx) < 25 && bot.onGround) ai.stuckT += dt;
  else ai.stuckT = 0;
  if (ai.stuckT > 0.15 && ai.jumpCd <= 0 && mayJumpUp) {
    jump = true;
    ai.jumpCd = 0.7;
    ai.stuckT = 0;
  }

  // 开火：连发武器打点射（0.25~0.45s），然后歇 0.35~0.85s；单发武器按节奏点
  bot.trigger = false;
  bot.triggerPressed = false;
  if (hasLos && dist < 1100 && ai.restT <= 0 && ai.aggroT <= 0) {
    const aimOk = Math.abs(diff) < 0.2;
    if (weapon.auto) {
      if (ai.burstT <= 0) ai.burstT = 0.25 + Math.random() * 0.2;
      if (aimOk) {
        bot.trigger = true;
        ai.burstT -= dt;
      }
      if (ai.burstT <= 0) {
        ai.restT = 0.35 + Math.random() * 0.5;
        ai.burstT = 0;
      }
    } else if (aimOk && ai.firePulse <= 0) {
      bot.triggerPressed = true;
      ai.firePulse = weapon.interval + 0.06;
    }
  }

  // 跳跃保持 0.3 秒，保证跳到完整高度；蹲跳下穿不保持
  if (bot.onGround && jump && !crouch) ai.jumpHold = 0.3;
  const jumpHeld = ai.jumpHold > 0 || (jump && !crouch);
  if (ai.jumpHold > 0) ai.jumpHold -= dt;

  updatePlayer(
    bot,
    { left: move < 0, right: move > 0, jumpHeld, jumpPressed: jump, crouch },
    dt,
    world,
  );
}
