// 入口：主页（名称 / 单人 / 多人 / 地图编辑器 / 设置）→ 对局（单人人机 / 联机房间）→ 渲染与固定步长主循环
import { Input, loadBindings, keyLabel } from './core/input.js';
import { Camera } from './core/camera.js';
import { startLoop } from './core/loop.js';
import { createWorld } from './game/world.js';
import { createMatch, updateMatch, selectWeapon, queueWeaponSelect, switchSlot, swapSlot, HIT_FLASH_TIME, BURN_TIME } from './game/match.js';
import { WEAPONS, getWeapon, weaponIndex, DEFAULT_PRIMARY, DEFAULT_SECONDARY } from './game/weapons.js';
import { PHYS, getShoulderPoint } from './game/player.js';
import { normalizeMapDef } from './game/mapdef.js';
import { modeName } from './game/themes.js';
import { Renderer } from './render/renderer.js';
import { drawGunIcon } from './render/gun.js';
import { createMenu } from './ui/menu.js';
import { createDeathPicker } from './ui/deathpicker.js';
import { createEditor } from './ui/editor.js';
import { createMultiplayerUI, createScoreboard } from './ui/multiplayer.js';
import { createReadmeUI } from './ui/readme.js';
import { installLabPanel } from './ui/labpanel.js';
import { createChatUI } from './ui/chat.js';
import { createHostPanel } from './ui/hostpanel.js';
import { loginGate } from './ui/logingate.js';
import { createAudio } from './audio.js';
import { NetSession } from './net/session.js';
import { VERSION, VERSION_LABEL } from './version.js';
import * as mapstore from './ui/mapstore.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d', { alpha: false });

const input = new Input(canvas, loadBindings());
const renderer = new Renderer(canvas, ctx);
const audio = createAudio();

// ---------- 会话（每次开局重建，地图可切换） ----------
let world = null;
let match = null;
let local = null;
let camera = null;
let mapOpen = false;
let wasAlive = true;
let simTime = 0; // 单机对局内时间（菜单暂停时不走，用于动画）
let mode = 'home'; // 'home' 主页 | 'play' 对局 | 'editor' 地图编辑器
let netMode = false; // 当前对局是否为联机房间
let netCamSnapped = false;
let netSlotClick = null;
let pickerOpen = false; // 存活时按 B 打开的选枪面板（选中的武器记入待生效，下一次重生生效）
let netSession = null;
let mpUI = null;
const scoreboard = createScoreboard();
const readmeUI = createReadmeUI();
const chatUI = createChatUI({
  send: (text) => netSession ? netSession.sendChat(text) : false,
});
const hostPanel = createHostPanel({
  getSession: () => netSession,
  send: (cmd, opts) => netSession ? netSession.sendHost(cmd, opts) : false,
  toast,
});

// ---------- 轻提示 ----------
const toastEl = document.getElementById('toast');
let toastTimer = 0;
function toast(msg) {
  if (!toastEl || !msg) return;
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2200);
}

// ---------- 反作弊封禁提示 ----------
// 服务器检测到异常行为会封禁 10 分钟并下发 { reason, remaining, duration }；这里展示原因与倒计时
const banEl = document.getElementById('banned');
const banReasonEl = document.getElementById('ban-reason');
const banRemainEl = document.getElementById('ban-remaining');
const banCloseBtn = document.getElementById('ban-close');
let banState = null; // { until, reason, rule } 到期时间按本机时钟计算
let banTimer = 0;

function formatBanTime(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(total / 60);
  const sec = total % 60;
  return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

function tickBan() {
  if (!banState) return;
  const left = banState.until - Date.now();
  if (left <= 0) {
    banState = null;
    if (banTimer) clearInterval(banTimer);
    banTimer = 0;
    if (banEl) banEl.hidden = true;
    toast('封禁已解除，可以重新进入多人游戏');
    return;
  }
  if (banRemainEl) banRemainEl.textContent = formatBanTime(left);
}

function showBan(info) {
  if (!banEl || !info) return;
  const remaining = Math.max(0, Math.round(Number(info.remaining) || 0));
  banState = { until: Date.now() + remaining, reason: info.reason || '异常行为', rule: info.rule || '' };
  if (banReasonEl) banReasonEl.textContent = banState.reason;
  if (banRemainEl) banRemainEl.textContent = formatBanTime(remaining);
  banEl.hidden = false;
  if (banTimer) clearInterval(banTimer);
  banTimer = setInterval(tickBan, 250);
  tickBan();
}

if (banCloseBtn) {
  banCloseBtn.addEventListener('click', () => {
    if (banEl) banEl.hidden = true;
    banCloseBtn.blur();
  });
}

// 服务器封禁（对局中 / 大厅 / 连接时）：回到主页并显示封禁提示与倒计时
function handleBanned(info) {
  pickerOpen = false;
  goHome();
  showBan(info);
}

// ---------- 设置（本地持久化） ----------
const SETTINGS_KEY = 'ninja.settings.v1';
// volume = 总音量；gameVolume = 游戏音效通道；uiVolume = 提示音效通道（均为 0..1 的倍数）
const DEFAULT_SETTINGS = { lookFactor: 0.5, followRate: 9, autoReload: true, vignette: true, botSkill: 'normal', volume: 0.7, gameVolume: 1, uiVolume: 1 };
const BOT_SKILL_IDS = ['easy', 'normal', 'hard', 'master', 'grandmaster'];
const DEFAULT_HUD_TAG = `${VERSION_LABEL} · 单人 / 联机房间`;

function clampNum(v, lo, hi, fallback) {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;
}

function loadSettings() {
  const out = { ...DEFAULT_SETTINGS };
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return out;
    const s = JSON.parse(raw);
    out.lookFactor = clampNum(s.lookFactor, 0.05, 1, out.lookFactor);
    out.followRate = clampNum(s.followRate, 4, 20, out.followRate);
    if (typeof s.autoReload === 'boolean') out.autoReload = s.autoReload;
    if (typeof s.vignette === 'boolean') out.vignette = s.vignette;
    out.volume = clampNum(s.volume, 0, 1, out.volume);
    // 旧版用 sound / uiSound 两个布尔开关；升级为百分比音量时，关着就迁移为 0%，开着保持 100%
    const legacyGame = typeof s.sound === 'boolean' ? (s.sound ? 1 : 0) : out.gameVolume;
    const legacyUi = typeof s.uiSound === 'boolean' ? (s.uiSound ? 1 : 0) : out.uiVolume;
    out.gameVolume = clampNum(s.gameVolume, 0, 1, legacyGame);
    out.uiVolume = clampNum(s.uiVolume, 0, 1, legacyUi);
    if (BOT_SKILL_IDS.includes(s.botSkill)) out.botSkill = s.botSkill;
  } catch {
    /* 忽略损坏的本地存储 */
  }
  return out;
}

