const publicConfig = {
  endpoint: 'https://ninja.app.workbuddy.host',
  oauthRelayBaseUrl: 'https://www.workbuddy.cn/v2/as/genie-baas/oauth',
  publishableKey: 'wbpk_8JDzSJrRbCcvG2JflI8s8m_u9iLzzH615BEUkzKWIsxIqVxbjLT9K7m'
};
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
const $ = id => document.getElementById('cs-'+id);
const box = $('panel');
let cloud, pending, uid, retryAt = 0, busy = false;
function unwrap({data,error,status}) {
  if (error) throw {code:error.code, message:error.message, status:status || error.status};
  return data;
}
function message(e) {
  if (typeof e === 'string') return e;
  const s = `${e.name} ${e.status} ${e.code} ${e.message}`;
  if (/quota|额度|429|rate.limit/i.test(s)) return '请求频繁或额度不足，请稍后再试并检查可用额度。';
  if (/401|login_required|session|jwt/i.test(s)) return '登录已失效，请重新打开云存档并登录。';
  if (/403|42501|permission|disabled|未开启|未打开/i.test(s)) return '权限不足或登录方式未开启，请检查云服务设置。';
  if (/23505/.test(s)) return '其他设备刚刚保存过，请重新检查云端存档。';
  if (/otp|verification|验证码/i.test(s)) return '验证码无效或已过期，请重新获取。';
  if (e instanceof SyntaxError) return '存档内容损坏，请检查本机或云端数据。';
  return '操作未确认，请检查网络和浏览器存储后重试。';
}
function account(session) {
  uid = session?.user?.id;
  $('login').hidden = !!uid;
  $('actions').hidden = !uid;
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
function open(callback = false) {
  if (!box.open) box.showModal();
  run(async () => {
    account(null);
    if (location.origin !== publicConfig.endpoint) throw '云存档仅在正式网站可用。本机游戏不受影响。';
    if (!window.WorkBuddyCloud) throw '云组件未加载，请检查网络并刷新。';
    cloud ??= window.WorkBuddyCloud.createWorkBuddyCloud({
      endpoint: publicConfig.endpoint, publishableKey: publicConfig.publishableKey,
      oauthRelayBaseUrl: publicConfig.oauthRelayBaseUrl
    });
    if (callback) {
      const url = new URL(location.href);
      try {
        if (url.searchParams.get('provider') !== 'wechat') throw '登录回调无效，请重新登录。';
        unwrap(await cloud.auth.handleWechatWebCallback());
      } finally {
        for (const k of ['provider','code','state','error','error_description']) url.searchParams.delete(k);
        history.replaceState(null,'',url);
      }
    }
    account(unwrap(await cloud.auth.getSession()));
  });
}
$('open').onclick = () => open();
$('close').onclick = () => box.close();
box.oncancel = e => { if (busy) e.preventDefault(); };
box.onclose = () => { $('phone').value = $('token').value = ''; pending = null; };
box.addEventListener('keydown', e => e.stopPropagation());
$('wechat').onclick = () => run(async () => {
  const result = unwrap(await cloud.auth.signInWithOAuth({provider:'wechat',redirectTo:location.origin}));
  location.assign(result.url);
});
$('send').onclick = () => run(async () => {
  const phone = $('phone').value.trim();
  if (!/^1\d{10}$/.test(phone)) throw '请输入 11 位手机号。';
  if (Date.now() < retryAt) throw '请等一分钟再发送。';
  pending = {phone,...unwrap(await cloud.auth.sendOtp({phone}))};
  retryAt = Date.now()+60000;
  $('status').textContent = '验证码已发送，请在本页输入。';
});
$('verify').onclick = () => run(async () => {
  if (!pending || pending.phone !== $('phone').value.trim()) throw '请先为当前手机号获取验证码。';
  const {phone,verificationId,isExistingUser} = pending;
  unwrap(await cloud.auth.verifyOtp({phone,verificationId,isExistingUser,token:$('token').value.trim()}));
  $('phone').value = $('token').value = ''; pending = null;
  account(unwrap(await cloud.auth.getSession()));
});
$('out').onclick = () => run(async () => { unwrap(await cloud.auth.signOut()); account(null); });
async function guard() {
  const session = unwrap(await cloud.auth.getSession());
  if (!uid || session?.user?.id !== uid) { account(null); throw '账号已变化，请重新打开云存档。'; }
}
const table = () => cloud.database.from('arena_saves');
async function read() {
  await guard();
  return unwrap(await table().select('revision,payload').maybeSingle());
}
$('save').onclick = () => run(async () => {
  const prev = await read();
  const payload = snapshot();
  check(payload);
  if (!confirm(prev ? '以本机数据覆盖此账号原有云存档？' : '将本机设置和地图保存到当前账号？')) throw '已取消。';
  await guard();
  const revision = crypto.randomUUID();
  const query = prev ? table().update({payload,revision}).eq('revision',prev.revision) : table().insert({payload,revision});
  if (!unwrap(await query.select('revision').maybeSingle())) throw '云存档已变化，请重新检查。';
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
const params = new URLSearchParams(location.search);
if (params.has('code') || params.has('error')) {
  if (document.readyState === 'complete') open(true);
  else window.addEventListener('load', () => open(true), {once:true});
}
if (location.origin !== publicConfig.endpoint) $('login').style.display = 'none';
for (const id of ['wechat','send','verify','out','save','load']) {
  const action = $(id).onclick;
  $(id).onclick = () => {
    if (!cloud) return open();
    return action();
  };
}
