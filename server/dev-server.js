// 零依赖静态开发服务器：本地预览用，同时监听 0.0.0.0 方便局域网测试
// 命令行：node server/dev-server.js（PORT 环境变量可改端口，默认 5173）
// 也可作为模块引入：createStaticServer() / listenAsync() / getLanAddresses()
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.ogg': 'audio/ogg',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
};

// 局域网 IPv4 地址（排除回环 / 169.254 链路本地）：常见家用/办公网段排前面，虚拟网卡排后面
export function getLanAddresses() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const ni of list || []) {
      if (ni.family !== 'IPv4' || ni.internal) continue;
      if (ni.address.startsWith('169.254.')) continue;
      out.push({ name, address: ni.address });
    }
  }
  const addrRank = (a) => {
    if (a.startsWith('192.168.')) return 0;
    if (a.startsWith('10.')) return 1;
    if (/^172\.(1[6-9]|2\d|3[01])\./.test(a)) return 2;
    return 3;
  };
  const virtual = /vethernet|wsl|virtual|vmware|virtualbox|hyper-v|tailscale|zerotier|loopback|bluetooth|docker/i;
  return out.sort((a, b) => {
    const d = (virtual.test(a.name) ? 10 : 0) + addrRank(a.address) - ((virtual.test(b.name) ? 10 : 0) + addrRank(b.address));
    return d || a.address.localeCompare(b.address);
  });
}

// 静态文件服务器：只读 root 目录下的文件，禁止路径穿越，禁用缓存方便刷新即生效
export function createStaticServer(root = ROOT) {
  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      let rel = decodeURIComponent(url.pathname);
      if (rel === '/') rel = '/index.html';
      const file = path.resolve(root, '.' + rel);
      if (file !== root && !file.startsWith(root + path.sep)) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Forbidden');
        return;
      }
      const data = await readFile(file);
      res.writeHead(200, {
        'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
        'Cache-Control': 'no-store',
      });
      res.end(data);
    } catch {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
    }
  });
}

// Promise 版 listen：端口被占用等错误会 reject（err.code = 'EADDRINUSE'），由调用方决定换端口或报错
export function listenAsync(server, port, host = '0.0.0.0') {
  return new Promise((resolve, reject) => {
    const onError = (err) => {
      server.off('listening', onListening);
      reject(err);
    };
    const onListening = () => {
      server.off('error', onError);
      resolve();
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, host);
  });
}

// 命令行直接运行：npm run dev / node server/dev-server.js
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const { createGameServer } = await import('./game-server.js');
  const port = Number(process.env.PORT || 5173);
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
