// 云服务身份认证封装：统一初始化 SDK、读取会话、登录 / 注册 / 验证码 / 微信授权。
// 仅使用云服务公开的 auth 能力（邮箱+密码、手机验证码、微信网站授权）；游客不创建任何云身份。
export const PUBLIC_CONFIG = Object.freeze({
  endpoint: 'https://ninja.app.workbuddy.host',
  oauthRelayBaseUrl: 'https://www.workbuddy.cn/v2/as/genie-baas/oauth',
  publishableKey: 'wbpk_8JDzSJrRbCcvG2JflI8s8m_u9iLzzH615BEUkzKWIsxIqVxbjLT9K7m',
});

const listeners = new Set();
let client = null;
let account = null;
let announced = false;

function localError(code, userMessage) {
  return { code, userMessage };
}

/** 当前页面是否在正式发布域名下（云服务只接受该 Origin）。 */
export function cloudAvailable() {
  return typeof location !== 'undefined' && location.origin === PUBLIC_CONFIG.endpoint;
}

/** 等待 CDN 上的云 SDK 加载完成（已加载则立即返回）。 */
export function waitForSdk(timeout = 8000) {
  if (typeof window === 'undefined') return Promise.resolve(true);
  if (window.WorkBuddyCloud) return Promise.resolve(true);
  return new Promise((resolve) => {
    const started = Date.now();
    const timer = setInterval(() => {
      if (window.WorkBuddyCloud) {
        clearInterval(timer);
        resolve(true);
      } else if (Date.now() - started >= timeout) {
        clearInterval(timer);
        resolve(false);
      }
    }, 100);
  });
}

export function getCloud() {
  if (!cloudAvailable()) throw localError('origin', '账号登录仅在正式网站可用，当前环境请先以访客进入。');
  if (typeof window === 'undefined' || !window.WorkBuddyCloud) {
    throw localError('sdk', '云服务组件未加载，请检查网络并刷新页面后重试。');
  }
  if (!client) {
    client = window.WorkBuddyCloud.createWorkBuddyCloud({
      endpoint: PUBLIC_CONFIG.endpoint,
      oauthRelayBaseUrl: PUBLIC_CONFIG.oauthRelayBaseUrl,
      publishableKey: PUBLIC_CONFIG.publishableKey,
    });
  }
  return client;
}

/** 解包 SDK 的 { data, error } 返回值，出错时抛出带原始错误的对象。 */
export function unwrap(result) {
  if (result && result.error) throw { authError: result.error, status: result.status || result.error.status };
  return result ? result.data : null;
}

function text(v) {
  return typeof v === 'string' && v.trim() ? v.trim() : '';
}

function maskEmail(email) {
  const at = email.lastIndexOf('@');
  if (at <= 0) return email;
  const name = email.slice(0, at);
  const domain = email.slice(at + 1);
  return `${name.slice(0, 2)}${name.length > 2 ? '***' : '*'}@${domain}`;
}

function maskPhone(phone) {
  const clean = phone.replace(/[\s-]+/g, '');
  return clean.length >= 7 ? `${clean.slice(0, 3)}****${clean.slice(-4)}` : clean;
}

function providerText(raw, meta) {
  const providers = Array.isArray(meta.providers) ? meta.providers.join(' ') : text(meta.providers);
  return [
    text(raw?.app_metadata?.provider),
    text(raw?.provider),
    text(meta.provider),
    providers,
  ].join(' ');
}

function describeUser(user) {
  const raw = user?.raw || {};
  const meta = { ...(raw.app_metadata || {}), ...(raw.user_metadata || {}) };
  const email = text(user?.email) || text(raw.email) || text(meta.email);
  const phone = text(user?.phone) || text(raw.phone_number) || text(raw.phone) || text(meta.phone);
  const name = text(user?.name) || text(meta.name);
  const wechat = /\bwechat\b|weixin/i.test(providerText(raw, meta));
  let kind = 'account';
  let label = name || `用户 ${String(user.id).slice(0, 6)}`;
  if (wechat) {
    kind = 'wechat';
    label = '微信用户';
  } else if (email) {
    kind = 'email';
    label = maskEmail(email);
  } else if (phone) {
    kind = 'phone';
    label = maskPhone(phone);
  }
  return { id: user.id, email, phone, name, kind, label };
}

function sameAccount(a, b) {
  return (a?.id || null) === (b?.id || null) && (a?.label || '') === (b?.label || '');
}

function setAccount(next) {
  if (announced && sameAccount(account, next)) return;
  announced = true;
  account = next;
  for (const fn of [...listeners]) {
    try { fn(account); } catch { /* 监听器异常不影响认证状态 */ }
  }
}

export function currentAccount() {
  return account;
}

export function onAuthChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** 读取当前云会话；没有会话或仅匿名会话时返回 null。 */
export async function refreshAuth() {
  if (!cloudAvailable()) {
    setAccount(null);
    return null;
  }
  const loaded = await waitForSdk();
  if (!loaded) throw localError('sdk', '云服务组件未加载，请检查网络并刷新页面后重试。');
  const cloud = getCloud();
  let session;
  try {
    session = unwrap(await cloud.auth.getSession());
  } catch (err) {
    const kind = err?.authError?.kind;
    if (kind === 'unauthenticated' || kind === 'not-found') {
      setAccount(null);
      return null;
    }
    throw err;
  }
  const base = session?.user;
  if (!base?.id || base.isAnonymous === true || session.isAnonymous === true || base.raw?.is_anonymous === true) {
    setAccount(null);
    return null;
  }
  let profile = base;
  try {
    const me = unwrap(await cloud.auth.getUser());
    if (me?.id) profile = me;
  } catch (err) {
    const kind = err?.authError?.kind;
    if (kind === 'unauthenticated') {
      setAccount(null);
      return null;
    }
    // 资料接口偶发失败不影响会话本身，退回会话内的基础用户信息
  }
  const next = describeUser(profile);
  setAccount(next);
  return next;
}

