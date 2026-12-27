// 个人云存档：复用云服务身份认证的登录会话，只同步本机玩家配置与自制地图。
// 登录入口统一在进入主页前的登录界面（logingate.js），本面板只负责保存 / 恢复与退出。
import {
  cloudAvailable, getCloud, refreshAuth, onAuthChange, signOut, friendlyAuthError,
} from './auth.js';
import { loginGate } from './ui/logingate.js';

const keys = ['name','settings','bindings','loadout','offline.lab','maps','currentMap'].map(k => `ninja.${k}.v1`);
const snapshot = () => Object.fromEntries(keys.map(k => [k, localStorage.getItem(k)]));
function check(save) {
  if (!save || new Blob([JSON.stringify(save)]).size > 2000000) throw '存档为空或超过 2 MB，请精简地图。';
  for (const key of keys) {
    const value = save[key];
    if (value === null) continue;
    if (typeof value !== 'string') throw '存档格式不兼容。';
    if (key === keys[0] || key === keys[6]) continue;
    const obj = JSON.parse(value);
    if (!obj || typeof obj !== 'object' || Array.isArray(obj) !== (key === keys[5])) throw '存档结构异常。';
  }
}
function restore(save) {
  check(save);
  const old = snapshot();
  const apply = data => {
    for (const k of keys) localStorage.removeItem(k);
    for (const k of keys) if (data[k] !== null) localStorage.setItem(k, data[k]);
  };
  try { apply(save); } catch (e) { apply(old); throw e; }
  location.reload();
}

const $ = id => document.getElementById('cs-' + id);
const box = $('panel');
let cloud, uid, busy = false;
function unwrapDb({ data, error, status }) {
  if (error) throw { code: error.code, message: error.message, status: status || error.status };
  return data;
}
function message(e) {
  if (typeof e === 'string') return e;
  if (e?.authError || e?.userMessage || ['origin', 'sdk', 'session', 'oauth', 'code'].includes(e?.code)) {
    return friendlyAuthError(e);
  }
  const s = `${e?.name} ${e?.status} ${e?.code} ${e?.message}`;
  if (/quota|额度|429|rate.limit/i.test(s)) return '请求频繁或额度不足，请稍后再试并检查可用额度。';
  if (/401|login_required|session|jwt/i.test(s)) return '登录已失效，请重新登录后再试。';
  if (/403|42501|permission|disabled|未开启|未打开/i.test(s)) return '权限不足或登录方式未开启，请检查云服务设置。';
  if (/23505/.test(s)) return '其他设备刚刚保存过，请重新检查云端存档。';
  if (/otp|verification|验证码/i.test(s)) return '验证码无效或已过期，请重新获取。';
  if (e instanceof SyntaxError) return '存档内容损坏，请检查本机或云端数据。';
  return '操作未确认，请检查网络和浏览器存储后重试。';
}
function showAccount(acc) {
  uid = acc?.id || null;
  $('login').hidden = !!uid;
  $('actions').hidden = !uid;
  $('account').textContent = acc ? `当前账号：${acc.label}` : '';
  $('status').textContent = uid ? '已登录 · 手动同步，不会自动覆盖。' : '登录后可使用个人云存档。';
}
async function run(fn) {
  if (busy) return;
  busy = true;
  $('fields').disabled = true;
  $('status').textContent = '正在连接…';
  try { await fn(); } catch (e) { $('status').textContent = message(e); }
  finally { busy = false; $('fields').disabled = false; }
}
function open() {
  if (!box.open) box.showModal();
  run(async () => {
    showAccount(null);
    if (!cloudAvailable()) throw '云存档仅在正式网站可用。本机游戏不受影响。';
    cloud = getCloud();
    const acc = await refreshAuth();
    showAccount(acc);
    if (!acc) $('status').textContent = '请先登录账号，再保存或恢复个人云存档。';
  });
}
$('open').onclick = open;
$('close').onclick = () => box.close();
box.oncancel = e => { if (busy) e.preventDefault(); };
box.addEventListener('keydown', e => e.stopPropagation());
$('login-btn').onclick = () => {
  if (busy) return;
  box.close();
  loginGate.open();
};
async function guard() {
  const expected = uid;
  const acc = await refreshAuth();
  if (expected && acc?.id !== expected) throw '账号已变化，请重新登录后再试。';
  if (!acc) throw '登录已失效，请重新登录。';
}
const table = () => cloud.database.from('arena_saves');
async function read() {
  await guard();
  return unwrapDb(await table().select('revision,payload').maybeSingle());
}
$('save').onclick = () => run(async () => {
  const prev = await read();
  const payload = snapshot();
  check(payload);
  if (!confirm(prev ? '以本机数据覆盖此账号原有云存档？' : '将本机设置和地图保存到当前账号？')) throw '已取消。';
  await guard();
  const revision = crypto.randomUUID();
  const query = prev
    ? table().update({ payload, revision }).eq('revision', prev.revision)
    : table().insert({ payload, revision });
  if (!unwrapDb(await query.select('revision').maybeSingle())) throw '云存档已变化，请重新检查。';
  const saved = await read();
  if (saved?.revision !== revision || !keys.every(k => saved.payload[k] === payload[k])) throw '回读不一致，请检查后再同步。';
  $('status').textContent = '已保存到云端并回读校验通过。';
});
$('load').onclick = () => run(async () => {
  const row = await read();
  if (!row) throw '此账号还没有存档，请先在原设备保存。';
  check(row.payload);
  await guard();
  if (!confirm('将覆盖本机昵称、设置、键位、配枪、训练配置和全部自制地图，并刷新页面。继续？')) throw '已取消。';
  restore(row.payload);
});
$('out').onclick = () => run(async () => {
  if (!cloudAvailable()) throw '云存档仅在正式网站可用。';
  await signOut();
  showAccount(null);
  $('status').textContent = '已退出登录。本机存档仍保留，可重新登录或继续游戏。';
});
onAuthChange((acc) => {
  if (box.open) {
    const before = uid;
    showAccount(acc);
    if (before && !acc) $('status').textContent = '已退出登录。本机存档仍保留，可重新登录或继续游戏。';
  }
});