function saveSettings() {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    /* 忽略 */
  }
}

const settings = loadSettings();
const vignetteEl = document.getElementById('vignette');

function applySettings() {
  if (camera) {
    camera.lookFactor = settings.lookFactor;
    camera.followRate = settings.followRate;
  }
  if (match) {
    match.autoReload = netMode ? true : settings.autoReload;
    match.botSkill = settings.botSkill;
  }
  vignetteEl.style.display = settings.vignette ? '' : 'none';
  audio.setVolume(settings.volume ?? 0.7);
  audio.setGameVolume(settings.gameVolume ?? 1);
  audio.setUiVolume(settings.uiVolume ?? 1);
}

// ---------- 玩家名称（主页输入，本地持久化；用于联机昵称与单机主角名字） ----------
const NAME_KEY = 'ninja.name.v1';
const DEFAULT_NAME = '无名忍者';

function cleanPlayerName(v) {
  const s = String(v || '').replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim();
  return Array.from(s).slice(0, 12).join('');
}

function loadPlayerName() {
  try {
    const v = cleanPlayerName(localStorage.getItem(NAME_KEY) || '');
    if (v) return v;
  } catch {
    /* 忽略 */
  }
  return DEFAULT_NAME;
}

function savePlayerName(v) {
  const s = cleanPlayerName(v);
  try {
    if (s) localStorage.setItem(NAME_KEY, s);
    else localStorage.removeItem(NAME_KEY);
  } catch {
    /* 忽略 */
  }
}

const home = {
  el: document.getElementById('home'),
  play: document.getElementById('home-play'),
  playHint: document.getElementById('home-play-hint'),
  singleModes: document.getElementById('home-single-mode'),
  multi: document.getElementById('home-multi'),
  editor: document.getElementById('home-editor'),
  settings: document.getElementById('home-settings'),
  readme: document.getElementById('home-readme'),
  version: document.getElementById('home-version'),
  name: document.getElementById('home-name'),
  mapName: document.getElementById('home-map-name'),
  mapChange: document.getElementById('home-map-change'),
};

// ---------- 单人模式（自由击杀 / 红蓝组队，本地持久化） ----------
const SINGLE_MODE_KEY = 'ninja.singleMode.v1';
const SINGLE_MODE_HINT = {
  ffa: '与 1 个人机对战，使用当前地图立即开局',
  teams: '你 + 1 名蓝队队友 vs 2 名红队人机 · 左蓝右红出生',
};
function loadSingleMode() {
  try {
    return localStorage.getItem(SINGLE_MODE_KEY) === 'teams' ? 'teams' : 'ffa';
  } catch {
    return 'ffa';
  }
}
let singleMode = loadSingleMode();
function syncSingleModeUI() {
  if (home.singleModes) {
    for (const b of home.singleModes.querySelectorAll('[data-single-mode]')) {
      const on = b.dataset.singleMode === singleMode;
      b.classList.toggle('active', on);
      b.setAttribute('aria-checked', String(on));
    }
  }
  if (home.playHint) home.playHint.textContent = SINGLE_MODE_HINT[singleMode];
}
function setSingleMode(mode) {
  const next = mode === 'teams' ? 'teams' : 'ffa';
  if (next !== singleMode) {
    singleMode = next;
    try {
      localStorage.setItem(SINGLE_MODE_KEY, singleMode);
    } catch {
      /* 忽略 */
    }
  }
  syncSingleModeUI();
  return singleMode;
}
if (home.singleModes) {
  home.singleModes.addEventListener('click', (e) => {
    const b = e.target.closest('[data-single-mode]');
    if (!b) return;
    if (b.blur) b.blur();
    setSingleMode(b.dataset.singleMode);
  });
}

function getPlayerName() {
  return cleanPlayerName(home.name && home.name.value) || DEFAULT_NAME;
}

if (home.name) {
  home.name.value = loadPlayerName();
  home.name.addEventListener('input', () => {
    let v = home.name.value.replace(/[\r\n]/g, '');
    if (Array.from(v).length > 12) v = Array.from(v).slice(0, 12).join('');
    if (v !== home.name.value) home.name.value = v;
    savePlayerName(v);
  });
  home.name.addEventListener('blur', () => {
    if (!cleanPlayerName(home.name.value)) {
      home.name.value = DEFAULT_NAME;
      savePlayerName(DEFAULT_NAME);
    } else {
      home.name.value = cleanPlayerName(home.name.value);
      savePlayerName(home.name.value);
    }
  });
  home.name.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') home.name.blur();
  });
}

// ---------- 上次使用的武器（本地持久化） ----------
// 记录上次对局的主 / 副武器与当前槽位；下次进入游戏（含刷新页面、换地图、联机加入）自动沿用
const LOADOUT_KEY = 'ninja.loadout.v1';

function loadSavedLoadout() {
  const out = { primary: DEFAULT_PRIMARY, secondary: DEFAULT_SECONDARY, slot: 'primary' };
  try {
    const raw = localStorage.getItem(LOADOUT_KEY);
    if (!raw) return out;
    const s = JSON.parse(raw);
    const pw = getWeapon(s.primary);
    if (pw && pw.slot === 'primary') out.primary = pw.id;
    const sw = getWeapon(s.secondary);
    if (sw && sw.slot === 'secondary') out.secondary = sw.id;
    if (s.slot === 'primary' || s.slot === 'secondary') out.slot = s.slot;
  } catch {
    /* 忽略损坏的本地存储 */
  }
  return out;
}

function saveLoadout() {
  if (!local || !local.slots) return;
  try {
    const pend = local.pending || null;
    const pick = (slot, fallback) => {
      const idx = pend ? pend[slot] : undefined;
      const w = Number.isInteger(idx) ? WEAPONS[idx] : null;
      const ok = w && (w.slot === 'secondary' ? 'secondary' : 'primary') === slot;
      return (ok ? w : WEAPONS[fallback]).id;
    };
    localStorage.setItem(LOADOUT_KEY, JSON.stringify({
      primary: pick('primary', local.slots.primary.weapon),
      secondary: pick('secondary', local.slots.secondary.weapon),
      slot: local.slot,
    }));
  } catch {
    /* 忽略 */
  }
}

function getLoadoutForNet() {
  const s = loadSavedLoadout();
  return { primary: s.primary, secondary: s.secondary, slot: s.slot };
}

