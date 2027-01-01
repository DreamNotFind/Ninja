// 人机 AI：和本地玩家共用同一套 updatePlayer 物理与武器/弹药系统，只负责"产生输入"
// 目标在高处时用喷气背包强攻：走到一条直通目标高度的"净空起飞列"，一口气升到巡航高度，再平飞过去落到同一层；途中更高的平台/墙会自动抬高巡航高度越过
import { clamp, angleDiff } from '../core/math.js';
import { updatePlayer, getShoulderPoint, PHYS } from './player.js';
import { raycastSolids } from './combat.js';
import { shapeTopAt } from './geometry.js';
import { WEAPONS } from './weapons.js';
import { switchSlot } from './loadout.js';

const RISE_PER_ENERGY = 14; // 喷气上升每点能量大约能升多少 px（实际约 17，取值留余量）
const CLOSE_SWAP_DIST = 300; // 目标贴脸距离：任意主武器都会切副武器
const FAR_SWAP_DIST = 780; // 目标拉开到该距离以外：副武器切回主武器
const CRUISE_COST = 0.045; // 平飞巡航每 px 大约耗多少能量
const MAX_BUDGET = 96; // 一次起飞最多攒到这么多能量就出发
const ENERGY_LIMIT = 88; // 估算耗能超过它的起飞列直接不要（一罐能量不够）

// 人机实力档位（设置面板可调，对局中随时生效）：
// aimErr 瞄准抖动上限(rad)、turn 转枪速度(rad/s)、aggro 重生后的反应延迟(s)、
// burst 点射时长倍率、rest 歇火时长倍率、fire 单发节奏倍率、headChance 每轮瞄准瞄头的概率、
// dodge 身法闪避（读取来袭弹道，主动跳跃 / 下蹲 / 翻滚 / 喷气变向）
const MASTER_GUN = { aimErr: 0.045, turn: 8.8, aggro: 0.25, burst: 1.6, rest: 0.36, fire: 0.9, headChance: 0.4 };

export const BOT_SKILLS = [
  { id: 'easy', name: '简单', desc: '反应慢半拍，枪口抖得厉害，点射短、歇火久', aimErr: 0.255, turn: 2.8, aggro: 1.9, burst: 0.7, rest: 1.7, fire: 1.45, headChance: 0 },
  { id: 'normal', name: '普通', desc: '标准人机：中等枪法与反应，瞄躯干偶尔自然爆头', aimErr: 0.14, turn: 5.0, aggro: 1.0, burst: 1.0, rest: 1.0, fire: 1.0, headChance: 0 },
  { id: 'hard', name: '困难', desc: '转身更快、瞄准更稳、点射更久，开始有意识地瞄头', aimErr: 0.085, turn: 6.8, aggro: 0.55, burst: 1.32, rest: 0.62, fire: 0.95, headChance: 0.16 },
  { id: 'master', name: '大师', desc: '几乎不失误：瞄准极稳、歇火极短，经常瞄头', ...MASTER_GUN },
  {
    id: 'grandmaster', name: '宗师',
    desc: '枪法与大师完全相同；会读你的弹道，主动跳跃、下蹲、翻滚与喷气变向躲避射击',
    ...MASTER_GUN, dodge: true,
  },
];
const SKILL_BY_ID = new Map(BOT_SKILLS.map((s) => [s.id, s]));
export const DEFAULT_BOT_SKILL = 'normal';
// 非法 / 缺省都回退到「普通」
export function getBotSkill(id) {
  return SKILL_BY_ID.get(id) || SKILL_BY_ID.get(DEFAULT_BOT_SKILL);
}

