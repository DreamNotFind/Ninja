// 对局逻辑：玩家/人机的生命周期、开火、子弹飞行与命中、伤害、死亡与重生
// 纯逻辑无 DOM 依赖，之后上服务端时可整体复用（把 localCtl 换成网络输入包）
import { createPlayer, updatePlayer, updateAim, getMuzzle } from './player.js';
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
    events: [], // 本帧事件（击杀/开火等），之后接音效/联机广播用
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
    nextFire: 0,
    fireBuffer: 0, // 单发武器的预输入缓冲（切枪/冷却期间的点击不会丢）
    trigger: false,
    triggerPressed: false,
    muzzleFlash: 0,
    recoil: 0,
    hitFlash: 0,
    kills: 0,
    deaths: 0,
  });
  match.players.push(p);
  return p;
}

// 推进一帧对局。localCtl: { left,right,jumpHeld,jumpPressed,crouch, aim:{x,y}, trigger, triggerPressed, weaponSlot, cycleWeapon, wheel }
export function updateMatch(match, dt, localCtl) {
  match.time += dt;
  match.hitMark = Math.max(0, match.hitMark - dt);
  match.events.length = 0;

  const hero = match.local;
  const world = match.world;

  // ---- 本地玩家 ----
  if (hero.alive) applyWeaponSwitch(hero, localCtl);
  updatePlayer(
    hero,
    hero.alive
      ? {
          left: localCtl.left,
          right: localCtl.right,
          jumpHeld: localCtl.jumpHeld,
          jumpPressed: localCtl.jumpPressed,
          crouch: localCtl.crouch,
        }
      : { left: false, right: false, jumpHeld: false, jumpPressed: false, crouch: false },
    dt,
    world,
  );
  if (hero.alive) updateAim(hero, localCtl.aim);
  hero.trigger = hero.alive && !!localCtl.trigger;
  hero.triggerPressed = hero.alive && !!localCtl.triggerPressed;

  // ---- 人机 ----
  updateBot(match, match.bot, dt);

  // ---- 通用：冷却、开火、重生 ----
  for (const p of match.players) {
    p.muzzleFlash = Math.max(0, p.muzzleFlash - dt);
    p.recoil = Math.max(0, p.recoil - dt * 11);
    p.hitFlash = Math.max(0, p.hitFlash - dt);

    if (!p.alive) {
      p.respawn -= dt;
      if (p.respawn <= 0) respawnPlayer(match, p);
      continue;
    }

    if (p.triggerPressed) p.fireBuffer = 0.12;
    else p.fireBuffer = Math.max(0, p.fireBuffer - dt);
    p.nextFire = Math.max(0, p.nextFire - dt);
    tryFire(match, p);
    p.triggerPressed = false;
  }

  updateBullets(match, dt);
  updateParticles(match, dt);
}

// ---------- 武器 ----------

function applyWeaponSwitch(p, ctl) {
  const n = WEAPONS.length;
  const prev = p.weapon;
  if (ctl.weaponSlot != null && ctl.weaponSlot >= 0 && ctl.weaponSlot < n) p.weapon = ctl.weaponSlot;
  else if (ctl.cycleWeapon) p.weapon = (p.weapon + 1) % n;
  else if (ctl.wheel) p.weapon = (p.weapon + ctl.wheel + n * 4) % n;
  if (p.weapon !== prev) p.nextFire = Math.max(p.nextFire, 0.12); // 切枪小延迟
}

function tryFire(match, p) {
  const w = WEAPONS[p.weapon];
  const wants = w.auto ? p.trigger : (p.triggerPressed || p.fireBuffer > 0);
  if (!wants || p.nextFire > 0) return;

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

  // 枪身后坐 + 轻微后推
  p.recoil = Math.min(1, p.recoil + 0.55);
  p.muzzleFlash = 0.055;
  p.vx -= Math.cos(p.aim) * w.knock * 0.3;
  match.events.push({ type: 'shoot', id: p.id, weapon: w.id });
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
      // 打在墙面/平台上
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
  Object.assign(p, createPlayer(pt.x, pt.y));
  p.hp = p.maxHp;
  p.alive = true;
  p.respawn = 0;
  p.nextFire = 0.2;
  p.fireBuffer = 0;
  p.trigger = false;
  p.triggerPressed = false;
  p.muzzleFlash = 0;
  p.recoil = 0;
  p.hitFlash = 0;
  if (p.ai) p.ai.aggroT = 1.2;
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
