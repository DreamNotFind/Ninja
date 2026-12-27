// 登录界面：进入主页前的全屏入口。支持访客（暂不登录）、邮箱+密码（含注册）、微信扫码、手机验证码。
// 账号能力全部来自云服务身份认证；访客只保存在本机，不创建云身份。
import {
  cloudAvailable, waitForSdk, currentAccount, onAuthChange, refreshAuth,
  signInWithPassword, sendEmailCode, verifyEmailSignup, sendPhoneCode, verifyPhoneCode,
  startWechatLogin, completeWechatLogin, signOut, friendlyAuthError,
} from '../auth.js';

const GUEST_KEY = 'ninja.guest.v1';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_RE = /^1\d{10}$/;
const TABS = ['password', 'wechat', 'phone'];
const $ = (id) => document.getElementById(id);

let visible = false;
let busy = false;
let seq = 0; // 会话 / 界面切换序号：异步结果返回时若序号已变化则忽略
let tab = 'password';
let mode = 'login';
let emailPending = null;
let phonePending = null;
let emailCoolingAt = 0;
let phoneCoolingAt = 0;
let emailCooling = false;
let phoneCooling = false;
let cooldownTimer = 0;
let toastTimer = 0;

function msg(id, text, tone = 'err') {
  const el = $(id);
  if (!el) return;
  el.textContent = text || '';
  el.classList.toggle('ok', !!text && tone === 'ok');
  el.classList.toggle('err', !!text && tone !== 'ok');
}

function setStatus(text) {
  const el = $('lg-status');
  if (el) el.textContent = text || '';
}

function clearMsgs() {
  for (const id of ['lg-password-msg', 'lg-wechat-msg', 'lg-phone-msg']) msg(id, '');
}

function showToast(text) {
  const el = document.getElementById('toast');
  if (!el || !text) return;
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
}

function readEmail() {
  return ($('lg-email')?.value || '').trim();
}

function readPhone() {
  return ($('lg-phone')?.value || '').trim();
}

function refreshButtons() {
  if (!$('lg-password-submit')) return;
  $('lg-password-submit').disabled = busy;
  $('lg-email-send').disabled = busy || emailCooling;
  $('lg-phone-submit').disabled = busy;
  $('lg-phone-send').disabled = busy || phoneCooling;
  $('lg-wechat-btn').disabled = busy;
  $('lg-signout').disabled = busy;
  $('lg-mode-login').disabled = busy;
  $('lg-mode-signup').disabled = busy;
  $('lg-guest').disabled = false; // 任何时候都允许先以访客进入
}

function setBusy(on) {
  busy = !!on;
  refreshButtons();
}

function tickCooldowns() {
  const now = Date.now();
  const eLeft = Math.max(0, Math.ceil((emailCoolingAt - now) / 1000));
  const pLeft = Math.max(0, Math.ceil((phoneCoolingAt - now) / 1000));
  emailCooling = eLeft > 0;
  phoneCooling = pLeft > 0;
  if ($('lg-email-send')) $('lg-email-send').textContent = emailCooling ? `${eLeft}s 后重发` : '获取验证码';
  if ($('lg-phone-send')) $('lg-phone-send').textContent = phoneCooling ? `${pLeft}s 后重发` : '获取验证码';
  refreshButtons();
  if (!emailCooling && !phoneCooling && cooldownTimer) {
    clearInterval(cooldownTimer);
    cooldownTimer = 0;
  }
}

function startCooldown(kind) {
  const until = Date.now() + 60000;
  if (kind === 'email') emailCoolingAt = until;
  else phoneCoolingAt = until;
  tickCooldowns();
  if (!cooldownTimer) cooldownTimer = setInterval(tickCooldowns, 500);
}

function resetCooldowns() {
  emailCoolingAt = 0;
  phoneCoolingAt = 0;
  tickCooldowns();
}

function updateGuestButton(acc) {
  const btn = $('lg-guest');
  if (!btn) return;
  if (acc) btn.textContent = '返回主页';
  else {
    let guest = false;
    try { guest = sessionStorage.getItem(GUEST_KEY) === '1'; } catch { /* 无存储权限时按首次访客处理 */ }
    btn.textContent = guest ? '继续以访客身份进入' : '访客进入（暂不登录）';
  }
}