// ---------- ESC 菜单（单机打开时暂停；主页的「设置」也复用它） ----------
const menu = createMenu({
  input,
  settings,
  defaults: DEFAULT_SETTINGS,
  onSettingsChange: () => {
    applySettings();
    saveSettings();
  },
  onSliderPreview: (which) => audio.previewSlider(which),
  palette: { front: '#f7f2e6', back: '#a8a5bd', accent: '#ff4d5e', accentDark: '#c72c44' },
  // 对局中显示当前主 / 副武器；未开局时显示上次保存的主 / 副武器
  getEquipped: () => {
    if (local && local.slots) return [local.slots.primary.weapon, local.slots.secondary.weapon];
    const s = loadSavedLoadout();
    return [weaponIndex(s.primary), weaponIndex(s.secondary)];
  },
  onHome: () => goHome(),
});

// 阵亡后屏幕中央的武器列表：点击卡片换枪（只有阵亡时生效；联机时请求服务器裁决）
const deathPicker = createDeathPicker({
  palette: { front: '#f7f2e6', back: '#a8a5bd', accent: '#ff4d5e', accentDark: '#c72c44' },
  onPick: (index) => {
    if (!match || !local) return;
    if (netMode) {
      // 服务器裁决：阵亡时立即换枪；存活时记为下次重生的待生效武器
      if (netSession) netSession.selectWeapon(index);
      return;
    }
    if (!local.alive) {
      if (selectWeapon(match, local, index)) saveLoadout();
    } else if (queueWeaponSelect(match, local, index)) {
      saveLoadout();
    }
  },
});

// ---------- 地图编辑器 ----------
const editor = createEditor({
  onUse: (def) => startGame(def),
  onHome: () => goHome(),
  toast,
});

// ---------- 联机会话 + 多人游戏面板 ----------
netSession = new NetSession({
  onRooms: (rooms) => {
    if (mpUI) mpUI.onRooms(rooms);
  },
  onLobby: (data) => {
    if (mpUI) mpUI.onLobby(data);
  },
  onGameStart: () => enterNetGame(),
  onDisconnect: (msg) => handleNetDisconnect(msg),
  onError: (msg) => {
    if (netMode) toast(msg);
    else if (mpUI) mpUI.onError(msg);
    else toast(msg);
  },
  onBanned: (info) => handleBanned(info),
  onChat: (msg) => { if (netMode) { chatUI.addMessage(msg); audio.play('chat'); } },
  onKicked: (reason) => {
    toast(reason);
    goHome();
  },
  onRestart: (data) => {
    exitNetMode();
    goHome();
    // 回到大厅：多人面板重新渲染（仍在同一房间）
    if (mpUI) {
      mpUI.openPanel();
      mpUI.onLobby(data);
    }
  },
  onConnection: (ok) => {
    if (mpUI) mpUI.onConnection(ok);
  },
  onRoster: () => {},
  onSnapshot: syncShieldUI,
  onPing: () => {},
});

mpUI = createMultiplayerUI({
  session: netSession,
  mapstore,
  toast,
  getPlayerName,
  getLoadout: getLoadoutForNet,
});

// ---------- HUD ----------
const ui = {
  hpFill: document.getElementById('hp-fill'),
  hpNum: document.getElementById('hp-num'),
  energyFill: document.getElementById('energy-fill'),
  energyNum: document.getElementById('energy-num'),
  ammoCur: document.getElementById('ammo-cur'),
  ammoMax: document.getElementById('ammo-max'),
  weaponName: document.getElementById('weapon-name'),
  reloadTip: document.getElementById('reload-tip'),
  gunPreview: document.getElementById('gun-preview'),
  kills: document.getElementById('kills'),
  deaths: document.getElementById('deaths'),
  flash: document.getElementById('damage-flash'),
  hudTag: document.getElementById('hud-tag'),
  pauseNote: document.getElementById('menu-pause-note'),
  statusEffects: document.getElementById('status-effects'),
  fxBurn: document.getElementById('fx-burn'),
  fxSlow: document.getElementById('fx-slow'),
};

// 左下角状态框上方的效果图标状态（燃烧 / 冰冻，按顺序从左到右显示，图标底部细条为剩余时间）
const statusFx = {
  burn: { el: ui.fxBurn, bar: ui.fxBurn ? ui.fxBurn.querySelector('.fx-bar') : null, on: null, sec: -1, max: BURN_TIME },
  slow: { el: ui.fxSlow, bar: ui.fxSlow ? ui.fxSlow.querySelector('.fx-bar') : null, on: null, sec: -1, max: 0 },
};

function syncStatusFx(p) {
  if (!ui.statusEffects) return;
  const alive = !!(p && p.alive);
  const burnT = alive ? Math.max(0, p.burnT || 0) : 0;
  const slowT = alive ? Math.max(0, p.slowT || 0) : 0;

  // 燃烧（喷火器 / 地面火团）
  const burnOn = burnT > 0;
  if (statusFx.burn.on !== burnOn) {
    statusFx.burn.on = burnOn;
    statusFx.burn.el.hidden = !burnOn;
  }
  if (burnOn) {
    statusFx.burn.bar.style.transform = `scaleX(${Math.min(1, burnT / statusFx.burn.max).toFixed(3)})`;
    const sec = Math.ceil(burnT * 10) / 10;
    if (statusFx.burn.sec !== sec) {
      statusFx.burn.sec = sec;
      statusFx.burn.el.title = `燃烧：每 1 秒受到 1 点伤害（剩余 ${sec.toFixed(1)} 秒）`;
      statusFx.burn.el.setAttribute('aria-label', `燃烧 剩余 ${sec.toFixed(1)} 秒`);
    }
  } else {
    statusFx.burn.sec = -1;
  }

  // 冰冻（冰冻枪命中减速）：记录本次减速的初始时长，用于剩余时间条的进度
  const slowOn = slowT > 0;
  if (slowOn) statusFx.slow.max = Math.max(statusFx.slow.max || 0, slowT);
  if (statusFx.slow.on !== slowOn) {
    statusFx.slow.on = slowOn;
    statusFx.slow.el.hidden = !slowOn;
    if (!slowOn) statusFx.slow.max = 0;
  }
  if (slowOn) {
    statusFx.slow.bar.style.transform = `scaleX(${Math.min(1, slowT / (statusFx.slow.max || slowT)).toFixed(3)})`;
    const sec = Math.ceil(slowT * 10) / 10;
    if (statusFx.slow.sec !== sec) {
      statusFx.slow.sec = sec;
      const pct = Math.round((p.slowAmt || 0) * 100);
      statusFx.slow.el.title = `冰冻：${pct > 0 ? `移动速度降低 ${pct}%` : '移动变慢'}（剩余 ${sec.toFixed(1)} 秒）`;
      statusFx.slow.el.setAttribute('aria-label', `冰冻 剩余 ${sec.toFixed(1)} 秒`);
    }
  } else {
    statusFx.slow.sec = -1;
  }

  const any = burnOn || slowOn;
  if (ui.statusEffects.hidden === any) ui.statusEffects.hidden = !any;
}

