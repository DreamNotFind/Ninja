// 对局逻辑：玩家/人机的生命周期、开火、弹药与换弹、子弹飞行与命中、伤害、呼吸回血、死亡与重生
// 纯逻辑无 DOM 依赖：单机模式（自由击杀：1 玩家 + 1 人机；红蓝组队：玩家 + 蓝队队友 vs 2 名红队人机）与联机权威服务器共用同一套逻辑（服务器传入 controls: Map<playerId, ctl>）。
// 视觉层（粒子 / 飘字 / 冲击波 / 震屏）在服务端 headless 模式下跳过；联机客户端通过 playNetEvent + updateCosmetic 还原。
import { clamp } from '../core/math.js';
import { createPlayer, updatePlayer, updateAim, getMuzzle, getShoulderPoint, headZone, PHYS } from './player.js';
import { WEAPONS } from './weapons.js';
import { raycastSolids, raycastPlayers } from './combat.js';
import { solidContainsPoint } from './geometry.js';
import { createBotState, updateBot, getBotSkill, DEFAULT_BOT_SKILL } from './bot.js';
import {
  initLoadout, refillSlots, randomizeBotLoadout, selectWeapon, queueWeaponSelect, switchSlot, swapSlot, applyPendingLoadout,
} from './loadout.js';
import { applyLabToHero } from './lab.js';
import { paletteForTheme, TEAM_RED, TEAM_BLUE } from './themes.js';

// 主 / 副武器切换、阵亡选枪与存活时预约下次重生武器（实现见 loadout.js），main.js / 服务器从这里引用
export { selectWeapon, queueWeaponSelect, switchSlot, swapSlot };

// 角色配色：单机自由击杀主角（红主题）与人机（琥珀主题）；单人组队按蓝 / 红阵营色；联机由 themes.js 按玩家主题色生成
const PALETTES = {
  hero: paletteForTheme(TEAM_RED),
  bot: paletteForTheme('#ffb347'),
  blue: paletteForTheme(TEAM_BLUE),
  red: paletteForTheme(TEAM_RED),
};

export const MAX_HP = 100;
export const RESPAWN_TIME = 2.5;
export const HP_REGEN_DELAY = 4.0; // 脱战多久后开始呼吸回血
export const HP_REGEN_RATE = 9; // 每秒回血
export const HIT_FLASH_TIME = 0.24; // 受击闪白持续时间（角色闪白 / 受伤红屏共用）

// 喷火器灼烧地面留下的火团（小团火焰）：持续 2 秒；所有火团对同一玩家的灼烧伤害共用 0.5 秒冷却
// （不管踩到几团火，0.5 秒内只结算一次 2 点），进入瞬间先烧一次
export const FIRE_LIFE = 2.0;
export const FIRE_TICK = 0.5;
export const FIRE_DAMAGE = 2;
export const FIRE_RADIUS = 26;
export const FIRE_HEIGHT = 42; // 火焰灼烧区高度（从地面往上）：与渲染的火焰高度一致，脚底高于它才算跃出火焰
const FIRE_MERGE_DX = 24; // 附近已有火团时刷新持续时间而不是叠加新火团
const FIRE_MERGE_DY = 16;
const MAX_FIRES = 48; // 单局最多同时存在的火团数

// 燃烧状态：被喷火器火焰命中或踩到地面火团时挂上，每 1 秒造成 1 点伤害，持续 3 秒
// （重复施加只刷新剩余时间，不叠加；同一玩家同一时间只有一层燃烧）
export const BURN_TIME = 3.0;
export const BURN_TICK = 1.0;
export const BURN_DAMAGE = 1;

// 刀片刺网（副武器「刀片刺网」落地铺开）：数值由武器 net 字段提供，这里只是默认与上限
const NET_FALLBACK = { life: 5, tick: 0.5, damage: 5, radius: 34, height: 30 };
const NET_MERGE_DX = 26; // 附近已有刺网时刷新持续时间而不是叠一张新网（避免同一处叠网双倍结算）
const NET_MERGE_DY = 16;
const MAX_NETS = 48; // 单局最多同时存在的刺网数

// 准星命中标记的持续时间（秒）：普通命中 < 爆头 < 击杀
const HIT_MARK_TIME = { hit: 0.2, head: 0.32, kill: 0.52 };
const HIT_MARK_RANK = { hit: 1, head: 2, kill: 3 };

// 无输入时的默认控制（阵亡 / 未收到网络输入）
const NEUTRAL_CTL = {
  left: false, right: false, jumpHeld: false, jumpPressed: false,
  crouch: false, prone: false, jet: false,
};

function baseMatch(world, opts = {}) {
  return {
    world,
    time: 0,
    players: [],
    bullets: [],
    fires: [], // 地面火团（喷火器灼烧地面留下）：{ id, x, y, r, life, maxLife, owner, team }
    nets: [], // 地面刀片刺网（刺网发射器落地铺开）：{ id, x, y, r, height, life, maxLife, dmg, tick, hits, owner, team }
    fireNext: new Map(), // 玩家 id → 其下一次可被火焰灼烧结算的时间（所有火团共用）
    particles: [],
    nextId: 1,
    bulletSeq: 0, // 子弹唯一编号（联机快照里带 id，客户端据此在两次快照之间连续外推）
    fireSeq: 0, // 火团唯一编号（联机快照里带 id）
    netSeq: 0, // 刺网唯一编号（联机快照里带 id）
    local: null, // 本地玩家（单机主角 / 联机客户端自己的角色；服务器权威模拟中为 null）
    bot: null, // 单机首个人机（兼容旧字段；组队模式还有队友与其它人机）
    bots: [], // 单机全部人机（自由击杀 1 个；红蓝组队 3 个：1 蓝队队友 + 2 红队敌人）
    botSkill: getBotSkill(opts.botSkill || DEFAULT_BOT_SKILL).id, // 人机实力档位（设置面板可改）
    mode: 'ffa', // 'ffa' 自由击杀 | 'teams' 红蓝组队
    net: false, // 是否联机对局（队伍免伤等规则）
    headless: false, // 权威服务器为 true：跳过视觉粒子/飘字/特效，只跑逻辑
    hitMark: 0, // 本地玩家命中敌人的准星反馈剩余时间
    hitMarkMax: 0.2, // 本次命中反馈的总时长（用于动画进度）
    hitKind: 'hit', // 'hit' 普通命中 | 'head' 爆头 | 'kill' 击杀
    floaters: [], // 世界空间飘字：伤害数字 / 爆头 / 击杀
    effects: [], // 世界空间瞬时特效：冲击波圆环 / 爆炸闪光
    autoReload: true, // 设置面板可关：打空弹夹是否自动换弹
    events: [], // 本帧事件（击杀/开火/换弹等），联机时由服务器收集后广播
  };
}

// ---------- 创建对局 ----------

// 单机组队出生点：从本队重生点池里取第一个尚未占用的点（池子不够时允许重叠）；池子为空则退回自由击杀重生点
function pickTeamSpawn(world, team, used) {
  const pool = (world.teamSpawns && world.teamSpawns[team]) || [];
  const pts = pool.length ? pool : world.spawnPoints && world.spawnPoints.length ? world.spawnPoints : [world.spawn];
  for (const pt of pts) {
    const key = `${Math.round(pt.x)},${Math.round(pt.y)}`;
    if (!used.has(key)) {
      used.add(key);
      return { x: pt.x, y: pt.y };
    }
  }
  const pt = pts[0];
  return { x: pt.x, y: pt.y };
}