export function createBotState(skillId = DEFAULT_BOT_SKILL) {
  const skill = getBotSkill(skillId);
  return {
    strafe: 1, // 横向走位方向
    strafeT: 0,
    jumpHold: 0, // 起跳后保持按住跳跃（W）的时间
    stuckT: 0, // 想走却走不动（判断卡住）
    flyT: 0, // 卡在墙/塔前时短暂喷气越过的时间
    aimErr: 0, // 当前瞄准误差
    aimErrT: 0,
    aimHead: false, // 本轮瞄准是否瞄头（困难 / 大师）
    burstT: 0, // 点射剩余时长
    restT: 0, // 点射间隔（歇火）
    firePulse: 0, // 半自动武器点射节流
    aggroT: skill.aggro, // 进场/重生后的反应时间，期间只走位不开枪
    swapCd: 0, // 切主/副武器的冷却
    assault: false, // 强攻中：目标在比自己高的位置，准备飞上去
    plan: null, // 强攻计划：{ x: 起飞列, baseY: 起飞高度, goalY: 目标层基准高度, cruiseY: 实际巡航高度, phase: 'walk'|'ascend'|'cruise'|'drop' }
    // 宗师身法闪避：读取来袭子弹，触发后短时间做一个闪避动作
    dodgeT: 0, // 当前闪避动作剩余时间
    dodgeKind: '', // 'jump' | 'prone' | 'roll' | 'jet' | 'move'
    dodgeDir: 0, // 闪避横向方向 -1 / 1
    dodgeStarted: false, // 本帧刚触发（翻滚首帧需要按住喷气 + 方向）
    dodgeCd: 0, // 两次闪避之间的冷却
  };
}

// 站在高处的平台上、目标在下方：往最近的平台边缘走，准备掉下去
function edgeDir(world, bot) {
  const s = bot.standingOn;
  if (!bot.onGround || !s || !bot.y) return 0;
  // 站在横贯整张地图的地面/大底板上没有"边缘"可走
  if (s.mat === 'ground' || (s.x <= 2 && s.x + s.w >= world.w - 2)) return 0;
  const leftD = bot.x - s.x;
  const rightD = s.x + s.w - bot.x;
  return leftD <= rightD ? -1 : 1;
}

// 地面上朝 dir 走一小段后是否还有落脚面（防止对枪走位时自己掉下平台）
function groundAhead(world, bot, dir, ahead = 46) {
  if (dir === 0) return true;
  const px = bot.x + dir * (bot.width / 2 + ahead);
  for (const s of world.solids) {
    const top = shapeTopAt(s, px);
    if (top !== null && Math.abs(top - bot.y) <= 6) return true;
  }
  return false;
}

// 同层对枪走位：想往 want 走时先看脚下，不行就换反方向，都不行就站住
function safeMove(world, bot, want) {
  if (want === 0 || !bot.onGround) return want;
  if (groundAhead(world, bot, want)) return want;
  const back = -want;
  if (groundAhead(world, bot, back)) return back;
  return 0;
}

// 平飞路径上的巡航高度：从 fromX 到 toX、脚底在 goalY 平飞时，若有更高的平台/墙挡在路径上，
// 就把巡航高度抬到越过它们为止（最终从上方落到目标所在的那一层）
function cruiseClearY(world, fromX, toX, goalY, half, height) {
  const a = Math.min(fromX, toX) - half;
  const b = Math.max(fromX, toX) + half;
  let y = goalY;
  for (let pass = 0; pass < 4; pass++) {
    let raised = false;
    for (const s of world.solids) {
      if (s.mat === 'ground') continue;
      if (s.x >= b || s.x + s.w <= a) continue; // 横向不沾边
      if (s.y >= y - 2) continue; // 顶面在脚底以下：从上方掠过
      if (s.y + s.h <= y - height - 6) continue; // 整个在头顶上方：从下方钻过
      y = s.y - 6;
      raised = true;
    }
    if (!raised) break;
  }
  return y;
}