function updateAccountChip(acc) {
  const chip = document.getElementById('home-account');
  if (chip) {
    chip.textContent = acc ? `${acc.label} · 账号` : '访客 · 登录';
    chip.title = acc ? '查看当前账号 / 退出登录' : '登录或注册账号';
    chip.classList.toggle('online', !!acc);
  }
  const bar = $('lg-current');
  if (bar) {
    bar.hidden = !acc || !visible;
    if (acc && $('lg-current-name')) $('lg-current-name').textContent = acc.label;
  }
  updateGuestButton(acc);
}

function setTab(next) {
  if (!TABS.includes(next)) return;
  tab = next;
  for (const t of TABS) {
    const btn = $('lg-tab-' + t);
    const panel = $('lg-panel-' + t);
    if (!btn || !panel) continue;
    const on = t === next;
    btn.setAttribute('aria-selected', on ? 'true' : 'false');
    btn.tabIndex = on ? 0 : -1;
    btn.classList.toggle('active', on);
    panel.hidden = !on;
  }
}

function setMode(next) {
  mode = next === 'signup' ? 'signup' : 'login';
  const signup = mode === 'signup';
  const loginBtn = $('lg-mode-login');
  const signupBtn = $('lg-mode-signup');
  if (!loginBtn || !signupBtn) return;
  loginBtn.setAttribute('aria-pressed', String(!signup));
  signupBtn.setAttribute('aria-pressed', String(signup));
  loginBtn.classList.toggle('active', !signup);
  signupBtn.classList.toggle('active', signup);
  $('lg-code-row').hidden = !signup;
  $('lg-signup-hint').hidden = !signup;
  $('lg-password-submit').textContent = signup ? '注册并进入游戏' : '登录';
  $('lg-password').autocomplete = signup ? 'new-password' : 'current-password';
  $('lg-password').placeholder = signup ? '设置密码（至少 6 位）' : '输入密码';
  $('lg-email-code').value = '';
  msg('lg-password-msg', '');
}

function focusActive() {
  if (!visible) return;
  if (tab === 'wechat') {
    $('lg-wechat-btn')?.focus();
    return;
  }
  if (tab === 'phone') {
    $('lg-phone')?.focus();
    return;
  }
  const email = $('lg-email');
  const password = $('lg-password');
  if (email && password && email.value.trim()) password.focus();
  else email?.focus();
}

function showGate(focus = true) {
  const gate = $('login-gate');
  if (!gate) return;
  visible = true;
  gate.hidden = false;
  document.body.classList.add('login-open');
  updateAccountChip(currentAccount());
  refreshButtons();
  if (focus) requestAnimationFrame(focusActive);
}

function closeGate() {
  const gate = $('login-gate');
  visible = false;
  if (gate) gate.hidden = true;
  document.body.classList.remove('login-open');
}

function guardCloud(msgId) {
  if (cloudAvailable()) return true;
  msg(msgId, '账号登录仅在正式网站可用，当前环境请先以访客进入。');
  return false;
}

function finishLogin(acc, note = '') {
  seq++;
  emailPending = null;
  phonePending = null;
  try { sessionStorage.removeItem(GUEST_KEY); } catch { /* 忽略存储异常 */ }
  clearMsgs();
  if ($('lg-phone-err')) $('lg-phone-err').textContent = '';
  setStatus('');
  setBusy(false);
  updateAccountChip(acc);
  closeGate();
  if (note) showToast(note);
}

function enterGuest() {
  seq++;
  const acc = currentAccount();
  clearMsgs();
  if ($('lg-phone-err')) $('lg-phone-err').textContent = '';
  setStatus('');
  setBusy(false);
  if (!acc) {
    try { sessionStorage.setItem(GUEST_KEY, '1'); } catch { /* 忽略存储异常 */ }
  }
  updateGuestButton(acc);
  closeGate();
}

