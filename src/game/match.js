// 对局逻辑：玩家/人机的生命周期、开火、弹药与换弹、子弹飞行与命中、伤害、呼吸回血、死亡与重生
// 纯逻辑无 DOM 依赖，之后上服务端时可整体复用（把 localCtl 换成网络输入包）
import { createPlayer, updatePlayer, updateAim, getMuzzle, getShoulderPoint } from './player.js';
import { WEAPONS } from './weapons.js';
import { raycastSolids, raycastPlayers } from './combat.js';
import { createBotState, updateBot } from './bot.js';

// 角色配色：本地玩家（米白 + 红）与人机（淡紫 + 琥珀）区分
const PALETTES = {
  hero: {
    front: '#f7f2e6', back: '#a8a5bd', accent: '#ff4d5e', accentDark: '#c72c44',
    eye: '#141a33', gunBody: '#10142a', gunEdge: '#4b5b8f', gunAccent: '#5eead4', tag: '#5eead4',
  },
  bot: {
    front: '#e9defc', back: '#a394c9', accent: '#ffb347', accentDark: '#c97f1f',
    eye: '#171332', gunBody: '#16122c', gunEdge: '#6b5d92', gunAccent: '#ffb347', tag: '#ffb347',
  },
};

export const MAX_HP = 100;
export const RESPAWN_TIME = 2.5;
export const HP_REGEN_DELAY = 4.0; // 脱战多久后开始呼吸回血
export const HP_REGEN_RATE = 9; // 每秒回血

const NEUTRAL_CTL = {
  left: false, right: false, jumpHeld: false, jumpPressed: false,
  crouch: false, prone: false, jet: false,
};

export function createMatch(world) {
  const match = {
    world,
    time: 0,
    players: [],
    bullets: [],
    particles: [],
    nextId: 1,
    local: null,
    bot: null,
    hitMark: 0, // 本地玩家命中敌人的准星反馈计时
    autoReload: true, // 设置面板可关：打空弹夹是否自动换弹
    events: [], // 本帧事件（击杀/开火/换弹等），之后接音效/联机广播用
  };

  const hero = spawnEntity(match, {
    name: '你',
    isBot: false,
    palette: PALETTES.hero,
    x: world.spawn.x,
    y: world.spawn.y,
  });
  const bot = spawnEntity(match, {
    name: '人机·影',
    isBot: true,
    palette: PALETTES.bot,
    x: world.botSpawn.x,
    y: world.botSpawn.y,
  });
  bot.ai = createBotState();

  match.local = hero;
  match.bot = bot;
  return match;
}

function spawnEntity(match, o) {
  const p = createPlayer(o.x, o.y);
  Object.assign(p, {
    id: match.nextId++,
    name: o.name,
    isBot: o.isBot,
    palette: o.palette,
    hp: MAX_HP,
    maxHp: MAX_HP,
    alive: true,
    respawn: 0,
    weapon: 0,
    ammo: WEAPONS[0].mag,
    reloadT: 0, // 换弹剩余时间
    nextFire: 0,
    fireBuffer: 0, // 单发武器的预输入缓冲（切枪/冷却期间的点击不会丢）
    trigger: false,
    triggerPressed: false,
    muzzleFlash: 0,
    recoil: 0,
    hitFlash: 0,
    hpRegenDelay: 0,
    regenning: false,
    kills: 0,
    deaths: 0,
  });
  match.players.push(p);
  return p;
}

