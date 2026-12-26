// 浏览器 WebSocket 封装：连接 / 消息分发 / 延迟探测
// 服务器地址默认与页面同源（/ws），本地一键启动脚本会把静态页面与 WebSocket 放在同一个端口。
export function defaultServerUrl() {
  const loc = window.location;
  if (loc.protocol === 'http:' || loc.protocol === 'https:') {
    return `${loc.protocol === 'https:' ? 'wss' : 'ws'}://${loc.host}/ws`;
  }
  // 直接双击打开本地文件时兜底连本机默认端口（正常请用 start-server.bat / npm start 启动）
  return 'ws://localhost:5173/ws';
}

export class NetClient {
  constructor(url = defaultServerUrl()) {
    this.url = url;
    this.ws = null;
    this.ready = null;
    this._handlers = new Map();
    this._wasOpen = false;
  }

  on(type, fn) {
    if (!this._handlers.has(type)) this._handlers.set(type, []);
    this._handlers.get(type).push(fn);
    return this;
  }

  _emit(type, payload) {
    const list = this._handlers.get(type);
    if (!list) return;
    for (const fn of list) {
      try {
        fn(payload);
      } catch (err) {
        console.error('net handler error', type, err);
      }
    }
  }

  isOpen() {
    return !!(this.ws && this.ws.readyState === WebSocket.OPEN);
  }

  connect() {
    if (this.isOpen()) return Promise.resolve();
    if (this.ready) return this.ready;
    let ws;
    try {
      ws = new WebSocket(this.url);
    } catch (err) {
      return Promise.reject(err);
    }
    this.ws = ws;
    this.ready = new Promise((resolve, reject) => {
      let settled = false;
      const fail = (err) => {
        if (settled) return;
        settled = true;
        this.ready = null;
        if (this.ws === ws) this.ws = null;
        reject(err || new Error('无法连接服务器'));
      };
      ws.addEventListener('open', () => {
        if (settled) return;
        settled = true;
        this._wasOpen = true;
        this.ready = null;
        this._emit('open');
        resolve();
      });
      ws.addEventListener('message', (e) => {
        let msg;
        try {
          msg = JSON.parse(e.data);
        } catch {
          return;
        }
        if (!msg || typeof msg !== 'object') return;
        this._emit(msg.t, msg);
        this._emit('*', msg);
      });
      ws.addEventListener('error', () => {
        if (!settled) fail(new Error('无法连接服务器'));
        this._emit('error', new Error('连接出错'));
      });
      ws.addEventListener('close', () => {
        const wasOpen = this._wasOpen || settled;
        if (!settled) fail(new Error('无法连接服务器'));
        if (this.ws === ws) this.ws = null;
        this.ready = null;
        if (wasOpen) {
          this._wasOpen = false;
          this._emit('close');
        }
      });
    });
    return this.ready;
  }

  send(obj) {
    if (!this.isOpen()) return false;
    try {
      this.ws.send(JSON.stringify(obj));
      return true;
    } catch {
      return false;
    }
  }

  close() {
    const ws = this.ws;
    this.ws = null;
    this.ready = null;
    if (!ws) return;
    try {
      ws.close();
    } catch {
      /* 忽略 */
    }
  }
}
