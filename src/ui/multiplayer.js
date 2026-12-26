// 多人游戏面板（创建 / 加入房间 + 大厅）与局内 Tab 计分板
import { GAME_MODES, modeName } from '../game/themes.js';

const DEFAULT_STATUS = '房间由服务器托管 · 所有玩家地图统一、行为以服务器为准';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

/**
 * @param {object} o
 * @param {import('../net/session.js').NetSession} o.session
 * @param {object} o.mapstore
 * @param {(msg:string)=>void} o.toast
 * @param {()=>string} o.getPlayerName
 * @param {()=>object} o.getLoadout
 */
export function createMultiplayerUI({ session, mapstore, toast, getPlayerName, getLoadout }) {
  const root = document.getElementById('mp');
  const statusEl = document.getElementById('mp-status');
  const closeBtn = document.getElementById('mp-close');
  const browser = document.getElementById('mp-browser');
  const lobby = document.getElementById('mp-lobby');
  const tabs = [...root.querySelectorAll('.mp-tab')];
  const panes = [...root.querySelectorAll('.mp-pane')];
  const mapSel = document.getElementById('mp-map');
  const maxWrap = document.getElementById('mp-max');
  const modeWrap = document.getElementById('mp-mode');
  const modeDesc = document.getElementById('mp-mode-desc');
  const createBtn = document.getElementById('mp-create');
  const refreshBtn = document.getElementById('mp-refresh');
  const roomsEl = document.getElementById('mp-rooms');

  const roomIdEl = document.getElementById('mp-room-id');
  const metaEl = document.getElementById('mp-lobby-meta');
  const countEl = document.getElementById('mp-lobby-count');
  const roleEl = document.getElementById('mp-lobby-role');
  const rosterEl = document.getElementById('mp-lobby-roster');
  const startBtn = document.getElementById('mp-start');
  const waitEl = document.getElementById('mp-wait');
  const leaveBtn = document.getElementById('mp-leave');

  let open = false;
  let tab = 'create';
  let inLobby = false;
  let pending = false;
  let rooms = [];
  let pollTimer = 0;
  let maxPlayers = 4;
  let mode = 'ffa';

  function setStatus(text, kind = '') {
    if (!statusEl) return;
    statusEl.textContent = text || DEFAULT_STATUS;
    statusEl.classList.toggle('error', kind === 'error');
    statusEl.classList.toggle('ok', kind === 'ok');
  }

  // ---------- 创建表单 ----------
  function fillMapSelect() {
    const maps = mapstore.listMaps();
    const cur = mapstore.getCurrentId();
    mapSel.innerHTML = '';
    for (const m of maps) {
      const opt = document.createElement('option');
      opt.value = m.id;
      opt.textContent = `${m.name}（${m.w}×${m.h}）`;
      mapSel.appendChild(opt);
    }
    if (maps.some((m) => m.id === cur)) mapSel.value = cur;
    else if (maps[0]) mapSel.value = maps[0].id;
  }

  function renderMaxButtons() {
    maxWrap.innerHTML = '';
    for (const n of [2, 4, 6, 8]) {
      const b = el('button', 'seg-btn' + (n === maxPlayers ? ' active' : ''), String(n));
      b.type = 'button';
      b.dataset.max = String(n);
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(n === maxPlayers));
      b.addEventListener('click', () => {
        maxPlayers = n;
        renderMaxButtons();
      });
      maxWrap.appendChild(b);
    }
  }

  function renderModeButtons() {
    for (const b of modeWrap.querySelectorAll('.seg-btn')) {
      const on = b.dataset.mode === mode;
      b.classList.toggle('active', on);
      b.setAttribute('aria-checked', String(on));
    }
    modeDesc.textContent = (GAME_MODES[mode] || GAME_MODES.ffa).desc;
  }

  function resetCreateBtn() {
    pending = false;
    createBtn.disabled = false;
    createBtn.textContent = '创建房间';
  }

  // ---------- 房间列表 ----------
  function renderRoomsError(msg) {
    roomsEl.innerHTML = '';
    const empty = el('div', 'mp-empty error', msg || '连接服务器失败');
    roomsEl.appendChild(empty);
  }

  function renderRooms() {
    roomsEl.innerHTML = '';
    if (!rooms.length) {
      roomsEl.appendChild(el('div', 'mp-empty', '还没有房间，切到「创建房间」开一个吧。'));
      return;
    }
    for (const r of rooms) {
      const card = el('div', 'mp-room');
      card.dataset.room = r.id;
      const mainCol = el('div', 'mp-room-main');
      const title = el('div', 'mp-room-title');
      title.appendChild(el('b', '', r.hostName ? `${r.hostName} 的房间` : `房间 ${r.id}`));
      title.appendChild(el('span', 'mp-room-id-tag', `#${r.id}`));
      const modeTag = el('span', 'mp-tag ' + (r.mode === 'teams' ? 'teams' : 'ffa'), r.modeName || modeName(r.mode));
      title.appendChild(modeTag);
      if (r.state === 'playing') title.appendChild(el('span', 'mp-tag live', '进行中'));
      const meta = el('div', 'mp-room-meta');
      meta.appendChild(el('span', '', `地图：${r.mapName}`));
      meta.appendChild(el('span', '', `人数：${r.count}/${r.maxPlayers}`));
      meta.appendChild(el('span', '', r.state === 'playing' ? '可中途加入' : '等待开始'));
      mainCol.append(title, meta);

      const full = r.count >= r.maxPlayers;
      const btn = el('button', 'mp-join', full ? '已满' : r.state === 'playing' ? '加入对局' : '加入');
      btn.type = 'button';
      btn.disabled = full || pending;
      btn.addEventListener('click', () => joinRoom(r));
      card.append(mainCol, btn);
      roomsEl.appendChild(card);
    }
  }

  function refreshRooms() {
    if (!open || inLobby) return;
    if (!rooms.length) roomsEl.innerHTML = '<div class="mp-empty">正在连接服务器…</div>';
    session.listRooms().catch((err) => {
      const msg = err && err.message ? err.message : '无法连接服务器';
      setStatus(msg, 'error');
      renderRoomsError(msg);
    });
  }

  function stopPolling() {
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = 0;
  }

  function startPolling() {
    stopPolling();
    pollTimer = setInterval(() => {
      if (!open || inLobby) return;
      if (session.state === 'idle' || session.state === 'connecting') return;
      if (tab !== 'join') return;
      session.listRooms().catch(() => {});
    }, 2500);
  }

  // ---------- 大厅 ----------
  function renderLobby(data) {
    const { room, roster, you } = data;
    if (!room) return;
    inLobby = true;
    browser.hidden = true;
    lobby.hidden = false;
    pending = false;
    roomIdEl.textContent = room.id;
    setStatus(you && you.host ? '已进入房间 · 人齐后点击开始游戏' : '已进入房间 · 等待房主开始游戏');

    metaEl.innerHTML = '';
    const addMeta = (label, value) => {
      const it = el('span', 'mp-meta-item');
      it.append(el('small', '', label), el('b', '', value));
      metaEl.appendChild(it);
    };
    addMeta('地图', room.mapName);
    addMeta('模式', room.modeName || modeName(room.mode));
    addMeta('人数上限', `${room.maxPlayers} 人`);
    addMeta('房主', room.hostName || '—');

    countEl.textContent = `${roster.length}/${room.maxPlayers}`;
    roleEl.textContent = you && you.host ? '你是房主，人齐后点击开始' : `等待房主 ${room.hostName || ''} 开始`;

    rosterEl.innerHTML = '';
    for (const r of roster) {
      const row = el('div', 'mp-player' + (you && r.id === you.id ? ' me' : ''));
      const dot = el('i', 'mp-dot');
      dot.style.background = r.color;
      dot.style.boxShadow = `0 0 10px ${r.color}88`;
      row.appendChild(dot);
      const name = el('b', 'mp-player-name', r.name);
      row.appendChild(name);
      if (you && r.id === you.id) row.appendChild(el('span', 'mp-badge me', '你'));
      if (r.host) row.appendChild(el('span', 'mp-badge host', '房主'));
      if (room.mode === 'teams') {
        const team = el('span', 'mp-team ' + (r.team === 'red' ? 'red' : 'blue'), r.team === 'red' ? '红队' : '蓝队');
        row.appendChild(team);
      } else {
        row.appendChild(el('span', 'mp-team ffa', '自由击杀'));
      }
      rosterEl.appendChild(row);
    }

    const isHost = !!(you && you.host);
    startBtn.hidden = !isHost;
    waitEl.hidden = isHost;
    startBtn.disabled = pending;
    startBtn.textContent = pending ? '正在开始…' : '开始游戏';
    if (pending) waitEl.textContent = '';
  }

  function joinRoom(room) {
    if (pending) return;
    pending = true;
    renderRooms();
    setStatus(`正在加入 ${room.hostName || '房间'}…`);
    session
      .joinRoom({ roomId: room.id, name: getPlayerName(), loadout: getLoadout() })
      .catch((err) => {
        pending = false;
        setStatus(err.message, 'error');
        toast(err.message);
        renderRooms();
      });
  }

  function backToBrowser() {
    inLobby = false;
    lobby.hidden = true;
    browser.hidden = false;
    setTab(tab);
    setStatus(DEFAULT_STATUS);
    refreshRooms();
    startPolling();
  }

  // ---------- 开关与标签 ----------
  function setTab(id) {
    tab = id === 'join' ? 'join' : 'create';
    for (const t of tabs) {
      const on = t.dataset.mptab === tab;
      t.classList.toggle('active', on);
      t.setAttribute('aria-selected', String(on));
    }
    for (const p of panes) p.hidden = p.dataset.mppane !== tab;
    if (tab === 'join') refreshRooms();
    else if (session.state === 'idle') setStatus('尚未连接服务器，点击创建房间或切到加入房间重试');
    else if (session.state === 'connecting') setStatus('正在连接服务器…');
    else setStatus(DEFAULT_STATUS);
  }

  function openPanel() {
    open = true;
    root.hidden = false;
    document.body.classList.add('mp-open');
    fillMapSelect();
    renderMaxButtons();
    renderModeButtons();
    if (session.state === 'lobby' && session.room) {
      renderLobby({ room: session.room, roster: session.roster, you: session.you });
    } else {
      inLobby = false;
      browser.hidden = false;
      lobby.hidden = true;
      resetCreateBtn();
      setTab(tab);
      refreshRooms();
      startPolling();
    }
  }

  function closePanel() {
    if (inLobby) {
      session.leaveLobby();
      inLobby = false;
    }
    open = false;
    root.hidden = true;
    document.body.classList.remove('mp-open');
    stopPolling();
    setStatus(DEFAULT_STATUS);
  }

  // 对局开始：隐藏面板但保留连接与房间
  function hideForGame() {
    open = false;
    inLobby = false;
    pending = false;
    root.hidden = true;
    document.body.classList.remove('mp-open');
    stopPolling();
    setStatus(DEFAULT_STATUS);
    resetCreateBtn();
  }

  // ---------- 按钮事件 ----------
  for (const t of tabs) t.addEventListener('click', () => setTab(t.dataset.mptab));

  createBtn.addEventListener('click', async () => {
    if (pending) return;
    const def = mapstore.getMap(mapSel.value) || mapstore.getCurrentDef();
    if (!def) {
      toast('请选择一张地图');
      return;
    }
    pending = true;
    createBtn.disabled = true;
    createBtn.textContent = '创建中…';
    setStatus('正在创建房间…');
    try {
      const practice = document.getElementById('mp-practice').checked;
      document.getElementById('mp-practice').checked = false;
      await session.createRoom({
        name: getPlayerName(),
        map: def,
        maxPlayers,
        mode,
        practice,
        loadout: getLoadout(),
      });
    } catch (err) {
      resetCreateBtn();
      const msg = err && err.message ? err.message : '创建失败';
      setStatus(msg, 'error');
      toast(msg);
    }
  });

  refreshBtn.addEventListener('click', () => refreshRooms());

  modeWrap.addEventListener('click', (e) => {
    const b = e.target.closest('.seg-btn');
    if (!b) return;
    mode = b.dataset.mode === 'teams' ? 'teams' : 'ffa';
    renderModeButtons();
  });

  startBtn.addEventListener('click', () => {
    if (pending) return;
    pending = true;
    startBtn.disabled = true;
    startBtn.textContent = '正在开始…';
    session.startGame();
    // 服务器若拒绝会返回 error，由 onError 恢复按钮
    setTimeout(() => {
      if (pending && inLobby) {
        pending = false;
        startBtn.disabled = false;
        startBtn.textContent = '开始游戏';
      }
    }, 1500);
  });

  leaveBtn.addEventListener('click', () => {
    session.leaveLobby();
    inLobby = false;
    backToBrowser();
  });

  closeBtn.addEventListener('click', () => closePanel());

  // 点击遮罩空白处关闭
  root.addEventListener('mousedown', (e) => {
    if (e.target === root) closePanel();
  });

  // ---------- 供 session 回调 ----------
  function onRooms(list) {
    rooms = Array.isArray(list) ? list : [];
    if (open && !inLobby) {
      renderRooms();
      if (!pending) setStatus(DEFAULT_STATUS);
    }
  }

  function onLobby(data) {
    if (!open) return;
    renderLobby(data);
    stopPolling();
  }

  function onError(msg) {
    const text = msg || '服务器返回了错误';
    toast(text);
    if (!open) return;
    if (pending) {
      resetCreateBtn();
      if (inLobby) {
        startBtn.disabled = false;
        startBtn.textContent = '开始游戏';
        setStatus(text, 'error');
      }
    }
    if (!inLobby) {
      setStatus(text, 'error');
      if (pending) renderRooms();
    }
  }

  function onClosed() {
    if (!open || inLobby) return;
    setStatus('与服务器断开连接', 'error');
    renderRoomsError('与服务器断开连接，请确认服务器已启动');
  }

  function onConnection(ok) {
    if (!open || inLobby) return;
    if (ok) {
      if (!pending) setStatus(DEFAULT_STATUS);
      refreshRooms();
    } else {
      setStatus('与服务器断开连接', 'error');
      renderRoomsError('与服务器断开连接，请确认服务器已启动');
    }
  }

  return {
    openPanel,
    closePanel,
    hideForGame,
    isOpen: () => open,
    isInLobby: () => inLobby,
    refreshRooms,
    onRooms,
    onLobby,
    onError,
    onClosed,
    onConnection,
  };
}

