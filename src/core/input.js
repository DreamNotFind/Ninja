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
    this._jumpQueued = false;

    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      if (e.code === 'Escape') return;
      if (KEY_JUMP.includes(e.code)) this._jumpQueued = true;
      this.keys.add(e.code);
      if (PREVENT.has(e.code)) e.preventDefault();
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    // 失焦时清空按键，避免"卡键"
    window.addEventListener('blur', () => {
      this.keys.clear();
      this._jumpQueued = false;
    });

    window.addEventListener('mousemove', (e) => {
      this.mouseX = e.clientX;
      this.mouseY = e.clientY;
    });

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
}