// 单机对局：自由击杀 = 主角 + 1 个人机；红蓝组队 = 主角 + 1 名蓝队人机队友 vs 2 名红队人机（蓝左红右出生）
export function createMatch(world, opts = {}) {
  const match = baseMatch(world, opts);
  const teams = opts.mode === 'teams';
  match.mode = teams ? 'teams' : 'ffa';
  const used = new Set();
  const at = (team, fallback) => (teams ? pickTeamSpawn(world, team, used) : fallback);

  const heroAt = at('blue', world.spawn);
  const hero = spawnEntity(match, {
    name: opts.playerName || '你',
    isBot: false,
    palette: teams ? PALETTES.blue : PALETTES.hero,
    team: teams ? 'blue' : null,
    x: heroAt.x, // 组队模式：蓝队（左侧）出生
    y: heroAt.y,
    primaryId: opts.primaryId, // 初始主武器 id（不传则默认步枪）
    secondaryId: opts.secondaryId, // 初始副武器 id（不传则默认手枪）
    slot: opts.slot, // 初始激活槽位 'primary' | 'secondary'
  });

  const bots = [];
  if (teams) {
    // 队友：蓝队人机，与主角一起从蓝队重生点出生
    const allyAt = at('blue', world.spawn);
    bots.push(spawnEntity(match, {
      name: '队友·岚',
      isBot: true,
      palette: PALETTES.blue,
      team: 'blue',
      x: allyAt.x,
      y: allyAt.y,
    }));
    // 敌人：2 名红队人机，从红队重生点（右侧）出生
    for (const name of ['人机·影', '人机·刃']) {
      const enemyAt = at('red', world.botSpawn);
      bots.push(spawnEntity(match, {
        name,
        isBot: true,
        palette: PALETTES.red,
        team: 'red',
        x: enemyAt.x,
        y: enemyAt.y,
      }));
    }
  } else {
    bots.push(spawnEntity(match, {
      name: '人机·影',
      isBot: true,
      palette: PALETTES.bot,
      team: null,
      x: world.botSpawn.x,
      y: world.botSpawn.y,
    }));
  }
  for (const b of bots) b.ai = createBotState(match.botSkill);

  applyLabToHero(hero); // 单人修改器：把训练参数挂到主角上（联机玩家 / 人机不带 lab）
  match.local = hero;
  match.bots = bots;
  match.bot = bots[0] || null;
  for (const b of bots) applyBotFixedLoadout(match, b);
  return match;
}

// 单人修改器「人机固定武器」：把 -1 以外的槽位强制换成面板选定的武器（联机人机没有 lab，不受影响）
function applyBotFixedLoadout(match, bot) {
  const lab = match.local && match.local.lab;
  if (!lab || !bot || !bot.slots) return;
  for (const slot of ['primary', 'secondary']) {
    const index = slot === 'primary' ? lab.botPrimary : lab.botSecondary;
    if (!Number.isInteger(index) || index < 0) continue;
    const w = WEAPONS[index];
    if (!w || w.slot !== slot) continue;
    if (bot.slots[slot].weapon !== index) selectWeapon(match, bot, index, true);
  }
}

// 联机对局（空场）：服务器传 headless=true 做权威模拟；客户端传 headless=false 作为渲染用对局容器，local 由快照设置
export function createNetMatch(world, opts = {}) {
  const match = baseMatch(world, opts);
  match.mode = opts.mode === 'teams' ? 'teams' : 'ffa';
  match.net = true;
  match.headless = opts.headless !== false;
  match.autoReload = true;
  match.local = null;
  match.bot = null;
  return match;
}

// 联机加入一名玩家（服务器调用）：按房间分配好的 id / 主题色 / 队伍 / 武器配置出生
export function addNetPlayer(match, o = {}) {
  const p = createPlayer(0, 0);
  const id = Number.isInteger(o.id) ? o.id : match.nextId;
  Object.assign(p, {
    id,
    name: o.name || '无名忍者',
    isBot: false,
    palette: paletteForTheme(o.color),
    color: o.color || TEAM_RED,
    colorId: o.colorId || null,
    team: match.mode === 'teams' ? o.team || null : null,
    hp: MAX_HP,
    maxHp: MAX_HP,
    alive: false,
    respawn: 0,
    weapon: 0,
    ammo: 0,
    reloadT: 0,
    nextFire: 0,
    fireBuffer: 0,
    trigger: false,
    triggerPressed: false,
    muzzleFlash: 0,
    flameT: 0, // 喷火器持续喷射计时（开火刷新，松开后自然衰减）
    recoil: 0,
    hitFlash: 0,
    hpRegenDelay: 0,
    regenning: false,
    kills: 0,
    deaths: 0,
    lastSeq: 0,
  });
  match.nextId = Math.max(match.nextId, id + 1);
  initLoadout(p, o.loadout && o.loadout.primaryId, o.loadout && o.loadout.secondaryId, o.loadout && o.loadout.slot);
  match.players.push(p);
  const pt = pickSpawn(match, p);
  Object.assign(p, createPlayer(pt.x, pt.y));
  p.hp = p.maxHp;
  p.alive = true;
  p.respawn = 0;
  match.events.push({ type: 'spawn', id: p.id });
  return p;
}

// 联机移除玩家（掉线 / 离开房间）
export function removeNetPlayer(match, id) {
  const i = match.players.findIndex((p) => p.id === id);
  if (i < 0) return false;
  match.players.splice(i, 1);
  return true;
}

function spawnEntity(match, o) {
  const p = createPlayer(o.x, o.y);
  Object.assign(p, {
    id: match.nextId++,
    name: o.name,
    isBot: o.isBot,
    palette: o.palette,
    color: o.palette && o.palette.accent,
    colorId: null,
    team: o.team || null,
    hp: MAX_HP,
    maxHp: MAX_HP,
    alive: true,
    respawn: 0,
    weapon: 0,
    ammo: 0,
    reloadT: 0, // 换弹剩余时间
    nextFire: 0,
    fireBuffer: 0, // 单发武器的预输入缓冲（切枪/冷却期间的点击不会丢）
    trigger: false,
    triggerPressed: false,
    muzzleFlash: 0,
    flameT: 0, // 喷火器持续喷射计时（开火刷新，松开后自然衰减）
    recoil: 0,
    hitFlash: 0,
    hpRegenDelay: 0,
    regenning: false,
    kills: 0,
    deaths: 0,
    lastSeq: 0,
  });
  initLoadout(p, o.primaryId, o.secondaryId, o.slot);
  match.players.push(p);
  return p;
}

// ---------- 每帧推进 ----------

// 把一名人类玩家的输入应用到角色（存活时处理切枪 / 换弹 / 移动 / 瞄准 / 扳机；阵亡时只走重力与落地）
function applyPlayerControl(match, p, ctl, dt, world) {
  if (p.alive) {
    if (ctl.slot === 'swap') swapSlot(match, p);
    else if (ctl.slot === 'primary' || ctl.slot === 'secondary') switchSlot(match, p, ctl.slot);
    if (ctl.reloadPressed) startReload(match, p);
    updatePlayer(
      p,
      {
        left: !!ctl.left,
        right: !!ctl.right,
        jumpHeld: !!ctl.jumpHeld,
        jumpPressed: !!ctl.jumpPressed,
        crouch: !!ctl.crouch,
        prone: !!ctl.prone,
        jet: !!ctl.jet,
      },
      dt,
      world,
    );
    // 联机：客户端直接上传瞄准角度（aimAngle）；单机：传鼠标世界坐标由 updateAim 换算角度与朝向
    if (typeof ctl.aimAngle === 'number' && Number.isFinite(ctl.aimAngle)) {
      p.aim = ctl.aimAngle;
      p.facing = Math.cos(p.aim) >= 0 ? 1 : -1;
    } else if (ctl.aim) {
      updateAim(p, ctl.aim);
    }
    p.trigger = !!ctl.trigger;
    p.triggerPressed = !!ctl.triggerPressed;
  } else {
    updatePlayer(p, NEUTRAL_CTL, dt, world);
    p.trigger = false;
    p.triggerPressed = false;
  }
}

