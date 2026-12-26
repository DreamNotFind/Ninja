// 入口：主页 → 单人游戏 / 地图编辑器 / 设置；进入对局后装配输入、世界、对局、镜头、渲染并驱动固定步长主循环
import { Input, loadBindings, keyLabel } from './core/input.js';
import { Camera } from './core/camera.js';
import { startLoop } from './core/loop.js';
import { createWorld } from './game/world.js';
import { createMatch, updateMatch, selectWeapon, switchSlot, swapSlot, HIT_FLASH_TIME } from './game/match.js';
import { WEAPONS, getWeapon, weaponIndex, DEFAULT_PRIMARY, DEFAULT_SECONDARY } from './game/weapons.js';
import { PHYS } from './game/player.js';
import { normalizeMapDef } from './game/mapdef.js';
import { Renderer } from './render/renderer.js';
import { drawGunIcon } from './render/gun.js';
import { createMenu } from './ui/menu.js';
import { createDeathPicker } from './ui/deathpicker.js';
import { createEditor } from './ui/editor.js';
import * as mapstore from './ui/mapstore.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d', { alpha: false });

const input = new Input(canvas, loadBindings());
const renderer = new Renderer(canvas, ctx);

// ---------- 会话（每次开局重建，地图可切换） ----------
let world = null;
let match = null;
let local = null;
let camera = null;
let mapOpen = false;
let wasAlive = true;
let simTime = 0; // 对局内时间（菜单暂停时不走，用于动画）
let mode = 'home'; // 'home' 主页 | 'play' 对局 | 'editor' 地图编辑器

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

// ---------- 设置（本地持久化） ----------
const SETTINGS_KEY = 'ninja.settings.v1';
const DEFAULT_SETTINGS = { lookFactor: 0.5, followRate: 9, autoReload: true, vignette: true, botSkill: 'normal' };
const BOT_SKILL_IDS = ['easy', 'normal', 'hard', 'master'];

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
    match.autoReload = settings.autoReload;
    match.botSkill = settings.botSkill;
  }
  vignetteEl.style.display = settings.vignette ? '' : 'none';
}

// ---------- 上次使用的武器（本地持久化） ----------
// 记录上次对局的主 / 副武器与当前槽位；下次进入游戏（含刷新页面、换地图）自动沿用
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
    localStorage.setItem(LOADOUT_KEY, JSON.stringify({
      primary: WEAPONS[local.slots.primary.weapon].id,
      secondary: WEAPONS[local.slots.secondary.weapon].id,
      slot: local.slot,
    }));
  } catch {
    /* 忽略 */
  }
}

// ---------- ESC 菜单（对局中暂停；主页的「设置」也复用它） ----------
const menu = createMenu({
  input,
  settings,
  defaults: DEFAULT_SETTINGS,
  onSettingsChange: () => {
    applySettings();
    saveSettings();
  },
  palette: { front: '#f7f2e6', back: '#a8a5bd', accent: '#ff4d5e', accentDark: '#c72c44' },
  // 对局中显示当前主 / 副武器；未开局时显示上次保存的主 / 副武器
  getEquipped: () => {
    if (local && local.slots) return [local.slots.primary.weapon, local.slots.secondary.weapon];
    const s = loadSavedLoadout();
    return [weaponIndex(s.primary), weaponIndex(s.secondary)];
  },
  onHome: () => goHome(),
});

// 阵亡后屏幕中央的武器列表：点击卡片换枪（只有阵亡时 selectWeapon 才生效）
const deathPicker = createDeathPicker({
  palette: { front: '#f7f2e6', back: '#a8a5bd', accent: '#ff4d5e', accentDark: '#c72c44' },
  onPick: (index) => {
    if (match && local && selectWeapon(match, local, index)) saveLoadout();
  },
});

// ---------- 地图编辑器 ----------
const editor = createEditor({
  onUse: (def) => startGame(def),
  onHome: () => goHome(),
  toast,
});