async function submitPassword(event) {
  event?.preventDefault();
  if (busy) return;
  const email = readEmail();
  const password = $('lg-password').value;
  msg('lg-password-msg', '');
  if (!EMAIL_RE.test(email)) {
    msg('lg-password-msg', '请输入正确的邮箱地址，例如 name@example.com。');
    $('lg-email').focus();
    return;
  }
  if (mode === 'login') {
    if (!password) {
      msg('lg-password-msg', '请输入密码。');
      $('lg-password').focus();
      return;
    }
    if (!guardCloud('lg-password-msg')) return;
    const my = seq;
    setBusy(true);
    try {
      const acc = await signInWithPassword(email, password);
      if (my !== seq) return;
      finishLogin(acc, '登录成功');
    } catch (err) {
      if (my !== seq) return;
      msg('lg-password-msg', friendlyAuthError(err, 'password'));
    } finally {
      if (my === seq) setBusy(false);
    }
    return;
  }
  if (password.length < 6) {
    msg('lg-password-msg', '请设置至少 6 位密码。');
    $('lg-password').focus();
    return;
  }
  if (password.length > 72) {
    msg('lg-password-msg', '密码不能超过 72 位。');
    $('lg-password').focus();
    return;
  }
  if (!emailPending || emailPending.email !== email) {
    msg('lg-password-msg', '请先为当前邮箱获取验证码。');
    return;
  }
  if (emailPending.isExistingUser) {
    setMode('login');
    msg('lg-password-msg', '请直接使用密码登录；如果忘记密码，可改用手机验证码或微信登录。');
    $('lg-password').focus();
    return;
  }
  const code = $('lg-email-code').value.trim();
  if (!/^\S{4,8}$/.test(code)) {
    msg('lg-password-msg', '请输入邮箱收到的验证码。');
    $('lg-email-code').focus();
    return;
  }
  if (!guardCloud('lg-password-msg')) return;
  const my = seq;
  setBusy(true);
  try {
    const pending = emailPending;
    const acc = await verifyEmailSignup(pending, code, password);
    if (my !== seq) return;
    finishLogin(acc, '注册成功，已登录');
  } catch (err) {
    if (my !== seq) return;
    msg('lg-password-msg', friendlyAuthError(err, 'signup'));
  } finally {
    if (my === seq) setBusy(false);
  }
}

async function requestEmailCode() {
  if (busy || emailCooling) return;
  const email = readEmail();
  msg('lg-password-msg', '');
  if (!EMAIL_RE.test(email)) {
    msg('lg-password-msg', '请输入正确的邮箱地址后再获取验证码。');
    $('lg-email').focus();
    return;
  }
  if (!guardCloud('lg-password-msg')) return;
  const my = seq;
  setBusy(true);
  try {
    const pending = await sendEmailCode(email);
    if (my !== seq) return;
    emailPending = pending;
    startCooldown('email');
    msg('lg-password-msg', '验证码已发送到邮箱，请查收并在下方输入。', 'ok');
  } catch (err) {
    if (my !== seq) return;
    msg('lg-password-msg', friendlyAuthError(err, 'code'));
  } finally {
    if (my === seq) setBusy(false);
  }
}

async function requestPhoneCode() {
  if (busy || phoneCooling) return;
  const phone = readPhone();
  msg('lg-phone-msg', '');
  $('lg-phone-err').textContent = '';
  if (!PHONE_RE.test(phone)) {
    $('lg-phone-err').textContent = '请输入正确的 11 位手机号';
    $('lg-phone').focus();
    return;
  }
  if (!guardCloud('lg-phone-msg')) return;
  const my = seq;
  setBusy(true);
  try {
    const pending = await sendPhoneCode(phone);
    if (my !== seq) return;
    phonePending = pending;
    startCooldown('phone');
    msg('lg-phone-msg', '验证码已发送，请在本页输入。', 'ok');
  } catch (err) {
    if (my !== seq) return;
    msg('lg-phone-msg', friendlyAuthError(err, 'code'));
  } finally {
    if (my === seq) setBusy(false);
  }
}

