// 房间与权威对局管理：创建 / 加入 / 离开房间、大厅状态、服务器统一模拟并广播快照
// 所有玩家的移动、开火、命中、伤害、击杀、重生都在这里按 60Hz 固定步长推进，客户端只发送输入并渲染快照。
import { createWorld } from '../src/game/world.js';
import { normalizeMapDef, NAME_MAX } from '../src/game/mapdef.js';
import { createNetMatch, addNetPlayer, removeNetPlayer, updateMatch, selectWeapon } from '../src/game/match.js';
import { assignPlayerTheme, normalizeMode, GAME_MODES, MIN_ROOM_PLAYERS, MAX_ROOM_PLAYERS } from '../src/game/themes.js';
import {
  packPlayer, packBullet, INPUT_STEP, SNAPSHOT_EVERY, SLOT_CMD, slotCmdFromKeys,
} from '../src/game/netcode.js';

const MAX_ROOMS = 60;
const MAX_PENDING_EVENTS = 140;
const MAX_BUFFERED = 700 * 1024; // 发送缓冲超过它时跳过一次快照
const MAX_INPUT_QUEUE = 8; // 每个玩家最多缓存的输入帧数（约 133ms），超出时丢弃最旧的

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

export function createHub() {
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
      modeName: (GAME_MODES[room.mode] || GAME_MODES.ffa).name,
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
      t: 'snap',
      tk: room.tick,
      tm: Math.round(match.time * 100) / 100,
      p: match.players.map(packPlayer),
      b: match.bullets.map(packBullet),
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
    });
    broadcastRoom(room);
  }

  function handleStart(state) {
    const room = state.room;
    if (!room) return err(state.conn, '你还没有加入房间');
    if (room.hostConnId !== state.id) return err(state.conn, '只有房主可以开始游戏');
    if (room.state !== 'waiting') return;
    room.match = createNetMatch(room.world, { mode: room.mode });
    for (const m of room.members.values()) {
      m.queue.length = 0;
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

  function handleInput(state, msg) {
    const room = state.room;
    if (!room || room.state !== 'playing' || !room.match) return;
    const member = room.members.get(state.id);
    if (!member) return;
    member.queue.push(inputFromMsg(msg));
    if (member.queue.length > MAX_INPUT_QUEUE) member.queue.splice(0, member.queue.length - MAX_INPUT_QUEUE);
  }

  function handleSelect(state, msg) {
    const room = state.room;
    if (!room || room.state !== 'playing' || !room.match) return;
    const member = room.members.get(state.id);
    if (!member) return;
    const p = room.match.players.find((q) => q.id === member.pid);
    if (!p) return;
    const idx = Number.isInteger(msg.index) ? msg.index : -1;
    // selectWeapon 会把事件推到 match.events；必须在下一帧 updateMatch 清空前及时收集
    room.match.events.length = 0;
    if (selectWeapon(room.match, p, idx)) {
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

  function handleMessage(state, text) {
    let msg;
    try {
      msg = JSON.parse(text);
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;
    switch (msg.t) {
      case 'list':
        send(state.conn, { t: 'rooms', rooms: roomList() });
        break;
      case 'create':
        handleCreate(state, msg);
        break;
      case 'join':
        handleJoin(state, msg);
        break;
      case 'leave':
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
        break;
    }
  }

  function attach(conn) {
    const state = { id: nextConnId++, conn, room: null, ping: 0, name: '' };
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
    _leaveRoom: leaveRoom,
  };
}
