import { clamp, damp } from './math.js';

// 镜头参数
export const CAMERA = {
  // 前视系数：0.5 表示镜头中心落在"人物"与"鼠标"连线的中点
  LOOK_FACTOR: 0.5,
  // 人物距屏幕边缘的最小留白（世界单位），保证人物不会滑出视野
  SAFE_X: 140,
  SAFE_Y: 150,
  // 跟随平滑速度（越大越跟手）
  FOLLOW_RATE: 9,
};

// 镜头以躯干中心为锚点（人物脚底 p.y 往上 34，随火柴人缩小调整）
const BODY_OFFSET_Y = 34;

export class Camera {
  constructor(worldW, worldH) {
    this.worldW = worldW;
    this.worldH = worldH;
    this.x = worldW / 2;
    this.y = worldH / 2;
    // 可在 ESC 设置面板里调整（main.js applySettings 写入）
    this.lookFactor = CAMERA.LOOK_FACTOR;
    this.followRate = CAMERA.FOLLOW_RATE;
    this.shake = 0;
    this.shakeT = 0;
    this.shakeX = 0;
    this.shakeY = 0;
  }

  // 受击/击杀时的镜头震动：shake 为强度 0..1，按平方衰减，偏移量由 update 每帧算出
  addShake(amount) {
    this.shake = Math.min(1, Math.max(this.shake || 0, amount));
  }

  snap(player) {
    this.x = player.x;
    this.y = player.y - BODY_OFFSET_Y;
    this.shake = 0;
    this.shakeX = 0;
    this.shakeY = 0;
  }

  // 屏幕坐标（CSS 像素）-> 世界坐标（含震动偏移，保证准星和画面一致）
  screenToWorld(sx, sy, view) {
    return {
      x: this.x + (this.shakeX || 0) + (sx - view.cssW / 2) / view.scale,
      y: this.y + (this.shakeY || 0) + (sy - view.cssH / 2) / view.scale,
    };
  }

  // 计算镜头"想去"的位置（未平滑）
  desired(player, mouseX, mouseY, view) {
    // 鼠标相对屏幕中心的偏移换算到世界单位，再乘前视系数作为前视量
    let lookX = ((mouseX - view.cssW / 2) / view.scale) * this.lookFactor;
    let lookY = ((mouseY - view.cssH / 2) / view.scale) * this.lookFactor;

    // 约束：前视量不能大到让"人物"被挤出屏幕安全区
    // 人物在屏幕上的偏移 = -前视量，所以 |look| <= 半屏 - 安全边距
    const maxLX = Math.max(0, view.viewW / 2 - CAMERA.SAFE_X);
    const maxLY = Math.max(0, view.viewH / 2 - CAMERA.SAFE_Y);
    lookX = clamp(lookX, -maxLX, maxLX);
    lookY = clamp(lookY, -maxLY, maxLY);

    let x = player.x + lookX;
    let y = player.y - BODY_OFFSET_Y + lookY;

    // 镜头不越出世界边界（视口比世界还大时居中）
    const halfW = view.viewW / 2;
    const halfH = view.viewH / 2;
    const minX = Math.min(halfW, this.worldW / 2);
    const maxX = Math.max(this.worldW - halfW, this.worldW / 2);
    const minY = Math.min(halfH, this.worldH / 2);
    const maxY = Math.max(this.worldH - halfH, this.worldH / 2);
    x = clamp(x, minX, maxX);
    y = clamp(y, minY, maxY);

    return { x, y };
  }

  update(dt, player, mouseX, mouseY, view) {
    const d = this.desired(player, mouseX, mouseY, view);
    const k = damp(this.followRate, dt);
    this.x += (d.x - this.x) * k;
    this.y += (d.y - this.y) * k;

    // 震动：幅度随强度平方缩放（世界单位 px），用两个不同频率的正弦当噪声，画面抖动但不改变逻辑镜头位置
    this.shake = Math.max(0, (this.shake || 0) - dt * 4.2);
    this.shakeT = (this.shakeT || 0) + dt;
    const amp = this.shake * this.shake * 16;
    this.shakeX = amp * Math.sin(this.shakeT * 97.3 + 0.7);
    this.shakeY = amp * Math.cos(this.shakeT * 83.1);
  }
}