// HUD 左下角主 / 副武器槽位（点击可直接切换，触摸屏也能用）
const slotEls = {};
for (const btn of document.querySelectorAll('#weapon-slots .ws')) {
  const art = btn.querySelector('.ws-art');
  slotEls[btn.dataset.slot] = {
    btn,
    art,
    artCtx: art ? art.getContext('2d') : null,
    name: btn.querySelector('.ws-name'),
    ammo: btn.querySelector('.ws-ammo'),
    shownWeapon: -1,
  };
}
for (const [slot, s] of Object.entries(slotEls)) {
  s.btn.addEventListener('click', () => {
    if (mode === 'play' && match && local && local.alive) {
      if (netMode) netSlotClick = slot;
      else switchSlot(match, local, slot);
    }
    s.btn.blur();
  });
}
const gunCtx = ui.gunPreview.getContext('2d');
let previewWeapon = -1;
let previewReload = null; // 上次绘制的换弹进度（null = 未在换弹）
let shownKills = -1;
let shownDeaths = -1;

// HUD 左下角大武器贴图：换枪或换弹进度变化时重绘（换弹时同步播放换弹动画）
function drawWeaponPreview() {
  if (!local || !local.slots) return;
  const w = WEAPONS[local.weapon];
  if (!w) return;
  const reloading = local.alive && local.reloadT > 0 && w.reload > 0;
  const rk = reloading ? Math.min(1, Math.max(0, 1 - local.reloadT / w.reload)) : null;
  if (previewWeapon === local.weapon && previewReload === rk) return;
  previewWeapon = local.weapon;
  previewReload = rk;
  drawGunIcon(gunCtx, w.id, local.palette, ui.gunPreview.width, ui.gunPreview.height, rk == null ? {} : { reloadK: rk });
}

// 主 / 副武器槽位：贴图（按武器缓存重绘）、名称、余弹与当前激活高亮
function paintSlotArt(s, sw) {
  if (!s.artCtx || !s.art) return;
  drawGunIcon(s.artCtx, sw.id, { ...(local.palette || {}), gunAccent: sw.color }, s.art.width, s.art.height);
}

function syncSlots() {
  if (!local || !local.slots) return;
  for (const slot of ['primary', 'secondary']) {
    const s = slotEls[slot];
    if (!s) continue;
    const sl = local.slots[slot];
    if (!sl) continue;
    const active = local.slot === slot;
    const wi = active ? local.weapon : sl.weapon;
    const sw = WEAPONS[wi] || WEAPONS[0];
    const ammo = active ? local.ammo : sl.ammo;
    if (s.btn.classList.contains('active') !== active) {
      s.btn.classList.toggle('active', active);
      s.btn.setAttribute('aria-pressed', String(active));
    }
    const nm = sw.short || sw.name;
    if (s.name.textContent !== nm) s.name.textContent = nm;
    const at = `${ammo}/${sw.mag}`;
    if (s.ammo.textContent !== at) s.ammo.textContent = at;
    const empty = ammo <= 0;
    if (s.btn.classList.contains('empty') !== empty) s.btn.classList.toggle('empty', empty);
    if (s.shownWeapon !== wi) {
      s.shownWeapon = wi;
      paintSlotArt(s, sw);
    }
  }
}

function syncHud() {
  if (!local || !local.slots) return;
  const hp = Math.max(0, Math.round(local.hp));
  ui.hpFill.style.width = `${(hp / local.maxHp) * 100}%`;
  ui.hpFill.classList.toggle('low', hp <= 30);
  ui.hpNum.textContent = String(hp);
  // 呼吸回血中：生命条整条高亮（与喷气一致），不再显示文字提示
  ui.hpFill.classList.toggle('active', local.alive && !!local.regenning);

  // 喷气能量
  const energy = Math.max(0, local.energy);
  ui.energyFill.style.width = `${(energy / PHYS.ENERGY_MAX) * 100}%`;
  ui.energyFill.classList.toggle('low', energy < 22);
  ui.energyFill.classList.toggle('active', local.alive && local.jetPower > 0.25);
  ui.energyNum.textContent = String(Math.round(energy));

  // 当前武器 + 弹药
  const w = WEAPONS[local.weapon] || WEAPONS[0];
  drawWeaponPreview();
  ui.weaponName.textContent = w.name;
  ui.ammoCur.textContent = String(local.ammo);
  ui.ammoMax.textContent = String(w.mag);
  ui.ammoCur.classList.toggle('low', local.ammo <= Math.max(1, Math.floor(w.mag * 0.25)));
  syncSlots();

  let tip = '';
  let reloading = false;
  if (local.alive && local.reloadT > 0) {
    tip = `换弹中 ${Math.min(w.reload, local.reloadT).toFixed(1)}s`;
    reloading = true;
  }
  ui.reloadTip.textContent = tip;
  ui.reloadTip.classList.toggle('show', !!tip);
  ui.reloadTip.classList.toggle('reloading', reloading);

  // 战绩（右上角）：数字变化时弹一下做击杀/阵亡反馈
  if (local.kills !== shownKills) {
    if (shownKills >= 0) popScore(ui.kills);
    shownKills = local.kills;
    ui.kills.textContent = String(local.kills);
  }
  if (local.deaths !== shownDeaths) {
    if (shownDeaths >= 0) popScore(ui.deaths);
    shownDeaths = local.deaths;
    ui.deaths.textContent = String(local.deaths);
  }

  // 状态效果图标（左下角状态框上方）：燃烧 / 冰冻
  syncStatusFx(local);

  // 阵亡倒计时与中央武器列表
  deathPicker.update(local, pickerOpen);

  // 受伤红屏
  ui.flash.style.opacity = local.alive ? String(Math.min(0.9, (local.hitFlash / HIT_FLASH_TIME) * 0.9)) : '0';

  // 联机计分板（按住 Tab 时可见，内部节流刷新）
  if (netMode) updateScoreboard();
}

function updateScoreboard(force = false) {
  if (!netMode || !match || !netSession || !netSession.room) return;
  scoreboard.update(
    {
      room: netSession.room,
      mode: match.mode,
      roster: netSession.roster,
      players: match.players,
      pings: netSession.pings,
      localId: netSession.myId,
      selfPing: netSession.selfPing,
    },
    force,
  );
}