// ---------- HUD ----------
const ui = {
  hpFill: document.getElementById('hp-fill'),
  hpNum: document.getElementById('hp-num'),
  regenTag: document.getElementById('regen-tag'),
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
};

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
    if (mode === 'play' && match && local && local.alive) switchSlot(match, local, slot);
    s.btn.blur();
  });
}
const home = {
  el: document.getElementById('home'),
  play: document.getElementById('home-play'),
  editor: document.getElementById('home-editor'),
  settings: document.getElementById('home-settings'),
  mapName: document.getElementById('home-map-name'),
  mapChange: document.getElementById('home-map-change'),
};
const gunCtx = ui.gunPreview.getContext('2d');
let previewWeapon = -1;
let previewReload = null; // 上次绘制的换弹进度（null = 未在换弹）
let shownKills = -1;
let shownDeaths = -1;

// HUD 左下角大武器贴图：换枪或换弹进度变化时重绘（换弹时同步播放换弹动画）
function drawWeaponPreview() {
  const w = WEAPONS[local.weapon];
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
  const hp = Math.max(0, Math.round(local.hp));
  ui.hpFill.style.width = `${(hp / local.maxHp) * 100}%`;
  ui.hpFill.classList.toggle('low', hp <= 30);
  ui.hpNum.textContent = String(hp);
  ui.regenTag.classList.toggle('show', local.alive && !!local.regenning);

  // 喷气能量
  const energy = Math.max(0, local.energy);
  ui.energyFill.style.width = `${(energy / PHYS.ENERGY_MAX) * 100}%`;
  ui.energyFill.classList.toggle('low', energy < 22);
  ui.energyFill.classList.toggle('active', local.alive && local.jetPower > 0.25);
  ui.energyNum.textContent = String(Math.round(energy));

  // 当前武器 + 弹药
  const w = WEAPONS[local.weapon];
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

  // 阵亡倒计时与中央武器列表
  deathPicker.update(local);

  // 受伤红屏
  ui.flash.style.opacity = local.alive ? String(Math.min(0.9, (local.hitFlash / HIT_FLASH_TIME) * 0.9)) : '0';
}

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
const VIEW_MIN_W = 1360; // 最窄视野宽度（世界单位）
const VIEW_MIN_H = 880; // 最扁视野高度（世界单位）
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
}

function goHome() {
  if (menu.open()) menu.hide();
  if (editor.isOpen()) editor.close();
  mode = 'home';
  setMapOpen(false);
  document.body.classList.remove('in-editor');
  document.body.classList.add('in-home');
  input.clearKeys();
  syncHome();
}

function createSession(def) {
  world = createWorld(def);
  const saved = loadSavedLoadout(); // 沿用上次使用的主 / 副武器与槽位
  match = createMatch(world, {
    botSkill: settings.botSkill,
    primaryId: saved.primary,
    secondaryId: saved.secondary,
    slot: saved.slot,
  });
  local = match.local;
  camera = new Camera(world.w, world.h);
  camera.lookFactor = settings.lookFactor;
  camera.followRate = settings.followRate;
  match.autoReload = settings.autoReload;
  wasAlive = local.alive;
  previewWeapon = -1;
  previewReload = null;
  for (const s of Object.values(slotEls)) {
    s.shownWeapon = -1;
    s.btn.classList.remove('active', 'empty');
  }
  shownKills = -1;
  shownDeaths = -1;
  simTime = 0;
}

function startGame(def) {
  if (menu.open()) menu.hide();
  if (editor.isOpen()) editor.close();
  const safe = normalizeMapDef(def || mapstore.getCurrentDef());
  createSession(safe);
  mode = 'play';
  setMapOpen(false);
  document.body.classList.remove('in-home', 'in-editor');
  input.clearKeys();
  camera.snap(local);
  applySettings();
}

function openEditor() {
  if (menu.open()) menu.hide();
  if (mode === 'home') document.body.classList.remove('in-home');
  mode = 'editor';
  setMapOpen(false);
  input.clearKeys();
  editor.open();
}

