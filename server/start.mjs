// 一键启动服务器：自动挑可用端口（默认 5173）→ 启动静态服务器（监听 0.0.0.0，局域网可访问）→ 打开默认浏览器
// 用法：node server/start.mjs [--port 5173] [--host 0.0.0.0] [--no-open]
// Windows 下可直接双击项目根目录的 start-server.bat（等价于本脚本）
import { spawn } from 'node:child_process';
import { listenAsync, getLanAddresses } from './static-server.js';
import { createGameServer } from './game-server.js';

const DEFAULT_PORT = 5173;
const DEFAULT_HOST = '0.0.0.0';
const MAX_TRIES = 40; // 端口被占时最多向后找这么多个

function usage() {
  console.log([
    'Ninja Arena 一键启动服务器',
    '',
    '用法：node server/start.mjs [选项]',
    '',
    '选项：',
    `  --port, -p <端口>   指定端口（默认 ${DEFAULT_PORT}；被占用时自动顺延）`,
    `  --host <地址>       监听地址（默认 ${DEFAULT_HOST}，局域网可访问；只本机玩可传 127.0.0.1）`,
    '  --no-open           启动后不自动打开浏览器',
    '  --help, -h          显示本帮助',
    '',
    'Windows 也可以直接双击根目录的 start-server.bat；npm start 等价于本脚本。',
  ].join('\n'));
}

function parseArgs(argv) {
  const out = {
    port: Number(process.env.PORT) || DEFAULT_PORT,
    host: DEFAULT_HOST,
    open: true,
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--no-open') out.open = false;
    else if (a === '--help' || a === '-h') out.help = true;
    else if (a === '--port' || a === '-p') out.port = Number(argv[++i]);
    else if (a.startsWith('--port=')) out.port = Number(a.slice('--port='.length));
    else if (a === '--host') out.host = argv[++i] || DEFAULT_HOST;
    else if (a.startsWith('--host=')) out.host = a.slice('--host='.length) || DEFAULT_HOST;
    else {
      console.error(`未知参数：${a}`);
      out.help = true;
      out.bad = true;
    }
  }
  return out;
}

// 打开系统默认浏览器（失败不影响服务器运行）
function openBrowser(url) {
  let cmd;
  let args;
  if (process.platform === 'win32') {
    cmd = 'cmd.exe';
    args = ['/c', 'start', '', url];
  } else if (process.platform === 'darwin') {
    cmd = 'open';
    args = [url];
  } else {
    cmd = 'xdg-open';
    args = [url];
  }
  try {
    const child = spawn(cmd, args, { stdio: 'ignore', detached: true, windowsHide: true });
    child.on('error', () => {});
    child.unref();
  } catch {
    /* 打不开浏览器就手动复制地址 */
  }
}

// 探测某端口上是不是本游戏的服务器已经在跑（避免重复启动）
async function isOurServer(port) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/index.html`, { signal: AbortSignal.timeout(900) });
    if (!res.ok) return false;
    const html = await res.text();
    return html.includes('id="game"') && html.includes('Ninja Arena');
  } catch {
    return false;
  }
}

function printReady(port, existing, opened, host = DEFAULT_HOST) {
  const line = '='.repeat(62);
  const thin = '-'.repeat(62);
  const lanOnly = host === '0.0.0.0' || host === '::';
  const lan = lanOnly ? getLanAddresses() : [];
  console.log('');
  console.log(line);
  console.log(existing ? '  Ninja Arena 服务器已经在运行（复用已开的那个）' : '  Ninja Arena 服务器已启动');
  console.log(thin);
  console.log(`  本机访问    http://localhost:${port}/`);
  if (!lanOnly) {
    console.log(`  仅本机监听（--host ${host}），局域网设备无法访问`);
  } else if (lan.length) {
    for (const { name, address } of lan) {
      console.log(`  局域网访问  http://${address}:${port}/    (${name})`);
    }
    console.log('  同一 Wi-Fi / 局域网里的手机、其他电脑打开上面的地址即可');
  } else {
    console.log('  局域网访问  未检测到局域网 IP（请确认电脑已连上 Wi-Fi 或网线）');
  }
  console.log(thin);
  if (opened) console.log('  已自动打开默认浏览器');
  else console.log('  未自动打开浏览器（--no-open），请手动复制上面的地址');
  if (!existing) console.log('  保持此窗口开着即可；按 Ctrl+C 或直接关闭窗口就停止服务器');
  console.log('  首次启动若弹出 Windows 防火墙提示，请勾选「专用网络」并允许，局域网设备才能访问');
  console.log(line);
  console.log('');
}

async function main() {
  const opt = parseArgs(process.argv.slice(2));
  if (opt.help) {
    usage();
    return opt.bad ? 1 : 0;
  }
  if (!Number.isInteger(opt.port) || opt.port < 1 || opt.port > 65535) {
    console.error(`端口无效：${opt.port}（应为 1~65535 的整数）`);
    return 1;
  }
  const major = Number(process.versions.node.split('.')[0]);
  if (major < 18) {
    console.error(`需要 Node.js 18 或更高版本（当前 ${process.versions.node}），请到 https://nodejs.org/ 更新。`);
    return 1;
  }

  // 端口上已经跑着本游戏服务器：不重复启动，直接打开
  if (await isOurServer(opt.port)) {
    const opened = opt.open;
    printReady(opt.port, true, opened, opt.host);
    if (opened) openBrowser(`http://localhost:${opt.port}/`);
    return 0;
  }

  // 从指定端口开始找可用端口（被其他程序占用就 +1）
  let server = null;
  let port = opt.port;
  for (let i = 0; i < MAX_TRIES && port <= 65535; i++, port++) {
    const s = createGameServer();
    try {
      await listenAsync(s, port, opt.host);
      server = s;
      break;
    } catch (err) {
      if (err && (err.code === 'EADDRINUSE' || err.code === 'EACCES')) continue;
      console.error(`启动失败：${err && err.message ? err.message : err}`);
      return 1;
    }
  }
  if (!server) {
    console.error(`从 ${opt.port} 起连续 ${MAX_TRIES} 个端口都不可用，请用 --port 指定其他端口。`);
    return 1;
  }
  if (port !== opt.port) console.log(`端口 ${opt.port} 已被其他程序占用，自动改用 ${port}。`);

  server.on('error', (err) => console.error('服务器出错：', err));
  const opened = opt.open;
  printReady(port, false, opened, opt.host);
  if (opened) openBrowser(`http://localhost:${port}/`);

  // 等用户 Ctrl+C 或关闭窗口
  await new Promise((resolve) => {
    let done = false;
    const stop = () => {
      if (done) return;
      done = true;
      console.log('\n正在关闭服务器…');
      server.close(() => resolve());
      setTimeout(resolve, 1000).unref();
    };
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
    process.once('SIGBREAK', stop);
  });
  return 0;
}

main()
  .then((code) => { process.exitCode = code; })
  .catch((err) => {
    console.error('启动失败：', err && err.message ? err.message : err);
    process.exitCode = 1;
  });