/**
 * 局内 Tab 计分板。
 * update(data) 每帧可调用（内部节流），按住 Tab 时可见：
 * data = { room, mode, roster, players, pings, localId, selfPing }
 */
export function createScoreboard() {
  const root = document.getElementById('scoreboard');
  const subEl = document.getElementById('sb-sub');
  const bodyEl = document.getElementById('sb-body');
  const footEl = document.getElementById('sb-foot');
  let visible = false;
  let lastData = null;
  let lastBuild = 0;

  function render() {
    const d = lastData;
    if (!d || !d.room) {
      subEl.textContent = '';
      bodyEl.innerHTML = '';
      return;
    }
    const { room, mode, roster, players, pings, localId, selfPing } = d;
    subEl.textContent = `${room.mapName} · ${room.modeName || modeName(mode || room.mode)} · ${roster.length}/${room.maxPlayers} 人 · 房间 #${room.id}`;
    const rows = roster.map((r) => {
      const p = players ? players.find((q) => q.id === r.id) : null;
      const ping = r.id === localId ? Math.max(0, Number(selfPing) || 0) || (pings && pings[r.id]) || 0 : (pings && pings[r.id]) || r.ping || 0;
      return {
        r,
        p,
        kills: p ? p.kills || 0 : 0,
        deaths: p ? p.deaths || 0 : 0,
        ping,
      };
    });
    rows.sort((a, b) => b.kills - a.kills || a.deaths - b.deaths || String(a.r.name).localeCompare(String(b.r.name), 'zh'));

    bodyEl.innerHTML = '';
    for (const row of rows) {
      const tr = document.createElement('tr');
      if (row.r.id === localId) tr.className = 'me';
      if (row.p && !row.p.alive) tr.classList.add('dead');

      const cName = document.createElement('td');
      cName.className = 'sb-player';
      const dot = document.createElement('i');
      dot.style.background = row.r.color;
      dot.style.boxShadow = `0 0 9px ${row.r.color}99`;
      cName.appendChild(dot);
      cName.appendChild(document.createTextNode(row.r.name));
      if (row.r.id === localId) cName.appendChild(el('span', 'sb-badge me', '你'));
      if (row.r.host) cName.appendChild(el('span', 'sb-badge host', '房主'));
      tr.appendChild(cName);

      const cTeam = document.createElement('td');
      if ((mode || room.mode) === 'teams') {
        cTeam.appendChild(el('span', 'sb-team ' + (row.r.team === 'red' ? 'red' : 'blue'), row.r.team === 'red' ? '红队' : '蓝队'));
      } else {
        cTeam.appendChild(el('span', 'sb-team ffa', '自由'));
      }
      tr.appendChild(cTeam);

      const cPing = document.createElement('td');
      cPing.className = 'num sb-ping ' + (row.ping <= 0 ? '' : row.ping < 60 ? 'good' : row.ping < 130 ? 'mid' : 'bad');
      cPing.textContent = row.ping > 0 ? `${row.ping} ms` : '—';
      tr.appendChild(cPing);

      const cK = document.createElement('td');
      cK.className = 'num sb-k';
      cK.textContent = String(row.kills);
      tr.appendChild(cK);

      const cD = document.createElement('td');
      cD.className = 'num';
      cD.textContent = String(row.deaths);
      tr.appendChild(cD);

      const cState = document.createElement('td');
      if (!row.p) cState.textContent = '连接中';
      else if (row.p.alive) {
        cState.className = 'sb-alive';
        cState.textContent = '存活';
      } else {
        cState.className = 'sb-dead';
        cState.textContent = `阵亡 · ${Math.max(0, row.p.respawn || 0).toFixed(1)}s`;
      }
      tr.appendChild(cState);

      bodyEl.appendChild(tr);
    }
    footEl.textContent = `服务器统一模拟 60Hz · 房间 #${room.id} · 所有玩家看到的行为一致 · 松开 Tab 关闭`;
  }

  function show() {
    if (visible) return;
    visible = true;
    root.hidden = false;
    root.setAttribute('aria-hidden', 'false');
    lastBuild = 0;
    render();
  }

  function hide() {
    if (!visible) return;
    visible = false;
    root.hidden = true;
    root.setAttribute('aria-hidden', 'true');
  }

  function update(data, force = false) {
    lastData = data;
    if (!visible) return;
    const now = performance.now();
    if (!force && now - lastBuild < 100) return;
    lastBuild = now;
    render();
  }

  return { show, hide, update, isVisible: () => visible };
}
