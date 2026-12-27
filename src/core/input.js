// 键鼠输入采集：只负责记录原始状态 + 可重绑定的按键映射，具体按键含义交给游戏逻辑解释
export const ACTIONS = [
  { id: 'left', label: '向左移动' },
  { id: 'right', label: '向右移动' },
  { id: 'jump', label: '跳跃 / 喷气上升' },
  { id: 'crouch', label: '下蹲' },
  { id: 'prone', label: '趴下' },
  { id: 'primary', label: '主武器（按 1 切换）' },
  { id: 'secondary', label: '副武器（按 2 切换）' },
  { id: 'swap', label: '切换主 / 副武器' },
  { id: 'picker', label: '选择武器（存活时开启，下次重生生效）' },
  { id: 'chat', label: '聊天（按 T 打开聊天框）' },
  { id: 'host', label: '房主面板（按 H 打开）' },
  { id: 'reload', label: '换弹' },
  { id: 'map', label: '地图（按住显示）' },
  { id: 'menu', label: '菜单' },
];

export const DEFAULT_BINDINGS = {
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  jump: ['KeyW', 'ArrowUp', 'Space'], // 主键 W；方向键上 / 空格也可跳
  crouch: ['KeyC', 'ArrowDown', 'KeyS'], // 主键 C；S / ↓ 也可蹲
  prone: ['KeyX'],
  primary: ['Digit1', 'Numpad1'],
  secondary: ['Digit2', 'Numpad2'],
  swap: ['KeyQ'],
  picker: ['KeyB'],
  chat: ['KeyT'],
  host: ['KeyH'],
  reload: ['KeyR'],
  map: ['KeyM'],
  menu: ['Escape'],
};

const KEY_NAMES = {
  Space: 'Space',
  Escape: 'Esc',
  Enter: 'Enter',
  Tab: 'Tab',
  Backspace: 'Backspace',
  CapsLock: 'Caps',
  ShiftLeft: 'Shift',
  ShiftRight: 'Shift',
  ControlLeft: 'Ctrl',
  ControlRight: 'Ctrl',
  AltLeft: 'Alt',
  AltRight: 'Alt',
  ArrowLeft: '←',
  ArrowRight: '→',
  ArrowUp: '↑',
  ArrowDown: '↓',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
  Backslash: '\\',
  BracketLeft: '[',
  BracketRight: ']',
  Minus: '-',
  Equal: '=',
  Backquote: '`',
};

export function keyLabel(code) {
  if (!code) return '—';
  if (KEY_NAMES[code]) return KEY_NAMES[code];
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return 'Num' + code.slice(6);
  return code;
}

export function cloneBindings(b) {
  const out = {};
  for (const a of ACTIONS) out[a.id] = [...(b[a.id] || DEFAULT_BINDINGS[a.id])];
  return out;
}

export function loadBindings() {
  const out = cloneBindings(DEFAULT_BINDINGS);
  try {
    const raw = localStorage.getItem('ninja.bindings.v1');
    if (!raw) return out;
    const saved = JSON.parse(raw);
    for (const a of ACTIONS) {
      const arr = saved && saved[a.id];
      if (Array.isArray(arr) && arr.length > 0 && arr.every((c) => typeof c === 'string' && c)) {
        out[a.id] = [...new Set(arr)];
      }
    }
  } catch {
    /* 忽略损坏的本地存储 */
  }
  return out;
}

export function saveBindings(b) {
  try {
    localStorage.setItem('ninja.bindings.v1', JSON.stringify(b));
  } catch {
    /* 无痕模式等可能不可写，忽略 */
  }
}

// 叠在画面上的可点击 UI（菜单、阵亡选枪列表、左下角武器槽位按钮）：这些区域里的鼠标操作不算开火/喷气
const UI_SELECTOR = '#menu, #death-picker, .weapon-slots, #mp, #home, #scoreboard, #editor, #banned, #chat, #host-panel, #lab, #lab-launch, #login-gate';

function inUi(target) {
  return !!(target && target.closest && target.closest(UI_SELECTOR));
}