// Tab 计分板：联机对局中按住显示、松开收起
function isTypingTarget(t) {
  if (!t) return false;
  const tag = t.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || !!t.isContentEditable;
}
window.addEventListener('keydown', (e) => {
  if (e.code !== 'Tab' || mode !== 'play' || !netMode || menu.open() || isTypingTarget(e.target)) return;
  e.preventDefault();
  updateScoreboard(true);
  scoreboard.show();
});
window.addEventListener('keyup', (e) => {
  if (e.code === 'Tab') scoreboard.hide();
});
window.addEventListener('blur', () => scoreboard.hide());

// 重新触发右上角战绩数字的弹跳动画
function popScore(el) {
  el.classList.remove('pop');
  void el.offsetWidth;
  el.classList.add('pop');
}

function setMapOpen(v) {
  if (mapOpen === v) return;
  mapOpen = v;
  document.body.classList.toggle('map-open', mapOpen);
}

// ---------- 视口 ----------
// 视角宽高以"世界单位"计，scale 为 CSS 像素/世界单位
const VIEW_MIN_W = 1680; // 最窄视野宽度（世界单位，16:9 屏幕约 1680×945）
const VIEW_MIN_H = 1050; // 最扁视野高度（世界单位）
const view = { cssW: 1280, cssH: 720, dpr: 1, scale: 1, viewW: 1280, viewH: 720 };

function resize() {
  const cssW = Math.max(320, window.innerWidth);
  const cssH = Math.max(240, window.innerHeight);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  canvas.width = Math.round(cssW * dpr);
  canvas.height = Math.round(cssH * dpr);
  canvas.style.width = cssW + 'px';
  canvas.style.height = cssH + 'px';

  const scale = Math.max(cssW / VIEW_MIN_W, cssH / VIEW_MIN_H);
  view.cssW = cssW;
  view.cssH = cssH;
  view.dpr = dpr;
  view.scale = scale;
  view.viewW = cssW / scale;
  view.viewH = cssH / scale;
}

window.addEventListener('resize', resize);
resize();

// ---------- 主页 / 对局切换 ----------
function syncHome() {
  if (home.mapName) home.mapName.textContent = mapstore.getCurrentName();
  syncSingleModeUI();
}

function exitNetMode() {
  netMode = false;
  document.body.classList.remove('in-net');
  resetShieldUI();
  if (labPanel.isOpen()) labPanel.close();
  document.getElementById('chat').hidden = true;
  netCamSnapped = false;
  netSlotClick = null;
  pickerOpen = false;
  chatUI.closeBox();
  hostPanel.close();
  scoreboard.hide();
  if (ui.pauseNote) ui.pauseNote.textContent = '菜单打开时对局暂停';
  if (ui.hudTag) ui.hudTag.textContent = DEFAULT_HUD_TAG;
}

function goHome() {
  if (netMode) {
    netSession.leaveGame();
    exitNetMode();
  }
  if (menu.open()) menu.hide();
  if (editor.isOpen()) editor.close();
  if (mpUI && mpUI.isOpen()) mpUI.closePanel();
  if (readmeUI.isOpen()) readmeUI.close();
  mode = 'home';
  pickerOpen = false;
  setMapOpen(false);
  audio.reset();
  document.body.classList.remove('in-editor', 'menu-open');
  document.body.classList.add('in-home');
  input.clearKeys();
  scoreboard.hide();
  local = null;
  match = null;
  world = null;
  camera = null;
  syncHome();
  if (ui.hudTag) ui.hudTag.textContent = DEFAULT_HUD_TAG;
}

function handleNetDisconnect(msg) {
  toast(msg);
  exitNetMode();
  if (menu.open()) menu.hide();
  if (editor.isOpen()) editor.close();
  if (mpUI && mpUI.isOpen()) mpUI.closePanel();
  mode = 'home';
  setMapOpen(false);
  audio.reset();
  document.body.classList.remove('in-editor', 'menu-open');
  document.body.classList.add('in-home');
  input.clearKeys();
  scoreboard.hide();
  local = null;
  match = null;
  world = null;
  camera = null;
  syncHome();
  if (ui.hudTag) ui.hudTag.textContent = DEFAULT_HUD_TAG;
}

function resetHudCaches() {
  previewWeapon = -1;
  previewReload = null;
  for (const s of Object.values(slotEls)) {
    s.shownWeapon = -1;
    s.btn.classList.remove('active', 'empty');
  }
  shownKills = -1;
  shownDeaths = -1;
}

function createSession(def) {
  world = createWorld(def);
  const saved = loadSavedLoadout(); // 沿用上次使用的主 / 副武器与槽位
  match = createMatch(world, {
    mode: singleMode, // 自由击杀（1 人机）或红蓝组队（蓝队：主角 + 队友；红队：2 名人机）
    botSkill: settings.botSkill,
    primaryId: saved.primary,
    secondaryId: saved.secondary,
    slot: saved.slot,
    playerName: getPlayerName(),
  });
  local = match.local;
  camera = new Camera(world.w, world.h);
  camera.lookFactor = settings.lookFactor;
  camera.followRate = settings.followRate;
  match.autoReload = settings.autoReload;
  wasAlive = local.alive;
  resetHudCaches();
  simTime = 0;
}

function startGame(def, gameMode) {
  if (gameMode !== undefined) setSingleMode(gameMode);
  if (netMode || (netSession && netSession.state === 'playing')) {
    netSession.leaveGame();
    exitNetMode();
  }
  if (menu.open()) menu.hide();
  if (editor.isOpen()) editor.close();
  if (mpUI && mpUI.isOpen()) mpUI.closePanel();
  if (readmeUI.isOpen()) readmeUI.close();
  pickerOpen = false;
  audio.reset();
  const safe = normalizeMapDef(def || mapstore.getCurrentDef());
  createSession(safe);
  mode = 'play';
  setMapOpen(false);
  document.body.classList.remove('in-home', 'in-editor', 'menu-open');
  input.clearKeys();
  camera.snap(local);
  scoreboard.hide();
  if (ui.pauseNote) ui.pauseNote.textContent = '菜单打开时对局暂停';
  if (ui.hudTag) ui.hudTag.textContent = `单人训练 · ${modeName(match.mode)} · ${world.name}`;
  applySettings();
  audio.play('start', { local: true });
}