async function submitPhone(event) {
  event?.preventDefault();
  if (busy) return;
  const phone = readPhone();
  msg('lg-phone-msg', '');
  if (!PHONE_RE.test(phone)) {
    $('lg-phone-err').textContent = '请输入正确的 11 位手机号';
    $('lg-phone').focus();
    return;
  }
  $('lg-phone-err').textContent = '';
  if (!phonePending || phonePending.phone !== phone) {
    msg('lg-phone-msg', '请先为当前手机号获取验证码。');
    return;
  }
  const code = $('lg-phone-code').value.trim();
  if (!/^\S{4,8}$/.test(code)) {
    msg('lg-phone-msg', '请输入短信收到的验证码。');
    $('lg-phone-code').focus();
    return;
  }
  if (!guardCloud('lg-phone-msg')) return;
  const my = seq;
  setBusy(true);
  try {
    const pending = phonePending;
    const acc = await verifyPhoneCode(pending, code);
    if (my !== seq) return;
    phonePending = null;
    finishLogin(acc, '登录成功');
  } catch (err) {
    if (my !== seq) return;
    msg('lg-phone-msg', friendlyAuthError(err, 'code'));
  } finally {
    if (my === seq) setBusy(false);
  }
}

async function goWechat() {
  if (busy) return;
  msg('lg-wechat-msg', '');
  if (!guardCloud('lg-wechat-msg')) return;
  setBusy(true);
  setStatus('正在前往微信授权页面…');
  try {
    const url = await startWechatLogin();
    location.assign(url);
  } catch (err) {
    setBusy(false);
    setStatus('');
    msg('lg-wechat-msg', friendlyAuthError(err, 'oauth'));
  }
}

async function doSignOut() {
  if (busy) return;
  if (!cloudAvailable()) {
    setStatus('账号登录仅在正式网站可用。');
    return;
  }
  const my = seq;
  setBusy(true);
  setStatus('正在退出登录…');
  try {
    await signOut();
    if (my !== seq) return;
    try { sessionStorage.removeItem(GUEST_KEY); } catch { /* 忽略存储异常 */ }
    emailPending = null;
    phonePending = null;
    $('lg-password').value = '';
    $('lg-email-code').value = '';
    $('lg-phone-code').value = '';
    $('lg-phone').value = '';
    setTab('password');
    setMode('login');
    resetCooldowns();
    updateAccountChip(null);
    setBusy(false);
    setStatus('已退出登录，可重新登录或访客进入。');
    showToast('已退出登录');
    focusActive();
  } catch (err) {
    if (my !== seq) return;
    setBusy(false);
    setStatus(friendlyAuthError(err, 'logout'));
  }
}

function openGate() {
  if (!document.getElementById('login-gate')) return;
  if (visible) {
    focusActive();
    return;
  }
  seq++;
  clearMsgs();
  if ($('lg-phone-err')) $('lg-phone-err').textContent = '';
  setStatus('');
  setBusy(false);
  showGate(true);
}

let initialized = false;
async function boot() {
  const gate = $('login-gate');
  if (!gate || initialized) return;
  initialized = true;
  const my = ++seq;

  let guest = false;
  try { guest = sessionStorage.getItem(GUEST_KEY) === '1'; } catch { /* 忽略存储异常 */ }

  // 非正式域名（本机 / 预览）：不请求云端，提示可用访客进入
  if (!cloudAvailable()) {
    $('lg-env-note').hidden = false;
    if (guest) {
      closeGate();
      updateGuestButton(null);
      return;
    }
    showGate();
    return;
  }

  const params = new URLSearchParams(location.search);
  const oauthCallback = params.get('provider') === 'wechat' || params.has('code') || params.has('state') || params.has('error');
  if (oauthCallback) {
    showGate(false);
    setBusy(true);
    setStatus('正在完成微信登录…');
    try {
      const acc = await completeWechatLogin();
      if (my !== seq) return;
      if (acc) {
        finishLogin(acc, '微信登录成功');
        return;
      }
      setBusy(false);
      setTab('wechat');
      setStatus('');
      msg('lg-wechat-msg', '微信授权未完成，请重新点击按钮扫码登录。');
    } catch (err) {
      if (my !== seq) return;
      setBusy(false);
      setTab('wechat');
      setStatus('');
      msg('lg-wechat-msg', friendlyAuthError(err, 'oauth'));
    }
    return;
  }

  if (guest) {
    closeGate();
    updateGuestButton(null);
    return;
  }

  showGate(false);
  setBusy(true);
  setStatus('正在检查登录状态…');
  try {
    const loaded = await waitForSdk();
    if (my !== seq) return;
    if (!loaded) throw { userMessage: '云服务组件未加载，请检查网络后刷新页面重试。' };
    const acc = await refreshAuth();
    if (my !== seq) return;
    setBusy(false);
    if (acc) {
      setStatus('已恢复登录状态');
      finishLogin(acc);
    } else {
      setStatus('');
    }
  } catch (err) {
    if (my !== seq) return;
    setBusy(false);
    setStatus('');
    msg('lg-password-msg', friendlyAuthError(err, 'login'));
  }
}

