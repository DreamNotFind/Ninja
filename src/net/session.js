// 联机会话：房间流程（列表 / 创建 / 加入 / 大厅 / 开始 / 离开）、快照应用、本地预测回滚、延迟测量
// 服务器是唯一权威：客户端只发送输入并渲染服务器广播的状态；本地只对"自己的移动"做预测并在快照到达时回滚重放。
import { NetClient, defaultServerUrl } from './client.js';
import { createWorld } from '../game/world.js';
import { createNetMatch, playNetEvent, updateCosmetic } from '../game/match.js';
import {
  encodeInput, applySnapshot, replayMovement, smoothRemotePlayers,
  extrapolateBullets, buildRosterMap, INPUT_STEP,
} from '../game/netcode.js';

export class NetSession {
  constructor(callbacks = {}) {
    this.url = callbacks.url || defaultServerUrl();
    this.cb = callbacks;
    this.client = null;
    this.state = 'idle'; // idle | connecting | browsing | lobby | playing
    this.room = null;
    this.you = null;
    this.mapDef = null;
    this.roster = [];
    this.rosterMap = new Map();
    this.pings = {};
    this.selfPing = 0;
    this.world = null;
    this.match = null;
    this.local = null;
    this.myId = 0;
    this.history = []; // 未被服务器确认的本地输入 [{ seq, ctl }]
    this.inputSeq = 0;
    this._pingTimer = 0;
    this._pingSeq = 0;
    this._pingSent = new Map();
    this._connected = false;
    this._banned = false; // 收到服务器封禁通知后置位，关闭连接时不再弹普通断线提示
    this._banMsg = '';
    this.ban = null; // 最近一次封禁信息（剩余毫秒 / 原因）
    this.chat = []; // 聊天记录 [{ id, name, color, text, self }]
    // 远端玩家插值：保存最近若干条快照的 tick 与各玩家坐标，显示时钟固定落后最新快照约 2 tick
    this.snapHistory = [];
    this.latestTk = 0;
    this.displayTick = 0;
    this._dispInit = false;
  }

  _resetInterp() {
    this.snapHistory = [];
    this.latestTk = 0;
    this.displayTick = 0;
    this._dispInit = false;
  }

  // ---------- 连接 ----------
  _bindClient() {
    if (this.client) return;
    const c = new NetClient(this.url);
    this.client = c;
    c.on('open', () => {
      this._connected = true;
      this.cb.onConnection && this.cb.onConnection(true);
    });
    c.on('close', () => this._handleClose());
    c.on('rooms', (msg) => {
      this.cb.onRooms && this.cb.onRooms(Array.isArray(msg.rooms) ? msg.rooms : []);
    });
    c.on('joined', (msg) => this._handleJoined(msg));
    c.on('room', (msg) => this._handleRoom(msg));
    c.on('start', (msg) => this._handleStart(msg));
    c.on('snap', (msg) => this._handleSnap(msg));
    c.on('left', () => {
      if (this.state !== 'playing') this.state = 'browsing';
    });
    c.on('pong', (msg) => this._handlePong(msg));
    c.on('banned', (msg) => this._handleBanned(msg));
    c.on('chat', (msg) => this._handleChat(msg));
    c.on('kicked', (msg) => this._handleKicked(msg));
    c.on('restart', (msg) => this._handleRestart(msg));
    c.on('error', (msg) => {
      if (this.cb.onError) this.cb.onError(msg && msg.msg ? msg.msg : '服务器返回了错误');
    });
  }

  async ensureConnected() {
    this._bindClient();
    if (this.client.isOpen()) return;
    this.state = 'connecting';
    try {
      await this.client.connect();
    } catch (err) {
      this.state = 'idle';
      throw new Error('无法连接服务器：请确认已通过 start-server.bat / node server/start.mjs 启动服务器');
    }
    if (this._banned) {
      // 连接被反作弊封禁拒绝：交给 onBanned 展示封禁提示
      this.state = 'idle';
      throw new Error(this._banMsg || '已被封禁');
    }
    this._startPing();
    this.state = 'browsing';
  }