// 焦点在文本输入类控件里（如地图名称输入框）：不当作游戏按键处理，也不阻止打字
function isTextEntry(target) {
  if (!target) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') {
    const t = (target.type || 'text').toLowerCase();
    return !['checkbox', 'radio', 'range', 'button', 'submit', 'reset', 'color', 'file'].includes(t);
  }
  return false;
}

export class Input {
  constructor(canvas, bindings = DEFAULT_BINDINGS) {
    this.bindings = bindings;
    this.keys = new Set();
    this.mouseX = window.innerWidth / 2;
    this.mouseY = window.innerHeight / 2;
    this.mouseDown = false; // 左键按住（开火）
    this.mouseRight = false; // 右键按住（喷气）
    this._clickQueued = false; // 左键按下沿
    this._jumpQueued = false; // 跳跃键按下沿
    this._pressed = new Set(); // 一次性按键（具体含义由逻辑消费）
    this._capture = null; // 按键重绑定捕获回调（捕获期间吞掉所有按键）

    window.addEventListener('keydown', (e) => {
      if (this._capture) {
        e.preventDefault();
        e.stopPropagation();
        const cb = this._capture;
        this._capture = null;
        cb(e.code);
        return;
      }
      if (isTextEntry(e.target)) return; // 正在输入地图名等文本
      if (e.repeat) return;
      if (this._isGameKey(e.code)) e.preventDefault();
      if (this._codesFor('jump').includes(e.code)) this._jumpQueued = true;
      this._pressed.add(e.code);
      this.keys.add(e.code);
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    // 失焦时清空输入，避免"卡键/卡扳机"
    window.addEventListener('blur', () => {
      this.clearKeys();
    });

    window.addEventListener('mousemove', (e) => {
      this.mouseX = e.clientX;
      this.mouseY = e.clientY;
    });

    window.addEventListener('mousedown', (e) => {
      if (this._capture) return;
      if (inUi(e.target)) return;
      if (e.button === 0) {
        if (!this.mouseDown) this._clickQueued = true;
        this.mouseDown = true;
      } else if (e.button === 2) {
        this.mouseRight = true;
      }
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouseDown = false;
      else if (e.button === 2) this.mouseRight = false;
    });

    // 画布/游戏区域禁用右键菜单（菜单面板内保持正常行为）
    window.addEventListener('contextmenu', (e) => {
      if (inUi(e.target)) return;
      e.preventDefault();
    });
  }

  _codesFor(action) {
    return this.bindings[action] || DEFAULT_BINDINGS[action] || [];
  }

  _isGameKey(code) {
    if (code === 'Space' || code === 'Tab') return true;
    for (const a of ACTIONS) {
      if (this._codesFor(a.id).includes(code)) return true;
    }
    return false;
  }

  // ---- 绑定管理 ----
  setBindings(b) {
    this.bindings = b;
    this.clearKeys();
  }

  beginCapture(cb) {
    this.clearKeys();
    this._capture = cb;
  }

  endCapture() {
    this._capture = null;
  }

  get capturing() {
    return !!this._capture;
  }

  clearKeys() {
    this.keys.clear();
    this._jumpQueued = false;
    this._clickQueued = false;
    this.mouseDown = false;
    this.mouseRight = false;
    this._pressed.clear();
  }

  // ---- 状态查询 ----
  actionDown(action) {
    for (const code of this._codesFor(action)) {
      if (this.keys.has(code)) return true;
    }
    return false;
  }

  get left() { return this.actionDown('left'); }
  get right() { return this.actionDown('right'); }
  get jumpHeld() { return this.actionDown('jump'); }
  get crouch() { return this.actionDown('crouch'); }
  get prone() { return this.actionDown('prone'); }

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

  // 映射到某个动作的按键是否在本帧被按下（消费后清除）
  consumeAction(action) {
    for (const code of this._codesFor(action)) {
      if (this._pressed.has(code)) {
        this._pressed.delete(code);
        return true;
      }
    }
    return false;
  }
}
