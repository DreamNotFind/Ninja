// 联机协议共用：输入位编码、玩家/子弹快照压缩与还原、客户端预测的移动回放
// 服务端（server/rooms.js）与客户端（src/net/session.js）共用，保证两端字段完全一致。
import { createPlayer, updatePlayer } from './player.js';
import { paletteForTheme } from './themes.js';

export const NET_PROTOCOL_VERSION = 1;
export const INPUT_STEP = 1 / 60;
export const SNAPSHOT_EVERY = 2; // 服务器每 2 个 60Hz tick 发一次快照（30Hz）

// 输入按键位（keys 整数位掩码）
export const INPUT_BITS = {
  left: 1,
  right: 2,
  jumpHeld: 4,
  jumpPressed: 8,
  crouch: 16,
  prone: 32,
  jet: 64,
  trigger: 128,
  triggerPressed: 256,
  reloadPressed: 512,
};
export const SLOT_SHIFT = 10; // 2 bit：0 无 / 1 主武器 / 2 副武器 / 3 互换
export const SLOT_CMD = { none: 0, primary: 1, secondary: 2, swap: 3 };

export function encodeInput(ctl) {
  let k = 0;
  if (ctl.left) k |= INPUT_BITS.left;
  if (ctl.right) k |= INPUT_BITS.right;
  if (ctl.jumpHeld) k |= INPUT_BITS.jumpHeld;
  if (ctl.jumpPressed) k |= INPUT_BITS.jumpPressed;
  if (ctl.crouch) k |= INPUT_BITS.crouch;
  if (ctl.prone) k |= INPUT_BITS.prone;
  if (ctl.jet) k |= INPUT_BITS.jet;
  if (ctl.trigger) k |= INPUT_BITS.trigger;
  if (ctl.triggerPressed) k |= INPUT_BITS.triggerPressed;
  if (ctl.reloadPressed) k |= INPUT_BITS.reloadPressed;
  const sc =
    ctl.slot === 'primary' ? SLOT_CMD.primary :
    ctl.slot === 'secondary' ? SLOT_CMD.secondary :
    ctl.slot === 'swap' ? SLOT_CMD.swap : 0;
  k |= (sc & 3) << SLOT_SHIFT;
  return k;
}

export function slotCmdFromKeys(keys) {
  const sc = ((keys >> SLOT_SHIFT) & 3) || 0;
  return sc === 1 ? 'primary' : sc === 2 ? 'secondary' : sc === 3 ? 'swap' : null;
}

const r0 = (v) => Math.round(Number.isFinite(v) ? v : 0);
const r1 = (v) => Math.round((Number.isFinite(v) ? v : 0) * 10) / 10;
const r2 = (v) => Math.round((Number.isFinite(v) ? v : 0) * 100) / 100;
const r3 = (v) => Math.round((Number.isFinite(v) ? v : 0) * 1000) / 1000;

// 服务器 → 客户端的玩家状态快照（短键名减少流量；包含本地预测回放所需的全部物理字段）
export function packPlayer(p) {
  const s0 = p.slots && p.slots.primary ? p.slots.primary : { weapon: p.weapon, ammo: p.ammo };
  const s1 = p.slots && p.slots.secondary ? p.slots.secondary : { weapon: p.weapon, ammo: p.ammo };
  return {
    i: p.id,
    x: r1(p.x), y: r1(p.y), vx: r0(p.vx), vy: r0(p.vy),
    a: r3(p.aim), f: p.facing >= 0 ? 1 : -1, h: r1(p.height),
    sh: p.shielded === true,
    hp: r1(p.hp), mh: r1(p.maxHp), al: p.alive ? 1 : 0, rs: Math.max(0, r1(p.respawn)),
    en: r1(p.energy), ei: r2(p.energyIdle), jp: r2(p.jetPower), jw: r3(p.jetWX), jv: r3(p.jetWY), jt: p.jetting ? 1 : 0,
    ck: r2(p.crouchK), ct: r2(p.crouchT), pt: r2(p.proneT), fl: p.forcedLow ? 1 : 0,
    ab: r2(p.airBlend), ph: r2(p.runPhase), cm: r2(p.crouchMove),
    og: p.onGround ? 1 : 0, cy: r2(p.coyote), jb: r2(p.jumpBuffer), jh: p.jumpHeld ? 1 : 0,
    rt: r2(p.rollT), ru: p.rollUsed ? 1 : 0, rx: r2(p.rollDirX), ry: r2(p.rollDirY),
    st: r2(p.slowT), sa: r2(p.slowAmt), bt: r2(p.burnT || 0),
    mf: r2(p.muzzleFlash), ft: r2(p.flameT || 0), rc: r2(p.recoil), hf: r2(p.hitFlash), rg: p.regenning ? 1 : 0,
    w: p.weapon, am: p.ammo, rl: r2(p.reloadT), sl: p.slot === 'secondary' ? 1 : 0,
    s0: [s0.weapon, s0.ammo], s1: [s1.weapon, s1.ammo],
    pq: p.pending ? [Number.isInteger(p.pending.primary) ? p.pending.primary : -1, Number.isInteger(p.pending.secondary) ? p.pending.secondary : -1] : undefined,
    k: p.kills, d: p.deaths, sq: p.lastSeq || 0,
  };
}