// 联机会话已进入对局（房主开始 / 中途加入）：接管当前 world / match / camera，进入与单机相同的对局界面
function enterNetGame() {
  if (menu.open()) menu.hide();
  if (editor.isOpen()) editor.close();
  if (!netSession || !netSession.world || !netSession.match) return;
  world = netSession.world;
  match = netSession.match;
  local = netSession.local;
  camera = new Camera(world.w, world.h);
  camera.lookFactor = settings.lookFactor;
  camera.followRate = settings.followRate;
  exitNetMode(); // 先清掉旧状态（分数缓存 / 面板 / 选枪面板等），再设置联机标记
  audio.reset();
  pickerOpen = false;
  netMode = true;
  document.body.classList.add('in-net');
  if (document.getElementById('lab').open) document.getElementById('lab').close();
  netCamSnapped = false;
  netSlotClick = null;
  match.autoReload = true;
  wasAlive = true;
  resetHudCaches();
  simTime = 0;
  mode = 'play';
  setMapOpen(false);
  document.body.classList.remove('in-home', 'in-editor', 'menu-open');
  input.clearKeys();
  scoreboard.hide();
  if (mpUI) mpUI.hideForGame();
  // 清空并回填聊天历史（加入 / 开局时会话已持有 chat 列表）
  if (document.getElementById('chat-log')) document.getElementById('chat-log').innerHTML = '';
  if (netSession.chat) for (const c of netSession.chat) chatUI.addMessage(c);
  if (ui.pauseNote) ui.pauseNote.textContent = '联机对局不会暂停：打开菜单时角色停止行动';
  if (ui.hudTag) {
    const room = netSession.room;
    ui.hudTag.textContent = `${modeName(match.mode)} · ${world.name}${room ? ` · 房间 #${room.id}` : ''}`;
  }
  audio.play('start', { local: true });
}

function openEditor() {
  if (menu.open()) menu.hide();
  if (mpUI && mpUI.isOpen()) mpUI.closePanel();
  if (readmeUI.isOpen()) readmeUI.close();
  if (mode === 'home') document.body.classList.remove('in-home');
  mode = 'editor';
  setMapOpen(false);
  input.clearKeys();
  editor.open();
}

home.play.addEventListener('click', () => {
  startGame(mapstore.getCurrentDef());
});
home.multi.addEventListener('click', () => {
  if (menu.open()) menu.hide();
  if (readmeUI.isOpen()) readmeUI.close();
  mpUI.openPanel();
});
home.readme.addEventListener('click', () => {
  if (menu.open()) menu.hide();
  if (mpUI && mpUI.isOpen()) mpUI.closePanel();
  readmeUI.open('readme');
});
if (home.version) {
  home.version.textContent = `${VERSION_LABEL} · 更新日志`;
  home.version.addEventListener('click', () => {
    if (menu.open()) menu.hide();
    if (mpUI && mpUI.isOpen()) mpUI.closePanel();
    readmeUI.open('changelog');
  });
}
home.editor.addEventListener('click', () => openEditor());
home.settings.addEventListener('click', () => menu.show('settings'));
home.mapChange.addEventListener('click', () => openEditor());

// 初始：打开网址先看到主页；同步「当前地图」
document.body.classList.add('in-home');
syncHome();
applySettings();

// 调试句柄：控制台里可直接查看状态（联机调试也方便）
window.__game = {
  get world() { return world; },
  get match() { return match; },
  get local() { return local; },
  get camera() { return camera; },
  get mode() { return mode; },
  get netMode() { return netMode; },
  get mpUI() { return mpUI; },
  view,
  input,
  menu,
  deathPicker,
  editor,
  mapstore,
  toast,
  settings,
  applySettings,
  audio,
  weapons: WEAPONS,
  startGame,
  get singleMode() { return singleMode; },
  setSingleMode,
  goHome,
  openEditor,
  net: netSession,
  scoreboard,
  readme: readmeUI,
  chat: chatUI,
  host: hostPanel,
  login: loginGate,
  version: VERSION_LABEL,
  get mapOpen() { return mapOpen; },
  get pickerOpen() { return pickerOpen; },
  get ban() { return banState; },
  showBan,
  getPlayerName,
  loadout: {
    switchSlot: (slot) => {
      if (netMode) {
        netSlotClick = slot;
        return true;
      }
      const ok = match && local ? switchSlot(match, local, slot) : false;
      if (ok) saveLoadout();
      return ok;
    },
    swap: () => {
      if (netMode) {
        netSlotClick = 'swap';
        return true;
      }
      const ok = match && local ? swapSlot(match, local) : false;
      if (ok) saveLoadout();
      return ok;
    },
    select: (i) => {
      if (netMode) {
        if (netSession) netSession.selectWeapon(i);
        return true;
      }
      // 修改器换枪（仅单人面板调用）：存活时也立即更换并补满弹夹，同时保存为下次使用的武器
      const ok = match && local ? selectWeapon(match, local, i, true) : false;
      if (ok) saveLoadout();
      return ok;
    },
    saved: () => loadSavedLoadout(),
  },
};

// F2 编辑单人或全房规则；H 管理独立的房主护盾。
const shieldButton = document.getElementById('host-shield');
let shieldRequest = null;
function resetShieldUI() {
  clearTimeout(shieldRequest?.timer);
  shieldRequest = null;
}
function syncShieldUI(current) {
  if (!netMode || !current.local) return;
  if (!netSession.you?.host && labPanel.isOpen()) labPanel.close();
  const allowed = current.practice && netSession.you?.host;
  shieldButton.disabled = !allowed || !current.local.alive || !!shieldRequest;
  const caption = !current.practice ? '房主护盾（仅练习房）' : current.local.shielded ? '关闭房主护盾' : '开启房主护盾';
  if (shieldButton.textContent !== caption) shieldButton.textContent = caption;
  const host = netSession.you?.host;
  const active = current.local.shielded === true;
  if (shieldRequest && (!host || active === shieldRequest.enabled)) {
    resetShieldUI();
    toast(!host ? '已移交房主' : active ? '护盾已开启' : '护盾已关闭');
  }
  if (ui.hudTag) {
    const label = `${current.practice ? '练习房' : modeName(current.mode)} #${netSession.room.id}${current.roomLab ? ' · 全员修改中' : ''}${host ? ' · F2 修改器' : ''}${current.practice ? (host ? ' · H 护盾' + (active ? '已开启' : '已关闭') : ' · 房主可开护盾') : ''}`;
    if (ui.hudTag.textContent !== label) ui.hudTag.textContent = label;
  }
}
shieldButton.onclick = () => {
  if (!netMode || shieldRequest || !match?.practice || !netSession.you?.host) return;
  if (!netSession.local?.alive) return toast('请在重生后使用护盾');
  const enabled = !netSession.local.shielded;
  if (!netSession.sendHost('shield', { enabled })) return toast('发送失败，请检查连接');
  shieldRequest = { enabled, timer: setTimeout(() => {
    resetShieldUI();
    toast('护盾切换未获确认，请检查连接或房主身份');
  }, 2500) };
};
const labPanel = installLabPanel(window.__game);

