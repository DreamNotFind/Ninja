// 零依赖 WebSocket 服务端实现（RFC 6455 子集）：握手 + 文本帧 / 分片 / ping-pong / close
// 只用于本游戏的房间通信，足够浏览器原生 WebSocket 使用。
import crypto from 'node:crypto';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_MESSAGE = 1024 * 1024; // 单条消息上限（创建房间时的地图 JSON 也在内）

export function wsAccept(key) {
  return crypto.createHash('sha1').update(String(key) + GUID).digest('base64');
}

export function encodeFrame(opcode, payload) {
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  header[0] = 0x80 | (opcode & 0x0f); // FIN + opcode
  return Buffer.concat([header, payload]);
}

export class WsConn {
  constructor(socket, head = null) {
    this.socket = socket;
    this.buf = Buffer.alloc(0);
    this.frag = null; // 分片消息累积 { opcode, chunks, size }
    this.open = true;
    this.closed = false;
    this.lastPong = Date.now();
    this.ip = socket.remoteAddress || '';
    this.cid = ''; // 客户端在连接 URL 里带的持久化标识（反作弊封禁用）
    this.onmessage = null; // (text: string) => void
    this.onclose = null; // () => void

    socket.on('data', (chunk) => this._onData(chunk));
    socket.on('close', () => this._finish());
    socket.on('end', () => this._finish());
    socket.on('error', () => this._finish());
    if (head && head.length) this._onData(head);
  }

  // 发送缓冲区积压量（超过阈值时上层可跳过非关键快照）
  get buffered() {
    return this.socket.writableLength || 0;
  }

  send(text) {
    if (!this.open || this.socket.destroyed) return false;
    try {
      this.socket.write(encodeFrame(0x1, Buffer.from(String(text), 'utf8')));
      return true;
    } catch {
      this._finish();
      return false;
    }
  }

  close(code = 1000, reason = '') {
    if (this.closed) return;
    if (this.open && !this.socket.destroyed) {
      const body = Buffer.alloc(2 + Buffer.byteLength(reason));
      body.writeUInt16BE(code, 0);
      body.write(reason, 2);
      try {
        this.socket.write(encodeFrame(0x8, body));
      } catch {
        /* 忽略 */
      }
    }
    this._finish();
    try {
      this.socket.end();
    } catch {
      /* 忽略 */
    }
  }

  terminate() {
    try {
      this.socket.destroy();
    } catch {
      /* 忽略 */
    }
    this._finish();
  }

  _finish() {
    if (this.closed) return;
    this.closed = true;
    this.open = false;
    if (this.onclose) {
      const cb = this.onclose;
      this.onclose = null;
      try {
        cb();
      } catch (err) {
        console.error('ws onclose error:', err);
      }
    }
  }

  _onData(chunk) {
    if (this.closed) return;
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
    while (this.open) {
      if (this.buf.length < 2) return;
      const b0 = this.buf[0];
      const b1 = this.buf[1];
      const fin = (b0 & 0x80) !== 0;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let len = b1 & 0x7f;
      let off = 2;
      if (len === 126) {
        if (this.buf.length < 4) return;
        len = this.buf.readUInt16BE(2);
        off = 4;
      } else if (len === 127) {
        if (this.buf.length < 10) return;
        const big = this.buf.readBigUInt64BE(2);
        if (big > BigInt(MAX_MESSAGE)) {
          this.close(1009, 'message too big');
          return;
        }
        len = Number(big);
        off = 10;
      }
      if (len > MAX_MESSAGE) {
        this.close(1009, 'message too big');
        return;
      }
      const maskLen = masked ? 4 : 0;
      if (this.buf.length < off + maskLen + len) return;
      const mask = masked ? this.buf.subarray(off, off + 4) : null;
      off += maskLen;
      const payload = Buffer.from(this.buf.subarray(off, off + len));
      this.buf = this.buf.subarray(off + len);
      if (masked) {
        for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
      }
      this._frame(fin, opcode, payload);
    }
  }

  _frame(fin, opcode, payload) {
    if (opcode === 0x8) {
      // close
      if (this.open) {
        try {
          this.socket.write(encodeFrame(0x8, Buffer.alloc(0)));
        } catch {
          /* 忽略 */
        }
      }
      this._finish();
      try {
        this.socket.end();
      } catch {
        /* 忽略 */
      }
      return;
    }
    if (opcode === 0x9) {
      // ping → pong
      if (this.open) {
        try {
          this.socket.write(encodeFrame(0xa, payload));
        } catch {
          this._finish();
        }
      }
      return;
    }
    if (opcode === 0xa) {
      // pong
      this.lastPong = Date.now();
      return;
    }
    if (opcode === 0x1 || opcode === 0x2) {
      if (fin) {
        if (opcode === 0x1) this._message(payload.toString('utf8'));
        return;
      }
      this.frag = { opcode, chunks: [payload], size: payload.length };
      return;
    }
    if (opcode === 0x0) {
      if (!this.frag) return;
      this.frag.size += payload.length;
      if (this.frag.size > MAX_MESSAGE) {
        this.frag = null;
        this.close(1009, 'message too big');
        return;
      }
      this.frag.chunks.push(payload);
      if (fin) {
        const data = Buffer.concat(this.frag.chunks);
        const op = this.frag.opcode;
        this.frag = null;
        if (op === 0x1) this._message(data.toString('utf8'));
      }
    }
  }

  _message(text) {
    if (this.onmessage) {
      try {
        this.onmessage(text);
      } catch (err) {
        console.error('ws onmessage error:', err);
      }
    }
  }
}