// 把压缩快照写回（客户端）渲染/预测用的角色对象
export function applyPlayerSnap(p, s) {
  p.x = s.x;
  p.y = s.y;
  p.vx = s.vx;
  p.vy = s.vy;
  p.aim = s.a;
  p.facing = s.f >= 0 ? 1 : -1;
  p.height = s.h;
  p.shielded = s.sh === true;
  p.hp = s.hp;
  p.maxHp = s.mh;
  p.alive = !!s.al;
  p.respawn = s.rs;
  p.energy = s.en;
  p.energyIdle = s.ei;
  p.jetPower = s.jp;
  p.jetWX = s.jw;
  p.jetWY = s.jv;
  p.jetting = !!s.jt;
  p.crouchK = s.ck;
  p.crouchT = s.ct;
  p.proneT = s.pt;
  p.forcedLow = !!s.fl;
  p.airBlend = s.ab;
  p.runPhase = s.ph;
  p.crouchMove = s.cm;
  p.onGround = !!s.og;
  p.coyote = s.cy;
  p.jumpBuffer = s.jb;
  p.jumpHeld = !!s.jh;
  p.rollT = s.rt;
  p.rollUsed = !!s.ru;
  p.rollDirX = s.rx;
  p.rollDirY = s.ry;
  p.slowT = s.st;
  p.slowAmt = s.sa;
  p.burnT = s.bt || 0;
  p.muzzleFlash = s.mf;
  p.flameT = s.ft || 0;
  p.recoil = s.rc;
  p.hitFlash = s.hf;
  p.regenning = !!s.rg;
  p.weapon = s.w;
  p.ammo = s.am;
  p.reloadT = s.rl;
  p.slot = s.sl ? 'secondary' : 'primary';
  p.slots = {
    primary: { weapon: s.s0[0], ammo: s.s0[1] },
    secondary: { weapon: s.s1[0], ammo: s.s1[1] },
  };
  if (Array.isArray(s.pq) && (s.pq[0] >= 0 || s.pq[1] >= 0)) {
    p.pending = {};
    if (s.pq[0] >= 0) p.pending.primary = s.pq[0];
    if (s.pq[1] >= 0) p.pending.secondary = s.pq[1];
  } else {
    p.pending = null;
  }
  p.kills = s.k;
  p.deaths = s.d;
  p.lastSeq = s.sq;
  p._tx = s.x;
  p._ty = s.y;
  p._snapAge = 0;
}

export function packBullet(b) {
  return {
    i: b.id || 0,
    x: r1(b.x), y: r1(b.y), vx: r0(b.vx), vy: r0(b.vy),
    c: b.color || '#ffffff', k: b.kind || 'bullet', l: r1(b.life), m: r1(b.maxLife),
    g: r0(b.gravity || 0),
  };
}

