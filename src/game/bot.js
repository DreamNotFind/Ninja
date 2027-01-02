// 人机 AI：和本地玩家共用同一套 updatePlayer 物理与武器/弹药系统，只负责"产生输入"
// 目标在高处时用喷气背包强攻：走到一条直通目标高度的"净空起飞列"，一口气升到巡航高度，再平飞过去落到同一层；途中更高的平台/墙会自动抬高巡航高度越过
import { clamp, angleDiff } from '../core/math.js';
import { updatePlayer, getShoulderPoint, PHYS } from './player.js';
import { raycastSolids } from './combat.js';
import { shapeTopAt, solidIntersectsBox } from './geometry.js';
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
    farChase: false, // 视野内距离过远：持续追击（带滞回）
    nearBack: false, // 视野内距离过近：持续后撤（带滞回）
    bandHold: 0, // 距离带状态切换后的保持时间（防抖：目标贴近 / 换人瞬间距离跨过阈值不立刻反向）
    jumpHold: 0, // 起跳后保持按住跳跃（W）的时间
    stuckT: 0, // 想走却走不动（判断卡住）
    stuckCd: 0, // 两次脱困尝试之间的冷却（避免贴着过不去的墙反复跳/喷）
    blockAge: 0, // 最近一次「撞上过不去的墙」的记忆时间
    blockCount: 0, // 连续撞墙次数：两次以上改为原地停一会儿，不再来回撞墙抽搐
    giveUpT: 0, // 认定前方过不去后原地等待的时间
    flyT: 0, // 卡在矮墙前时短暂喷气越过的时间
    flyDir: 0, // 脱困喷气时保持的横向方向
    flyStall: 0, // 喷气上升被顶住（撞天花板）的累计时间
    detourT: 0, // 无法翻越障碍时反向绕路的时间
    detourDir: 0,
    climb: null, // 喷气翻越障碍计划：{ dir, startX, x, baseY, clearY, horizon, needEnergy, phase:'walk'|'rise'|'over', t }
    climbFail: 0, // 连续翻越失败次数（同一段墙最多试两次，避免反复起跳）
    jumpFail: 0, // 连续按满跳尝试却仍卡住的次数（超过后改试翻越 / 绕路）
    jumpFailT: 0, // 满跳失败计数有效时间
    edgeSide: 0, // 最近发现是缺口的那一侧（+1 / -1）
    edgeT: 0, // 缺口侧记忆时间
    approach: 0, // 无视野时的对齐走位方向（带滞回，对齐后归零站住）
    approachT: 0, // 反向对齐的持续时间（目标在正上方左右乱窜时，方向要稳住 0.4s 才改向，避免逐帧翻向）
    losT: 0, // 视野保持时间（过滤视线在障碍边缘一帧有一帧无的闪烁）
    dropDir: 0, // 目标在低处时的固定下落方向（选定后保持，落到更低一层再重算，避免每帧改向）
    dropY: 0, // 选择 dropDir 时的脚底高度
    narrowT: 0, // 窄平台站立时间（两侧都很快到缺口：站定对枪，别在平台两端来回弹）
    narrowY: 0, // 进入窄平台站立时的脚底高度（换层 / 掉落后解除）
    flipAge: 9, // 距上次在平台边缘折返的时间
    edgeSeek: false, // 目标在正上方被隔住：正在沿本层走到边缘换层
    seekDir: 0, // 寻边方向（选定后一直走到换层 / 进入强攻）
    seekTid: null, // 开始寻边时的目标 id（换了目标重新评估方向）
    seekY: 0, // 开始寻边时的脚底高度（换层后重新评估）
    walkDir: 1, // 目标横向方向的滞回：|dx| > 30 才更新，避免目标在正上 / 正下方时 dx 符号逐帧翻转
    aimErr: 0, // 当前瞄准误差
    aimErrT: 0,
    aimHead: false, // 本轮瞄准是否瞄头（困难 / 大师）
    burstT: 0, // 点射剩余时长
    restT: 0, // 点射间隔（歇火）
    firePulse: 0, // 半自动武器点射节流
    aggroT: skill.aggro, // 进场/重生后的反应时间，期间只走位不开枪
    swapCd: 0, // 切主/副武器的冷却
    // 寻敌：目标带粘性（不会因为两个敌人距离接近而每帧来回切换），并优先有视野的敌人
    targetId: null,
    target: null,
    pickT: 0,
    higherT: 0, // 目标持续处于明显更高处的时间（过滤目标跳跃造成的闪烁）
    assault: false, // 强攻中：目标在比自己高的位置，准备飞上去
    assaultCd: 0, // 强攻失败/结束后的冷却，避免立刻重开
    planCd: 0, // 重新规划起飞列的冷却
    plan: null, // 强攻计划：{ x: 起飞列, baseY: 起飞高度, goalY: 目标层基准高度, cruiseY: 实际巡航高度, phase: 'walk'|'ascend'|'cruise'|'drop' }
    // 宗师身法闪避：读取来袭子弹，触发后短时间做一个闪避动作
    dodgeT: 0, // 当前闪避动作剩余时间
    dodgeKind: '', // 'jump' | 'prone' | 'roll' | 'jet' | 'move'
    dodgeDir: 0, // 闪避横向方向 -1 / 1
    dodgeStarted: false, // 本帧刚触发（翻滚首帧需要按住喷气 + 方向）
    dodgeCd: 0, // 两次闪避之间的冷却
  };
}

// ---------- 地形探测 ----------

// 矩形区域是否碰到任意实体
function boxBlocked(world, x0, y0, x1, y1) {
  for (const s of world.solids) if (solidIntersectsBox(s, x0, y0, x1, y1)) return true;
  return false;
}

