// 入口：装配输入、世界、玩家、镜头、渲染，并驱动固定步长主循环
import { Input } from './core/input.js';
import { Camera } from './core/camera.js';
import { startLoop } from './core/loop.js';
import { createWorld } from './game/world.js';
import { createPlayer, updatePlayer, updateAim } from './game/player.js';
import { Renderer } from './render/renderer.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d', { alpha: false });

const world = createWorld();
const player = createPlayer(world.spawn.x, world.spawn.y);
const camera = new Camera(world.w, world.h);
const input = new Input(canvas);
const renderer = new Renderer(canvas, ctx);

// 视口信息：视角宽高以"世界单位"计，scale 为 CSS 像素/世界单位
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
camera.snap(player);

// 调试句柄：控制台里可直接查看状态（之后联机调试也方便）
window.__game = { world, player, camera, view, input };

startLoop({
  fixedStep: 1 / 60,
  update(dt) {
    // 鼠标屏幕坐标 -> 世界坐标（用于瞄准）
    const mouseWorld = camera.screenToWorld(input.mouseX, input.mouseY, view);

    updatePlayer(
      player,
      {
        left: input.left,
        right: input.right,
        jumpHeld: input.jumpHeld,
        jumpPressed: input.consumeJump(),
        crouch: input.crouch,
      },
      dt,
      world,
    );

    updateAim(player, mouseWorld);
    camera.update(dt, player, input.mouseX, input.mouseY, view);
  },
  render(time) {
    renderer.render({ world, player, camera, view, time });
  },
});