// 推进一帧对局。
// localCtl: 单机本地玩家控制 { left,right,jumpHeld,jumpPressed,crouch,prone,jet,reloadPressed, aim:{x,y}, trigger, triggerPressed, slot }
// controls: 联机服务器用 Map<playerId, ctl>；ctl 可用 aimAngle 代替 aim
export function updateMatch(match, dt, localCtl, controls = null) {
  // 联机角色永不继承单机训练参数，包括冻结输入的帧。
  if (match.net) for (const player of match.players) {
    player.lab = match.roomLab || null;
    if (!player.lab) continue;
    for (const slot of ['primary', 'secondary']) {
      const index = player.lab[slot];
      if (index >= 0 && (player.slots[slot].weapon !== index || player.pending?.[slot] !== undefined)) {
        selectWeapon(match, player, index, true);
      }
    }
  }
  match.time += dt;
  match.events.length = 0;

  const world = match.world;

  // ---- 人类玩家（单机主角 / 联机所有真人） ----
  for (const p of match.players) {
    if (p.isBot) continue;
    let ctl = null;
    if (p === match.local) ctl = localCtl;
    else if (controls) ctl = controls.get(p.id) || null;
    if (!ctl) {
      updatePlayer(p, NEUTRAL_CTL, dt, world);
      p.trigger = false;
      p.triggerPressed = false;
      continue;
    }
    if (ctl.frozen) continue; // 联机：该 tick 没有对应输入帧，角色整体保持不动（与客户端预测步数一致）
    // 单人训练或服务器下发的房间参数：锁定生命、无限弹药、无限喷气
    if (p.alive && p.lab) {
      if (p.lab.guard) { p.hp = p.maxHp; p.hitFlash = 0; p.slowT = p.slowAmt = 0; p.burnT = p.burnTick = p.burnBy = 0; }
      if (p.lab.ammo) { refillSlots(p); p.reloadT = 0; }
      if (p.lab.jet) p.energy = PHYS.ENERGY_MAX;
    }
    applyPlayerControl(match, p, ctl, dt, world);
    if (p.alive && p.lab && p.lab.jet) p.energy = PHYS.ENERGY_MAX;
  }

  // ---- 人机 ----
  // 单机：自由击杀 1 个人机；红蓝组队 3 个人机（1 名蓝队队友 + 2 名红队敌人）
  const bots = match.bots && match.bots.length ? match.bots : match.bot ? [match.bot] : [];
  const freezeBots = !!(match.local && match.local.lab && match.local.lab.target);
  for (const b of bots) {
    applyBotFixedLoadout(match, b);
    if (freezeBots) {
      // 固定人机：原地停留、停止射击，方便试枪
      b.trigger = b.triggerPressed = b.jetting = false;
      b.fireBuffer = b.vx = b.vy = b.jetPower = 0;
    } else {
      updateBot(match, b, dt);
    }
  }

  // ---- 通用：冷却、回血、换弹、开火、重生 ----
  for (const p of match.players) {
    if (!p.isBot && controls && controls.get(p.id) && controls.get(p.id).frozen) continue; // 输入未到达的 tick 整体冻结
    p.muzzleFlash = Math.max(0, p.muzzleFlash - dt);
    p.flameT = Math.max(0, (p.flameT || 0) - dt);
    p.recoil = Math.max(0, p.recoil - dt * 11);
    p.hitFlash = Math.max(0, p.hitFlash - dt);

    if (!p.alive) {
      p.regenning = false;
      p.respawn -= dt;
      if (p.respawn <= 0) respawnPlayer(match, p);
      continue;
    }

    // 呼吸回血：脱战一段时间后逐步回满
    p.hpRegenDelay = Math.max(0, p.hpRegenDelay - dt);
    if (p.hpRegenDelay <= 0 && p.hp < p.maxHp) {
      p.hp = Math.min(p.maxHp, p.hp + HP_REGEN_RATE * dt);
      p.regenning = true;
    } else {
      p.regenning = false;
    }

    // 人机没有手动换弹键：打空后总是自行换弹（不受玩家“自动换弹”设置影响）
    if (p.isBot && p.ammo <= 0 && p.reloadT <= 0) startReload(match, p);

    // 换弹中：不能开火，计时结束装满弹夹
    if (p.reloadT > 0) {
      p.reloadT -= dt;
      if (p.reloadT <= 0) {
        p.reloadT = 0;
        p.ammo = WEAPONS[p.weapon].mag;
        match.events.push({ type: 'reloadEnd', id: p.id });
      }
      p.triggerPressed = false;
      p.fireBuffer = 0;
      continue;
    }

    if (p.triggerPressed) p.fireBuffer = 0.12;
    else p.fireBuffer = Math.max(0, p.fireBuffer - dt);
    p.nextFire = Math.max(0, p.nextFire - dt);
    tryFire(match, p);
    p.triggerPressed = false;
  }

  updateBurns(match, dt);
  updateFires(match, dt);
  updateNets(match, dt);
  updateBullets(match, dt);

  // 视觉：喷气尾焰、飘字、冲击波、粒子（服务器权威模拟中 headless=true 时跳过）
  updateCosmetic(match, dt);
}

// 仅表现层推进（联机客户端每帧调用）：命中标记、喷气火焰粒子、火箭尾迹、飘字、冲击波、粒子
export function updateCosmetic(match, dt) {
  if (match.headless) return;
  match.hitMark = Math.max(0, match.hitMark - dt);

  // 喷气尾焰粒子
  for (const p of match.players) {
    if (p.alive && p.jetting && p.jetPower > 0.3) emitJetSparks(match, p, dt);
  }
  // 火箭弹尾迹（单机在 updateBullets 里已生成；联机客户端没有跑 updateBullets，这里补上）
  if (match.net) {
    for (const b of match.bullets) {
      if (b.kind === 'rocket' && Math.random() < dt * 80) spawnRocketTrail(match, b);
    }
    // 火团寿命本地平滑衰减（下一帧快照仍会以服务器为准覆盖）
    for (let i = match.fires.length - 1; i >= 0; i--) {
      match.fires[i].life -= dt;
      if (match.fires[i].life <= 0) match.fires.splice(i, 1);
    }
    // 刺网寿命同样本地平滑衰减
    for (let i = match.nets.length - 1; i >= 0; i--) {
      match.nets[i].life -= dt;
      if (match.nets[i].life <= 0) match.nets.splice(i, 1);
    }
  }

  // 飘字
  for (let i = match.floaters.length - 1; i >= 0; i--) {
    const f = match.floaters[i];
    f.life -= dt;
    if (f.life <= 0) {
      match.floaters.splice(i, 1);
      continue;
    }
    f.x += f.vx * dt;
    f.y += f.vy * dt;
    f.vy += 44 * dt; // 先往上飘，再慢慢减速
    f.pop = Math.max(0, f.pop - dt * 8);
  }
  // 冲击波 / 爆炸闪光
  for (let i = match.effects.length - 1; i >= 0; i--) {
    const e = match.effects[i];
    e.life -= dt;
    if (e.life <= 0) match.effects.splice(i, 1);
  }
  updateParticles(match, dt);
}

// ---------- 武器 / 弹药 ----------

function startReload(match, p) {
  const w = WEAPONS[p.weapon];
  if (p.reloadT > 0 || p.ammo >= w.mag) return;
  p.reloadT = w.reload;
  p.fireBuffer = 0;
  match.events.push({ type: 'reload', id: p.id, weapon: w.id });
}