// 推进一帧对局。
// localCtl: { left,right,jumpHeld,jumpPressed,crouch,prone,jet,reloadPressed, aim:{x,y}, trigger, triggerPressed, weaponSlot, cycleWeapon, wheel }
export function updateMatch(match, dt, localCtl) {
  match.time += dt;
  match.hitMark = Math.max(0, match.hitMark - dt);
  match.events.length = 0;

  const hero = match.local;
  const world = match.world;

  // ---- 本地玩家：存活时锁定武器，只有阵亡倒计时里才能换枪 ----
  if (hero.alive) {
    if (localCtl.reloadPressed) startReload(match, hero);
    updatePlayer(
      hero,
      {
        left: localCtl.left,
        right: localCtl.right,
        jumpHeld: localCtl.jumpHeld,
        jumpPressed: localCtl.jumpPressed,
        crouch: localCtl.crouch,
        prone: localCtl.prone,
        jet: localCtl.jet,
      },
      dt,
      world,
    );
    updateAim(hero, localCtl.aim);
    hero.trigger = !!localCtl.trigger;
    hero.triggerPressed = !!localCtl.triggerPressed;
  } else {
    applyWeaponSwitch(hero, localCtl);
    updatePlayer(hero, NEUTRAL_CTL, dt, world);
    hero.trigger = false;
    hero.triggerPressed = false;
  }

  // ---- 人机 ----
  updateBot(match, match.bot, dt);

  // ---- 通用：冷却、回血、换弹、开火、重生 ----
  for (const p of match.players) {
    p.muzzleFlash = Math.max(0, p.muzzleFlash - dt);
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

  // 喷气尾焰粒子
  for (const p of match.players) {
    if (p.alive && p.jetting && p.jetPower > 0.3) emitJetSparks(match, p, dt);
  }

  updateBullets(match, dt);
  updateParticles(match, dt);
}

// ---------- 武器 / 弹药 ----------

// 只在阵亡状态调用：换枪立即给新枪装满弹夹，重生时按新武器出枪
function applyWeaponSwitch(p, ctl) {
  const n = WEAPONS.length;
  const prev = p.weapon;
  if (ctl.weaponSlot != null && ctl.weaponSlot >= 0 && ctl.weaponSlot < n) p.weapon = ctl.weaponSlot;
  else if (ctl.cycleWeapon) p.weapon = (p.weapon + 1) % n;
  else if (ctl.wheel) p.weapon = (p.weapon + ctl.wheel + n * 4) % n;
  if (p.weapon !== prev) {
    p.nextFire = 0;
    p.reloadT = 0;
    p.fireBuffer = 0;
    p.ammo = WEAPONS[p.weapon].mag;
    p.muzzleFlash = 0;
    p.recoil = 0;
  }
}

function startReload(match, p) {
  const w = WEAPONS[p.weapon];
  if (p.reloadT > 0 || p.ammo >= w.mag) return;
  p.reloadT = w.reload;
  p.fireBuffer = 0;
  match.events.push({ type: 'reload', id: p.id, weapon: w.id });
}

function tryFire(match, p) {
  const w = WEAPONS[p.weapon];
  const wants = w.auto ? p.trigger : (p.triggerPressed || p.fireBuffer > 0);
  if (!wants || p.nextFire > 0 || p.reloadT > 0) return;

  if (p.ammo <= 0) {
    if (match.autoReload) startReload(match, p);
    return;
  }

  p.ammo--;
  p.nextFire = w.interval;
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
    const a = p.aim + offset;
    match.bullets.push({
      x: m.x,
      y: m.y,
      vx: Math.cos(a) * w.speed,
      vy: Math.sin(a) * w.speed,
      damage: w.damage,
      owner: p.id,
      life: w.range,
      color: w.color,
    });
  }

  // 枪身后坐 + 轻微后推（趴姿更稳）
  p.recoil = Math.min(1, p.recoil + 0.55);
  p.muzzleFlash = 0.055;
  p.vx -= Math.cos(p.aim) * w.knock * 0.3 * (1 - p.proneT * 0.4);
  match.events.push({ type: 'shoot', id: p.id, weapon: w.id });

  // 打空弹夹：自动换弹（设置里可关，关掉后需要按 R）
  if (p.ammo <= 0 && match.autoReload) startReload(match, p);
}

// ---------- 子弹 ----------