// 子弹按 id 对应：两次快照之间客户端已经在本地外推，快照里的位置因网络延迟会“落后”于画面当前位置，
// 直接覆盖会让子弹每 33ms 回跳一次；因此已存在的子弹保留当前外推位置，只更新速度/剩余寿命（偏差过大才重新对齐）
export function applyBullets(match, list) {
  const src = Array.isArray(list) ? list : [];
  const prev = new Map();
  for (const b of match.bullets || []) {
    if (b && b.id) prev.set(b.id, b);
  }
  match.bullets = src.map((b) => {
    const old = b.i ? prev.get(b.i) : null;
    let x = b.x;
    let y = b.y;
    if (old && Math.hypot(old.x - b.x, old.y - b.y) < 220) {
      x = old.x;
      y = old.y;
    }
    return {
      id: b.i || 0,
      x,
      y,
      vx: b.vx,
      vy: b.vy,
      color: b.c || '#ffffff',
      kind: b.k || 'bullet',
      life: b.l,
      maxLife: b.m || b.l || 1,
      gravity: b.g || 0,
      hit: null,
    };
  });
}

// 地面火团（喷火器）：快照字段与客户端还原；位置固定，只需同步剩余寿命
export function packFire(f) {
  return {
    i: f.id || 0,
    x: r1(f.x), y: r1(f.y), r: r1(f.r || 26),
    l: r2(f.life), m: r2(f.maxLife || 2),
    o: f.owner || 0, t: f.team || 0,
  };
}

export function applyFires(match, list) {
  const src = Array.isArray(list) ? list : [];
  const prev = new Map();
  for (const f of match.fires || []) {
    if (f && f.id) prev.set(f.id, f);
  }
  match.fires = src.map((f) => {
    const old = f.i ? prev.get(f.i) : null;
    return {
      id: f.i || 0,
      x: f.x,
      y: f.y,
      r: f.r || 26,
      life: f.l,
      maxLife: f.m || f.l || 2,
      owner: f.o || 0,
      team: f.t || null,
      // 已有火团时保留本地平滑衰减后的寿命，避免 30Hz 快照间轻微跳动
      ...(old && old.life <= f.l && old.life > f.l - 0.12 ? { life: old.life } : {}),
    };
  });
}

// 地面刀片刺网（刺网发射器）：位置固定，只需同步剩余寿命与半径
export function packNet(n) {
  return {
    i: n.id || 0,
    x: r1(n.x), y: r1(n.y), r: r1(n.r || 34),
    l: r2(n.life), m: r2(n.maxLife || 5),
    o: n.owner || 0, t: n.team || 0,
  };
}

export function applyNets(match, list) {
  const src = Array.isArray(list) ? list : [];
  const prev = new Map();
  for (const n of match.nets || []) {
    if (n && n.id) prev.set(n.id, n);
  }
  match.nets = src.map((n) => {
    const old = n.i ? prev.get(n.i) : null;
    return {
      id: n.i || 0,
      x: n.x,
      y: n.y,
      r: n.r || 34,
      life: n.l,
      maxLife: n.m || n.l || 5,
      owner: n.o || 0,
      team: n.t || null,
      ...(old && old.life <= n.l && old.life > n.l - 0.12 ? { life: old.life } : {}),
    };
  });
}

// 应用整帧快照：创建/更新/移除玩家与子弹，绑定本地玩家
export function applySnapshot(match, snap, rosterMap, myId) {
  const list = Array.isArray(snap.p) ? snap.p : [];
  const seen = new Set();
  for (const s of list) {
    let p = match.players.find((q) => q.id === s.i);
    const prevLocal = p && p.id === myId;
    if (!p) {
      p = createPlayer(s.x, s.y);
      p.id = s.i;
      p.isBot = false;
      p.kills = 0;
      p.deaths = 0;
      p.alive = false;
      p.slots = { primary: { weapon: 0, ammo: 0 }, secondary: { weapon: 0, ammo: 0 } };
      p.lastSeq = 0;
      match.players.push(p);
    }
    const info = rosterMap.get(s.i);
    if (info) {
      p.name = info.name;
      p.team = info.team || null;
      p.color = info.color;
      p.palette = info.palette || paletteForTheme(info.color);
    }
    const prevPhase = p.runPhase || 0;
    applyPlayerSnap(p, s);
    // 远端玩家的跑步相位由客户端本地推进（smoothRemotePlayers），避免 30Hz 快照造成腿部跳帧
    if (!prevLocal) p.runPhase = prevPhase;
    seen.add(s.i);
  }
  for (let i = match.players.length - 1; i >= 0; i--) {
    if (!seen.has(match.players[i].id)) match.players.splice(i, 1);
  }
  applyBullets(match, snap.b);
  applyFires(match, snap.f);
  applyNets(match, snap.n);
  match.time = Number.isFinite(snap.tm) ? snap.tm : match.time;
  match.local = match.players.find((p) => p.id === myId) || null;
  return match.local;
}

