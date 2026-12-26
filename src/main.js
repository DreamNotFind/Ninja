// 入口：装配输入、设置、菜单、世界、对局（本地玩家 + 人机）、镜头、渲染，并驱动固定步长主循环
import { Input, loadBindings, keyLabel } from './core/input.js';
import { Camera } from './core/camera.js';
import { startLoop } from './core/loop.js';
import { createWorld } from './game/world.js';
import { createMatch, updateMatch } from './game/match.js';
import { WEAPONS } from './game/weapons.js';
import { PHYS } from './game/player.js';
import { Renderer } from './render/renderer.js';
import { drawGunIcon } from './render/gun.js';
import { createMenu } from './ui/menu.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d', { alpha: false });

const world = createWorld();
const match = createMatch(world);
const local = match.local;
const camera = new Camera(world.w, world.h);
const input = new Input(canvas, loadBindings());
const renderer = new Renderer(canvas, ctx);

let mapOpen = false;
let wasAlive = local.alive;

function setMapOpen(v) {
  mapOpen = v;
  document.body.classList.toggle('map-open', mapOpen);
}
let simTime = 0; // 对局内时间（菜单暂停时不走，用于动画）

// ---------- 设置（本地持久化） ----------
const SETTINGS_KEY = 'ninja.settings.v1';
const DEFAULT_SETTINGS = { lookFactor: 0.5, followRate: 9, autoReload: true, vignette: true };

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
  camera.lookFactor = settings.lookFactor;
  camera.followRate = settings.followRate;
  match.autoReload = settings.autoReload;
  vignetteEl.style.display = settings.vignette ? '' : 'none';
}
applySettings();

const menu = createMenu({
  input,
  settings,
  defaults: DEFAULT_SETTINGS,
  onSettingsChange: () => {
    applySettings();
    saveSettings();
  },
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
  weapons: document.getElementById('weapons'),
  banner: document.getElementById('death-banner'),
  respawnText: document.getElementById('respawn-text'),
  flash: document.getElementById('damage-flash'),
};
const gunCtx = ui.gunPreview.getContext('2d');
let previewWeapon = -1;

function drawWeaponPreview() {
  if (previewWeapon === local.weapon) return;
  previewWeapon = local.weapon;
  drawGunIcon(gunCtx, WEAPONS[local.weapon].id, local.palette, ui.gunPreview.width, ui.gunPreview.height);
}

// 按武器表动态生成槽位（存活时锁定，阵亡倒计时里才能切换）
const weaponChips = WEAPONS.map((w, i) => {
  const el = document.createElement('span');
  el.className = 'wchip';
  const k = document.createElement('kbd');
  k.textContent = String(i + 1);
  el.appendChild(k);
  el.appendChild(document.createTextNode(w.short || w.name));
  ui.weapons.appendChild(el);
  return el;
});
ui.weapons.title = '阵亡倒计时里可按 1-4 / Q / 滚轮换枪';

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

  let tip = '';
  let reloading = false;
  if (!local.alive) {
    tip = '阵亡中 · 1-4 / Q 切换武器';
  } else if (local.reloadT > 0) {
    tip = `换弹中 ${Math.min(w.reload, local.reloadT).toFixed(1)}s`;
    reloading = true;
  }
  ui.reloadTip.textContent = tip;
  ui.reloadTip.classList.toggle('show', !!tip);
  ui.reloadTip.classList.toggle('reloading', reloading);

  ui.kills.textContent = String(local.kills);
  ui.deaths.textContent = String(local.deaths);
  weaponChips.forEach((el, i) => el.classList.toggle('active', i === local.weapon));
  ui.weapons.classList.toggle('locked', local.alive);

  const dead = !local.alive;
  ui.banner.classList.toggle('show', dead);
  if (dead) ui.respawnText.textContent = `${Math.max(0, local.respawn).toFixed(1)} 秒后重生`;

  // 受伤红屏
  ui.flash.style.opacity = dead ? '0' : String(Math.min(0.85, (local.hitFlash / 0.18) * 0.85));
}

// ---------- 视口 ----------
// 视角宽高以"世界单位"计，scale 为 CSS 像素/世界单位
const view = { cssW: 1280, cssH: 720, dpr: 1, scale: 1, viewW: 1280, viewH: 720 };

function resize() {
  const cssW = Math.max(320, window.innerWidth);
  const cssH = Math.max(240, window.innerHeight);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  canvas.width = Math.round(cssW * dpr);
  canvas.height = Math.round(cssH * dpr);
  canvas.style.width = cssW + 'px';
  canvas.style.height = cssH + 'px';

  // 同时限制最窄视野（宽 1120）和最扁视野（高 800），保证不同窗口下体验接近
  const scale = Math.max(cssW / 1120, cssH / 800);
  view.cssW = cssW;
  view.cssH = cssH;
  view.dpr = dpr;
  view.scale = scale;
  view.viewW = cssW / scale;
  view.viewH = cssH / scale;
}

window.addEventListener('resize', resize);
resize();
camera.snap(local);

// 调试句柄：控制台里可直接查看状态（联机调试也方便）
window.__game = {
  world,
  match,
  camera,
  view,
  input,
  menu,
  settings,
  applySettings,
  get mapOpen() { return mapOpen; },
};

startLoop({
  fixedStep: 1 / 60,
  update(dt) {
    // 全局按键：菜单开关（菜单打开时暂停对局）
    if (input.consumeAction('menu')) menu.toggle();

    if (menu.open()) {
      // 暂停期间丢弃游戏输入边沿，避免关闭菜单后补按
      input.consumeJump();
      input.consumeClick();
      input.consumeWheel();
      input.consumeAction('reload');
      input.consumeAction('map');
      return;
    }

    simTime += dt;

    // 地图、切枪（切枪只在阵亡时生效，由对局逻辑判断）
    if (input.consumeAction('map')) setMapOpen(!mapOpen);

    let weaponSlot = null;
    for (let i = 0; i < WEAPONS.length; i++) {
      if (input.consumePress('Digit' + (i + 1)) || input.consumePress('Numpad' + (i + 1))) weaponSlot = i;
    }
    const cycleWeapon = input.consumePress('KeyQ');
    const wheel = input.consumeWheel();
    const jumpPressed = input.consumeJump();
    const clicked = input.consumeClick();
    const reloadPressed = input.consumeAction('reload');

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
      weaponSlot,
      cycleWeapon,
      wheel,
    });

    // 重生瞬间镜头直接回到人物位置
    if (local.alive && !wasAlive) camera.snap(local);
    wasAlive = local.alive;

    camera.update(dt, local, input.mouseX, input.mouseY, view);
  },
  render() {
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