home.play.addEventListener('click', () => {
  startGame(mapstore.getCurrentDef());
});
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
  view,
  input,
  menu,
  deathPicker,
  editor,
  mapstore,
  toast,
  settings,
  applySettings,
  weapons: WEAPONS,
  startGame,
  goHome,
  openEditor,
  get mapOpen() { return mapOpen; },
  loadout: {
    switchSlot: (slot) => {
      const ok = match && local ? switchSlot(match, local, slot) : false;
      if (ok) saveLoadout();
      return ok;
    },
    swap: () => {
      const ok = match && local ? swapSlot(match, local) : false;
      if (ok) saveLoadout();
      return ok;
    },
    select: (i) => {
      const ok = match && local ? selectWeapon(match, local, i) : false;
      if (ok) saveLoadout();
      return ok;
    },
    saved: () => loadSavedLoadout(),
  },
};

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
      return;
    }
    if (mode === 'home') {
      if (input.consumeAction('menu') && menu.open()) menu.hide();
      input.consumeJump();
      input.consumeClick();
      input.consumeAction('reload');
      input.consumeAction('map');
      input.consumeAction('primary');
      input.consumeAction('secondary');
      input.consumeAction('swap');
      return;
    }

    // 全局按键：菜单开关（菜单打开时暂停对局）
    if (input.consumeAction('menu')) menu.toggle();

    if (menu.open()) {
      // 暂停期间丢弃游戏输入边沿，避免关闭菜单后补按；地图也让位给菜单
      input.consumeJump();
      input.consumeClick();
      input.consumeAction('reload');
      input.consumeAction('map');
      input.consumeAction('primary');
      input.consumeAction('secondary');
      input.consumeAction('swap');
      setMapOpen(false);
      return;
    }
    if (!local) return;

    simTime += dt;

    // 地图：按住地图键显示，松开就收起（阵亡时也收起）
    setMapOpen(input.actionDown('map') && local.alive);

    const jumpPressed = input.consumeJump();
    const clicked = input.consumeClick();
    const reloadPressed = input.consumeAction('reload');
    // 1 切主武器 / 2 切副武器 / Q 互换（存活时由 loadout 生效；阵亡时丢弃边沿避免重生后补切）
    const swapPressed = input.consumeAction('swap');
    const primaryPressed = input.consumeAction('primary');
    const secondaryPressed = input.consumeAction('secondary');
    const slotCmd = !local.alive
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
      left: input.left,
      right: input.right,
      jumpHeld: input.jumpHeld,
      jumpPressed: jumpPressed && local.alive,
      crouch: input.crouch,
      prone: input.prone,
      jet: input.mouseRight && local.alive,
      reloadPressed: reloadPressed && local.alive,
      aim: mouseWorld,
      trigger: input.mouseDown,
      triggerPressed: clicked,
      slot: slotCmd,
    });

    // 命中/击杀/受击的镜头震动（事件由对局逻辑产生）
    for (const ev of match.events) {
      if ((ev.type === 'weaponSwitch' || ev.type === 'weaponSelect') && ev.id === local.id) saveLoadout();
      if (ev.type === 'damage') {
        if (ev.by === local.id && local.alive) camera.addShake(ev.headshot ? 0.32 : 0.16);
        if (ev.target === local.id) camera.addShake(0.24 + Math.min(0.5, ev.dmg / 60));
      } else if (ev.type === 'kill' && ev.killer === local.id) {
        camera.addShake(0.62);
      }
    }

    // 阵亡时收起地图，让中央武器列表不被遮挡
    if (!local.alive && mapOpen) setMapOpen(false);

    // 重生瞬间镜头直接回到人物位置
    if (local.alive && !wasAlive) camera.snap(local);
    wasAlive = local.alive;

    camera.update(dt, local, input.mouseX, input.mouseY, view);
  },
  render() {
    if (mode !== 'play' || !world) return;
    syncHud();
    renderer.render({
      world,
      match,
      camera,
      view,
      time: simTime,
      mapOpen,
      mapKey: keyLabel(input.bindings.map && input.bindings.map[0]),
      mouse: { x: input.mouseX, y: input.mouseY },
    });
  },
});
