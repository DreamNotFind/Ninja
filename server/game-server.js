// 游戏服务器：静态文件（主页 / 脚本 / 素材）+ 同端口 WebSocket 联机（/ws）+ 60Hz 权威模拟循环
// 局域网 / 云端部署都只需一个端口：监听 0.0.0.0 与 PORT 环境变量即可。
import { createStaticServer, ROOT } from './static-server.js';
import { WsConn, wsAccept } from './ws.js';
import { createHub } from './rooms.js';
import { INPUT_STEP } from '../src/game/netcode.js';

export function createGameServer(root = ROOT) {
  const server = createStaticServer(root);
  const hub = createHub();

  server.on('upgrade', (req, socket, head) => {
    let pathname = '/';
    let cid = '';
    try {
      const u = new URL(req.url, 'http://localhost');
      pathname = u.pathname;
      cid = u.searchParams.get('cid') || '';
    } catch {
      /* 忽略非法 URL */
    }
    const key = req.headers['sec-websocket-key'];
    const upgrade = String(req.headers.upgrade || '').toLowerCase();
    if (pathname !== '/ws') {
      socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }
    if (upgrade !== 'websocket' || !key) {
      socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }
    const accept = wsAccept(key);
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n' +
        'Upgrade: websocket\r\n' +
        'Connection: Upgrade\r\n' +
        `Sec-WebSocket-Accept: ${accept}\r\n\r\n`,
    );
    socket.setNoDelay(true);
    socket.setTimeout?.(0);
    const conn = new WsConn(socket, head);
    conn.cid = cid;
    hub.attach(conn);
  });

  // 固定 60Hz 步长推进所有进行中的房间；用真实时间累积，避免 setInterval 漂移导致速度不准
  let acc = 0;
  let last = process.hrtime.bigint();
  const timer = setInterval(() => {
    const now = process.hrtime.bigint();
    let elapsed = Number(now - last) / 1e9;
    last = now;
    if (!(elapsed > 0)) return;
    if (elapsed > 0.25) elapsed = 0.25; // 卡顿后不要一次性补太多步
    acc += elapsed;
    let steps = 0;
    while (acc >= INPUT_STEP && steps < 6) {
      hub.tick(INPUT_STEP);
      acc -= INPUT_STEP;
      steps++;
    }
    if (acc > INPUT_STEP) acc = INPUT_STEP;
  }, 8);
  timer.unref?.();

  server.on('close', () => {
    clearInterval(timer);
    hub.close();
  });

  server.hub = hub;
  return server;
}