function tryFire(match, p) {
  const w = WEAPONS[p.weapon];
  const wants = (w.auto || (p.lab && p.lab.auto)) ? p.trigger : (p.triggerPressed || p.fireBuffer > 0);
  if (!wants || p.nextFire > 0 || p.reloadT > 0) return;

  if (p.ammo <= 0) {
    if (match.autoReload) startReload(match, p);
    return;
  }

  if (!(p.lab && p.lab.ammo)) p.ammo--;
  p.nextFire = w.interval / ((p.lab && p.lab.rate) || 1);
  if (!w.auto) p.fireBuffer = 0;
  const m = getMuzzle(p);

  for (let i = 0; i < w.pellets; i++) {
    let offset;
    if (w.pellets > 1) {
      // 霰弹：扇形均匀铺开 + 少量随机
      offset = ((i / (w.pellets - 1)) - 0.5) * 2 * w.spread + (Math.random() * 2 - 1) * w.spread * 0.25;
    } else {
      offset = (Math.random() * 2 - 1) * w.spread;
    }
    const a = p.aim + (p.lab && p.lab.steady ? 0 : offset);
    match.bullets.push({
      id: ++match.bulletSeq,
      x: m.x,
      y: m.y,
      vx: Math.cos(a) * w.speed,
      vy: Math.sin(a) * w.speed,
      damage: w.damage,
      crit: w.headshot || 1, // 命中头部时的伤害倍率
      owner: p.id,
      team: match.mode === 'teams' ? p.team : null, // 组队模式：子弹不会命中队友
      life: w.range,
      maxLife: w.range,
      color: w.color,
      kind: w.kind || 'bullet',
      pierce: w.pierce || 0,
      hit: null, // 穿透弹已命中的玩家 id
      explode: w.explode || null,
      heal: w.heal || 0,
      slow: w.slow || null,
      burn: !!w.burn, // 命中点燃目标（喷火器）
      gravity: w.gravity || 0, // 弹道下坠加速度（刀片刺网弹）
      net: w.net || null,
    });
  }

  // 枪身后坐 + 轻微后推（趴姿更稳）
  p.recoil = p.lab && p.lab.steady ? 0 : Math.min(1, p.recoil + 0.55);
  p.muzzleFlash = 0.055;
  if (w.kind === 'flame') p.flameT = 0.16;
  if (!(p.lab && p.lab.steady)) p.vx -= Math.cos(p.aim) * w.knock * 0.3 * (1 - p.proneT * 0.4);
  match.events.push({ type: 'shoot', id: p.id, weapon: w.id });

  // 打空弹夹：自动换弹（设置里可关，关掉后需要按 R）
  if (p.ammo <= 0 && match.autoReload) startReload(match, p);
}

// ---------- 子弹 ----------

function updateBullets(match, dt) {
  const bullets = match.bullets;
  const solids = match.world.solids;
  for (let i = bullets.length - 1; i >= 0; i--) {
    const b = bullets[i];
    if (b.gravity) b.vy += b.gravity * dt; // 受重力下坠（刀片刺网弹等抛物线弹道）
    const x1 = b.x + b.vx * dt;
    const y1 = b.y + b.vy * dt;

    const sHit = raycastSolids(b.x, b.y, x1, y1, solids);
    // 组队模式：跳过同队玩家（队友之间不挡子弹也不掉血）
    const pFilterTeam = match.mode === 'teams' ? b.team : null;
    const pHit = raycastPlayers(b.x, b.y, x1, y1, match.players, b.owner, b.hit, pFilterTeam);
    const ts = sHit ? sHit.t : Infinity;
    const tp = pHit ? pHit.t : Infinity;

    if (tp < ts && tp <= 1) {
      // 命中玩家：按落点是否在头部区域判定爆头
      const hx = pHit.x;
      const hy = pHit.y;
      const victim = pHit.player;
      const hz = headZone(victim);
      const headshot = hy >= hz.top - 0.01 && hy <= hz.bottom;
      const dmg = b.damage * (headshot ? b.crit || 1 : 1);

      // 吸血：命中时给发射者回血
      if (b.heal && !victim.shielded && !victim.lab?.guard) healPlayer(match, b.owner, b.heal);
      // 减速：命中使目标移动变慢
      if (!victim.shielded && b.slow && victim.alive && !(victim.lab && victim.lab.guard)) applySlow(victim, b.slow.amount, b.slow.time);
      // 点燃：喷火器火焰命中挂上燃烧状态（锁定生命的无敌状态不点燃）
      if (b.burn && victim.alive && !victim.shielded && !(victim.lab && victim.lab.guard)) applyBurn(victim, b.owner);
      damagePlayer(match, victim, dmg, b.owner, b.vx, b.vy, { headshot, x: hx, y: hy });

      if (b.explode) {
        // 火箭弹：命中即爆炸（直击伤害 + 爆风范围伤害）
        explode(match, hx, hy, b.explode, b.owner, b.color);
        bullets.splice(i, 1);
        continue;
      }
      if ((b.pierce || 0) > 0) {
        // 穿透弹：记录已命中目标并从命中点继续飞行（下一帧不会再次命中同一人）
        b.pierce--;
        if (!b.hit) b.hit = [];
        b.hit.push(victim.id);
        const sp = Math.hypot(b.vx, b.vy);
        b.life -= sp * dt * clamp(tp, 0, 1);
        b.x = hx;
        b.y = hy;
        if (b.life <= 0) bullets.splice(i, 1);
        continue;
      }
      bullets.splice(i, 1);
      continue;
    }
    if (ts <= 1) {
      // 打在墙面/板子上
      if (b.explode) {
        explode(match, sHit.x, sHit.y, b.explode, b.owner, b.color);
      } else if (b.kind === 'flame') {
        // 喷火器火焰落在朝上的地面/平台上：留下一小团火焰
        if (isGroundSurface(solids, sHit.x, sHit.y)) {
          const owner = match.players.find((p) => p.id === b.owner);
          if (owner) spawnGroundFire(match, sHit.x, sHit.y, owner);
        }
        spawnSparks(match, sHit.x, sHit.y, b.color, 2, Math.atan2(-b.vy, -b.vx), 120, 0.9);
      } else if (b.kind === 'net') {
        // 刀片刺网弹落在朝上的地面/平台上：铺开一张刺网（墙面/天花板只溅火花）
        if (isGroundSurface(solids, sHit.x, sHit.y)) {
          const owner = match.players.find((p) => p.id === b.owner);
          if (owner) spawnGroundNet(match, sHit.x, sHit.y, owner, b.net);
        }
        spawnSparks(match, sHit.x, sHit.y, '#ffd0d8', 7, Math.atan2(-b.vy, -b.vx), 240, 1.0);
        spawnSparks(match, sHit.x, sHit.y, b.color, 5, Math.atan2(-b.vy, -b.vx), 170, 0.9);
      } else {
        spawnSparks(match, sHit.x, sHit.y, b.color, 4, Math.atan2(-b.vy, -b.vx), 160, 0.9);
      }
      bullets.splice(i, 1);
      continue;
    }

    b.x = x1;
    b.y = y1;
    if (b.kind === 'rocket' && !match.net && Math.random() < dt * 80) spawnRocketTrail(match, b);
    b.life -= Math.hypot(b.vx, b.vy) * dt;
    if (b.life <= 0) {
      if (b.explode) explode(match, b.x, b.y, b.explode, b.owner, b.color);
      bullets.splice(i, 1);
    }
  }
}

// ---------- 地面火团（喷火器） ----------

function pointInSolids(solids, x, y) {
  for (const s of solids) {
    if (x < s.x || x > s.x + s.w || y < s.y || y > s.y + s.h) continue;
    if (solidContainsPoint(s, x, y)) return true;
  }
  return false;
}