// 对局事件 → 音效（单人 / 联机共用；自己发出的声音不衰减，其他人的按距离与左右方位衰减）
function playEventAudio(ev) {
  if (!match || !local || !ev) return;
  const speaker = (id) => match.players.find((p) => p.id === id);
  switch (ev.type) {
    case 'shoot': {
      const p = speaker(ev.id);
      if (!p) break;
      audio.play('shoot', { weapon: ev.weapon, local: p.id === local.id, x: p.x, y: p.y - 30 });
      break;
    }
    case 'reload': {
      const p = speaker(ev.id);
      if (!p) break;
      audio.play('reloadStart', p.id === local.id ? { local: true } : { x: p.x, y: p.y - 30, level: 0.55 });
      break;
    }
    case 'reloadEnd': {
      const p = speaker(ev.id);
      if (!p) break;
      audio.play('reloadEnd', p.id === local.id ? { local: true } : { x: p.x, y: p.y - 30, level: 0.5 });
      break;
    }
    case 'damage': {
      // 火焰灼烧 / 燃烧 / 刺网割伤按固定间隔跳伤，不重复播命中确认音（自身被烧被割仍有受伤提示）
      if (!ev.fire && !ev.net && !ev.burn && ev.by === local.id && ev.target !== local.id) audio.play(ev.headshot ? 'headshot' : 'hit', { local: true });
      if (ev.target === local.id) audio.play('hurt', { local: true });
      break;
    }
    case 'kill': {
      // 自己击杀：爆头击杀用更亮、更重的独立音效；自己被击杀：阵亡音
      if (ev.victim === local.id) audio.play('death', { local: true });
      else if (ev.killer === local.id) audio.play(ev.headshot ? 'killHead' : 'kill', { local: true });
      else audio.play('death', { x: ev.x, y: ev.y });
      break;
    }
    case 'explosion':
      audio.play('explosion', { x: ev.x, y: ev.y });
      break;
    case 'heal':
      if (ev.id === local.id) audio.play('heal', { local: true });
      break;
    case 'respawn':
      if (ev.id === local.id) audio.play('respawn', { local: true });
      break;
    default:
      break;
  }
}

// ---------- 联机对局固定步长更新 ----------
function updateNetPlay(dt) {
  if (input.consumeAction('menu')) {
    if (hostPanel.isOpen()) hostPanel.close();
    else if (chatUI.isOpen()) chatUI.closeBox();
    else if (pickerOpen) pickerOpen = false;
    else menu.toggle();
  }
  const menuOpen = menu.open();

  // 快照首次到达 / 本地玩家被重建 / 中途加入：跟随会话的本地玩家引用
  if (netSession.local !== local) local = netSession.local;

  // 读取并消费边沿输入（菜单打开 / 阵亡时也消费掉，避免关闭菜单或重生后补触发）
  const jumpPressed = input.consumeJump();
  const clicked = input.consumeClick();
  const reloadPressed = input.consumeAction('reload');
  const swapPressed = input.consumeAction('swap');
  const primaryPressed = input.consumeAction('primary');
  const secondaryPressed = input.consumeAction('secondary');
  const pickerPressed = input.consumeAction('picker');
  const chatPressed = input.consumeAction('chat');
  const hostPressed = input.consumeAction('host');
  let slotCmd = swapPressed ? 'swap' : primaryPressed ? 'primary' : secondaryPressed ? 'secondary' : null;
  if (netSlotClick) {
    slotCmd = netSlotClick;
    netSlotClick = null;
  }

  if (!local) {
    if (netSession.match) netSession.stepVisual(dt);
    return;
  }

  const alive = local.alive;
  // 聊天：按 T 打开/关闭；打开时角色停止行动（与选枪面板 / 菜单一致）
  if (chatPressed && alive) chatUI.toggle();
  const chatOpen = chatUI.isOpen();
  // 房主面板：按 H 打开/关闭（仅房主可用，非房主也可打开看到说明但无法操作）
  if (hostPressed && alive && !chatOpen) {
    if (hostPanel.isOpen()) hostPanel.close();
    else hostPanel.open();
  }
  const hostOpen = hostPanel.isOpen();
  if (chatOpen) pickerOpen = false;
  if (hostOpen) { pickerOpen = false; chatUI.closeBox(); }
  if (!alive || menuOpen || chatOpen || hostOpen) pickerOpen = false;
  else if (pickerPressed) pickerOpen = !pickerOpen;
  // 选枪面板 / 聊天框 / 房主面板打开时与阵亡 / 菜单一样发送中立输入：角色停下、不开火，但服务器时间照常推进
  const canAct = alive && !menuOpen && !pickerOpen && !chatOpen && !hostOpen && !labPanel.isOpen();
  setMapOpen(!menuOpen && !pickerOpen && !chatOpen && !hostOpen && alive && input.actionDown('map'));

  let ctl;
  if (canAct) {
    // 瞄准：从当前（预测）肩部指向鼠标世界坐标，发送角度给服务器裁决
    const mouseWorld = camera.screenToWorld(input.mouseX, input.mouseY, view);
    const sh = getShoulderPoint(local);
    const aimAngle = Math.atan2(mouseWorld.y - sh.y, mouseWorld.x - sh.x);
    ctl = {
      left: input.left,
      right: input.right,
      jumpHeld: input.jumpHeld,
      jumpPressed,
      crouch: input.crouch,
      prone: input.prone,
      jet: input.mouseRight,
      trigger: input.mouseDown,
      triggerPressed: clicked,
      reloadPressed,
      slot: slotCmd,
      aimAngle,
    };
  } else {
    // 菜单打开 / 阵亡：持续发送中立输入，让服务器把角色停下（不移动、不开火）
    ctl = {
      left: false,
      right: false,
      jumpHeld: false,
      jumpPressed: false,
      crouch: false,
      prone: false,
      jet: false,
      trigger: false,
      triggerPressed: false,
      reloadPressed: false,
      slot: null,
      aimAngle: local.aim,
    };
  }

  // 发送输入 + 本地移动预测（服务器快照到达后回滚重放）
  netSession.stepLocal(ctl, dt);

  // 服务器广播事件：镜头震动、音效与武器存档（画面粒子 / 命中标记已在会话里处理）
  const evs = match.events;
  if (evs && evs.length) {
    if (local) audio.setListener(local.x, local.y - 34);
    for (const ev of evs) {
      playEventAudio(ev);
      if ((ev.type === 'weaponSwitch' || ev.type === 'weaponSelect') && ev.id === local.id) saveLoadout();
      if (ev.type === 'damage') {
        if (!ev.fire && !ev.net && !ev.burn) {
          if (ev.by === local.id && local.alive) camera.addShake(ev.headshot ? 0.32 : 0.16);
          if (ev.target === local.id) camera.addShake(0.24 + Math.min(0.5, ev.dmg / 60));
        }
      } else if (ev.type === 'kill' && ev.killer === local.id) {
        camera.addShake(0.62);
      }
    }
    evs.length = 0;
  }

  // 表现层：远端玩家平滑、子弹外推、粒子 / 飘字 / 冲击波 / 尾焰
  netSession.stepVisual(dt);

  // 阵亡 / 选枪面板 / 聊天框打开时收起地图，让中央武器列表不被遮挡
  if (!local.alive || pickerOpen || chatOpen) setMapOpen(false);

  // 首次进入 / 重生瞬间镜头直接回到角色位置
  if (local.alive) {
    if (!netCamSnapped || !wasAlive) {
      camera.snap(local);
      netCamSnapped = true;
    }
  }
  wasAlive = local.alive;

  camera.update(dt, local, input.mouseX, input.mouseY, view);
}