// 规划强攻起飞点：在当前能走到的地方里，找一条从落脚面直通目标上方（含头顶高度）的净空竖列，
// 走路到它正下方 → 垂直升到巡航高度 → 平飞到目标正上方。成本 = 走路距离 + 0.6 × 平飞距离
// 一次喷气只有一罐能量，估算耗能超过上限的列直接淘汰
function findLaunch(world, bot, targetX, goalY) {
  const half = bot.width / 2;
  const fromY = bot.y;
  const fromX = bot.x;

  // 当前高度上挡路的墙（脚底以上、身体高度范围内）；含墙厚 + 身体半宽
  const walls = world.solids.filter(
    (s) => s.y < fromY - 6 && s.y + s.h > fromY - bot.height,
  );
  const walkBlocked = (x) => {
    const a = Math.min(fromX, x);
    const b = Math.max(fromX, x);
    for (const s of walls) {
      if (x >= s.x - half && x <= s.x + s.w + half) continue; // 起点/终点就在墙里不算
      if (s.x - half < b && s.x + s.w + half > a) return true;
    }
    return false;
  };

  let best = null;
  for (let x = 60; x <= world.w - 60; x += 8) {
    if (walkBlocked(x)) continue;

    // x 处的落脚面：不高于当前脚底的最高表面（踩在平台上就取平台顶；没有就跳过这一列）
    let surf = null;
    for (const s of world.solids) {
      if (x < s.x + half - 2 || x > s.x + s.w - half + 2) continue;
      const top = shapeTopAt(s, x);
      if (top === null || top > fromY + 2) continue;
      if (surf === null || top > surf) surf = top;
    }
    if (surf === null) continue;
    if (surf < goalY + 6) continue; // 已经和目标差不多高，不需要起飞

    // 这一列起飞、平飞到目标上方需要的巡航高度（途中有更高的平台/墙就抬升越过）
    const cruiseY = cruiseClearY(world, x, targetX, goalY, half, bot.height);
    const topY = cruiseY - bot.height - 6; // 升到巡航高度时头顶也要留出空间

    // 竖向净空：从头顶留白到落脚面之间不能有任何实体
    let clear = true;
    for (const s of world.solids) {
      if (x + half + 2 <= s.x || x - half - 2 >= s.x + s.w) continue;
      if (s.y + s.h <= topY || s.y >= surf) continue;
      clear = false;
      break;
    }
    if (!clear) continue;

    // 一罐能量够不够：垂直升高 + 平飞（保守估算，留余量）
    const need = (surf - cruiseY) / RISE_PER_ENERGY + Math.abs(x - targetX) * CRUISE_COST + 6;
    if (need > ENERGY_LIMIT) continue;

    const cost = Math.abs(x - fromX) + 0.6 * Math.abs(x - targetX) + (surf - goalY) * 0.03;
    if (!best || cost < best.cost) best = { x, baseY: surf, cruiseY, cost };
  }
  return best;
}

// 人机的瞄准点：默认躯干中段（站/蹲在脚底上方约 42% 身高处，趴姿在身体中段），不是头部——
// 配合 ±0.14 rad 的瞄准抖动，有约两成概率自然打到头（爆头），不会枪枪爆头；
// 困难 / 大师档位的一部分瞄准周期会刻意瞄头（head 为 true），伤害按爆头倍率放大
function aimPoint(p, head = false) {
  const pr = p.proneT || 0;
  const sx = p.x;
  const sy = p.y - p.height * 0.42;
  const px = p.x + (p.facing >= 0 ? 1 : -1) * 8;
  const py = p.y - 16;
  let x = sx + (px - sx) * pr;
  let y = sy + (py - sy) * pr;
  if (head) {
    // 头部在碰撞盒顶部（爆头区高度 = max(10, 0.3 × 身高)），取其中点
    const hh = Math.max(10, p.height * 0.3);
    y = p.y - p.height + hh * 0.5;
  }
  return { x, y };
}

// ---------- 宗师身法：预测并躲避来袭子弹 ----------

// 一颗子弹在短时间内是否会进入人机判定框（带少量余量，擦身而过也会触发闪避）
// 返回最早进入时间与进入点；被地形挡住 / 已经飞过 / 剩余射程不够则不算威胁
function incomingThreat(bot, b, solids) {
  if (!b || b.owner === bot.id) return null;
  const sp = Math.hypot(b.vx, b.vy);
  if (sp < 1) return null;
  const maxT = Math.min(0.5, b.life / sp);
  if (maxT <= 0) return null;
  const half = bot.width / 2 + (b.explode ? 24 : 8);
  const top = bot.y - bot.height - (b.explode ? 18 : 7);
  const bottom = bot.y + (b.explode ? 18 : 7);
  let tmin = 0;
  let tmax = maxT;
  if (Math.abs(b.vx) < 1e-6) {
    if (b.x < bot.x - half || b.x > bot.x + half) return null;
  } else {
    let t1 = (bot.x - half - b.x) / b.vx;
    let t2 = (bot.x + half - b.x) / b.vx;
    if (t1 > t2) [t1, t2] = [t2, t1];
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return null;
  }
  if (Math.abs(b.vy) < 1e-6) {
    if (b.y < top || b.y > bottom) return null;
  } else {
    let t1 = (top - b.y) / b.vy;
    let t2 = (bottom - b.y) / b.vy;
    if (t1 > t2) [t1, t2] = [t2, t1];
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return null;
  }
  if (tmin < 0 || tmax < 0) return null;
  const x = b.x + b.vx * tmin;
  const y = b.y + b.vy * tmin;
  if (raycastSolids(b.x, b.y, x, y, solids)) return null;
  return { b, t: tmin, x, y };
}