function updateBullets(match, dt) {
  const bullets = match.bullets;
  for (let i = bullets.length - 1; i >= 0; i--) {
    const b = bullets[i];
    const x1 = b.x + b.vx * dt;
    const y1 = b.y + b.vy * dt;

    const sHit = raycastSolids(b.x, b.y, x1, y1, match.world.solids);
    const pHit = raycastPlayers(b.x, b.y, x1, y1, match.players, b.owner);
    const ts = sHit ? sHit.t : Infinity;
    const tp = pHit ? pHit.t : Infinity;

    if (tp < ts && tp <= 1) {
      // 命中玩家
      const hx = b.x + (x1 - b.x) * tp;
      const hy = b.y + (y1 - b.y) * tp;
      damagePlayer(match, pHit.player, b.damage, b.owner, b.vx, b.vy);
      spawnSparks(match, hx, hy, '#ff8595', 6, Math.atan2(-b.vy, -b.vx), 220, 0.9);
      bullets.splice(i, 1);
      continue;
    }
    if (ts <= 1) {
      // 打在墙面/板子上
      spawnSparks(match, sHit.x, sHit.y, b.color, 4, Math.atan2(-b.vy, -b.vx), 160, 0.9);
      bullets.splice(i, 1);
      continue;
    }

    b.x = x1;
    b.y = y1;
    b.life -= Math.hypot(b.vx, b.vy) * dt;
    if (b.life <= 0) bullets.splice(i, 1);
  }
}

// ---------- 伤害 / 死亡 / 重生 ----------

function damagePlayer(match, victim, dmg, ownerId, vx, vy) {
  if (!victim.alive) return;

  victim.hp -= dmg;
  victim.hitFlash = 0.18;
  victim.hpRegenDelay = HP_REGEN_DELAY; // 受伤重置呼吸回血计时
  victim.regenning = false;
  const sp = Math.hypot(vx, vy) || 1;
  victim.vx += (vx / sp) * 34;

  // 本地玩家打中了人：准星命中提示
  if (ownerId === match.local.id) match.hitMark = 0.16;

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

    const killer = match.players.find((p) => p.id === ownerId);
    if (killer) killer.kills++;

    // 阵亡爆散粒子（按角色主题色）
    spawnSparks(match, victim.x, victim.y - victim.height * 0.55, victim.palette.accent, 20, -Math.PI / 2, 360, 3.0, 500);
    spawnSparks(match, victim.x, victim.y - victim.height * 0.55, victim.palette.front, 10, -Math.PI / 2, 240, 3.0, 500);

    match.events.push({ type: 'kill', killer: killer ? killer.id : null, victim: victim.id });
  }
}

// 选择离所有存活敌人尽量远的重生点（带一点随机）
function pickSpawn(match, p) {
  const pts = match.world.spawnPoints;
  let best = pts[0];
  let bestScore = -Infinity;
  for (const pt of pts) {
    let nearest = Infinity;
    for (const o of match.players) {
      if (o === p || !o.alive) continue;
      nearest = Math.min(nearest, Math.hypot(o.x - pt.x, o.y - pt.y));
    }
    const score = (nearest === Infinity ? 1e9 : nearest) + Math.random() * 120;
    if (score > bestScore) {
      bestScore = score;
      best = pt;
    }
  }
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
  // 人机重生时随机换一把枪；本地玩家保留阵亡期间选好的枪
  if (p.isBot) p.weapon = Math.floor(Math.random() * WEAPONS.length);
  p.ammo = WEAPONS[p.weapon].mag;
  p.reloadT = 0;
  p.nextFire = 0.25;
  p.fireBuffer = 0;
  p.trigger = false;
  p.triggerPressed = false;
  p.muzzleFlash = 0;
  p.recoil = 0;
  p.hitFlash = 0;
  if (p.ai) {
    p.ai.aggroT = 1.2;
    p.ai.jumpHold = 0;
    p.ai.stuckT = 0;
    p.ai.flyT = 0;
    p.ai.burstT = 0;
  }
  match.events.push({ type: 'respawn', id: p.id });
}

// ---------- 粒子 ----------

export function spawnSparks(match, x, y, color, count, baseAngle = 0, speed = 180, spread = 1.1, gravity = 420) {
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