function bind() {
  const gate = $('login-gate');
  if (!gate) return;

  for (const t of TABS) {
    const btn = $('lg-tab-' + t);
    if (!btn) continue;
    btn.addEventListener('click', () => {
      setTab(t);
      if (visible) focusActive();
    });
    btn.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      const idx = TABS.indexOf(tab);
      const step = e.key === 'ArrowRight' ? 1 : -1;
      const next = TABS[(idx + step + TABS.length) % TABS.length];
      setTab(next);
      $('lg-tab-' + next)?.focus();
    });
  }

  $('lg-mode-login').addEventListener('click', () => {
    if (busy) return;
    setMode('login');
    $('lg-email').focus();
  });
  $('lg-mode-signup').addEventListener('click', () => {
    if (busy) return;
    setMode('signup');
    $('lg-email').focus();
  });

  $('lg-password-form').addEventListener('submit', submitPassword);
  $('lg-phone-form').addEventListener('submit', submitPhone);
  $('lg-email-send').addEventListener('click', requestEmailCode);
  $('lg-phone-send').addEventListener('click', requestPhoneCode);
  $('lg-wechat-btn').addEventListener('click', goWechat);
  $('lg-guest').addEventListener('click', enterGuest);
  $('lg-signout').addEventListener('click', doSignOut);
  document.getElementById('home-account')?.addEventListener('click', () => openGate());

  $('lg-email').addEventListener('input', () => msg('lg-password-msg', ''));
  $('lg-password').addEventListener('input', () => msg('lg-password-msg', ''));
  $('lg-email-code').addEventListener('input', () => msg('lg-password-msg', ''));
  $('lg-phone').addEventListener('input', () => {
    $('lg-phone-err').textContent = '';
    msg('lg-phone-msg', '');
  });
  $('lg-phone-code').addEventListener('input', () => msg('lg-phone-msg', ''));

  // 登录界面打开时拦截落在界面外的键盘事件，避免触发游戏快捷键
  for (const type of ['keydown', 'keyup']) {
    window.addEventListener(type, (e) => {
      if (!visible) return;
      if (e.target instanceof Node && gate.contains(e.target)) return;
      e.stopImmediatePropagation();
      e.preventDefault();
    }, true);
  }

  // 界面内的按键不冒泡给游戏输入（避免按钮空格 / 回车被当成跳跃键，或输入时误触快捷键）
  for (const type of ['keydown', 'keyup', 'keypress']) {
    gate.addEventListener(type, (e) => e.stopPropagation());
  }

  // 焦点限制在登录卡片内
  gate.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab') return;
    const focusables = [...gate.querySelectorAll('button:not([disabled]), input:not([disabled])')]
      .filter((el) => !el.closest('[hidden]') && el.getClientRects().length > 0);
    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  });

  onAuthChange((acc) => updateAccountChip(acc));
  updateAccountChip(currentAccount());
  setTab('password');
  setMode('login');
  refreshButtons();
}

if (typeof document !== 'undefined' && document.getElementById('login-gate')) {
  bind();
  boot();
}

export const loginGate = {
  open: openGate,
  close: closeGate,
  isOpen: () => visible,
  boot,
  focus: focusActive,
};
