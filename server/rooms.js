// 房间与权威对局管理：创建 / 加入 / 离开房间、大厅状态、服务器统一模拟并广播快照
// 所有玩家的移动、开火、命中、伤害、击杀、重生都在这里按 60Hz 固定步长推进，客户端只发送输入并渲染快照。
import { createWorld } from '../src/game/world.js';
import { normalizeMapDef, NAME_MAX } from '../src/game/mapdef.js';
import { createNetMatch, addNetPlayer, removeNetPlayer, updateMatch, selectWeapon, queueWeaponSelect } from '../src/game/match.js';
import { LAB_DEFAULTS, LAB_SLIDERS, LAB_SWITCHES } from '../src/game/lab.js';
import { WEAPONS } from '../src/game/weapons.js';
import { assignPlayerTheme, normalizeMode, GAME_MODES, MIN_ROOM_PLAYERS, MAX_ROOM_PLAYERS } from '../src/game/themes.js';
import {
  packPlayer, packBullet, packFire, packNet, INPUT_STEP, SNAPSHOT_EVERY, SLOT_CMD, slotCmdFromKeys,
} from '../src/game/netcode.js';
import { createAntiCheat, normalizeIp, normalizeCid } from './anticheat.js';

const MAX_ROOMS = 60;
const MAX_PENDING_EVENTS = 140;
const MAX_BUFFERED = 700 * 1024; // 发送缓冲超过它时跳过一次快照
const MAX_INPUT_QUEUE = 8; // 每个玩家最多缓存的输入帧数（约 133ms），超出时丢弃最旧的
const MAX_MSG_PER_SEC = 100; // 每条连接每秒消息上限（正常约 60~62 条：输入 + ping / stat）
const MAX_INPUTS_PER_SEC = 80; // 每个玩家每秒输入上限（正常 60 帧；明显超发视为加速）
const MAX_ROOM_OPS = 20; // 10 秒内创建 / 加入 / 离开房间的操作上限
const ROOM_OP_WINDOW_MS = 10000;
const MAX_INPUT_KEYS = 0xfff; // 合法输入位：位 0..9 动作 + 位 10..11 槽位命令
const MAX_AIM = 16; // 正常瞄准角来自 atan2（±π）；超出 ±16 视为篡改
const CHAT_MAX_LEN = 140; // 单条聊天最大字符数
const CHAT_MAX_PER_SEC = 4; // 每秒聊天上限（防刷屏）
const CHAT_HISTORY = 50; // 服务器保留最近聊天条数（新加入者可见）

// 参与持续状态的输入位（边沿位单独处理）
const HELD_MASK =
  (1 << 0) | (1 << 1) | (1 << 2) | (1 << 4) | (1 << 5) | (1 << 6) | (1 << 7); // left,right,jumpHeld,crouch,prone,jet,trigger

function cleanName(raw) {
  let s = typeof raw === 'string' ? raw.replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim() : '';
  s = Array.from(s).slice(0, 12).join('');
  return s || '无名忍者';
}

function cleanLoadout(raw) {
  if (!raw || typeof raw !== 'object') return {};
  return {
    primaryId: typeof raw.primary === 'string' ? raw.primary : undefined,
    secondaryId: typeof raw.secondary === 'string' ? raw.secondary : undefined,
    slot: raw.slot === 'secondary' ? 'secondary' : raw.slot === 'primary' ? 'primary' : undefined,
  };
}

// 服务器端校验并规范化地图：所有加入同一房间的玩家都拿到这一份（地图统一）
function cleanMapDef(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const def = normalizeMapDef(raw);
  if (def.solids.length === 0) return null;
  def.id = null;
  def.builtin = false;
  def.name = Array.from(String(def.name || '自定义地图')).slice(0, NAME_MAX).join('');
  return def;
}

const FROZEN_CTL = { frozen: true }; // 本 tick 没有收到该玩家的输入：角色保持上一帧状态不动