// 在 x 处找「脚底附近」的支撑面：只接受与参考高度 yRef 相差不超过 tol 的顶面，取最高（y 最小）的一个。
// 用来沿着同层平台 / 缓坡连续行走；遇到缺口（无表面）或台阶 / 墙（高差超过 tol）就停下。
function surfaceStep(world, x, yRef, tol = 8.5) {
  let best = null;
  for (const s of world.solids) {
    let top;
    if (s.shape && s.shape !== 'rect') top = shapeTopAt(s, x);
    else if (s.rot) top = shapeTopAt(s, x);
    else {
      if (x < s.x || x > s.x + s.w) continue;
      top = s.y;
    }
    if (top === null || top === undefined) continue;
    if (top < yRef - tol || top > yRef + tol) continue;
    if (best === null || top < best) best = top; // 取最高（y 最小）的支撑面
  }
  return best;
}

// 头顶还有多少净空（从头顶向上探测，遇到实体的距离，最多 max）
function freeAbove(world, bot, max = 420) {
  // 探测宽度比碰撞盒略窄：贴着墙 / 柱站立时，侧边的墙不应该被当成「头顶天花板」
  const half = Math.max(4, bot.width / 2 - 3);
  const headY = bot.y - bot.height;
  for (let d = 0; d < max; d += 10) {
    if (boxBlocked(world, bot.x - half, headY - d - 10, bot.x + half, headY - d)) return d;
  }
  return max;
}

// 前方（dir 方向）挡住去路的障碍高度：从脚底往上连续被实体占住的高度（> max 表示很高/没有）。
// 注意要从脚底往上逐层累加，不能找到第一层被挡就返回——那样任何一面高墙都会被误判成 14px 的矮台阶
function wallAhead(world, bot, dir, max = 1000) {
  const px = bot.x + dir * (bot.width / 2 + 6);
  let top = 0;
  // 4px 一薄层从脚底往上连续探测（步长太大时会把障碍高度高估十几像素，压低可翻越高度判断）
  for (let h = 0; h < max; h += 4) {
    if (!boxBlocked(world, px - 5, bot.y - h - 4, px + 5, bot.y - h)) break;
    top = h + 4;
  }
  return top;
}

// 站在高处的平台上、目标在下方：往**这片连续平台**最近的真正边缘走，准备掉下去。
// 注意不能只看 standingOn：地图上相邻的两块同高实体（镜像拼接、连续铺装）接缝处会误判成「边缘」，
// 人机站在接缝左右两边来回走就是之前组队模式里抽搐的来源——这里沿同层表面一路扫到尽头再判断边缘。
function edgeDir(world, bot) {
  if (!bot.onGround) return 0;
  const half = bot.width / 2;
  const minX = half + 1;
  const maxX = world.w - half - 1;
  if (minX >= maxX) return 0;
  // 向左扫
  let x = bot.x;
  let y = bot.y;
  while (x > minX) {
    const nx = Math.max(minX, x - 12);
    const t = surfaceStep(world, nx, y);
    if (t === null) break;
    x = nx; y = t;
  }
  const L = x;
  const leftEdge = L > minX + 1;
  // 向右扫
  x = bot.x; y = bot.y;
  while (x < maxX) {
    const nx = Math.min(maxX, x + 12);
    const t = surfaceStep(world, nx, y);
    if (t === null) break;
    x = nx; y = t;
  }
  const R = x;
  const rightEdge = R < maxX - 1;
  if (leftEdge && !rightEdge) return -1;
  if (rightEdge && !leftEdge) return 1;
  if (!leftEdge && !rightEdge) return 0; // 横贯整张地图的大地面：没有边缘可掉
  return bot.x - L <= R - bot.x ? -1 : 1;
}

// 地面上朝 dir 走一小段后是否还有落脚面（防止对枪走位时自己掉下平台）
// 容差随距离放大到缓坡范围（≤0.7 × 距离）：在斜坡 / 坡道上不会把坡面误判成缺口而不敢迈步
function groundAhead(world, bot, dir, ahead = 46) {
  if (dir === 0) return true;
  const px = bot.x + dir * (bot.width / 2 + ahead);
  const d = Math.abs(px - bot.x);
  return surfaceStep(world, px, bot.y, 6 + d * 0.7) !== null;
}

// 假设人机站在 (x, footY) 时，肩部到目标瞄准点是否还有视线（走位时用来避免把自己挪出视野）
function losFrom(world, x, footY, ts) {
  return !raycastSolids(x, footY - 54, ts.x, ts.y, world.solids);
}

