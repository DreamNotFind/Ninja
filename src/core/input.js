// 键鼠输入采集：只负责记录原始状态，具体按键含义交给游戏逻辑解释
const KEY_LEFT = ['KeyA', 'ArrowLeft'];
const KEY_RIGHT = ['KeyD', 'ArrowRight'];
const KEY_JUMP = ['KeyW', 'ArrowUp', 'Space'];
const KEY_CROUCH = ['KeyS', 'ArrowDown', 'KeyX'];
const PREVENT = new Set([...KEY_JUMP, ...KEY_LEFT, ...KEY_RIGHT, ...KEY_CROUCH]);

export class Input {
  constructor(canvas) {
    this.keys = new Set();
    this.mouseX = window.innerWidth / 2;
    this.mouseY = window.innerHeight / 2;
    this.mouseDown = false; // 左键按住
    this._clickQueued = false; // 左键按下沿
    this._jumpQueued = false;
    this._pressed = new Set(); // 一次性按键（M/数字键/Q 等），等待被逻辑消费
    this._wheel = 0;

    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      if (e.code === 'Escape') return;
      if (KEY_JUMP.includes(e.code)) this._jumpQueued = true;
      this._pressed.add(e.code);
      this.keys.add(e.code);
      if (PREVENT.has(e.code)) e.preventDefault();
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    // 失焦时清空输入，避免"卡键/卡扳机"
    window.addEventListener('blur', () => {
      this.keys.clear();
      this._jumpQueued = false;
      this._pressed.clear();
      this.mouseDown = false;
      this._clickQueued = false;
      this._wheel = 0;
    });

    window.addEventListener('mousemove', (e) => {
      this.mouseX = e.clientX;
      this.mouseY = e.clientY;
    });

    window.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      if (!this.mouseDown) this._clickQueued = true;
      this.mouseDown = true;
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button !== 0) return;
      this.mouseDown = false;
    });

    window.addEventListener('wheel', (e) => {
      this._wheel += Math.sign(e.deltaY);
    }, { passive: true });

    if (canvas) canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  _any(codes) {
    for (const k of codes) if (this.keys.has(k)) return true;
    return false;
  }

  get left() { return this._any(KEY_LEFT); }
  get right() { return this._any(KEY_RIGHT); }
  get jumpHeld() { return this._any(KEY_JUMP); }
  get crouch() { return this._any(KEY_CROUCH); }

  // 跳跃按下沿：每个 keydown 只会被一次物理步消费
  consumeJump() {
    const j = this._jumpQueued;
    this._jumpQueued = false;
    return j;
  }

  // 左键按下沿（半自动武器用）
  consumeClick() {
    const c = this._clickQueued;
    this._clickQueued = false;
    return c;
  }

  // 某个键是否在本帧被按下（消费后清除，如需同时给多处用请只消费一次）
  consumePress(code) {
    if (!this._pressed.has(code)) return false;
    this._pressed.delete(code);
    return true;
  }

  // 滚轮方向：+1 向下 / -1 向上（取一次后清零）
  consumeWheel() {
    const w = Math.sign(this._wheel);
    this._wheel = 0;
    return w;
  }
}