// 把客户端输入消息解析成一条独立的输入帧（放进队列，由服务器每 tick 消费一条）
function inputFromMsg(msg) {
  const keys = Number.isFinite(msg.keys) ? (msg.keys >>> 0) : 0;
  const sc = slotCmdFromKeys(keys);
  return {
    seq: Number.isFinite(msg.seq) ? Math.max(0, Math.floor(msg.seq)) : 0,
    held: keys & HELD_MASK,
    aim: Number.isFinite(msg.aim) ? msg.aim : 0,
    jumpPressed: !!(keys & (1 << 3)),
    triggerPressed: !!(keys & (1 << 8)),
    reloadPressed: !!(keys & (1 << 9)),
    slot: sc === 'primary' ? 'primary' : sc === 'secondary' ? 'secondary' : sc === 'swap' ? 'swap' : null,
  };
}


function ctlFromInput(inp) {
  const h = inp.held;
  return {
    left: !!(h & 1),
    right: !!(h & 2),
    jumpHeld: !!(h & 4),
    jumpPressed: !!inp.jumpPressed,
    crouch: !!(h & 16),
    prone: !!(h & 32),
    jet: !!(h & 64),
    trigger: !!(h & 128),
    triggerPressed: !!inp.triggerPressed,
    reloadPressed: !!inp.reloadPressed,
    slot: inp.slot,
    aimAngle: inp.aim,
  };
}