// 横向闪避选边：优先选脚下有落脚面、且不贴地图边界的一侧
function dodgeSide(world, bot, want, ahead = 80) {
  const ok = (d) => {
    const nx = bot.x + d * ahead;
    if (nx < 36 || nx > world.w - 36) return false;
    if (bot.onGround && !groundAhead(world, bot, d, 90)) return false;
    return true;
  };
  if (ok(want)) return want;
  if (ok(-want)) return -want;
  return want;
}

// 爆炸弹（火箭）：弹体本身或撞墙 / 到程后的爆心只要进入爆风范围就算威胁
function explosiveThreat(bot, b, solids) {
  const sp = Math.hypot(b.vx, b.vy);
  if (sp < 1) return null;
  const maxT = Math.min(0.8, b.life / sp);
  if (maxT <= 0) return null;
  const reach = (b.explode.radius || 100) + 12;
  const cx = bot.x;
  const cy = bot.y - bot.height / 2;

  const ex = b.x + b.vx * maxT;
  const ey = b.y + b.vy * maxT;
  const wall = raycastSolids(b.x, b.y, ex, ey, solids);
  const stopT = wall ? wall.t * maxT : maxT;
  const endX = wall ? wall.x : ex;
  const endY = wall ? wall.y : ey;

  // 飞行途中距离人机最近的点（相对人机当前速度做一点预判）
  const rvx = b.vx - bot.vx * 0.5;
  const rvy = b.vy - (bot.onGround ? 0 : bot.vy * 0.6);
  const rx = b.x - cx;
  const ry = b.y - cy;
  const vv = rvx * rvx + rvy * rvy;
  const tc = vv > 1 ? clamp(-(rx * rvx + ry * rvy) / vv, 0, stopT) : 0;
  const px = rx + rvx * tc;
  const py = ry + rvy * tc;
  const dMin = Math.hypot(px, py);
  const dEnd = Math.hypot(endX - cx, endY - cy);
  const hitEnd = dEnd < reach;
  const hitPath = dMin < reach;
  if (!hitEnd && !hitPath) return null;
  if (hitEnd && (!hitPath || stopT <= tc)) {
    if (stopT > 0.7) return null;
    return { b, t: stopT, x: endX, y: endY, blast: true };
  }
  if (tc > 0.7) return null;
  return { b, t: tc, x: b.x + b.vx * tc, y: b.y + b.vy * tc, blast: true };
}