// 命中点是否为「朝上的地面」：命中点正下方是实心、正上方是空的（墙 / 天花板 / 下表面不算）
function isGroundSurface(solids, x, y) {
  return pointInSolids(solids, x, y + 4) && !pointInSolids(solids, x, y - 4);
}

// 在地面 (x, y) 生成 / 刷新一小团火焰：附近已有火团只刷新剩余寿命，避免 20 发/秒的喷火把火团堆满地图
function spawnGroundFire(match, x, y, owner) {
  for (const f of match.fires) {
    if (Math.abs(f.x - x) <= FIRE_MERGE_DX && Math.abs(f.y - y) <= FIRE_MERGE_DY) {
      f.life = FIRE_LIFE;
      f.maxLife = FIRE_LIFE;
      return f;
    }
  }
  const fire = {
    id: ++match.fireSeq,
    x,
    y,
    r: FIRE_RADIUS,
    life: FIRE_LIFE,
    maxLife: FIRE_LIFE,
    owner: owner.id,
    team: match.mode === 'teams' ? owner.team : null,
  };
  match.fires.push(fire);
  if (match.fires.length > MAX_FIRES) match.fires.shift();
  return fire;
}

// 角色碰撞盒 [p.y - p.height, p.y] 与贴地伤害区 [piece.y - height, piece.y + 4] 是否重叠（水平按 r + 半身宽）
function inFloorHazard(p, piece, height) {
  if (Math.abs(p.x - piece.x) > piece.r + p.width * 0.5) return false;
  if (p.y < piece.y - height || p.y - p.height > piece.y + 4) return false;
  return true;
}

// 组队模式只保护队友；火团 / 刺网的主人自己不算队友，会被自己的火焰或刺网伤到
function floorHazardHitsTeam(match, piece, p) {
  return !(match.mode === 'teams' && piece.team != null && p.team === piece.team && p.id !== piece.owner);
}

// 推进所有玩家的燃烧状态（每 1 秒 1 点伤害）
function updateBurns(match, dt) {
  for (const p of match.players) {
    if (p.alive) updateBurn(match, p, dt);
  }
}

// 推进所有火团：角色碰到任意一团火（火焰柱从地面往上 FIRE_HEIGHT 高）就受灼烧，
// 但所有火团对同一玩家共用 0.5 秒冷却——不管同时踩着几团火，0.5 秒内只结算一次 2 点；
// 碰到瞬间立刻结算一次，持续停留每 0.5 秒一次
function updateFires(match, dt) {
  const fires = match.fires;
  for (let i = fires.length - 1; i >= 0; i--) {
    fires[i].life -= dt;
    if (fires[i].life <= 0) fires.splice(i, 1);
  }
  if (!fires.length) return;
  if (!match.fireNext) match.fireNext = new Map();
  const now = match.time;
  for (const p of match.players) {
    if (!p.alive) continue;
    let src = null;
    for (const f of fires) {
      if (!floorHazardHitsTeam(match, f, p)) continue;
      if (!inFloorHazard(p, f, FIRE_HEIGHT)) continue;
      src = f;
      break;
    }
    if (!src) continue;
    applyBurn(p, src.owner); // 站在火里会持续点燃（每帧刷新燃烧持续时间）
    const next = match.fireNext.get(p.id);
    if (next !== undefined && now < next) continue;
    match.fireNext.set(p.id, now + FIRE_TICK);
    damagePlayer(match, p, FIRE_DAMAGE, src.owner, 0, 0, {
      fire: true,
      x: p.x,
      y: p.y - p.height * 0.5,
    });
  }
}

// ---------- 燃烧状态（喷火器命中 / 地面火团） ----------

// 挂上 / 刷新燃烧：剩余时间刷新为 BURN_TIME；首次点燃从 1 秒后跳第一次伤害（重复施加不重置跳动节奏）
function applyBurn(p, ownerId) {
  if (!p || !p.alive) return;
  if (!(p.burnT > 0)) p.burnTick = BURN_TICK;
  p.burnT = Math.max(p.burnT || 0, BURN_TIME);
  p.burnBy = ownerId || 0;
}

// 推进燃烧状态：每 1 秒造成 1 点伤害（持续 3 秒共 3 跳 3 点）；燃尽 / 阵亡后自动清除
function updateBurn(match, p, dt) {
  if (!(p.burnT > 0)) return;
  p.burnT = Math.max(0, p.burnT - dt);
  p.burnTick -= dt;
  if (p.burnTick <= 0) {
    p.burnTick += BURN_TICK;
    if (p.burnTick <= 0) p.burnTick = BURN_TICK;
    if (p.alive) {
      damagePlayer(match, p, BURN_DAMAGE, p.burnBy, 0, 0, {
        burn: true,
        x: p.x,
        y: p.y - p.height * 0.5,
      });
    }
  }
  if (p.burnT <= 0 || !p.alive) {
    p.burnT = 0;
    p.burnTick = 0;
    p.burnBy = 0;
  }
}

// ---------- 地面刀片刺网（刺网发射器） ----------

// 在地面 (x, y) 铺开 / 刷新一张刀片刺网：附近已有刺网只刷新持续时间（避免两发叠在同一处双倍结算）
function spawnGroundNet(match, x, y, owner, cfg) {
  const c = cfg || NET_FALLBACK;
  const life = c.life || NET_FALLBACK.life;
  if (!match.nets) match.nets = [];
  for (const n of match.nets) {
    if (Math.abs(n.x - x) <= NET_MERGE_DX && Math.abs(n.y - y) <= NET_MERGE_DY) {
      n.life = life;
      n.maxLife = life;
      return n;
    }
  }
  const net = {
    id: ++match.netSeq,
    x,
    y,
    r: c.radius || NET_FALLBACK.radius,
    height: c.height || NET_FALLBACK.height,
    life,
    maxLife: life,
    dmg: c.damage || NET_FALLBACK.damage,
    tick: c.tick || NET_FALLBACK.tick,
    hits: new Map(), // 玩家 id → 该玩家下一次可被本张刺网结算的时间（接触瞬间先割一次，之后每 tick 秒一次）
    owner: owner.id,
    team: match.mode === 'teams' ? owner.team : null,
  };
  match.nets.push(net);
  if (match.nets.length > MAX_NETS) match.nets.shift();
  return net;
}

// 推进所有刺网：寿命到期移除；同一张刺网对同一玩家每 0.5 秒结算一次 5 点（首次接触立刻结算），
// 不同刺网各自独立结算；自己的刺网也会割到自己，组队模式不伤队友
function updateNets(match, dt) {
  const nets = match.nets;
  if (!nets || !nets.length) return;
  for (let i = nets.length - 1; i >= 0; i--) {
    const n = nets[i];
    n.life -= dt;
    if (n.life <= 0) {
      nets.splice(i, 1);
      continue;
    }
    if (!n.hits) n.hits = new Map();
    const now = match.time;
    for (const p of match.players) {
      if (!p.alive) continue;
      if (!floorHazardHitsTeam(match, n, p)) continue;
      if (!inFloorHazard(p, n, n.height || NET_FALLBACK.height)) continue;
      const next = n.hits.get(p.id);
      if (next !== undefined && now < next) continue;
      n.hits.set(p.id, now + (n.tick || NET_FALLBACK.tick));
      damagePlayer(match, p, n.dmg || NET_FALLBACK.damage, n.owner, 0, 0, {
        net: true,
        x: p.x,
        y: p.y - p.height * 0.5,
      });
    }
  }
}

// ---------- 特殊弹药：爆炸 / 吸血 / 减速 ----------

