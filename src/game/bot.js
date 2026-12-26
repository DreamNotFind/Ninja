// 人机 AI：和本地玩家共用同一套 updatePlayer 物理与武器/弹药系统，只负责"产生输入"
// v0.3：板子变为实体后，纵向靠喷气背包飞行；目标在高处且头顶被板子挡住时先横向绕出
import { clamp, angleDiff } from '../core/math.js';
import { updatePlayer, getShoulderPoint } from './player.js';
import { raycastSolids } from './combat.js';
import { WEAPONS } from './weapons.js';

const CEIL_SCAN = 380; // 向上探测头顶挡板的高度

export function createBotState() {
  return {
    strafe: 1, // 横向走位方向
    strafeT: 0,
    jumpHold: 0, // 起跳后保持按住跳跃（W）的时间
    stuckT: 0, // 想走却走不动（判断卡住）
    flyT: 0, // 卡在墙/塔前时短暂喷气越过的时间
    aimErr: 0, // 当前瞄准误差
    aimErrT: 0,
    burstT: 0, // 点射剩余时长
    restT: 0, // 点射间隔（歇火）
    firePulse: 0, // 半自动武器点射节流
    aggroT: 1.0, // 进场/重生后的反应时间，期间只走位不开枪
  };
}

// 头顶最近的挡板（板子/箱子底）：向上飞会被它顶住。
// 返回 { dir: 往哪边横向绕(+1右/-1左), dist: 需要移动的距离 }，没有挡板返回 null。
function ceilingBlock(world, p) {
  const top = p.y - p.height;
  const half = p.width / 2 + 8;
  let best = null;
  for (const s of world.solids) {
    if (s.kind === 'ground') continue;
    if (s.y >= p.y - 4) continue; // 顶面在脚下（正踩着或更低）：不算头顶挡板
    const bottom = s.y + s.h;
    if (bottom > top + 2 || bottom < top - CEIL_SCAN) continue; // 要完全在头顶上方、且在探测范围内
    if (p.x + half <= s.x || p.x - half >= s.x + s.w) continue;
    if (!best || bottom < best.bottom) best = { s, bottom };
  }
  if (!best) return null;
  const s = best.s;
  const dir = p.x <= s.x + s.w / 2 ? -1 : 1;
  const edge = dir < 0 ? s.x : s.x + s.w;
  return { dir, dist: Math.abs(p.x - edge) + half + 12 };
}

// 站在高处的平台上、目标在下方：往最近的平台边缘走，准备掉下去
function edgeDir(bot) {
  const s = bot.standingOn;
  if (!bot.onGround || !s || bot.y >= 1180) return 0;
  const leftD = bot.x - s.x;
  const rightD = s.x + s.w - bot.x;
  return leftD <= rightD ? -1 : 1;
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

  // ---- 走位 / 喷气决策 ----
  let move = 0;
  let jump = false;
  let jet = false;
  const absDx = Math.abs(dx);
  const dirX = Math.sign(dx) || 1;
  const targetHigher = target.y < bot.y - 70;
  const targetLower = target.y > bot.y + 90;
  const block = targetHigher ? ceilingBlock(world, bot) : null;
  const canFly = bot.energy > 9;
  const wantGo = absDx > 40;

  if (targetHigher) {
    if (block) {
      // 被头顶板子挡住：先横着绕到板子边缘外，再继续飞
      move = block.dir;
    } else {
      if (dist > 620 || !hasLos) move = dirX;
      else if (dist < 240) move = -dirX;
      else move = strafeDir(ai);
      if (canFly) {
        jet = true;
        if (bot.onGround) jump = true;
      }
    }
  } else if (hasLos) {
    // 同一层且有视野：保持中距离左右横移对枪
    if (dist > 600) move = dirX;
    else if (dist < 240) move = -dirX;
    else move = strafeDir(ai);
  } else if (targetLower) {
    // 目标在低处且没视野：朝目标走；同列时走到脚下平台边缘掉下去
    move = wantGo ? dirX : edgeDir(bot);
  } else {
    // 同层但被挡：绕过去
    move = wantGo ? dirX : strafeDir(ai);
  }

  // 卡住（想横向走却走不动）：能量够就喷气越过矮墙/塔楼，否则起跳试试
  ai.flyT = Math.max(0, ai.flyT - dt);
  if (move !== 0 && Math.abs(bot.vx) < 22 && bot.onGround) ai.stuckT += dt;
  else ai.stuckT = 0;
  if (ai.stuckT > 0.2) {
    ai.stuckT = 0;
    if (!jet) {
      if (bot.energy > 12) {
        ai.flyT = 0.9;
      } else {
        jump = true;
        ai.jumpHold = 0.28;
      }
    }
  }
  if (ai.flyT > 0) {
    if (bot.energy > 1) jet = true;
    else ai.flyT = 0;
  }

  // 喷气时自动进入翻滚（W + A/D 同时按，一次喷气一次）——只在有方向输入时触发
  // 开火：连发武器打点射（0.25~0.45s），然后歇 0.35~0.85s；单发武器按节奏点
  bot.trigger = false;
  bot.triggerPressed = false;
  const canShoot = hasLos && dist < 1100 && ai.restT <= 0 && ai.aggroT <= 0 && bot.reloadT <= 0 && bot.ammo > 0;
  if (canShoot) {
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
      ai.firePulse = weapon.interval + 0.08;
    }
  }

  // 起跳保持 0.3 秒，保证跳到完整高度
  if (bot.onGround && jump && ai.jumpHold <= 0) ai.jumpHold = 0.3;
  const jumpHeld = jet || ai.jumpHold > 0;
  if (ai.jumpHold > 0) ai.jumpHold -= dt;

  updatePlayer(
    bot,
    {
      left: move < 0,
      right: move > 0,
      jumpHeld,
      jumpPressed: jump && bot.onGround,
      crouch: false,
      prone: false,
      jet,
    },
    dt,
    world,
  );
}

function strafeDir(ai) {
  if (ai.strafeT <= 0) {
    ai.strafe = Math.random() < 0.5 ? -1 : 1;
    ai.strafeT = 0.35 + Math.random() * 0.6;
  }
  return ai.strafe;
}