function requireAccount(next) {
  if (!next) throw localError('session', '登录已完成，但未能读取账号信息，请刷新页面重试。');
  return next;
}

/** 邮箱 + 密码登录（账号为已注册邮箱）。 */
export async function signInWithPassword(email, password) {
  const cloud = getCloud();
  unwrap(await cloud.auth.signInWithPassword({ email, password }));
  return requireAccount(await refreshAuth());
}

/** 发送邮箱验证码（注册前验证邮箱）；返回保存用的验证状态。 */
export async function sendEmailCode(email) {
  const cloud = getCloud();
  const data = unwrap(await cloud.auth.sendOtp({ email }));
  if (!data?.verificationId) throw localError('code', '验证码发送未确认，请稍后重试。');
  return { email, verificationId: data.verificationId, isExistingUser: data.isExistingUser === true };
}

/** 用邮箱验证码完成新账号注册，并同时设置密码。 */
export async function verifyEmailSignup(pending, code, password) {
  const cloud = getCloud();
  const data = await cloud.auth.verifyOtp({
    email: pending.email,
    verificationId: pending.verificationId,
    isExistingUser: false,
    token: code,
    password,
  });
  unwrap(data);
  return requireAccount(await refreshAuth());
}

/** 发送短信验证码（手机号登录 / 注册）。 */
export async function sendPhoneCode(phone) {
  const cloud = getCloud();
  const data = unwrap(await cloud.auth.sendOtp({ phone }));
  if (!data?.verificationId) throw localError('code', '验证码发送未确认，请稍后重试。');
  return { phone, verificationId: data.verificationId, isExistingUser: data.isExistingUser === true };
}

/** 用短信验证码登录或注册（不设置密码）。 */
export async function verifyPhoneCode(pending, code) {
  const cloud = getCloud();
  const data = await cloud.auth.verifyOtp({
    phone: pending.phone,
    verificationId: pending.verificationId,
    isExistingUser: pending.isExistingUser,
    token: code,
  });
  unwrap(data);
  return requireAccount(await refreshAuth());
}

/** 生成微信网站授权地址（桌面端进入授权页后显示二维码，可扫码登录）。 */
export async function startWechatLogin() {
  const cloud = getCloud();
  const data = unwrap(await cloud.auth.signInWithOAuth({ provider: 'wechat', redirectTo: location.origin }));
  if (!data?.url) throw localError('oauth', '未能生成微信登录地址，请稍后重试。');
  return data.url;
}

/** 处理微信授权回调，并清理地址栏中的一次性参数。 */
export async function completeWechatLogin() {
  const cloud = getCloud();
  const url = new URL(location.href);
  try {
    const params = url.searchParams;
    const provider = params.get('provider');
    if (provider && provider !== 'wechat') throw localError('oauth', '登录回调无效，请重新登录。');
    if (!params.has('code') && !params.has('state') && !params.has('error')) return null;
    const session = unwrap(await cloud.auth.handleWechatWebCallback());
    if (!session) return null;
    return requireAccount(await refreshAuth());
  } finally {
    for (const key of ['provider', 'code', 'state', 'error', 'error_description']) url.searchParams.delete(key);
    try { history.replaceState(null, '', url); } catch { /* 地址栏不可改时忽略 */ }
  }
}

export async function signOut() {
  const cloud = getCloud();
  unwrap(await cloud.auth.signOut());
  setAccount(null);
}

/** 将认证异常转换为面向玩家的中文提示。 */
export function friendlyAuthError(err, scene = 'login') {
  if (err?.userMessage) return err.userMessage;
  const e = err?.authError || err || {};
  const kind = typeof e.kind === 'string' ? e.kind : '';
  const info = `${e.code || ''} ${e.message || ''}`;
  if (kind === 'network' || /network|failed to fetch|request failed/i.test(info)) {
    return '网络异常，请检查网络连接后重试。';
  }
  if (kind === 'rate-limited' || /429|rate.?limit|too many|quota/i.test(info)) {
    return '操作过于频繁或额度不足，请稍后再试。';
  }
  if (kind === 'backend-unavailable') return '云服务暂时不可用，请稍后再试。';
  if (kind === 'sdk') return '云服务组件未加载，请检查网络并刷新页面后重试。';
  if (/disabled|not enabled|未开启|未打开|permission|403/i.test(info)) {
    return '该登录方式暂未开启或权限不足，请换一种方式登录。';
  }
  if (scene === 'password') {
    if (/password/i.test(info)) return '密码不正确，或该邮箱尚未注册；新用户请先注册。';
    return '邮箱或密码不正确；如果尚未注册，请先切换到「注册新账号」。';
  }
  if (scene === 'signup') {
    if (/password/i.test(info)) return '密码不符合要求，请至少输入 6 位密码后重试。';
    if (/exist|registered|already/i.test(info)) return '该邮箱已完成注册，请直接使用密码登录。';
    if (/verification|code|otp|token/i.test(info)) return '验证码无效或已过期，请重新获取。';
    return '注册未完成，请检查填写内容后重试。';
  }
  if (scene === 'code' || /verification|code|otp|token/i.test(info)) {
    return '验证码无效或已过期，请重新获取。';
  }
  if (scene === 'oauth') return '微信授权未完成或已过期，请重新扫码登录。';
  if (scene === 'logout') return '退出登录未确认，请检查网络后重试。';
  return '操作未完成，请检查网络后重试。';
}