// 找出最紧急的一颗敌方子弹，按弹道位置挑选闪避动作：
// 偏上（头 / 上胸）的横向子弹 → 下蹲 / 趴低；中下路 → 起跳或翻滚；竖直 / 斜向 → 横移或翻滚
function pickDodge(match, bot, target, world) {
  let best = null;
  for (const b of match.bullets) {
    if (match.mode === 'teams' && b.team && b.team === bot.team) continue;
    const th = b.explode ? explosiveThreat(bot, b, world.solids) : incomingThreat(bot, b, world.solids);
    if (th && (!best || th.t < best.t)) best = th;
  }
  if (!best) return null;
  const energy = bot.energy;
  const onGround = bot.onGround;
  const canRoll = bot.rollT <= 0 && energy >= PHYS.ROLL_COST + 1;
  if (best.blast) {
    // 爆风：水平飞来的火箭优先拔高 / 翻滚离开地面爆心；竖直落下的火箭则横向翻滚躲开
    const sp = Math.hypot(best.b.vx, best.b.vy) || 1;
    const flat = Math.abs(best.b.vy / sp) <= 0.72;
    let side = Math.abs(bot.x - best.x) > 6
      ? Math.sign(bot.x - best.x)
      : target && Math.abs(target.x - bot.x) > 16 ? Math.sign(bot.x - target.x) : (Math.random() < 0.5 ? -1 : 1);
    side = dodgeSide(world, bot, side);
    const rollSafe = !onGround || groundAhead(world, bot, side, 190);
    let kind;
    if (flat) {
      if (energy > 12) kind = 'jet';
      else if (onGround) kind = 'leap';
      else if (canRoll && rollSafe) kind = 'roll';
      else kind = 'move';
    } else if (canRoll && rollSafe) {
      kind = 'roll';
    } else if (energy > 12) {
      kind = 'jet';
    } else if (onGround) {
      kind = 'leap';
    } else {
      kind = 'move';
    }
    return { kind, dir: side, blast: true };
  }
  const { b, y: hitY } = best;
  const sp = Math.hypot(b.vx, b.vy) || 1;
  const uy = b.vy / sp;
  const cy = bot.y - bot.height / 2;

  // 横向选边：斜向 / 竖直子弹沿垂直弹道方向退开；水平子弹则偏向远离射手一侧
  let side = 0;
  if (Math.abs(uy) > 0.42) {
    const cross = (bot.x - b.x) * b.vy - (cy - b.y) * b.vx;
    side = Math.sign(cross || 1) * Math.sign(uy);
  } else if (target && Math.abs(target.x - bot.x) > 16) {
    side = Math.sign(bot.x - target.x);
  }
  if (!side) side = Math.random() < 0.5 ? -1 : 1;
  side = dodgeSide(world, bot, side);

  const rollSafe = !onGround || groundAhead(world, bot, side, 190);
  const steep = Math.abs(uy) > 0.72; // 以竖直下落为主：靠横向位移 / 翻滚躲开
  const upper = hitY < bot.y - bot.height * 0.56; // 弹道偏上：下蹲趴低比起跳更快

  let kind;
  if (steep) {
    kind = canRoll ? 'roll' : 'move';
  } else if (!onGround) {
    if (canRoll) kind = 'roll';
    else if (energy > 20) kind = 'jet';
    else return null;
  } else if (upper) {
    kind = 'prone';
  } else if (canRoll && rollSafe && Math.random() < 0.42) {
    kind = 'roll';
  } else if (energy > 26 && Math.random() < 0.22) {
    kind = 'jet';
  } else {
    kind = 'jump';
  }
  if (kind === 'roll' && !rollSafe) kind = onGround ? 'jump' : 'move';
  return { kind, dir: side };
}

// 选目标：最近的存活敌人（组队模式同队不算敌人）；所有敌人阵亡时退回最近的敌人（让“目标已阵亡”分支自然停火）
// 自由击杀单机只有主角一名敌人；多人 / 单机组队时人机也能在多目标之间切换（如队友被击倒后转打另一名敌人）
function pickBotTarget(match, bot) {
  let bestAlive = null;
  let bestAliveD = Infinity;
  let bestAny = null;
  let bestAnyD = Infinity;
  for (const p of match.players) {
    if (p === bot) continue;
    if (match.mode === 'teams' && bot.team && p.team === bot.team) continue;
    const d = Math.hypot(p.x - bot.x, p.y - bot.y);
    if (d < bestAnyD) {
      bestAnyD = d;
      bestAny = p;
    }
    if (p.alive && d < bestAliveD) {
      bestAliveD = d;
      bestAlive = p;
    }
  }
  return bestAlive || bestAny || match.local;
}