startLoop({
  fixedStep: 1 / 60,
  update(dt) {
    // 编辑器 / 主页：暂停对局并丢弃游戏输入（编辑器自己的键盘和鼠标由 editor 处理）
    if (mode === 'editor') {
      input.consumeJump();
      input.consumeClick();
      input.consumeAction('reload');
      input.consumeAction('map');
      input.consumeAction('menu');
      input.consumeAction('primary');
      input.consumeAction('secondary');
      input.consumeAction('swap');
      input.consumeAction('picker');
      input.consumeAction('chat');
      input.consumeAction('host');
      return;
    }
    if (mode === 'home') {
      if (input.consumeAction('menu')) {
        if (menu.open()) menu.hide();
        else if (readmeUI.isOpen()) readmeUI.close();
        else if (mpUI && mpUI.isOpen()) mpUI.closePanel();
      }
      input.consumeJump();
      input.consumeClick();
      input.consumeAction('reload');
      input.consumeAction('map');
      input.consumeAction('primary');
      input.consumeAction('secondary');
      input.consumeAction('swap');
      input.consumeAction('picker');
      input.consumeAction('chat');
      input.consumeAction('host');
      return;
    }

    // 联机对局：服务器权威模拟，客户端只发送输入并渲染快照（菜单打开也不暂停）
    if (netMode) {
      updateNetPlay(dt);
      return;
    }

    // ---- 以下为单人对局 ----
    // 全局按键：菜单开关（菜单打开时暂停对局）；选枪面板打开时 Esc 先关闭选枪面板
    if (input.consumeAction('menu')) {
      if (pickerOpen) pickerOpen = false;
      else menu.toggle();
    }

    if (menu.open()) {
      // 暂停期间丢弃游戏输入边沿，避免关闭菜单后补按；地图与选枪面板也让位给菜单
      input.consumeJump();
      input.consumeClick();
      input.consumeAction('reload');
      input.consumeAction('map');
      input.consumeAction('primary');
      input.consumeAction('secondary');
      input.consumeAction('swap');
      input.consumeAction('picker');
      input.consumeAction('chat');
      input.consumeAction('host');
      pickerOpen = false;
      setMapOpen(false);
      return;
    }
    if (!local) return;

    simTime += dt;

    // B：存活时开关选枪面板；阵亡时面板自动显示，不保留存活时的开关状态
    const pickerPressed = input.consumeAction('picker');
    if (!local.alive) pickerOpen = false;
    else if (pickerPressed) pickerOpen = !pickerOpen;

    // 地图：按住地图键显示，松开就收起（阵亡或选枪面板打开时也收起）
    setMapOpen(input.actionDown('map') && local.alive && !pickerOpen);

    const jumpPressed = input.consumeJump();
    const clicked = input.consumeClick();
    const reloadPressed = input.consumeAction('reload');
    // 1 切主武器 / 2 切副武器 / Q 互换（存活时由 loadout 生效；阵亡时丢弃边沿避免重生后补切）
    const swapPressed = input.consumeAction('swap');
    const primaryPressed = input.consumeAction('primary');
    const secondaryPressed = input.consumeAction('secondary');
    const act = !pickerOpen; // 选枪面板打开时角色停止行动（移动 / 开火 / 切换槽位都不生效）
    const slotCmd = !local.alive || !act
      ? null
      : swapPressed
        ? 'swap'
        : primaryPressed
          ? 'primary'
          : secondaryPressed
            ? 'secondary'
            : null;

    // 鼠标屏幕坐标 -> 世界坐标（用于瞄准）
    const mouseWorld = camera.screenToWorld(input.mouseX, input.mouseY, view);

    updateMatch(match, dt, {
      left: act && input.left,
      right: act && input.right,
      jumpHeld: act && input.jumpHeld,
      jumpPressed: act && jumpPressed && local.alive,
      crouch: act && input.crouch,
      prone: act && input.prone,
      jet: act && input.mouseRight && local.alive,
      reloadPressed: act && reloadPressed && local.alive,
      aim: mouseWorld,
      trigger: act && input.mouseDown,
      triggerPressed: act && clicked,
      slot: slotCmd,
    });

    // 命中/击杀/受击的镜头震动与音效（事件由对局逻辑产生）
    audio.setListener(local.x, local.y - 34);
    for (const ev of match.events) {
      playEventAudio(ev);
      if ((ev.type === 'weaponSwitch' || ev.type === 'weaponSelect') && ev.id === local.id) saveLoadout();
      if (ev.type === 'damage') {
        if (!ev.fire && !ev.net && !ev.burn) {
          if (ev.by === local.id && local.alive) camera.addShake(ev.headshot ? 0.32 : 0.16);
          if (ev.target === local.id) camera.addShake(0.24 + Math.min(0.5, ev.dmg / 60));
        }
      } else if (ev.type === 'kill' && ev.killer === local.id) {
        camera.addShake(0.62);
      }
    }

    // 阵亡 / 选枪面板打开时收起地图，让中央武器列表不被遮挡
    if ((!local.alive || pickerOpen) && mapOpen) setMapOpen(false);

    // 重生瞬间镜头直接回到人物位置
    if (local.alive && !wasAlive) camera.snap(local);
    wasAlive = local.alive;

    camera.update(dt, local, input.mouseX, input.mouseY, view);
  },
  render() {
    // 持续音（喷气）与跳跃 / 落地 / 翻滚音：单机菜单暂停时静音，主页 / 编辑器淡出
    if (mode === 'play' && match) {
      audio.syncPlayers(!netMode && menu.open() ? [] : match.players, local ? local.id : null);
    } else {
      audio.syncPlayers([], null);
    }
    if (mode !== 'play' || !world) return;
    syncHud();
    renderer.render({
      world,
      match,
      camera,
      view,
      time: netMode && match ? match.time : simTime,
      mapOpen,
      mapKey: keyLabel(input.bindings.map && input.bindings.map[0]),
      mouse: { x: input.mouseX, y: input.mouseY },
    });
  },
});