  _startPing() {
    this._stopPing();
    this._pingTimer = setInterval(() => {
      if (!this.client || !this.client.isOpen()) return;
      const id = ++this._pingSeq;
      this._pingSent.set(id, performance.now());
      if (this._pingSent.size > 12) {
        const k = this._pingSent.keys().next().value;
        this._pingSent.delete(k);
      }
      this.client.send({ t: 'ping', id, ts: 0 });
      // 用本地时间配对：发送时记 id → 发出时刻，收到 pong 计算往返
      this._pingSent.set(id, performance.now());
    }, 1000);
  }

  _stopPing() {
    if (this._pingTimer) clearInterval(this._pingTimer);
    this._pingTimer = 0;
    this._pingSent.clear();
  }

  _handlePong(msg) {
    const id = msg && msg.id;
    if (!this._pingSent.has(id)) return;
    const sent = this._pingSent.get(id);
    this._pingSent.delete(id);
    const rtt = Math.max(0, Math.round(performance.now() - sent));
    this.selfPing = Math.min(9999, rtt);
    if (this.client && this.client.isOpen()) this.client.send({ t: 'stat', ping: this.selfPing });
    this.cb.onPing && this.cb.onPing(this.selfPing);
  }

  _handleChat(msg) {
    if (!msg || typeof msg.text !== 'string') return;
    const entry = {
      id: msg.id,
      name: msg.name || '无名忍者',
      color: msg.color || '#ffffff',
      text: msg.text,
      self: msg.id === this.myId,
    };
    this.chat.push(entry);
    if (this.chat.length > 100) this.chat.splice(0, this.chat.length - 100);
    this.cb.onChat && this.cb.onChat(entry);
  }

  // 发送聊天消息（房间内广播）
  sendChat(text) {
    if (this.client && this.client.isOpen() && this.state !== 'idle') {
      this.client.send({ t: 'chat', text });
      return true;
    }
    return false;
  }

  // 房主管理操作（踢人 / 封禁 / 移交 / 重开 / 公告）
  sendHost(cmd, opts = {}) {
    if (this.client && this.client.isOpen() && this.state !== 'idle') {
      this.client.send({ t: 'host', cmd, rules: opts.rules, enabled: opts.enabled, target: opts.target, text: opts.text, reason: opts.reason });
      return true;
    }
    return false;
  }

  _handleKicked(msg) {
    const reason = (msg && msg.reason) || '被移出房间';
    this._resetGame();
    this.room = null;
    this.you = null;
    this.roster = [];
    this.rosterMap = new Map();
    if (this.client && this.client.isOpen()) this.state = 'browsing';
    else this.state = 'idle';
    this.cb.onKicked && this.cb.onKicked(reason);
  }

  _handleRestart(msg) {
    if (msg && msg.room) this.room = msg.room;
    if (Array.isArray(msg.roster)) {
      this.roster = msg.roster;
      this.rosterMap = buildRosterMap(this.roster);
    }
    const map = this.mapDef;
    this._resetGame();
    this.myId = this.you?.id ?? 0;
    this.mapDef = map;
    this.state = 'lobby';
    this.cb.onRestart && this.cb.onRestart({ room: this.room, roster: this.roster, you: this.you });
  }

  // 服务器反作弊封禁通知：{ reason, remaining, duration, rule }
  _handleBanned(msg) {
    const remaining = Math.max(0, Math.round(Number(msg && msg.remaining) || 0));
    const duration = Math.max(remaining, Math.round(Number(msg && msg.duration) || 10 * 60 * 1000));
    const reason = (msg && msg.reason) || '异常行为';
    this.ban = {
      rule: (msg && msg.rule) || '',
      reason,
      remaining,
      duration,
      until: Date.now() + remaining,
    };
    this._banned = true;
    this._banMsg = `已被封禁：${reason}`;
    this._stopPing();
    if (this._banned) this.state = 'idle';
    this.cb.onBanned && this.cb.onBanned(this.ban);
  }

  _handleClose() {
    const wasPlaying = this.state === 'playing';
    const wasBanned = this._banned;
    this._banned = false;
    this._banMsg = '';
    this._connected = false;
    this._stopPing();
    this.state = 'idle';
    this.room = null;
    this.you = null;
    this.mapDef = null;
    this.roster = [];
    this.rosterMap = new Map();
    this.world = null;
    this.match = null;
    this.local = null;
    this.history = [];
    this.pings = {};
    this._resetInterp();
    this.cb.onConnection && this.cb.onConnection(false);
    if (wasBanned) return; // 封禁提示已由 onBanned 展示，不再当作普通掉线
    if (wasPlaying) this.cb.onDisconnect && this.cb.onDisconnect('与服务器的连接已断开');
    else this.cb.onClosed && this.cb.onClosed();
  }

