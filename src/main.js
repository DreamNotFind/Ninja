// 入口：装配输入、世界、对局（本地玩家 + 人机）、镜头、渲染，并驱动固定步长主循环
import { Input } from './core/input.js';
import { Camera } from './core/camera.js';
import { startLoop } from './core/loop.js';
import { createWorld } from './game/world.js';
import { createMatch, updateMatch } from './game/match.js';
import { WEAPONS } from './game/weapons.js';
import { Renderer } from './render/renderer.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d', { alpha: false });

const world = createWorld();
const match = createMatch(world);
const local = match.local;
const camera = new Camera(world.w, world.h);
const input = new Input(canvas);
const renderer = new Renderer(canvas, ctx);

let mapOpen = false;
let wasAlive = local.alive;

// ---------- HUD ----------
const ui = {
  hpFill: document.getElementById('hp-fill'),
  hpNum: document.getElementById('hp-num'),
  kills: document.getElementById('kills'),
  deaths: document.getElementById('deaths'),
  weapons: document.getElementById('weapons'),
  banner: document.getElementById('death-banner'),
  respawnText: document.getElementById('respawn-text'),
  flash: document.getElementById('damage-flash'),
};

// 按武器表动态生成槽位
const weaponChips = WEAPONS.map((w, i) => {
  const el = document.createElement('span');
  el.className = 'wchip';
  const k = document.createElement('kbd');
  k.textContent = String(i + 1);
  el.appendChild(k);
  el.appendChild(document.createTextNode(w.name));
  ui.weapons.appendChild(el);
  return el;
});

function syncHud() {
  const hp = Math.max(0, Math.round(local.hp));
  ui.hpFill.style.width = `${(hp / local.maxHp) * 100}%`;
  ui.hpFill.classList.toggle('low', hp <= 30);
  ui.hpNum.textContent = String(hp);
  ui.kills.textContent = String(local.kills);
  ui.deaths.textContent = String(local.deaths);
  weaponChips.forEach((el, i) => el.classList.toggle('active', i === local.weapon));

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
  get mapOpen() { return mapOpen; },
};

startLoop({
  fixedStep: 1 / 60,
  update(dt) {
    // 全局按键：地图、切枪
    if (input.consumePress('KeyM')) mapOpen = !mapOpen;

    let weaponSlot = null;
    for (let i = 0; i < WEAPONS.length; i++) {
      if (input.consumePress('Digit' + (i + 1)) || input.consumePress('Numpad' + (i + 1))) weaponSlot = i;
    }
    const cycleWeapon = input.consumePress('KeyQ');
    const wheel = input.consumeWheel();
    const jumpPressed = input.consumeJump();
    const clicked = input.consumeClick();

    // 鼠标屏幕坐标 -> 世界坐标（用于瞄准）
    const mouseWorld = camera.screenToWorld(input.mouseX, input.mouseY, view);

    updateMatch(match, dt, {
      left: input.left,
      right: input.right,
      jumpHeld: input.jumpHeld,
      jumpPressed: jumpPressed && local.alive,
      crouch: input.crouch,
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
  render(time) {
    syncHud();
    renderer.render({
      world,
      match,
      camera,
      view,
      time,
      mapOpen,
      mouse: { x: input.mouseX, y: input.mouseY },
    });
  },
});