export function updateBot(match, bot, dt) {
  const ai = bot.ai;
  if (!bot.alive) {
    bot.trigger = false;
    bot.triggerPressed = false;
    return;
  }

  const world = match.world;
  const target = pickBotTarget(match, bot);
  const weapon = WEAPONS[bot.weapon];

  ai.strafeT -= dt;
  ai.aimErrT -= dt;
  ai.restT -= dt;
  ai.firePulse -= dt;
  ai.aggroT -= dt;
  ai.flyT = Math.max(0, ai.flyT - dt);

  // 每 0.18~0.4 秒换一次瞄准误差：枪法有抖动，玩家可以靠走位躲；抖动幅度与瞄头概率由人机实力决定
  const skill = getBotSkill(match.botSkill);
  if (ai.aimErrT <= 0) {
    ai.aimErr = (Math.random() * 2 - 1) * skill.aimErr;
    ai.aimHead = Math.random() < skill.headChance;
    ai.aimErrT = 0.18 + Math.random() * 0.22;
  }

  const bs = getShoulderPoint(bot);
  const ts = aimPoint(target, ai.aimHead); // 瞄躯干（或头），配合瞄准抖动偶尔自然打到头
  const dx = target.x - bot.x;
  const dy = target.y - bot.y;
  const dist = Math.hypot(ts.x - bs.x, ts.y - bs.y);
  const hasLos = target.alive && !raycastSolids(bs.x, bs.y, ts.x, ts.y, world.solids);

  // 瞄准：有视野时对准目标（叠加误差），没视野时朝目标方向转
  const wantAim = hasLos
    ? Math.atan2(ts.y - bs.y, ts.x - bs.x) + ai.aimErr
    : Math.atan2(dy, dx) + ai.aimErr * 0.5;
  const diff = angleDiff(wantAim, bot.aim);
  const maxTurn = skill.turn * dt;
  bot.aim += clamp(diff, -maxTurn, maxTurn);
  bot.facing = Math.cos(bot.aim) >= 0 ? 1 : -1;

  // ---- 走位 / 喷气决策 ----
  let move = 0;
  let jump = false;
  let jet = false;
  const absDx = Math.abs(dx);
  const dirX = Math.sign(dx) || 1;
  const targetHigher = target.y < bot.y - 46; // 目标明显更高：得飞上去
  const targetLower = target.y > bot.y + 90;
  const wantGo = absDx > 40;

  // 强攻状态：目标在高处时进入；落地到目标那一层、飞行途中目标换层、或目标阵亡才退出
  if (!target.alive) {
    ai.assault = false;
    ai.plan = null;
  }
  if (target.alive && targetHigher) ai.assault = true;
  if (ai.assault && bot.onGround && bot.y <= target.y + 10) {
    ai.assault = false;
    ai.plan = null;
  }

  if (ai.assault) {
    const goalY = target.y - 40; // 基准巡航高度：脚底比目标所在平面高 40px，落到目标那层
    let plan = ai.plan;

    // 落到了别的层、或目标换了高度：走路途中就重新规划，飞行途中先放弃（落地再重来）
    if (plan) {
      const goalMoved = Math.abs(plan.goalY - goalY) > 32;
      const landedWrong = bot.onGround && Math.abs(bot.y - plan.baseY) > 8;
      if (landedWrong || (goalMoved && plan.phase === 'walk')) {
        plan = null;
      } else if (goalMoved) {
        ai.assault = false;
        ai.plan = null;
      }
    }

    if (ai.assault && !plan) {
      if (targetLower) {
        // 目标已经掉到明显更低处：不飞了，交给下面的走位/下落逻辑
        ai.assault = false;
      } else {
        const found = findLaunch(world, bot, target.x, goalY);
        plan = found
          ? { x: found.x, baseY: found.baseY, goalY, cruiseY: found.cruiseY, phase: 'walk' }
          : null;
        ai.plan = plan;
      }
    }

    if (ai.assault && plan) {
      // 中途落回地面/起飞面（能量耗尽等）：回到起飞阶段，先在地面等能量回够
      if (bot.onGround && plan.phase !== 'walk' && bot.y > plan.cruiseY + 2) plan.phase = 'ascend';
      if (plan.phase === 'walk') {
        const dxp = plan.x - bot.x;
        if (bot.onGround && Math.abs(bot.y - plan.baseY) <= 6 && Math.abs(dxp) <= 6) {
          plan.phase = 'ascend';
        } else if (Math.abs(dxp) > 4) {
          move = Math.sign(dxp);
        }
      } else if (plan.phase === 'ascend') {
        const budget = Math.min(
          MAX_BUDGET,
          (plan.baseY - plan.cruiseY) / RISE_PER_ENERGY + 4 + Math.abs(target.x - plan.x) * CRUISE_COST + 6,
        );
        if (bot.y <= plan.cruiseY) {
          plan.phase = 'cruise';
        } else if (bot.onGround && bot.energy < budget) {
          // 在起飞点站着等能量回够（脚一旦离地就不再反悔，一口气升到巡航高度）
          move = 0;
        } else {
          // 对准起飞列并垂直上升（横向只做小修正）
          const dxp = plan.x - bot.x;
          move = Math.abs(dxp) > 3 ? Math.sign(dxp) : 0;
          jet = true;
          if (bot.onGround) jump = true;
        }
      } else if (plan.phase === 'cruise') {
        // 目标横向移动后路径上可能出现更高的障碍：巡航高度只升不降
        const needY = cruiseClearY(world, plan.x, target.x, plan.goalY, bot.width / 2, bot.height);
        if (needY < plan.cruiseY) plan.cruiseY = needY;

        const dxc = target.x - bot.x;
        const vDes = clamp(dxc * 4, -430, 430); // 接近目标时自动减速
        if (bot.y > plan.cruiseY + 2) {
          // 掉到巡航高度以下：先原地喷气升回去，别横飞撞到平台侧面
          const dxp = plan.x - bot.x;
          move = Math.abs(dxp) > 3 ? Math.sign(dxp) : 0;
          if (bot.energy > 0.5) jet = true;
        } else if (Math.abs(dxc) <= 12 && Math.abs(bot.vx) < 90) {
          // 已经悬停在目标正上方：转下落
          plan.phase = 'drop';
        } else {
          move = Math.abs(vDes - bot.vx) > 24 ? Math.sign(vDes - bot.vx) : 0;
          // 高度保持：低于巡航线、或下坠将要穿过巡航线时点火（靠冲量把脚底托在巡航线之上）
          if (bot.energy > 0.5 && (bot.y > plan.cruiseY || (bot.vy > 60 && bot.y > plan.cruiseY - 40))) jet = true;
        }
      } else if (plan.phase === 'drop') {
        const dxc = target.x - bot.x;
        if (bot.y >= plan.goalY - 4) {
          // 降到目标层高度：结束强攻，自然落到目标那层
          ai.assault = false;
          ai.plan = null;
          plan = null;
        } else {
          // 不喷气，只微调横向保持在目标正上方
          const vDes = clamp(dxc * 4, -200, 200);
          move = Math.abs(vDes - bot.vx) > 24 ? Math.sign(vDes - bot.vx) : 0;
        }
      }
    }

    if (ai.assault && !plan) {
      // 没有可用计划（找不到够能量的起飞列）：先朝目标方向走/落下去，落地后会重新规划
      move = dirX;
    }
  } else if (hasLos) {
    // 同一层且有视野：保持中距离左右横移对枪；近距走位时注意别自己掉下平台
    let want;
    if (dist > 600) want = dirX; // 离得远：直接走过去（走出平台边缘掉下去也没关系）
    else if (dist < 240) want = -dirX;
    else want = strafeDir(ai);
    move = dist > 600 ? want : safeMove(world, bot, want);
  } else if (targetLower) {
    // 目标在低处且没视野：站在高台上就直接走到最近的平台边缘掉下去；已经在地面就往目标走
    move = edgeDir(world, bot) || dirX;
  } else {
    // 同层但被挡住：绕过去
    move = wantGo ? dirX : strafeDir(ai);
  }

  // 卡住（想横向走却走不动）：能量够就喷气越过矮墙障碍，否则起跳试试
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

  // ---- 宗师身法：读取来袭弹道，主动闪避（跳跃 / 下蹲 / 翻滚 / 喷气变向）----
  let roll = false;
  let prone = false;
  if (skill.dodge) {
    ai.dodgeCd = Math.max(0, ai.dodgeCd - dt);
    if (ai.dodgeT <= 0 && ai.dodgeCd <= 0 && !ai.assault) {
      const pick = pickDodge(match, bot, target, world);
      if (pick) {
        ai.dodgeKind = pick.kind;
        ai.dodgeDir = pick.dir;
        ai.dodgeStarted = true;
        ai.dodgeT = pick.kind === 'prone' ? 0.42 : pick.kind === 'roll' ? (pick.blast ? 0.34 : 0.30) : pick.kind === 'jet' ? (pick.blast ? 0.30 : 0.2) : pick.kind === 'leap' ? 0.4 : pick.kind === 'jump' ? 0.28 : 0.22;
      }
    }
    if (ai.dodgeT > 0) {
      const started = ai.dodgeStarted;
      ai.dodgeStarted = false;
      const dir = ai.dodgeDir;
      if (ai.dodgeKind === 'jump' || ai.dodgeKind === 'leap') {
        move = dir;
        if (started && bot.onGround) jump = true;
        jet = false;
      } else if (ai.dodgeKind === 'jet') {
        if (started && bot.onGround) jump = true;
        move = dir;
        jet = bot.energy > 1;
      } else if (ai.dodgeKind === 'roll') {
        if (started && bot.rollT <= 0 && bot.energy >= PHYS.ROLL_COST) {
          move = dir;
          jet = true; // jet=true 会让 jumpHeld 为真，配合方向触发翻滚
          roll = true;
        } else {
          move = 0;
          jet = false;
        }
      } else if (ai.dodgeKind === 'prone') {
        prone = true;
        move = 0;
        jet = false;
        jump = false;
      } else {
        move = dir;
        jet = false;
      }
      ai.dodgeT = Math.max(0, ai.dodgeT - dt);
      if (ai.dodgeT <= 0) {
        ai.dodgeCd = ai.dodgeKind === 'roll' || ai.dodgeKind === 'jet' ? 0.3 : 0.1;
        ai.dodgeStarted = false;
      }
    }
  }

  // 主 / 副武器切换：任意主武器被贴脸时切副武器；副武器对枪时距离拉开切回主武器。
  // 换弹中或弹夹已空时不切枪：切枪会打断换弹，一旦把空槽留在背后就再也不会换弹了
  ai.swapCd -= dt;
  const needReload = bot.reloadT > 0 || bot.ammo <= 0;
  if (ai.swapCd <= 0 && target.alive && bot.slots && !needReload) {
    if (bot.slot === 'primary') {
      const sec = bot.slots.secondary;
      const secOk = sec && WEAPONS[sec.weapon] && sec.ammo > 0;
      if (secOk && hasLos && dist < CLOSE_SWAP_DIST && switchSlot(match, bot, 'secondary')) ai.swapCd = 1.1;
    } else if (hasLos && dist > FAR_SWAP_DIST && bot.slots.primary.ammo > 0) {
      if (switchSlot(match, bot, 'primary')) ai.swapCd = 1.1;
    }
  }

  // 开火：连发武器打点射（0.25~0.45s），然后歇 0.35~0.85s；单发武器按节奏点
  // 火箭筒贴脸不开火（避免自伤），交给上面的切枪逻辑换副武器
  bot.trigger = false;
  bot.triggerPressed = false;
  const curW = WEAPONS[bot.weapon];
  const explosiveUnsafe = !!curW.explode && dist < 300;
  const rangeOk = dist < Math.min(1100, curW.range * 0.95 + 120);
  const canShoot =
    hasLos && rangeOk && !explosiveUnsafe && ai.restT <= 0 && ai.aggroT <= 0 && bot.reloadT <= 0 && bot.ammo > 0;
  if (canShoot) {
    const aimOk = Math.abs(diff) < 0.2;
    if (weapon.auto) {
      if (ai.burstT <= 0) ai.burstT = (0.25 + Math.random() * 0.2) * skill.burst;
      if (aimOk) {
        bot.trigger = true;
        ai.burstT -= dt;
      }
      if (ai.burstT <= 0) {
        ai.restT = (0.35 + Math.random() * 0.5) * skill.rest;
        ai.burstT = 0;
      }
    } else if (aimOk && ai.firePulse <= 0) {
      bot.triggerPressed = true;
      ai.firePulse = (weapon.interval + 0.08) * skill.fire;
    }
  }

  // 起跳保持 0.3 秒，保证跳到完整高度；宗师闪避起跳只轻点一下（约 60px 高），快速落地保持机动
  const dodgeHop = ai.dodgeT > 0 && ai.dodgeKind === 'jump';
  if (bot.onGround && jump && ai.jumpHold <= 0) ai.jumpHold = dodgeHop ? 0.05 : 0.3;
  const jumpHeld = jet || ai.jumpHold > 0;
  if (ai.jumpHold > 0) ai.jumpHold -= dt;

  updatePlayer(
    bot,
    {
      left: move < 0,
      right: move > 0,
      jumpHeld,
      jumpPressed: jump && bot.onGround,
      roll, // 平时不翻滚（W + 方向 + 喷气会触发翻滚，破坏悬停 / 爬升精度）；仅宗师闪避时使用
      crouch: false,
      prone, // 仅宗师闪避偏上弹道时趴低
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