  // ---------- 房间操作 ----------
  async listRooms() {
    await this.ensureConnected();
    this.client.send({ t: 'list' });
  }

  async createRoom({ name, map, maxPlayers, mode, loadout, practice }) {
    await this.ensureConnected();
    this.client.send({ t: 'create', name, map, maxPlayers, mode, loadout, practice });
  }

  async joinRoom({ roomId, name, loadout }) {
    await this.ensureConnected();
    this.client.send({ t: 'join', roomId, name, loadout });
  }

  startGame() {
    if (this.client && this.client.isOpen()) this.client.send({ t: 'start' });
  }

  leaveLobby() {
    if (this.client && this.client.isOpen() && this.state === 'lobby') {
      this.client.send({ t: 'leave' });
    }
    this.room = null;
    this.you = null;
    if (this.state !== 'idle') this.state = 'browsing';
    this.roster = [];
    this.rosterMap = new Map();
  }

  // ESC 返回主页 / 主动退出对局：通知服务器离开房间并清理本地对局
  leaveGame() {
    if (this.client && this.client.isOpen()) this.client.send({ t: 'leave' });
    this._resetGame();
    this.room = null;
    this.you = null;
    this.roster = [];
    this.rosterMap = new Map();
    this.pings = {};
    if (this.client && this.client.isOpen()) this.state = 'browsing';
    else this.state = 'idle';
  }

  _resetGame() {
    this.world = null;
    this.match = null;
    this.local = null;
    this.myId = 0;
    this.history = [];
    this.inputSeq = 0;
    this.pings = {};
    this.mapDef = null;
    this._resetInterp();
  }

  // ---------- 消息处理 ----------
  _handleJoined(msg) {
    this.room = msg.room || null;
    this.you = msg.you || null;
    this.myId = this.you ? this.you.id : 0;
    if (msg.map) this.mapDef = msg.map;
    this.roster = Array.isArray(msg.roster) ? msg.roster : [];
    this.rosterMap = buildRosterMap(this.roster);
    if (Array.isArray(msg.chat)) {
      this.chat = msg.chat.map((c) => ({ id: c.id, name: c.name, color: c.color, text: c.text, self: c.id === this.myId }));
    }
    const state = msg.state || 'waiting';
    if (state === 'playing') {
      this._enterGame(this.mapDef, (msg.room && msg.room.mode) || msg.mode || 'ffa');
      this.cb.onGameStart && this.cb.onGameStart({ inProgress: true });
    } else {
      this.state = 'lobby';
      this.cb.onLobby && this.cb.onLobby({ room: this.room, roster: this.roster, you: this.you });
    }
  }

  _handleRoom(msg) {
    if (msg.room) this.room = msg.room;
    if (Array.isArray(msg.roster)) {
      this.roster = msg.roster;
      this.rosterMap = buildRosterMap(this.roster);
      if (this.you) {
        const me = this.roster.find((r) => r.id === this.myId);
        if (me) this.you = { ...this.you, ...me };
      }
      if (this.match) {
        // 已在游戏中：同步玩家静态资料（中途加入的新玩家会随下一帧快照创建实体）
        for (const p of this.match.players) {
          const info = this.rosterMap.get(p.id);
          if (!info) continue;
          p.name = info.name;
          p.team = info.team;
          p.color = info.color;
          p.palette = info.palette;
        }
      }
    }
    if (this.state === 'lobby') {
      this.cb.onLobby && this.cb.onLobby({ room: this.room, roster: this.roster, you: this.you });
    } else if (this.state === 'playing') {
      this.cb.onRoster && this.cb.onRoster(this.roster);
    }
  }

  _handleStart(msg) {
    if (msg.room) this.room = msg.room;
    if (Array.isArray(msg.roster)) {
      this.roster = msg.roster;
      this.rosterMap = buildRosterMap(this.roster);
    }
    const map = msg.map || this.mapDef;
    this._enterGame(map, msg.mode || (this.room && this.room.mode) || 'ffa');
    this.cb.onGameStart && this.cb.onGameStart({ inProgress: false });
  }