// 空中 / 悬停时朝目标列做横向修正：把期望速度取为目标位置的比例项（dx × 5，封顶 maxV），
// 只在速度误差超过死区时推方向。避免靠近目标列时用 ±1 满推 → 以 ±300 的速度在目标两侧来回甩（折返抽搐）
function hoverMove(bot, targetX, maxV = 300) {
  const dx = targetX - bot.x;
  if (Math.abs(dx) <= 3) return Math.abs(bot.vx) > 30 ? -Math.sign(bot.vx) : 0; // 已对准：刹住残余速度
  if (Math.abs(bot.vx) < 25) return Math.sign(dx); // 几乎静止：先推起来，保证能收敛而不是卡在死区边
  const vDes = clamp(dx * 5, -maxV, maxV);
  const dv = vDes - bot.vx;
  if (Math.abs(dv) <= 25) return 0;
  return Math.sign(dv);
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

// 翻越障碍时的巡航高度：从 fromX 到 toX 的横向通道上，身体（高度 height）若会撞到实体就抬到它上方（只升不降，留 3px 余量）。
// 与 cruiseClearY 不同：头顶刚好擦着天花板时允许从下方钻过去（贴着矮天花板下的矮墙飞越）
function climbClearY(world, fromX, toX, y0, half, height) {
  const a = Math.min(fromX, toX) - half - 2;
  const b = Math.max(fromX, toX) + half + 2;
  let y = y0;
  for (let pass = 0; pass < 5; pass++) {
    let raised = false;
    for (const s of world.solids) {
      if (s.mat === 'ground') continue;
      if (s.x >= b || s.x + s.w <= a) continue;
      if (s.y >= y - 2) continue; // 顶面在脚底以下：从上方掠过
      if (s.y + s.h <= y - height) continue; // 整个在头顶上方：从下方钻过
      y = s.y - 3;
      raised = true;
    }
    if (!raised) break;
  }
  return y;
}

// 规划强攻起飞点（只在 bot 稳稳站在地面上时调用）。
// 从 bot 脚下沿「连续可走的同层表面」向左右逐列扫描：遇缺口 / 台阶 / 墙就停（不会把隔壁高台或脚下平台的上层当成起飞台）；
// 在可走到的每一列评估：竖直到巡航高度是否净空、一罐能量够不够；成本 = 走路距离 + 0.6 × 平飞距离
function scanLaunch(world, bot, targetX, goalY) {
  const half = bot.width / 2;
  const height = bot.height;
  let best = null;

  const tryColumn = (x, baseY) => {
    if (baseY < goalY + 6) return; // 已经和目标差不多高，不需要起飞
    // 巡航高度：平飞途中若有更高的平台 / 墙挡路就抬升越过（目标本身也在移动，按当前位置算）
    const cruiseY = cruiseClearY(world, x, targetX, goalY, half, height);
    if (baseY - cruiseY < 20) return;
    const topY = cruiseY - height - 6; // 升到巡航高度时头顶也要留出空间
    // 竖向净空：从头顶留白一直到落脚面之间不能有任何实体
    for (const s of world.solids) {
      if (x + half + 2 <= s.x || x - half - 2 >= s.x + s.w) continue;
      if (s.y + s.h <= topY || s.y >= baseY) continue;
      return;
    }
    // 一罐能量够不够：垂直升高 + 平飞（保守估算，留余量）
    const need = (baseY - cruiseY) / RISE_PER_ENERGY + Math.abs(x - targetX) * CRUISE_COST + 6;
    if (need > ENERGY_LIMIT) return;
    const cost = Math.abs(x - bot.x) + 0.6 * Math.abs(x - targetX) + (baseY - goalY) * 0.03;
    if (!best || cost < best.cost) best = { x, baseY, cruiseY, cost };
  };

  tryColumn(bot.x, bot.y);
  for (const dir of [-1, 1]) {
    let x = bot.x;
    let y = bot.y;
    for (let k = 0; k < 150; k++) {
      const nx = x + dir * 12;
      if (nx < half + 4 || nx > world.w - half - 4) break;
      const t = surfaceStep(world, nx, y);
      if (t === null) break; // 缺口或台阶：走不过去
      // 身体高度上不能有墙挡着（沿路逐步检查，保证这一列真的走得到）
      if (boxBlocked(world, nx - half - 1, t - height - 1, nx + half + 1, t - 2)) break;
      x = nx; y = t;
      tryColumn(x, y);
    }
  }
  return best;
}

// 规划一次「喷气翻越障碍」：前方障碍太高 / 头顶有挑檐挡着跳不过去时，
// 先沿脚下同层地面后退找一个头顶净空足够的起飞列，再垂直升到越过障碍（以及近处挑檐）的高度，
// 横移越过障碍、脚下出现完整落脚面后收喷气落下。返回计划对象或 null
function planClimb(world, bot, dir, obs) {
  const half = bot.width / 2;
  const hw = Math.max(4, half - 3);
  const baseY = bot.y;
  // 需要清空的高度带：从脚底前方（被挡的那一列）到身前一点，避免把障碍后面远处的高台 / 塔也算进来
  const lipX = bot.x + dir * (half + 10);
  // 后退找起飞列：和脚下同层连续可走，且从地面到越过障碍所需高度的整条上升通道都净空
  for (let k = 0; k <= 60; k++) {
    const x = bot.x - dir * k * 10;
    if (x < half + 2 || x > world.w - half - 2) break;
    if (surfaceStep(world, x, baseY, 6) === null) break; // 后面是缺口 / 台阶：走不过去
    const clearY = climbClearY(world, x, lipX, baseY - obs - 14, half, bot.height);
    if (baseY - clearY < 16) continue; // 不需要升
    if (clearY < bot.height + 14) continue; // 高到撞地图上边界
    if (boxBlocked(world, x - hw, clearY - bot.height - 2, x + hw, baseY - 2)) continue; // 上升通道被挡
    const rise = baseY - clearY;
    const need = rise / 16 + (Math.abs(x - lipX) * 0.03) + 4;
    if (need > 96) continue; // 一罐能量不够：换更近的列或放弃
    return {
      dir,
      startX: bot.x,
      x,
      baseY,
      clearY,
      needEnergy: need,
      overLimit: clamp((obs + 280) / 440, 0.6, 2.0),
      phase: 'walk',
      t: 0,
      stallT: 0,
    };
  }
  return null;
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

// 选目标：最近的存活敌人（组队模式同队不算敌人）。带粘性 + 视野偏好：
// - 当前目标还活着且没有明显更差时继续打当前目标，避免两个敌人距离接近时每帧来回切换导致原地转圈；
// - 没有视野的目标会被加罚分，优先打看得见的敌人；换目标时优先换到视野内的；
// - 所有敌人阵亡时退回最近的敌人（让“目标已阵亡”分支自然停火）
function pickBotTarget(match, bot, ai) {
  const world = match.world;
  const bs = getShoulderPoint(bot);
  const cur = ai.target && ai.target !== bot && ai.target.alive ? ai.target : null;
  let bestAlive = null;
  let bestScore = Infinity;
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
    if (!p.alive) continue;
    let score = d;
    if (p !== cur) {
      const ts = aimPoint(p, false);
      if (raycastSolids(bs.x, bs.y, ts.x, ts.y, world.solids)) score += 260; // 看不到的敌人降权
    } else {
      score -= 180; // 粘性：换目标需要比当前目标近 180px 以上
    }
    if (score < bestScore) {
      bestScore = score;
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

  ai.strafeT -= dt;
  ai.aimErrT -= dt;
  ai.restT -= dt;
  ai.firePulse -= dt;
  ai.aggroT -= dt;
  ai.stuckCd = Math.max(0, ai.stuckCd - dt);
  ai.assaultCd = Math.max(0, ai.assaultCd - dt);
  ai.planCd = Math.max(0, ai.planCd - dt);
  ai.pickT -= dt;
  ai.giveUpT = Math.max(0, ai.giveUpT - dt);
  ai.blockAge = Math.max(0, ai.blockAge - dt);
  if (ai.blockAge <= 0) ai.blockCount = 0;
  ai.jumpFailT = Math.max(0, ai.jumpFailT - dt);
  if (ai.jumpFailT <= 0) ai.jumpFail = 0;
  ai.edgeT = Math.max(0, ai.edgeT - dt);
  if (ai.edgeT <= 0) ai.edgeSide = 0;
  ai.narrowT = Math.max(0, ai.narrowT - dt);
  if (ai.narrowT > 0 && bot.onGround && Math.abs(bot.y - ai.narrowY) > 24) ai.narrowT = 0; // 换到另一层了：解除窄平台站定
  ai.flipAge += dt;
  ai.bandHold = Math.max(0, ai.bandHold - dt);

  // 寻敌：每 0.25 秒（或当前目标阵亡时）重新评估一次，带目标粘性与视野偏好，避免两个敌人距离接近时来回切换
  if (ai.pickT <= 0 || !ai.target || !ai.target.alive) {
    const prevId = ai.targetId;
    ai.target = pickBotTarget(match, bot, ai);
    ai.targetId = ai.target ? ai.target.id : null;
    ai.pickT = 0.25;
    if (ai.targetId !== prevId) {
      // 换目标（击杀 / 目标阵亡后换人）：距离带、对齐方向、寻边 / 下落方向全部按新目标重新评估，
      // 不沿用旧目标的走位惯性——否则新目标在反方向时会先顺着旧方向冲一小段再掉头（原地抖一下）
      ai.farChase = false;
      ai.nearBack = false;
      ai.bandHold = 0;
      ai.approach = 0;
      ai.approachT = 0;
      ai.edgeSeek = false;
      ai.seekDir = 0;
      ai.seekTid = null;
      ai.dropDir = 0;
    }
  }
  const target = ai.target || match.local;
  const weapon = WEAPONS[bot.weapon];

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
  // 视野带 0.25s 保持：射线擦着障碍边缘时 hasLos 会一帧真一帧假，导致走位分支来回切换原地抽搐
  const losRaw = target.alive && !raycastSolids(bs.x, bs.y, ts.x, ts.y, world.solids);
  if (losRaw) ai.losT = 0.25;
  else ai.losT = Math.max(0, ai.losT - dt);
  const hasLos = target.alive && (losRaw || ai.losT > 0);

  // 瞄准：有视野时对准目标（叠加误差），没视野时朝目标方向转
  const wantAim = hasLos
    ? Math.atan2(ts.y - bs.y, ts.x - bs.x) + ai.aimErr
    : Math.atan2(dy, dx) + ai.aimErr * 0.5;
  const diff = angleDiff(wantAim, bot.aim);
  const maxTurn = skill.turn * dt;
  bot.aim += clamp(diff, -maxTurn, maxTurn);
  bot.facing = Math.cos(bot.aim) >= 0 ? 1 : -1;

  // 没有存活的敌人（都阵亡等重生）：原地待机，不追尸体、不强攻、不乱跳，顺便回能量
  if (!target.alive || target === bot) {
    ai.assault = false;
    ai.plan = null;
    ai.flyT = 0;
    ai.detourT = 0;
    ai.detourDir = 0;
    ai.giveUpT = 0;
    ai.stuckT = 0;
    ai.stuckCd = 0;
    ai.higherT = 0;
    ai.farChase = false;
    ai.nearBack = false;
    ai.climb = null;
    ai.climbFail = 0;
    ai.jumpFail = 0;
    ai.jumpFailT = 0;
    ai.losT = 0;
    ai.approach = 0;
    ai.dropDir = 0;
    ai.narrowT = 0;
    ai.edgeSeek = false;
    ai.seekDir = 0;
    ai.seekTid = null;
    ai.approach = 0;
    ai.approachT = 0;
    ai.walkDir = 1;
    ai.jumpHold = 0;
    ai.move = 0;
    ai.jumping = false;
    ai.jetting = false;
    bot.trigger = false;
    bot.triggerPressed = false;
    updatePlayer(
      bot,
      { left: false, right: false, jumpHeld: false, jumpPressed: false, roll: false, crouch: false, prone: false, jet: false },
      dt,
      world,
    );
    return;
  }

  // ---- 走位 / 喷气决策 ----
  let move = 0;
  let jump = false;
  let jet = false;
  const absDx = Math.abs(dx);
  const dirX = Math.sign(dx) || 1;
  if (absDx > 30) ai.walkDir = dirX; // 横向方向带 30px 滞回：目标在正上方 / 下方时不会因为 dx≈0 逐帧翻向（原地抽搐）
  const dirH = absDx > 30 ? dirX : (ai.walkDir || dirX);
  const targetHigher = target.alive && target.onGround && target.y < bot.y - 90; // 目标站在明显更高的平台上才需要飞上去
    // （目标只是跳起来或正在喷气飞行不算，否则敌人一跳就跟着起飞 = 抽搐）
  const targetLower = target.y > bot.y + 70;
  if (!targetLower) ai.dropDir = 0;
  const wantGo = absDx > 40;
  ai.higherT = targetHigher ? ai.higherT + dt : 0;

  // 强攻状态机：目标稳稳站在明显更高处、自己稳稳站地面才进入；结束 / 失败后带冷却，避免目标一蹦一跳就反复起飞
  if (!target.alive) {
    ai.assault = false;
    ai.plan = null;
  }
  // 落地到目标高度结束强攻；或者起跳途中目标已经掉到比自己低一截（目标跳下去了），别继续往高处白飞。
  // 注意：自己已经升到计划落点之上（比目标还高一截、正准备平飞下落）不算“白飞”，否则低差 100px 左右的强攻
  // 一进入巡航就被这里取消 → 掉回原地 → 再次强攻，来回弹跳
  const assaultGoal = ai.plan ? ai.plan.goalY : target.y - 40;
  if (
    ai.assault &&
    ((bot.onGround && bot.y <= target.y + 24) ||
      (!bot.onGround && target.onGround && target.y > bot.y + 70 && bot.y > assaultGoal + 4))
  ) {
    ai.assault = false;
    ai.plan = null;
    ai.assaultCd = 0.6;
  }
  if (!ai.assault && !ai.climb && target.alive && target.onGround && bot.onGround && ai.assaultCd <= 0 && ai.higherT > 0.3 && !targetLower && ai.detourT <= 0 && ai.giveUpT <= 0) {
    ai.assault = true;
    ai.plan = null;
    ai.planCd = 0;
    ai.flyT = 0;
  }

  if (ai.climb) {
    // 喷气翻越障碍：walk 走到起飞列 → rise 垂直升到越过障碍的高度 → over 横移越过障碍后收喷气落下
    const c = ai.climb;
    c.t += dt;
    const endClimb = (ok) => {
      ai.climb = null;
      ai.stuckCd = 0.35;
      if (ok) ai.climbFail = 0;
      else ai.climbFail = Math.min(3, ai.climbFail + 1);
    };
    if (c.phase === 'walk') {
      const dxc = c.x - bot.x;
      move = Math.abs(dxc) > 4 ? Math.sign(dxc) : 0;
      if (bot.onGround && Math.abs(bot.y - c.baseY) > 16) endClimb(false); // 走到别的层了
      else if (bot.onGround && Math.abs(dxc) <= 8) {
        c.phase = 'rise';
        c.t = 0;
      } else if (c.t > 1.2 + Math.abs(c.x - c.startX) / 300) endClimb(false); // 被挡住走不到起飞列
    } else if (c.phase === 'rise') {
      const dxc = c.x - bot.x;
      move = bot.onGround
        ? (Math.abs(dxc) > 8 ? Math.sign(dxc) : 0)
        : hoverMove(bot, c.x, 280); // 空中横移用 P 控制，别在起飞列两侧甩
      if (bot.y <= c.clearY && !bot.onGround) {
        c.phase = 'over';
        c.t = 0;
        c.stallT = 0;
      } else if (bot.energy <= 0.5) endClimb(false);
      else if (c.t > 0.22 && bot.onGround) endClimb(false); // 起不来：头顶 / 脚下被挡
      else if (c.t > 2.6) endClimb(false);
      else {
        jet = true;
        if (bot.onGround) jump = true;
      }
    } else { // over：保持高度横移越过障碍，脚下出现完整落脚面就收喷气落下
      move = c.dir;
      const ch = bot.width / 2;
      const progressed = (bot.x - c.startX) * c.dir > bot.width * 0.5;
      // 两只脚下方都有实体（约 60px 以内）：站在边上不算，必须整个人都在上面
      const landedBelow =
        progressed &&
        boxBlocked(world, bot.x - ch + 1, bot.y + 2, bot.x - ch + 5, bot.y + 60) &&
        boxBlocked(world, bot.x + ch - 5, bot.y + 2, bot.x + ch - 1, bot.y + 60);
      if (bot.onGround) endClimb(progressed);
      else if (bot.energy <= 0.5) endClimb(progressed);
      else if (landedBelow) endClimb(true); // 越过障碍：收喷气自然落下
      else if (bot.y > c.clearY + 2 || (bot.vy > 60 && bot.y > c.clearY - 40)) jet = true;
      if (ai.climb) {
        // 横向被更高的墙 / 挑檐挡住：放弃落下，别再贴墙空耗
        if (Math.abs(bot.vx) < 50 && progressed) c.stallT += dt;
        else c.stallT = 0;
        if (c.stallT > 0.25 || c.t > c.overLimit) endClimb(false);
      }
    }
  } else if (ai.assault) {
    // 基准高度：脚底比目标所在层高 40px，再自然落到目标那层。
    // 目标在空中（跳跃 / 下坠）时沿用计划里的目标层高度，不让目标一跳就取消计划重新规划
    const goalY = (target.onGround || !ai.plan) ? target.y - 40 : ai.plan.goalY;
    let plan = ai.plan;

    // ---- 计划有效性检查 ----
    if (plan) {
      const goalMoved = Math.abs(plan.goalY - goalY);
      let drop = false;
      if (plan.phase === 'walk') {
        if (bot.onGround && Math.abs(bot.y - plan.baseY) > 12) drop = true; // 掉到了别的层
        else if (goalMoved > 48) {
          plan.goalY = goalY;
          plan.cruiseY = cruiseClearY(world, plan.x, target.x, goalY, bot.width / 2, bot.height);
          if (plan.baseY - plan.cruiseY < 16) drop = true;
        }
      } else if (plan.phase === 'ascend') {
        if (bot.onGround && Math.abs(bot.y - plan.baseY) > 12) drop = true;
        else if (goalMoved > 160) drop = true;
      } else { // cruise / drop
        if (goalMoved > 160) drop = true;
        else plan.goalY = goalY;
      }
      if (drop) {
        ai.assault = false;
        ai.plan = null;
        ai.assaultCd = 0.6;
        plan = null;
      }
    }

    // ---- 规划：只在稳稳站在地面上时找起飞列（沿脚底这一层的连续平台扫描） ----
    if (ai.assault && !plan && ai.planCd <= 0) {
      if (!bot.onGround) {
        ai.planCd = 0.08; // 空中先落地再规划，避免把半空高度当成起飞面
      } else if (targetLower) {
        ai.assault = false;
        ai.assaultCd = 0.6;
      } else {
        const found = scanLaunch(world, bot, target.x, goalY);
        if (found) {
          plan = {
            x: found.x,
            baseY: found.baseY,
            goalY,
            cruiseY: found.cruiseY,
            phase: 'walk',
            phaseT: 0,
            walkLimit: Math.abs(found.x - bot.x) / 420 * 1.8 + 1.4,
          };
          ai.plan = plan;
        } else {
          // 找不到一罐能量够用、且走得到的起飞列：放弃强攻，正常走路 / 等能量回复后再试
          ai.assault = false;
          ai.assaultCd = 0.9;
        }
        ai.planCd = 0.12;
      }
    }

    // ---- 执行强攻计划 ----
    if (ai.assault && plan) {
      plan.phaseT = (plan.phaseT || 0) + dt;
      if (plan.phase === 'walk') {
        const dxp = plan.x - bot.x;
        if (bot.onGround && Math.abs(bot.y - plan.baseY) <= 12 && Math.abs(dxp) <= 10) {
          plan.phase = 'ascend';
          plan.phaseT = 0;
        } else if (Math.abs(dxp) > 4) {
          move = Math.sign(dxp);
        }
        if (plan.phase === 'walk' && plan.phaseT > plan.walkLimit) {
          ai.assault = false;
          ai.plan = null;
          ai.assaultCd = 0.9;
        }
      } else if (plan.phase === 'ascend') {
        if (bot.y <= plan.cruiseY) {
          plan.phase = 'cruise';
          plan.phaseT = 0;
        } else if (bot.onGround) {
          // 在起飞点：横向对正，能量攒够（一罐能升到巡航线 + 平飞到目标）后一口气起飞
          const budget = Math.min(
            MAX_BUDGET,
            (plan.baseY - plan.cruiseY) / RISE_PER_ENERGY + 4 + Math.abs(target.x - plan.x) * CRUISE_COST + 6,
          );
          const dxp = plan.x - bot.x;
          if (Math.abs(dxp) > 8) {
            move = Math.sign(dxp);
          } else if (bot.energy >= budget) {
            if (freeAbove(world, bot, 60) < 40) {
              ai.assault = false;
              ai.plan = null;
              ai.assaultCd = 0.9;
            } else {
              jet = true;
              jump = true;
            }
          }
        } else {
          // 空中：对准起飞列垂直上升；顶到天花板（高度不再上升）立刻放弃，不贴着板子空耗能量
          move = hoverMove(bot, plan.x, 300);
          if (bot.energy <= 0.5) {
            // 能量耗尽：松手自然下落，落回地面后由上面的检查重来
          } else if (bot.vy > -60 && plan.phaseT > 0.16) {
            ai.assault = false;
            ai.plan = null;
            ai.assaultCd = 0.9;
          } else {
            jet = true;
          }
        }
      } else if (plan.phase === 'cruise') {
        // 目标横向移动后路径上可能出现更高的障碍：巡航高度只升不降
        const needY = cruiseClearY(world, plan.x, target.x, plan.goalY, bot.width / 2, bot.height);
        if (needY < plan.cruiseY) plan.cruiseY = needY;
        const dxc = target.x - bot.x;
        const vDes = clamp(dxc * 4, -430, 430); // 接近目标时自动减速
        if (bot.y > plan.cruiseY + 2) {
          // 掉到巡航高度以下：喷气升回去（被挡住就放弃）；水平方向直接朝目标列修正（不是拉回起飞列，否则已经飞出去还会被拽回来）
          move = hoverMove(bot, target.x, 300);
          if (bot.energy <= 0.5) {
            ai.assault = false;
            ai.plan = null;
            ai.assaultCd = 0.9;
          } else if (bot.vy > -60 && plan.phaseT > 0.2) {
            ai.assault = false;
            ai.plan = null;
            ai.assaultCd = 0.9;
          } else {
            jet = true;
          }
        } else if (Math.abs(dxc) <= 14 && Math.abs(bot.vx) < 110) {
          // 已经悬停在目标正上方：转下落
          plan.phase = 'drop';
          plan.phaseT = 0;
        } else {
          const dv = vDes - bot.vx;
          move = Math.abs(dv) > 50 ? Math.sign(dv) : 0;
          // 高度保持：低于巡航线、或下坠将要穿过巡航线时点火（靠冲量把脚底托在巡航线之上）
          if (bot.energy <= 0.5) {
            ai.assault = false;
            ai.plan = null;
            ai.assaultCd = 0.9;
          } else if (bot.y > plan.cruiseY || (bot.vy > 60 && bot.y > plan.cruiseY - 40)) {
            jet = true;
          }
        }
      } else if (plan.phase === 'drop') {
        const dxc = target.x - bot.x;
        if (bot.y >= plan.goalY - 4) {
          // 降到目标层高度：结束强攻，自然落到目标那层
          ai.assault = false;
          ai.plan = null;
          ai.assaultCd = 0.4;
          plan = null;
        } else {
          // 不喷气，只微调横向保持在目标正上方（带死区，避免在目标上方来回修正抖动）
          const vDes = clamp(dxc * 4, -200, 200);
          const dv = vDes - bot.vx;
          move = Math.abs(dv) > 50 ? Math.sign(dv) : 0;
        }
      }
    }

    if (ai.assault && !plan) {
      // 正在等下一轮规划（通常是在空中准备落地）：朝目标方向走，不额外喷气
      move = dirX;
    }
  } else if (ai.detourT > 0) {
    // 过不去的墙：反向绕一小段再试，避免原地顶墙抽搐（绕路方向前面也是缺口就原地等）
    ai.detourT -= dt;
    move = bot.onGround ? (groundAhead(world, bot, ai.detourDir) ? ai.detourDir : 0) : ai.detourDir;
    // 绕路方向也撞墙（两侧都有障碍）：立刻结束绕路交回卡住处理（翻越 / 短喷气 / 停一会儿），
    // 别顶着墙把整个绕路时间走完（这段时间卡住检测是关着的，会变成原地顶墙 1~2 秒不动）
    if (bot.onGround && move !== 0 && wallAhead(world, bot, move, 60) > 36) {
      ai.detourT = 0;
      move = 0;
    }
  } else if (hasLos) {
    // 同一层且有视野：保持中距离左右横移对枪；近距走位时注意别自己掉下平台。
    // 追击 / 后撤用带滞回的距离带（farChase / nearBack）；状态切换后还保持 0.3s（bandHold），
    // 避免目标贴近 / 换人瞬间距离跨过阈值时方向输入在 ±1 之间高频翻转、原地抖
    ai.edgeSeek = false;
    if (ai.bandHold <= 0) {
      if (!ai.farChase && dist > 620) {
        ai.farChase = true;
        ai.bandHold = 0.3;
      } else if (ai.farChase && dist < 400) {
        ai.farChase = false;
        ai.bandHold = 0.3;
      }
      if (!ai.nearBack && dist < 180) {
        ai.nearBack = true;
        ai.bandHold = 0.3;
        // 同步横移方向：后撤拉开后顺着继续走一段，而不是一到 330 就折返贴回去（一进一退高频来回）
        ai.strafe = -dirH;
        ai.strafeT = Math.max(ai.strafeT, 0.7 + Math.random() * 0.5);
      } else if (ai.nearBack && dist > 330) {
        ai.nearBack = false;
        ai.bandHold = 0.3;
      }
    }
    let want;
    let strafing = false;
    if (ai.farChase) {
      want = dirH; // 离得远：直接走过去（走出平台边缘掉下去也没关系）
    } else if (ai.nearBack) {
      // 贴太近：后撤；后撤方向是缺口 / 地图边界（被逼到死角）就原地站住对枪，别在边上蹭。
      // 打低处目标时后撤会把自己的射击线挪没（平台边缘挡住视线）：后撤反而丢视野就原地打
      want = -dirH;
      if (bot.onGround && !groundAhead(world, bot, want)) want = 0;
      else if (targetLower && !losFrom(world, bot.x + want * 26, bot.y, ts)) want = 0;
    } else {
      want = strafeDir(ai, dirH, dist);
      strafing = true;
    }
    // 横移方向前面是缺口（或两侧都很快到缺口 = 站在窄平台上）：
    // - 换到安全一侧并把横移方向锁一会儿；
    // - 刚在另一侧折返过又在这么短时间内撞到这一侧缺口，说明平台太窄，干脆站定对枪，
    //   否则会在平台两端以每秒好几次的频率来回弹（抽搐）
    if (strafing && want !== 0 && bot.onGround) {
      if (ai.narrowT > 0) {
        want = 0;
      } else if (ai.edgeT > 0 && want === ai.edgeSide) {
        want = 0; // 缺口还在这一侧：先站住，别反复往边上蹭
      } else if (!groundAhead(world, bot, want)) {
        const back = -want;
        if (!groundAhead(world, bot, back)) {
          // 两侧都是缺口（站在很窄的平台上）：站定对枪
          ai.narrowT = 5;
          ai.narrowY = bot.y;
          want = 0;
        } else if (ai.flipAge < 0.38) {
          ai.narrowT = 5;
          ai.narrowY = bot.y;
          ai.strafeT = 0;
          want = 0;
        } else {
          ai.strafe = back;
          ai.strafeT = Math.max(ai.strafeT, 0.55 + Math.random() * 0.4);
          ai.edgeSide = want;
          ai.edgeT = 0.45;
          ai.flipAge = 0;
          want = back;
        }
      } else if (targetLower && !losFrom(world, bot.x + want * 26, bot.y, ts)) {
        // 打低处目标时别把自己横移出视野（比如站在高柱顶只剩靠边一条很窄的射击窗口）：
        // 往这边走 26px 就没视线了 → 换到能看见的一侧；两侧都不行就原地打
        const back = -want;
        if (groundAhead(world, bot, back) && losFrom(world, bot.x + back * 26, bot.y, ts)) {
          ai.strafe = back;
          ai.strafeT = Math.max(ai.strafeT, 0.55 + Math.random() * 0.4);
          ai.edgeSide = want;
          ai.edgeT = 0.45;
          ai.flipAge = 0;
          want = back;
        } else {
          want = 0;
          ai.strafeT = Math.max(ai.strafeT, 0.35);
        }
      }
    }
    move = want;
  } else if (targetLower) {
    // 目标在低处且没视野：朝目标那一侧 / 最近边缘走；方向选定后就保持（起跳越过障碍、目标小幅移动都不改向），
    // 直到真正落到更低的一层再重新评估——否则会在“朝目标走 ↔ 往边缘走”或“跳过去又被拉回来”之间反复抽搐
    ai.edgeSeek = false;
    if (ai.dropDir === 0) {
      ai.dropDir = Math.abs(dx) > 60 ? dirX : (bot.onGround ? edgeDir(world, bot) || dirX : dirX);
      ai.dropY = bot.y;
    }
    if (bot.onGround && bot.y > ai.dropY + 40) {
      ai.dropDir = 0; // 已经落到更低一层：下一帧重新评估
      move = 0;
    } else {
      move = ai.dropDir;
    }
  } else {
    // 同层但被挡住 / 目标在障碍后面：朝目标方向走对齐，带 26~44px 滞回，对齐后站住（不要在对齐线两侧来回抽）
    if (targetHigher && !hasLos) {
      // 目标在正上方被天花板 / 隔板挡住、也找不到直飞列：沿本层朝最近的边缘走（换层，强攻会接手）；
      // 整层是通铺大地面（没有边缘）就朝目标列走（走近一点强攻规划才够得着，也可能绕出遮挡）。
      // 方向选定后锁定（只跟目标换人 / 换层重新评估），不跟着目标左右微移逐帧翻向
      if (!ai.edgeSeek || (ai.seekDir === 0 && bot.onGround) || ai.seekTid !== ai.targetId || (bot.onGround && Math.abs(bot.y - ai.seekY) > 24)) {
        ai.edgeSeek = true;
        ai.seekTid = ai.targetId;
        ai.seekY = bot.y;
        ai.seekDir = bot.onGround ? (edgeDir(world, bot) || dirH) : 0;
        ai.approach = 0;
      }
      move = bot.onGround ? ai.seekDir : 0;
    } else {
      ai.edgeSeek = false;
      if (ai.approach === dirH) {
        ai.approachT = 0;
        if (absDx < 26) ai.approach = 0;
      } else if (absDx > 44) {
        // 方向与目标相反：要连续 0.4s 保持同向才改（目标就在正上方左右横跳时，别跟着来回折返）
        if (ai.approach === 0) ai.approach = dirH;
        else {
          ai.approachT += dt;
          if (ai.approachT > 0.4) {
            ai.approach = dirH;
            ai.approachT = 0;
          }
        }
      } else {
        ai.approachT = 0;
      }
      move = ai.approach;
    }
  }

  // 前方是过不去的墙：原地停一会儿（可能先打得到视野里的敌人），不再反复来回撞墙
  if (ai.giveUpT > 0 && !ai.assault && !ai.climb) move = 0;

  // 目标不在低处时，前方是缺口就起跳跨过去（目标在低处时不跳，直接走下去）。
  // 缓坡上 32px 外的高度差可达 ~24px（最大坡度 0.75），容差要跟着放宽，否则会在坡上每帧误判成缺口连续起跳
  if (!ai.assault && !ai.climb && bot.onGround && move !== 0 && !targetLower) {
    const ahead = bot.width / 2 + 22;
    const ax = bot.x + move * ahead;
    // 头顶压着天花板（净空 < 70）就别起跳了：跳起来只会被顶回去原地弹跳（低层平台 → 直接走下去落到下层）
    if (surfaceStep(world, ax, bot.y, 6 + ahead * 0.75) === null && freeAbove(world, bot, 120) >= 70) {
      jump = true;
      if (ai.jumpHold <= 0) ai.jumpHold = 0.3;
    }
  }

  // 卡住（想横向走却走不动）：区分矮台阶（满跳可上）/ 障碍（规划喷气翻越）/ 真过不去（反向绕路、原地等）。
  // 要求持续 0.3 秒且不在强攻 / 翻越计划内，避免落地减速、转身瞬间被误判成卡住而乱喷气
  const wantMove = move !== 0 && !ai.assault && !ai.climb && ai.flyT <= 0 && ai.giveUpT <= 0 && ai.detourT <= 0;
  if (wantMove && bot.onGround && Math.abs(bot.vx) < 24 && ai.stuckCd <= 0) ai.stuckT += dt;
  else if (move === 0 || !bot.onGround) ai.stuckT = Math.max(0, ai.stuckT - dt * 2);
  if (wantMove && ai.stuckT > 0.3) {
    ai.stuckT = 0;
    ai.stuckCd = 0.5;
    if (!jet) {
      const obs = wallAhead(world, bot, move, 1000);
      const room = freeAbove(world, bot, 420);
      if (obs <= 200 && room >= obs + 24 && ai.jumpFail < 2) {
        // 普通满跳（约 229 高）就能上去；头顶净空除了障碍本身还要多出 24px 余量：
        // 否则起跳就撞天花板、脚底只在障碍顶上方几像素，横向窗口太窄根本落不上去（挑檐下的矮墙就是这样来回空跳）
        jump = true;
        if (ai.jumpHold <= 0) ai.jumpHold = 0.3;
        ai.jumpFail++;
        ai.jumpFailT = 2.4;
      } else {
        // 跳不过去（太高，或头顶有挑檐挡着）：先试喷气翻越（后退找净空列 → 升起 → 越过 → 落下）
        const c = ai.climbFail < 2 ? planClimb(world, bot, move, obs) : null;
        if (c) {
          if (bot.energy >= c.needEnergy) {
            ai.climb = c;
            ai.giveUpT = 0;
            ai.detourT = 0;
            ai.blockCount = 0;
          } else {
            // 能量不够升过去：原地等回能再试
            ai.giveUpT = clamp((c.needEnergy - bot.energy) / 24 + 0.5, 0.6, 2.6);
          }
        } else if (obs <= 380 && bot.energy > 30 && room >= obs + 8 && ai.climbFail < 2) {
          // 矮墙 / 高台：短喷气越过（时长按障碍高度算；头顶只有 8px 余量也能贴着天花板飘过去，停喷后正好落到墙顶）
          ai.flyT = clamp((obs + 60) / 520, 0.22, 0.72);
          ai.flyDir = move;
          ai.flyStall = 0;
          } else {
            // 真过不去：第一次反向绕一小段再试；连续撞墙说明过不去，原地停一会儿
            ai.blockAge = 3.0;
            ai.blockCount++;
            if (ai.dropDir === move) ai.dropDir = -move; // 低处目标：这侧下不去，换另一侧试
            if (ai.blockCount >= 2) {
            // 连续两次都过不去：先原地缓一下，然后掉头往反方向走一段找别的路（别一直对着同一堵墙反复撞）
            const pause = 0.9 + Math.random() * 0.7;
            ai.giveUpT = pause;
            ai.detourT = pause + 1.3 + Math.random() * 0.9;
            ai.detourDir = -move;
            ai.blockCount = 0;
            ai.climbFail = 0;
            ai.jumpFail = 0;
          } else {
            ai.detourT = 0.75 + Math.random() * 0.45;
            ai.detourDir = -move;
            jump = true;
            if (ai.jumpHold <= 0) ai.jumpHold = 0.28;
          }
        }
      }
    }
  }
  if (ai.flyT > 0) {
    if (bot.energy <= 1) {
      ai.flyT = 0;
    } else {
      jet = true;
      if (ai.flyDir) move = ai.flyDir;
      // 上升被天花板顶住：立刻收手，不要贴着板子空耗能量
      if (bot.vy > -70) ai.flyStall += dt;
      else ai.flyStall = 0;
      if (ai.flyStall > 0.1) {
        ai.flyT = 0;
        ai.flyStall = 0;
        ai.stuckCd = 0.7;
      }
    }
    ai.flyT = Math.max(0, ai.flyT - dt);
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
  ai.move = move;
  ai.jumping = jump;
  ai.jetting = jet;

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

function strafeDir(ai, dirX = 1, dist = 400) {
  if (ai.strafeT <= 0) {
    const r = Math.random();
    // 横移方向略微偏向舒适距离（460~620 之外偏向拉近，300 以内偏向拉开）；
    // 舒适距离内多半顺着原方向再走一段，不每段都随机折返，避免一进一退高频来回
    if (dist > 460) ai.strafe = r < 0.72 ? dirX : -dirX;
    else if (dist < 300) ai.strafe = r < 0.72 ? -dirX : dirX;
    else ai.strafe = r < 0.72 ? ai.strafe : -ai.strafe;
    ai.strafeT = 0.5 + Math.random() * 0.6;
  }
  return ai.strafe;
}