// 推动本地预测：只跑移动/姿态物理（开火、伤害、弹药等全部由服务器裁决）
export function replayMovement(p, ctl, dt, world) {
  if (typeof ctl.aimAngle === 'number') {
    p.aim = ctl.aimAngle;
    p.facing = Math.cos(p.aim) >= 0 ? 1 : -1;
  }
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
}

// 远端玩家表现：
// 1) 有快照历史时，按 displayTick（固定晚于最新快照约 2 tick）在相邻两条快照之间插值，
//    画面以稳定 60Hz 沿真实轨迹匀速移动，不受 30Hz 快照节拍和网络抖动影响；
// 2) 历史不足时退回「按速度外推 + 指数拉近」的兜底平滑。
export function smoothRemotePlayers(match, dt, history = null, displayTick = null) {
  let a = null;
  let b = null;
  if (Array.isArray(history) && history.length >= 2 && typeof displayTick === 'number') {
    for (let i = history.length - 1; i >= 0; i--) {
      if (history[i].tk <= displayTick) {
        a = history[i];
        b = history[i + 1] || null;
        break;
      }
    }
    if (!a) {
      a = history[0];
      b = history[1];
    }
  }
  const useInterp = !!(a && b);
  const span = useInterp ? b.tk - a.tk : 0;
  const u = useInterp && span > 0 ? Math.max(0, Math.min(1, (displayTick - a.tk) / span)) : 1;

  for (const p of match.players) {
    if (p === match.local || !p.alive) continue;
    let placed = false;
    if (useInterp) {
      const sa = a.p.find((q) => q.i === p.id);
      const sb = b.p.find((q) => q.i === p.id);
      if (sa && sb && sa.al && sb.al) {
        const dx = sb.x - sa.x;
        const dy = sb.y - sa.y;
        // 同一次存活期间才插值；重生 / 传送（位移突变）直接取新位置
        if (Math.hypot(dx, dy) <= 240) {
          p.x = sa.x + dx * u;
          p.y = sa.y + dy * u;
          placed = true;
        }
      }
    }
    if (!placed) {
      p._snapAge = Math.min(0.15, (p._snapAge || 0) + dt);
      const lead = Math.min(p._snapAge, 0.085);
      const tx = (p._tx ?? p.x) + p.vx * lead;
      const ty = (p._ty ?? p.y) + p.vy * lead;
      const dx = tx - p.x;
      const dy = ty - p.y;
      if (Math.hypot(dx, dy) > 160) {
        p.x = tx;
        p.y = ty;
      } else {
        const k = Math.min(1, dt * 24);
        p.x += dx * k;
        p.y += dy * k;
      }
    }
    // 跑步动画相位：本地按速度推进
    if (p.onGround && Math.abs(p.vx) > 24) {
      const dir = p.vx * p.facing >= 0 ? 1 : -1;
      p.runPhase += dir * dt * (4 + Math.abs(p.vx) * 0.03);
    }
  }
}

// 客户端子弹外推（两次快照之间保持飞行平滑；新快照到达时以服务器位置为准）
export function extrapolateBullets(match, dt) {
  for (const b of match.bullets) {
    if (b.gravity) b.vy += b.gravity * dt; // 与服务端一致：抛物线弹道（刀片刺网弹）在客户端同样受重力下坠
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    const sp = Math.hypot(b.vx, b.vy);
    b.life -= sp * dt;
  }
  if (match.bullets.some((b) => b.life <= 0)) match.bullets = match.bullets.filter((b) => b.life > 0);
}

// 玩家静态资料（名字/主题色/队伍）→ 客户端用 Map
export function buildRosterMap(roster) {
  const map = new Map();
  for (const r of roster || []) {
    map.set(r.id, {
      id: r.id,
      name: r.name,
      team: r.team || null,
      color: r.color,
      palette: paletteForTheme(r.color),
    });
  }
  return map;
}