  _enterGame(mapDef, mode) {
    this.mapDef = mapDef;
    this.world = createWorld(mapDef);
    this.match = createNetMatch(this.world, { mode, headless: false });
    this.match.events = [];
    this.local = null;
    this.history = [];
    this.inputSeq = 0;
    this.pings = {};
    this._resetInterp();
    this.state = 'playing';
  }

  _handleSnap(msg) {
    if (this.state !== 'playing' || !this.match) return;
    const match = this.match;
    if (msg.pg && typeof msg.pg === 'object') this.pings = msg.pg;

    // 记录本帧快照（只留插值所需的 tick 与坐标），供远端玩家在相邻快照之间平滑插值
    const tk = Number.isFinite(msg.tk) ? msg.tk : this.latestTk;
    if (Array.isArray(msg.p)) {
      this.latestTk = tk;
      this.snapHistory.push({
        tk,
        p: msg.p.map((s) => ({ i: s.i, x: s.x, y: s.y, al: s.al })),
      });
      if (this.snapHistory.length > 20) this.snapHistory.splice(0, this.snapHistory.length - 20);
    }

    const ls = Array.isArray(msg.p) ? msg.p.find((s) => s.i === this.myId) : null;
    match.practice = msg.pr === true;
    applySnapshot(match, msg, this.rosterMap, this.myId);
    match.roomLab = msg.rules || null;
    for (const p of match.players) p.lab = match.roomLab;
    this.local = match.local;

    // 服务器权威状态已应用：丢弃已确认的输入，把尚未确认的本地输入从服务器状态起重放（预测回滚）
    if (ls) {
      const ack = ls.sq || 0;
      this.history = this.history.filter((h) => h.seq > ack);
      if (this.local) {
        if (this.local.alive) {
          for (const h of this.history) replayMovement(this.local, h.ctl, INPUT_STEP, this.world);
        } else {
          this.history.length = 0;
        }
      }
    }

    // 事件 → 表现层（伤害飘字 / 击杀粒子 / 冲击波 / 命中标记），同时留给主循环做镜头震动与武器存档
    const evs = Array.isArray(msg.ev) ? msg.ev : [];
    for (const ev of evs) playNetEvent(match, ev);
    if (evs.length) {
      if (!Array.isArray(match.events)) match.events = [];
      for (const ev of evs) match.events.push(ev);
      if (match.events.length > 160) match.events.splice(0, match.events.length - 160);
    }
    this.cb.onSnapshot && this.cb.onSnapshot(match);
  }

  // ---------- 对局中 ----------
  // 每个客户端固定步长调用：发送输入 + 预测本地移动（服务器稍后以权威快照回滚纠正）
  stepLocal(ctl, dt = INPUT_STEP) {
    if (this.state !== 'playing' || !this.client || !this.client.isOpen()) return 0;
    const seq = ++this.inputSeq;
    this.client.send({ t: 'input', seq, keys: encodeInput(ctl), aim: ctl.aimAngle });
    const local = this.local;
    if (local && local.alive) {
      replayMovement(local, ctl, dt, this.world);
      this.history.push({ seq, ctl });
      if (this.history.length > 90) this.history.splice(0, this.history.length - 90);
    }
    return seq;
  }

  // 每帧表现层：远端平滑、子弹外推、粒子 / 飘字 / 冲击波
  stepVisual(dt) {
    const match = this.match;
    if (!match) return;
    if (this.snapHistory.length) {
      const target = this.latestTk - 2; // 落后最新快照 2 tick（约 33ms）作为插值缓冲
      if (!this._dispInit) {
        this.displayTick = Math.max(0, target);
        this._dispInit = true;
      } else {
        this.displayTick += dt * 60;
        const diff = target - this.displayTick;
        if (diff > 6 || diff < -10) this.displayTick = Math.max(0, target);
        else this.displayTick += diff * Math.min(1, dt * 2.5);
        if (this.displayTick > this.latestTk - 0.35) this.displayTick = this.latestTk - 0.35;
      }
    }
    extrapolateBullets(match, dt);
    smoothRemotePlayers(match, dt, this.snapHistory, this.displayTick);
    updateCosmetic(match, dt);
  }

  // 选枪请求（由选枪面板点击调用）：阵亡时立即替换槽位，存活时服务器记为下次重生的待生效武器
  selectWeapon(index) {
    if (this.state === 'playing' && this.client && this.client.isOpen()) {
      this.client.send({ t: 'select', index });
    }
  }
}