// 火箭弹尾迹（烟 + 火星）
function spawnRocketTrail(match, b) {
  if (match.headless) return;
  const ps = match.particles;
  if (ps.length > 560) return;
  const sp = Math.hypot(b.vx, b.vy) || 1;
  const ux = b.vx / sp;
  const uy = b.vy / sp;
  const life = 0.2 + Math.random() * 0.22;
  ps.push({
    x: b.x - ux * 11 + (Math.random() - 0.5) * 4,
    y: b.y - uy * 11 + (Math.random() - 0.5) * 4,
    vx: -ux * (30 + Math.random() * 50) + (Math.random() - 0.5) * 36,
    vy: -uy * 30 - 22 + (Math.random() - 0.5) * 26,
    gravity: -30,
    drag: 2.2,
    life,
    maxLife: life,
    size: 2 + Math.random() * 2.8,
    color: Math.random() < 0.45 ? '#ffb066' : '#9aa3b8',
  });
}

// 爆炸视觉：闪光 + 两层冲击波 + 火花（单机与联机客户端共用）
function explosionVisuals(match, x, y, radius, color = '#ff7a45') {
  if (match.headless) return;
  addEffect(match, { type: 'flash', x, y, r: radius * 0.95, color, life: 0.24, maxLife: 0.24 });
  addEffect(match, { type: 'ring', x, y, color: '#fff1c4', r0: 10, r1: radius * 1.05, life: 0.34, width: 4 });
  addEffect(match, { type: 'ring', x, y, color, r0: 6, r1: radius * 0.8, life: 0.26, width: 3 });
  spawnSparks(match, x, y, '#ffd27a', 24, 0, 440, Math.PI, 520);
  spawnSparks(match, x, y, color, 14, 0, 330, Math.PI, 420);
  spawnSparks(match, x, y, '#4a5066', 10, -Math.PI / 2, 150, 1.1, 280);
}

// 爆炸：范围伤害（距爆心越近越高、被实体墙挡住则无伤、组队不打队友）+ 冲击波击退（发射者自己可借爆风火箭跳，自伤打折）
function explode(match, x, y, ex, ownerId, color = '#ff7a45') {
  explosionVisuals(match, x, y, ex.radius, color);

  const solids = match.world.solids;
  const owner = match.players.find((q) => q.id === ownerId) || null;
  const hits = [];
  for (const p of match.players) {
    if (!p.alive) continue;
    if (p.shielded || p.lab?.guard) continue; // 锁定生命：不吃爆炸伤害与击退
    const isOwner = p.id === ownerId;
    // 组队模式：爆风不影响队友（也不推动队友）
    if (!isOwner && match.mode === 'teams' && owner && owner.team && p.team === owner.team) continue;
    const cx = p.x;
    const cy = p.y - p.height * 0.5;
    const d = Math.hypot(cx - x, cy - y);
    const reach = ex.radius + p.width * 0.5;
    if (d >= reach) continue;
    // 爆风会被实体墙挡住（发射者自身不受遮挡限制，贴墙也能炸自己）
    if (!isOwner) {
      // 爆心常落在命中点（地面 / 墙面边界）上，直接从爆心出发会被起点所在的实体误挡；
      // 先朝目标挪出一丁点再求遮挡，墙体在目标前方时依然会挡住
      const len = d || 1;
      const ox = x + ((cx - x) / len) * 0.05;
      const oy = y + ((cy - y) / len) * 0.05;
      if (raycastSolids(ox, oy, cx, cy, solids)) continue;
    }
    const k = clamp(1 - d / reach, 0, 1);
    let dmg = ex.min + (ex.damage - ex.min) * k;
    if (isOwner) dmg *= ex.selfMult ?? 0.35;
    if (dmg < 1) continue;
    const len = d || 1;
    const dx = (cx - x) / len;
    const dy = (cy - y) / len;
    const kv = ex.knock * (0.45 + 0.55 * k);
    if (isOwner) {
      // 火箭跳：向上抛得更明显
      p.vx += dx * kv * 0.9;
      p.vy = Math.min(p.vy, 0) - Math.min(860, kv * 1.5);
    } else {
      p.vx += dx * kv * 1.1;
      p.vy = Math.min(p.vy, 0) + dy * kv * 0.5 - kv * 0.5;
    }
    p.onGround = false;
    p.standingOn = null;
    hits.push({ p, dmg: Math.round(dmg * 10) / 10, dx, dy });
  }
  for (const h of hits) {
    if (!h.p.alive) continue;
    damagePlayer(match, h.p, h.dmg, ownerId, h.dx * 260, h.dy * 260, {
      x: h.p.x,
      y: h.p.y - h.p.height * 0.5,
      explosive: true,
    });
  }
  match.events.push({ type: 'explosion', x, y, radius: ex.radius, owner: ownerId, color });
}

// 吸血：给发射者回复生命（不超过上限）
function healPlayer(match, ownerId, amount) {
  const owner = match.players.find((q) => q.id === ownerId);
  if (!owner || !owner.alive || amount <= 0) return;
  if (owner.hp >= owner.maxHp) return;
  owner.hp = Math.min(owner.maxHp, owner.hp + amount);
  match.events.push({ type: 'heal', id: owner.id, amount, by: ownerId });
  if (match.headless) return;
  spawnSparks(match, owner.x + (Math.random() * 2 - 1) * 9, owner.y - owner.height * 0.6, '#7dffa8', 3, -Math.PI / 2, 95, 0.8, 120);
}

// 减速：取更强的减速比例并刷新持续时间
function applySlow(victim, amount, time) {
  if (!(amount > 0) || !(time > 0)) return;
  const curAmt = victim.slowT > 0 ? victim.slowAmt || 0 : 0;
  victim.slowAmt = Math.max(curAmt, amount);
  victim.slowT = Math.max(victim.slowT || 0, time);
}

// ---------- 伤害 / 死亡 / 重生 ----------

// 伤害视觉：受击闪白粒子、命中冲击环、伤害飘字、本地命中标记（单机与联机客户端共用）
function damageVisuals(match, victim, dmg, ownerId, vx, vy, info = {}) {
  if (match.headless) return;
  const headshot = !!info.headshot;
  const toLocal = !!match.local && victim === match.local;
  const fromLocal = !!match.local && ownerId === match.local.id;
  const hx = info.x ?? victim.x;
  const hy = info.y ?? victim.y - victim.height * 0.6;
  const dirA = Math.atan2(-vy, -vx);

  // 命中粒子 + 冲击波：爆头金色更大，普通红色；火焰灼烧 / 燃烧用橙色火星，刺网割伤用银白 + 绯红火花
  if (info.net) {
    spawnSparks(match, hx, hy, '#ffd0d8', 6, -Math.PI / 2, 240, 1.2);
    spawnSparks(match, hx, hy, '#ff6b81', 5, -Math.PI / 2, 170, 1.0);
    addEffect(match, { type: 'ring', x: hx, y: hy, color: '#ff8fa3', r0: 4, r1: 20, life: 0.18, width: 1.8 });
  } else if (info.fire || info.burn) {
    spawnSparks(match, hx, hy, '#ff9d3c', 5, -Math.PI / 2, 200, 1.0);
    spawnSparks(match, hx, hy, '#ffe1a1', 3, -Math.PI / 2, 140, 0.9);
  } else if (headshot) {
    spawnSparks(match, hx, hy, '#ffd166', 12, dirA, 320, 1.0);
    spawnSparks(match, hx, hy, '#fff3c4', 6, dirA, 220, 0.8);
    addEffect(match, { type: 'ring', x: hx, y: hy, color: '#ffd166', r0: 3, r1: 26, life: 0.24, width: 2.4 });
  } else {
    spawnSparks(match, hx, hy, '#ff8595', 8, dirA, 250, 0.9);
    spawnSparks(match, hx, hy, '#ffd0d6', 3, dirA, 180, 0.7);
  }

  // 伤害飘字（同一目标短时间内的多次命中合并成一条，霰弹不刷屏）
  addDamageFloater(match, victim, hx, hy, dmg, headshot, toLocal);

  // 本地玩家打中了人：准星命中反馈（击杀 > 爆头 > 普通）
  if (fromLocal) markHit(match, headshot ? 'head' : 'hit');
}