export function createHub(opts = {}) {
  const anti = createAntiCheat(opts); // 封禁时长 / 阈值 / 时钟可注入（测试用假时钟验证 10 分钟解封）
  /** @type {Map<string, any>} */
  const rooms = new Map();
  const conns = new Set();
  let nextConnId = 1;
  let nextPid = 1;
  let roomSeq = 0;

  function send(conn, obj) {
    return conn.send(JSON.stringify(obj));
  }

  function err(conn, message, code = 'error') {
    send(conn, { t: 'error', code, msg: message });
  }

  function makeRoomId() {
    for (let i = 0; i < 50; i++) {
      roomSeq = (roomSeq + 1) % 1296;
      const id = (roomSeq.toString(36) + Math.floor(Math.random() * 1296).toString(36)).toUpperCase().padStart(4, '0').slice(0, 4);
      if (!rooms.has(id)) return id;
    }
    return String(Date.now()).slice(-4);
  }

  function roomInfo(room) {
    const host = room.members.get(room.hostConnId);
    return {
      id: room.id,
      hostId: host ? host.pid : 0,
      hostName: host ? host.name : '',
      mapName: room.mapDef.name,
      mapW: room.mapDef.w,
      mapH: room.mapDef.h,
      mode: room.mode,
      practice: room.practice,
      modeName: (GAME_MODES[room.mode] || GAME_MODES.ffa).name + (room.practice ? ' · 练习房：房主可开护盾' : ''),
      maxPlayers: room.maxPlayers,
      count: room.members.size,
      state: room.state,
    };
  }

  function rosterOf(room) {
    const out = [];
    for (const m of room.members.values()) {
      out.push({
        id: m.pid,
        name: m.name,
        team: m.team,
        color: m.color,
        colorId: m.colorId,
        host: m.conn.id === room.hostConnId,
        ping: Math.max(0, Math.round(m.ping || 0)),
      });
    }
    return out;
  }

  function roomList() {
    return [...rooms.values()].map(roomInfo);
  }

  function broadcastRoom(room) {
    const msg = JSON.stringify({ t: 'room', room: roomInfo(room), roster: rosterOf(room), state: room.state });
    for (const m of room.members.values()) m.conn.conn.send(msg);
  }

  function pushEvents(room, events) {
    if (!events || !events.length) return;
    for (const ev of events) room.pendingEvents.push(ev);
    if (room.pendingEvents.length > MAX_PENDING_EVENTS) {
      room.pendingEvents.splice(0, room.pendingEvents.length - MAX_PENDING_EVENTS);
    }
  }

  function broadcastSnapshot(room) {
    const match = room.match;
    if (!match) return;
    const pings = {};
    for (const m of room.members.values()) pings[m.pid] = Math.max(0, Math.round(m.ping || 0));
    const snap = {
      t: 'snap', pr: room.practice, rules: match.roomLab || null,
      tk: room.tick,
      tm: Math.round(match.time * 100) / 100,
      p: match.players.map(packPlayer),
      b: match.bullets.map(packBullet),
      f: (match.fires || []).map(packFire),
      n: (match.nets || []).map(packNet),
      ev: room.pendingEvents,
      pg: pings,
    };
    room.pendingEvents = [];
    const text = JSON.stringify(snap);
    for (const m of room.members.values()) {
      const conn = m.conn.conn;
      if (!conn.open) continue;
      if (conn.buffered > MAX_BUFFERED && m.pid !== room.hostPid) continue; // 拥塞时跳帧，下个快照会补全状态
      conn.send(text);
    }
  }

  // 创建房间（房主自动加入）
  function handleCreate(state, msg) {
    if (state.room) leaveRoom(state);
    if (rooms.size >= MAX_ROOMS) return err(state.conn, '服务器房间已满，请稍后再试');
    const mapDef = cleanMapDef(msg.map);
    if (!mapDef) return err(state.conn, '地图无效：至少需要一个地形图形');
    const maxPlayers = Math.min(MAX_ROOM_PLAYERS, Math.max(MIN_ROOM_PLAYERS, Math.round(Number(msg.maxPlayers) || 4)));
    const mode = normalizeMode(msg.mode);
    const name = cleanName(msg.name || state.name);
    state.name = name;

    const room = {
      id: makeRoomId(),
      practice: msg.practice === true,
      hostConnId: state.id,
      mapDef,
      world: createWorld(mapDef),
      mode,
      maxPlayers,
      state: 'waiting',
      members: new Map(),
      match: null,
      tick: 0,
      pendingEvents: [],
      chat: [], // 最近聊天记录（新加入者可见）
    };
    rooms.set(room.id, room);
    addMember(state, room, name, cleanLoadout(msg.loadout));
    const member = room.members.get(state.id);
    send(state.conn, {
      t: 'joined',
      you: { id: member.pid, name: member.name, color: member.color, colorId: member.colorId, team: member.team, host: true },
      room: roomInfo(room),
      roster: rosterOf(room),
      map: room.mapDef,
      state: room.state,
      mode: room.mode,
      chat: room.chat,
    });
  }

  function addMember(state, room, name, loadout) {
    const theme = assignPlayerTheme(room.mode, room.members.values());
    const member = {
      conn: state,
      pid: nextPid++,
      name,
      color: theme.color,
      colorId: theme.colorId,
      colorName: theme.colorName,
      team: theme.team,
      ping: 0,
      loadout,
      // 输入按帧排队：客户端每个固定步长发一帧，服务器每个 tick 消费一帧，
      // 队列为空时该玩家本 tick 保持静止（不推进物理），与客户端「这一帧没有固定步长就没有预测」完全一致
      queue: [],
      seenSeq: 0, // 已接收的最大输入序号：必须逐帧 +1，用于发现重放 / 跳号 / 加速
    };
    room.members.set(state.id, member);
    state.room = room;
    return member;
  }

  function handleJoin(state, msg) {
    if (state.room) leaveRoom(state);
    const room = rooms.get(String(msg.roomId || ''));
    if (!room) return err(state.conn, '房间不存在或已关闭', 'no_room');
    if (room.members.size >= room.maxPlayers) return err(state.conn, '房间已满', 'room_full');
    const name = cleanName(msg.name || state.name);
    state.name = name;
    const member = addMember(state, room, name, cleanLoadout(msg.loadout));

    // 进行中的房间：中途加入的玩家直接生成到对局里
    if (room.state === 'playing' && room.match) {
      addNetPlayer(room.match, {
        id: member.pid,
        name: member.name,
        color: member.color,
        colorId: member.colorId,
        team: member.team,
        loadout: member.loadout,
      });
    }

    send(state.conn, {
      t: 'joined',
      you: {
        id: member.pid,
        name: member.name,
        color: member.color,
        colorId: member.colorId,
        team: member.team,
        host: member.conn.id === room.hostConnId,
      },
      room: roomInfo(room),
      roster: rosterOf(room),
      map: room.mapDef,
      state: room.state,
      mode: room.mode,
      chat: room.chat,
    });
    broadcastRoom(room);
  }

  function handleStart(state) {
    if (state.banned) return;
    const room = state.room;
    if (!room) return err(state.conn, '你还没有加入房间');
    if (room.hostConnId !== state.id) {
      if (!enforce(state, 'unauthorized')) err(state.conn, '只有房主可以开始游戏');
      return;
    }
    if (room.state !== 'waiting') return;
    room.match = createNetMatch(room.world, { mode: room.mode });
    for (const m of room.members.values()) {
      m.queue.length = 0;
      m.seenSeq = 0; // 开局时客户端输入序号归零，从 1 重新开始
      addNetPlayer(room.match, {
        id: m.pid,
        name: m.name,
        color: m.color,
        colorId: m.colorId,
        team: m.team,
        loadout: m.loadout,
      });
    }
    room.state = 'playing';
    room.tick = 0;
    room.pendingEvents = [];
    const msg = {
      t: 'start',
      room: roomInfo(room),
      roster: rosterOf(room),
      mode: room.mode,
      map: room.mapDef,
    };
    const text = JSON.stringify(msg);
    for (const m of room.members.values()) m.conn.conn.send(text);
    broadcastSnapshot(room);
  }

  // 校验并排队一条输入：异常数据包 / 序号不连续 / 超频 / 队列堆积都会计入反作弊违规
  function handleInput(state, msg) {
    if (state.banned) return;
    const room = state.room;
    if (!room || room.state !== 'playing' || !room.match) return;
    const member = room.members.get(state.id);
    if (!member) return;

    const t = anti.now();
    if (t - state.inputWinStart >= 1000) {
      state.inputWinStart = t;
      state.inputCount = 0;
    }
    state.inputCount++;
    if (state.inputCount > MAX_INPUTS_PER_SEC) {
      enforce(state, 'inputFlood');
      if (state.banned) return;
    }

    const keys = msg.keys;
    const aim = msg.aim;
    const seq = msg.seq;
    if (!Number.isInteger(seq) || seq < 1) {
      enforce(state, 'badSeq');
      return;
    }
    if (seq <= member.seenSeq) {
      // 重复 / 回退的序号：重放旧输入或脚本伪造
      enforce(state, 'badSeq');
      return;
    }
    if (seq !== member.seenSeq + 1) {
      // 跳号：记违规并丢弃这一帧，同时把已见序号推进到该值，避免之后连续误判
      member.seenSeq = seq;
      enforce(state, 'badSeq');
      return;
    }
    member.seenSeq = seq;
    if (!Number.isInteger(keys) || keys < 0 || (keys & ~MAX_INPUT_KEYS) !== 0) {
      enforce(state, 'badKeys');
      return;
    }
    if (typeof aim !== 'number' || !Number.isFinite(aim) || Math.abs(aim) > MAX_AIM) {
      enforce(state, 'badAim');
      return;
    }
    if (member.queue.length >= MAX_INPUT_QUEUE) {
      // 服务器一帧消费一条，队列塞满说明客户端发得比 60Hz 还快（加速外挂 / 脚本刷帧）
      member.queue.shift();
      member.queue.push(inputFromMsg(msg));
      enforce(state, 'inputOverflow', 0.5);
      return;
    }
    member.queue.push(inputFromMsg(msg));
  }

  function handleSelect(state, msg) {
    if (state.banned) return;
    const room = state.room;
    if (!room || room.state !== 'playing' || !room.match) return;
    const member = room.members.get(state.id);
    if (!member) return;
    const p = room.match.players.find((q) => q.id === member.pid);
    if (!p) return;
    const idx = msg.index;
    if (!Number.isInteger(idx) || idx < 0 || idx >= WEAPONS.length) {
      enforce(state, 'badSelect');
      return;
    }
    room.match.events.length = 0;
    if (room.match.roomLab?.[WEAPONS[idx].slot] >= 0) return err(state.conn, '该武器槽已由房主统一配置');
    // 存活时：记入待生效预约，下一次重生才替换对应槽位；阵亡时：立即替换该槽位
    // 两个函数都会把事件推到 match.events；必须在下一帧 updateMatch 清空前及时收集
    const ok = p.alive ? queueWeaponSelect(room.match, p, idx) : selectWeapon(room.match, p, idx);
    if (ok) {
      pushEvents(room, room.match.events);
      room.match.events.length = 0;
    }
  }

  function leaveRoom(state) {
    const room = state.room;
    if (!room) return;
    state.room = null;
    const member = room.members.get(state.id);
    if (!member) return;
    room.members.delete(state.id);
    if (room.match) removeNetPlayer(room.match, member.pid);
    if (room.members.size === 0) {
      rooms.delete(room.id);
      return;
    }
    if (room.hostConnId === state.id) room.hostConnId = room.members.keys().next().value;
    broadcastRoom(room);
  }

  // 推进一个房间一个固定步长
  function stepRoom(room, dt) {
    const match = room.match;
    if (!match) return;
    const controls = new Map();
    const seqs = new Map();
    for (const m of room.members.values()) {
      // 每 tick 消费队列里最旧的一条输入：客户端每个固定步长恰好对应一帧输入，预测和服务器的步数一一对应
      if (!m.queue.length) {
        controls.set(m.pid, FROZEN_CTL); // 队列为空（这一帧客户端没有固定步长输入）：保持静止，不额外推进
        continue;
      }
      const inp = m.queue.shift();
      controls.set(m.pid, ctlFromInput(inp));
      seqs.set(m.pid, inp.seq);
    }
    updateMatch(match, dt, null, controls);
    for (const m of room.members.values()) {
      const p = match.players.find((q) => q.id === m.pid);
      const seq = seqs.get(m.pid);
      if (p && seq !== undefined) p.lastSeq = seq;
    }
    room.tick++;
    pushEvents(room, match.events);
    if (room.tick % SNAPSHOT_EVERY === 0) broadcastSnapshot(room);
  }

  function banPayload(info) {
    return {
      t: 'banned',
      code: 'banned',
      rule: info.rule,
      reason: info.reason,
      until: info.until,
      remaining: info.remaining,
      duration: anti.banMs,
    };
  }

  // 记一次违规；累计到阈值就把同一标识的所有连接一起封禁 10 分钟（发送 banned 后断开）
  function enforce(state, rule, weight = 1) {
    if (!state || state.banned) return false;
    const res = anti.strike(state.key, rule, weight);
    if (!res || !res.banned) return false;
    const text = JSON.stringify(banPayload(res));
    let hit = false;
    for (const s of [...conns]) {
      if (s.key !== state.key) continue;
      hit = true;
      s.banned = true;
      try { s.conn.send(text); } catch { /* 忽略 */ }
      leaveRoom(s);
      conns.delete(s);
      try { s.conn.close?.(4003, 'banned'); } catch { /* 忽略 */ }
    }
    if (!hit) {
      state.banned = true;
      try { state.conn.send(text); } catch { /* 忽略 */ }
      leaveRoom(state);
      try { state.conn.close?.(4003, 'banned'); } catch { /* 忽略 */ }
    }
    return true;
  }

  // 房间操作限频：10 秒内创建 / 加入 / 离开超过上限记违规（拦截刷房间脚本）
  function noteRoomOp(state) {
    const t = anti.now();
    state.roomOps = state.roomOps.filter((x) => t - x < ROOM_OP_WINDOW_MS);
    state.roomOps.push(t);
    if (state.roomOps.length > MAX_ROOM_OPS) {
      enforce(state, 'roomFlood');
      return true;
    }
    return false;
  }

  // 聊天：清理文本 + 限频 + 广播给房间所有人（含发送者），并记入房间聊天历史
  function handleChat(state, msg) {
    if (state.banned) return;
    const room = state.room;
    if (!room) return;
    const member = room.members.get(state.id);
    if (!member) return;

    const t = anti.now();
    if (t - state.chatWinStart >= 1000) {
      state.chatWinStart = t;
      state.chatCount = 0;
    }
    state.chatCount++;
    if (state.chatCount > CHAT_MAX_PER_SEC) {
      enforce(state, 'msgFlood');
      return;
    }

    const text = cleanName(typeof msg.text === 'string' ? msg.text : '');
    if (!text) return;
    const entry = {
      id: member.pid,
      name: member.name,
      color: member.color,
      text,
      ts: Math.round(t),
    };
    room.chat.push(entry);
    if (room.chat.length > CHAT_HISTORY) room.chat.splice(0, room.chat.length - CHAT_HISTORY);
    const out = JSON.stringify({ t: 'chat', id: entry.id, name: entry.name, color: entry.color, text: entry.text });
    for (const m of room.members.values()) m.conn.conn.send(out);
  }

  // 房主管理操作：踢人 / 封禁 / 移交房主 / 重开对局 / 广播公告。仅房主可用，服务器校验权限（越权计入反作弊）
  function handleHost(state, msg) {
    if (state.banned) return;
    const room = state.room;
    if (!room) return;
    if (state.id !== room.hostConnId) {
      if (!enforce(state, 'unauthorized')) err(state.conn, '只有房主可以执行此操作');
      return;
    }
    const cmd = msg.cmd;
    const target = msg.target;
    const m = [...room.members.values()].find(member => member.pid === target);
    if (cmd === 'rules') {
      const input = msg.rules;
      if (!room.match || room.state !== 'playing' || !input || typeof input !== 'object') return;
      const rules = { ...LAB_DEFAULTS };
      for (const [key] of LAB_SWITCHES) {
        if (key === 'target') continue;
        if (typeof input[key] !== 'boolean') return err(state.conn, '无效的房间开关');
        rules[key] = input[key];
      }
      for (const [key, , min, max, step] of LAB_SLIDERS) {
        const value = input[key];
        if (!Number.isFinite(value) || value < min || value > max) return err(state.conn, '无效的房间倍率');
        rules[key] = Number((min + Math.round((value-min)/step)*step).toFixed(2));
      }
      for (const slot of ['primary','secondary']) {
        const index = input[slot] ?? -1;
        if (index !== -1 && (!Number.isInteger(index) || WEAPONS[index]?.slot !== slot)) return err(state.conn, '武器与槽位不符');
        rules[slot] = index;
      }
      const changed = [...LAB_SWITCHES, ...LAB_SLIDERS].filter(([k]) => rules[k] !== LAB_DEFAULTS[k]);
      for (const slot of ['primary','secondary']) {
        if (rules[slot] !== -1) changed.push([slot, WEAPONS[rules[slot]].name]);
      }
      room.match.roomLab = changed.length ? rules : null;
      const summary = changed.map(([k,title]) => title + (typeof LAB_DEFAULTS[k] === 'number' ? `×${rules[k]}` : '')).join('、');
      roomChat(room, {sys:true, text: summary ? `全员规则：${summary}` : '已恢复全员默认参数'});
      return;
    }
    if (cmd === 'shield') {
      const member = room.members.get(state.id);
      const match = room.match;
      const player = match?.players.find(p => p.id === member?.pid);
      if (!room.practice || room.state !== 'playing' || !match?.net || !match.headless ||
          member?.conn !== state || !player?.alive || typeof msg.enabled !== 'boolean') {
        return err(state.conn, '护盾未生效：仅存活的练习房房主可用');
      }
      player.shielded = msg.enabled;
      if (player.shielded) player.slowT = player.slowAmt = player.burnT = player.burnTick = player.burnBy = player.hitFlash = 0;
      return;
    }

    if (cmd === 'kick' || cmd === 'ban') {
      if (!m) return err(state.conn, '目标玩家不存在');
      if (m.conn.id === room.hostConnId) return err(state.conn, '不能对自己操作');
      if (cmd === 'ban') {
        // 用目标连接的身份标识封禁 10 分钟，并把同一标识的所有连接一起踢出
        const key = m.conn.key;
        const info = anti.ban(key, 'hostBan', anti.now());
        const payload = JSON.stringify(banPayload(info));
        for (const s of [...conns]) {
          if (s.key !== key) continue;
          try { s.conn.send(payload); } catch { /* 忽略 */ }
          const sm = room.members.get(s.id);
          if (sm) leaveMember(room, s, sm);
          s.banned = true;
          conns.delete(s);
          try { s.conn.close?.(4003, 'banned'); } catch { /* 忽略 */ }
        }
      } else {
        // 踢出：通知目标并移除
        try { m.conn.conn.send(JSON.stringify({ t: 'kicked', by: cmd, reason: msg.reason || '被房主踢出房间' })); } catch { /* 忽略 */ }
        leaveMember(room, m.conn, m);
      }
      broadcastRoom(room);
    } else if (cmd === 'transfer') {
      if (!m) return err(state.conn, '目标玩家不存在');
      if (m.conn.id === room.hostConnId) return err(state.conn, '你已经是房主');
      for (const p of room.match?.players || []) p.shielded = false;
      room.hostConnId = m.conn.id;
      broadcastRoom(room);
      roomChat(room, { sys: true, text: `${m.name} 成为了新房主` });
    } else if (cmd === 'restart') {
      // 重开对局：回到等待状态，清空对局与事件，所有玩家回大厅
      room.state = 'waiting';
      room.match = null;
      room.tick = 0;
      room.pendingEvents = [];
      for (const mm of room.members.values()) {
        mm.queue.length = 0;
        mm.seenSeq = 0;
      }
      const msg2 = JSON.stringify({ t: 'restart', room: roomInfo(room), roster: rosterOf(room) });
      for (const mm of room.members.values()) mm.conn.conn.send(msg2);
      roomChat(room, { sys: true, text: '房主重开了对局，回到大厅等待开始' });
    } else if (cmd === 'announce') {
      const text = cleanName(typeof msg.text === 'string' ? msg.text : '');
      if (!text) return;
      roomChat(room, { sys: true, text: `【公告】${text}` });
    } else {
      enforce(state, 'unknownType');
    }
  }

  // 系统 / 公告消息：带名字与颜色统一走聊天通道广播并记入历史
  function roomChat(room, entry) {
    const out = {
      t: 'chat',
      id: 0,
      name: entry.sys ? '系统' : entry.name,
      color: entry.sys ? '#ffd166' : (entry.color || '#ffffff'),
      text: entry.text,
      sys: !!entry.sys,
    };
    room.chat.push(out);
    if (room.chat.length > CHAT_HISTORY) room.chat.splice(0, room.chat.length - CHAT_HISTORY);
    const text = JSON.stringify(out);
    for (const m of room.members.values()) m.conn.conn.send(text);
  }

  // 从房间里移除一名成员（踢人 / 封禁用；复用 leaveRoom 的逻辑但直接操作目标连接）
  function leaveMember(room, targetState, member) {
    room.members.delete(targetState.id);
    if (room.match) removeNetPlayer(room.match, member.pid);
    if (room.members.size === 0) {
      rooms.delete(room.id);
      return;
    }
    targetState.room = null;
    try { targetState.conn.send(JSON.stringify({ t: 'left' })); } catch { /* 忽略 */ }
  }

  function handleMessage(state, text) {
    if (state.banned) return;
    // 每条连接的消息速率限制（正常约 60~62 条/秒；留出抖动与重连余量）
    const now = anti.now();
    if (now - state.msgWinStart >= 1000) {
      state.msgWinStart = now;
      state.msgCount = 0;
    }
    state.msgCount++;
    if (state.msgCount > MAX_MSG_PER_SEC) {
      enforce(state, 'msgFlood');
      if (state.banned) return;
    }
    let msg;
    try {
      msg = JSON.parse(text);
    } catch {
      enforce(state, 'badPacket');
      return;
    }
    if (!msg || typeof msg !== 'object' || Array.isArray(msg)) {
      enforce(state, 'badPacket');
      return;
    }
    switch (msg.t) {
      case 'list':
        send(state.conn, { t: 'rooms', rooms: roomList() });
        break;
      case 'create':
        if (noteRoomOp(state)) return;
        handleCreate(state, msg);
        break;
      case 'join':
        if (noteRoomOp(state)) return;
        handleJoin(state, msg);
        break;
      case 'leave':
        if (noteRoomOp(state)) return;
        leaveRoom(state);
        send(state.conn, { t: 'left' });
        break;
      case 'start':
        handleStart(state);
        break;
      case 'input':
        handleInput(state, msg);
        break;
      case 'select':
        handleSelect(state, msg);
        break;
      case 'chat':
        handleChat(state, msg);
        break;
      case 'host':
        handleHost(state, msg);
        break;
      case 'ping':
        send(state.conn, { t: 'pong', id: msg.id, ts: msg.ts });
        break;
      case 'stat': {
        const v = Math.max(0, Math.min(9999, Math.round(Number(msg.ping) || 0)));
        state.ping = v;
        if (state.room) {
          const m = state.room.members.get(state.id);
          if (m) m.ping = v;
        }
        break;
      }
      default:
        enforce(state, 'unknownType');
        break;
    }
  }

  function attach(conn) {
    const ip = normalizeIp(conn.ip || (conn.socket && conn.socket.remoteAddress));
    const cid = normalizeCid(conn.cid);
    const state = {
      id: nextConnId++,
      conn,
      ip,
      cid,
      key: cid ? `cid:${cid}` : `ip:${ip}`, // 封禁标识：优先客户端持久化标识，缺失时退回 IP
      room: null,
      ping: 0,
      name: '',
      banned: false,
      msgWinStart: 0,
      msgCount: 0,
      inputWinStart: 0,
      inputCount: 0,
      roomOps: [],
      chatWinStart: 0,
      chatCount: 0,
    };
    // 封禁期内直接拒绝连接（并告知剩余时间与原因）
    const active = anti.checkBan(state.key);
    if (active) {
      state.banned = true;
      send(conn, banPayload(active));
      try { conn.close?.(4003, 'banned'); } catch { /* 忽略 */ }
      return state;
    }
    conns.add(state);
    conn.onmessage = (text) => handleMessage(state, text);
    conn.onclose = () => {
      leaveRoom(state);
      conns.delete(state);
    };
    send(conn, { t: 'welcome', id: state.id, protocol: 1 });
    return state;
  }

  function tick(dt = INPUT_STEP) {
    for (const room of rooms.values()) {
      if (room.state === 'playing') stepRoom(room, dt);
    }
  }

  function close() {
    for (const state of [...conns]) {
      state.conn.close(1001, 'server shutting down');
    }
    conns.clear();
    rooms.clear();
  }

  return {
    attach,
    tick,
    close,
    roomList,
    rooms,
    conns,
    anti,
    _leaveRoom: leaveRoom,
  };
}
