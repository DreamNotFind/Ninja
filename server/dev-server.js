// 开发模式入口：同时提供静态页面与 /ws WebSocket 联机（单端口，不自动打开浏览器）
// 命令行：npm run dev / node server/dev-server.js（PORT 环境变量可改端口，默认 5173）
// 需要自动挑端口、打印局域网地址、打开浏览器时请用 node server/start.mjs（npm start）
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createGameServer } from './game-server.js';
import { createStaticServer, listenAsync, getLanAddresses, ROOT } from './static-server.js';

// 兼容旧引用：静态服务器与网络辅助从这里一并导出
export { createStaticServer, listenAsync, getLanAddresses, ROOT };

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const port = Number(process.env.PORT) || 5173;
  const server = createGameServer();
  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') console.error(`端口 ${port} 已被占用；换端口请用 PORT=xxx，或直接运行一键启动 node server/start.mjs`);
    else console.error('服务器出错：', err);
    process.exitCode = 1;
  });
  server.listen(port, '0.0.0.0', () => {
    console.log(`Ninja dev server ready: http://localhost:${port}`);
    for (const { address } of getLanAddresses()) {
      console.log(`  LAN: http://${address}:${port}`);
    }
  });
}