// 击杀视觉：阵亡爆散粒子 + 两层冲击波 + 击杀飘字 + 本地击杀标记
function killVisuals(match, victim, killer, headshot) {
  if (match.headless) return;
  const fromLocal = !!match.local && killer === match.local;
  const cx = victim.x;
  const cy = victim.y - victim.height * 0.55;
  const accent = (victim.palette && victim.palette.accent) || '#ff6b7a';
  const front = (victim.palette && victim.palette.front) || '#ffffff';
  spawnSparks(match, cx, cy, accent, 26, -Math.PI / 2, 420, 3.0, 520);
  spawnSparks(match, cx, cy, front, 14, -Math.PI / 2, 280, 3.0, 520);
  spawnSparks(match, cx, cy, '#ffffff', 8, -Math.PI / 2, 200, 3.14, 420);
  addEffect(match, { type: 'ring', x: cx, y: cy, color: accent, r0: 12, r1: 96, life: 0.42, width: 3.6 });
  addEffect(match, { type: 'ring', x: cx, y: cy, color: '#ffffff', r0: 4, r1: 58, life: 0.3, width: 2.2 });
  match.floaters.push({
    kind: 'kill',
    victim: victim.id,
    x: cx,
    y: cy - 24,
    vx: 0,
    vy: -30,
    life: 1.05,
    maxLife: 1.05,
    value: 0,
    text: headshot ? '爆头击杀' : '击杀',
    sub: fromLocal ? '+1' : '',
    crit: headshot,
    toLocal: fromLocal,
    pop: 1,
  });
  if (match.floaters.length > 60) match.floaters.splice(0, match.floaters.length - 60);
  if (fromLocal) markHit(match, 'kill');
}

function damagePlayer(match, victim, dmg, ownerId, vx, vy, info = {}) {
  if (!victim.alive) return;

  const headshot = !!info.headshot && !info.fire && !info.net && !info.burn;
  const hx = info.x ?? victim.x;
  const hy = info.y ?? victim.y - victim.height * 0.6;

  if (victim.shielded || victim.lab?.guard) return; // 锁定生命：不受伤害
  const source = match.players.find(p => p.id === ownerId);
  dmg *= match.roomLab?.damage ?? source?.lab?.damage ?? 1;
  victim.hp -= dmg;
  victim.hitFlash = HIT_FLASH_TIME; // 受击闪白（角色本体 + 受伤者红屏）
  victim.hpRegenDelay = HP_REGEN_DELAY; // 受伤重置呼吸回血计时
  victim.regenning = false;
  const sp = Math.hypot(vx, vy) || 1;
  victim.vx += (vx / sp) * 34 * (headshot ? 1.3 : 1); // 爆头击退更猛一点

  // 视觉：粒子 / 飘字 / 命中标记（服务器 headless 跳过）
  damageVisuals(match, victim, dmg, ownerId, vx, vy, { headshot, x: hx, y: hy, fire: !!info.fire, net: !!info.net, burn: !!info.burn });
  match.events.push({ type: 'damage', target: victim.id, by: ownerId, dmg, headshot, fire: !!info.fire, net: !!info.net, burn: !!info.burn, x: hx, y: hy, vx, vy });

  if (victim.hp <= 0) {
    victim.hp = 0;
    victim.alive = false;
    victim.deaths++;
    victim.respawn = RESPAWN_TIME;
    victim.trigger = false;
    victim.triggerPressed = false;
    victim.fireBuffer = 0;
    victim.reloadT = 0;
    victim.jetPower = 0;
    victim.jetting = false;
    victim.rollT = 0;
    victim.burnT = 0; // 阵亡清除燃烧（重生后不再灼烧）
    victim.burnTick = 0;
    victim.burnBy = 0;

    const killer = match.players.find((p) => p.id === ownerId) || null;
    // 自杀（火箭跳 / 自己的爆炸）不计击杀
    if (killer && killer.id !== victim.id) killer.kills++;

    killVisuals(match, victim, killer, headshot);
    const cx = victim.x;
    const cy = victim.y - victim.height * 0.55;
    match.events.push({
      type: 'kill',
      killer: killer && killer.id !== victim.id ? killer.id : null,
      victim: victim.id,
      headshot,
      x: cx,
      y: cy,
    });
  }
}

// 联机客户端：把服务器广播的事件还原成粒子 / 飘字 / 冲击波 / 命中标记
export function playNetEvent(match, ev) {
  if (!match || match.headless || !ev) return;
  switch (ev.type) {
    case 'damage': {
      const victim = match.players.find((p) => p.id === ev.target);
      if (!victim) break;
      damageVisuals(match, victim, ev.dmg, ev.by, ev.vx || 0, ev.vy || 0, {
        headshot: !!ev.headshot,
        fire: !!ev.fire,
        net: !!ev.net,
        burn: !!ev.burn,
        x: ev.x,
        y: ev.y,
      });
      break;
    }
    case 'kill': {
      const victim = match.players.find((p) => p.id === ev.victim);
      if (!victim) break;
      const killer = match.players.find((p) => p.id === ev.killer) || null;
      killVisuals(match, victim, killer, !!ev.headshot);
      break;
    }
    case 'explosion':
      explosionVisuals(match, ev.x, ev.y, ev.radius, ev.color || '#ff7a45');
      break;
    case 'heal': {
      const owner = match.players.find((p) => p.id === ev.id);
      if (owner && owner.alive && !match.headless) {
        spawnSparks(match, owner.x + (Math.random() * 2 - 1) * 9, owner.y - owner.height * 0.6, '#7dffa8', 3, -Math.PI / 2, 95, 0.8, 120);
      }
      break;
    }
    default:
      break;
  }
}

// 准星命中标记：按 击杀 > 爆头 > 普通 的优先级刷新
function markHit(match, kind) {
  if (match.headless) return;
  const cur = match.hitMark > 0 ? HIT_MARK_RANK[match.hitKind] || 0 : 0;
  if (HIT_MARK_RANK[kind] < cur) return;
  match.hitKind = kind;
  match.hitMark = HIT_MARK_TIME[kind];
  match.hitMarkMax = match.hitMark;
}

// 世界空间伤害飘字：同目标短时间内的多次命中累加数值并重新弹一下
function addDamageFloater(match, victim, x, y, dmg, headshot, toLocal) {
  if (match.headless) return;
  const prev = match.floaters.find(
    (f) => f.kind === 'dmg' && f.victim === victim.id && f.maxLife - f.life < 0.08,
  );
  if (prev) {
    prev.value += dmg;
    prev.crit = prev.crit || headshot;
    prev.life = 0.82;
    prev.maxLife = 0.82;
    prev.pop = 1;
    return;
  }
  match.floaters.push({
    kind: 'dmg',
    victim: victim.id,
    x: x + (Math.random() * 2 - 1) * 7,
    y: y - (headshot ? 46 : 14), // 爆头飘字放到名牌上方，不挡名字和准星
    vx: (Math.random() * 2 - 1) * 26,
    vy: headshot ? -92 : -80,
    life: 0.82,
    maxLife: 0.82,
    value: dmg,
    crit: headshot,
    toLocal,
    pop: 1,
  });
  if (match.floaters.length > 60) match.floaters.splice(0, match.floaters.length - 60);
}

function addEffect(match, e) {
  if (match.headless) return;
  match.effects.push({ maxLife: e.life, ...e });
  if (match.effects.length > 40) match.effects.splice(0, match.effects.length - 40);
}

// 重生点「附近」的安全半径：此半径内没有存活敌人，该重生点就可以被选中
export const SPAWN_SAFE_RADIUS = 460;

// 重生点选择：不再挑「离敌人最远」的点，而是把所有「附近（SPAWN_SAFE_RADIUS 内）没有存活敌人」的重生点都收进候选池，
// 在候选之间等概率随机，让重生位置分散、更随机；只有当所有重生点附近都有敌人（被堵家）时，
// 才退回选离最近敌人最远的那个点。组队模式同队不算威胁，且只在所属队伍的重生点池里选（蓝队左侧 / 红队右侧，地图里可自定义）。
export function pickSpawn(match, p) {
  const world = match.world;
  let pts = world.spawnPoints;
  if (match.mode === 'teams' && p.team) {
    const tp = world.teamSpawns && world.teamSpawns[p.team];
    if (tp && tp.length) pts = tp;
  }
  if (!pts || pts.length === 0) pts = world.spawnPoints;
  if (!pts || pts.length === 0) return world.spawn;
  const r2 = SPAWN_SAFE_RADIUS * SPAWN_SAFE_RADIUS;
  const safe = [];
  let best = pts[0];
  let bestNear = -1;
  for (const pt of pts) {
    let nearest = Infinity; // 最近敌人的距离平方
    for (const o of match.players) {
      if (o === p || !o.alive) continue;
      if (match.mode === 'teams' && p.team && o.team === p.team) continue;
      const dx = o.x - pt.x;
      const dy = o.y - pt.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < nearest) nearest = d2;
    }
    if (nearest >= r2) safe.push(pt);
    if (nearest > bestNear) {
      bestNear = nearest;
      best = pt;
    }
  }
  if (safe.length) return safe[(Math.random() * safe.length) | 0];
  return best;
}

function respawnPlayer(match, p) {
  const pt = pickSpawn(match, p);
  const { kills, deaths } = p;
  Object.assign(p, createPlayer(pt.x, pt.y));
  p.kills = kills;
  p.deaths = deaths;
  p.hp = p.maxHp;
  p.alive = true;
  p.respawn = 0;
  p.regenning = false;
  p.hpRegenDelay = 0;
  // 人机重生时随机换一把主武器 + 一把副武器（单人修改器固定了某槽位时用固定武器）；真人玩家应用阵亡期间选择的武器与存活时按 B 预约的待生效武器（当前槽位也保留）
  if (p.isBot) {
    randomizeBotLoadout(p);
    applyBotFixedLoadout(match, p);
  } else applyPendingLoadout(p);
  refillSlots(p);
  p.reloadT = 0;
  p.nextFire = 0.25;
  p.fireBuffer = 0;
  p.trigger = false;
  p.triggerPressed = false;
  p.muzzleFlash = 0;
  p.flameT = 0;
  p.recoil = 0;
  p.hitFlash = 0;
  p.burnT = 0;
  p.burnTick = 0;
  p.burnBy = 0;
  if (match.fireNext) match.fireNext.delete(p.id); // 重生后重新计算火焰灼烧冷却
  if (p.ai) {
    p.ai.aggroT = getBotSkill(match.botSkill).aggro;
    p.ai.jumpHold = 0;
    p.ai.stuckT = 0;
    p.ai.flyT = 0;
    p.ai.burstT = 0;
    p.ai.swapCd = 0;
    p.ai.assault = false;
    p.ai.plan = null;
    p.ai.targetId = null;
    p.ai.target = null;
    p.ai.pickT = 0;
    p.ai.higherT = 0;
    p.ai.assaultCd = 0;
    p.ai.planCd = 0;
    p.ai.stuckCd = 0;
    p.ai.flyDir = 0;
    p.ai.flyStall = 0;
    p.ai.detourT = 0;
    p.ai.detourDir = 0;
    p.ai.giveUpT = 0;
    p.ai.blockAge = 0;
    p.ai.blockCount = 0;
    p.ai.farChase = false;
    p.ai.nearBack = false;
    p.ai.climb = null;
    p.ai.climbFail = 0;
    p.ai.jumpFail = 0;
    p.ai.jumpFailT = 0;
    p.ai.edgeSide = 0;
    p.ai.edgeT = 0;
    p.ai.losT = 0;
    p.ai.approach = 0;
    p.ai.approachT = 0;
    p.ai.dropDir = 0;
    p.ai.dropY = 0;
    p.ai.narrowT = 0;
    p.ai.narrowY = 0;
    p.ai.flipAge = 9;
    p.ai.bandHold = 0;
    p.ai.edgeSeek = false;
    p.ai.seekDir = 0;
    p.ai.seekTid = null;
    p.ai.seekY = 0;
    p.ai.walkDir = 1;
    p.ai.dodgeT = 0;
    p.ai.dodgeKind = '';
    p.ai.dodgeDir = 0;
    p.ai.dodgeStarted = false;
    p.ai.dodgeCd = 0;
  }
  match.events.push({ type: 'respawn', id: p.id, x: pt.x, y: pt.y });
}

// ---------- 粒子 ----------

export function spawnSparks(match, x, y, color, count, baseAngle = 0, speed = 180, spread = 1.1, gravity = 420) {
  if (match.headless) return;
  const ps = match.particles;
  for (let i = 0; i < count; i++) {
    const a = baseAngle + (Math.random() * 2 - 1) * spread;
    const sp = speed * (0.35 + Math.random() * 0.65);
    const life = 0.22 + Math.random() * 0.3;
    ps.push({
      x,
      y,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp,
      gravity,
      drag: 2.2,
      life,
      maxLife: life,
      size: 1.6 + Math.random() * 2.2,
      color,
    });
  }
  if (ps.length > 600) ps.splice(0, ps.length - 600);
}

// 喷气尾焰小粒子：从肩背后方沿推力反方向喷出
function emitJetSparks(match, p, dt) {
  if (match.headless) return;
  const ps = match.particles;
  if (ps.length > 560 || Math.random() > dt * 46) return;
  const s = getShoulderPoint(p);
  const len = Math.hypot(p.jetWX, p.jetWY) || 1;
  const ux = p.jetWX / len;
  const uy = p.jetWY / len;
  const ex = s.x - ux * 9 + (Math.random() - 0.5) * 5;
  const ey = s.y - uy * 9 + (Math.random() - 0.5) * 5 + 3;
  const a = Math.atan2(-uy, -ux) + (Math.random() - 0.5) * 0.55;
  const sp = 110 + Math.random() * 150;
  const life = 0.16 + Math.random() * 0.2;
  ps.push({
    x: ex,
    y: ey,
    vx: Math.cos(a) * sp,
    vy: Math.sin(a) * sp,
    gravity: 30,
    drag: 2.6,
    life,
    maxLife: life,
    size: 1.3 + Math.random() * 1.9,
    color: Math.random() < 0.5 ? '#7ff3e6' : '#ffd27a',
  });
}

function updateParticles(match, dt) {
  const ps = match.particles;
  for (let i = ps.length - 1; i >= 0; i--) {
    const q = ps[i];
    q.life -= dt;
    if (q.life <= 0) {
      ps.splice(i, 1);
      continue;
    }
    const drag = Math.exp(-q.drag * dt);
    q.vx *= drag;
    q.vy = q.vy * drag + q.gravity * dt;
    q.x += q.vx * dt;
    q.y += q.vy * dt;
  }
}
