// ESC 菜单面板：左侧「设置」「按键」两个选项；打开时对局暂停
import { ACTIONS, DEFAULT_BINDINGS, cloneBindings, keyLabel, saveBindings } from '../core/input.js';

/**
 * @param {object} o
 * @param {Input} o.input
 * @param {object} o.settings  可被原地修改的设置对象
 * @param {object} o.defaults  默认设置
 * @param {(s:object, reset?:boolean)=>void} o.onSettingsChange 设置改动后回调（应用+保存）
 */
export function createMenu({ input, settings, defaults, onSettingsChange }) {
  const root = document.getElementById('menu');
  const tabs = [...root.querySelectorAll('.menu-tab')];
  const pages = [...root.querySelectorAll('.menu-page')];

  const el = {
    look: document.getElementById('set-look'),
    lookVal: document.getElementById('set-look-val'),
    follow: document.getElementById('set-follow'),
    followVal: document.getElementById('set-follow-val'),
    autoReload: document.getElementById('set-autoreload'),
    vignette: document.getElementById('set-vignette'),
    resetSettings: document.getElementById('reset-settings'),
    keyList: document.getElementById('key-list'),
    resetKeys: document.getElementById('reset-keys'),
    close: document.getElementById('menu-close'),
  };

  let open = false;
  let capturing = null; // 正在等待新按键的 action id

  // ---------- 标签页 ----------
  function setTab(id) {
    tabs.forEach((t) => t.classList.toggle('active', t.dataset.tab === id));
    pages.forEach((p) => { p.hidden = p.dataset.page !== id; });
  }
  tabs.forEach((t) => t.addEventListener('click', () => setTab(t.dataset.tab)));

  // ---------- 设置 ----------
  function renderSettings() {
    el.look.value = String(Math.round(settings.lookFactor * 100));
    el.lookVal.textContent = `${Math.round(settings.lookFactor * 100)}%`;
    el.follow.value = String(Math.round(settings.followRate));
    el.followVal.textContent = `${Math.round(settings.followRate)}`;
    el.autoReload.checked = !!settings.autoReload;
    el.vignette.checked = !!settings.vignette;
  }

  el.look.addEventListener('input', () => {
    settings.lookFactor = Number(el.look.value) / 100;
    el.lookVal.textContent = `${Math.round(settings.lookFactor * 100)}%`;
    onSettingsChange(settings);
  });
  el.follow.addEventListener('input', () => {
    settings.followRate = Number(el.follow.value);
    el.followVal.textContent = `${Math.round(settings.followRate)}`;
    onSettingsChange(settings);
  });
  el.autoReload.addEventListener('change', () => {
    settings.autoReload = el.autoReload.checked;
    onSettingsChange(settings);
  });
  el.vignette.addEventListener('change', () => {
    settings.vignette = el.vignette.checked;
    onSettingsChange(settings);
  });
  el.resetSettings.addEventListener('click', () => {
    Object.assign(settings, defaults);
    renderSettings();
    onSettingsChange(settings, true);
  });

  // ---------- 按键 ----------
  function buildKeyList() {
    el.keyList.innerHTML = '';
    for (const a of ACTIONS) {
      const row = document.createElement('div');
      row.className = 'key-row';

      const name = document.createElement('span');
      name.className = 'action';
      name.textContent = a.label;

      const codes = document.createElement('div');
      codes.className = 'key-codes';
      for (const code of input.bindings[a.id] || []) {
        const k = document.createElement('kbd');
        k.textContent = keyLabel(code);
        codes.appendChild(k);
      }

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'key-edit' + (capturing === a.id ? ' capturing' : '');
      btn.textContent = capturing === a.id ? '按下新键…' : '修改';
      if (capturing === a.id) {
        btn.title = '再点一次或按 Esc 取消';
      }
      btn.addEventListener('click', () => startCapture(a.id));

      row.append(name, codes, btn);
      el.keyList.appendChild(row);
    }
  }

  function cancelCapture() {
    if (!capturing) return;
    capturing = null;
    input.endCapture();
    buildKeyList();
  }

  function startCapture(id) {
    if (capturing === id) {
      // 再点一次：取消捕获
      cancelCapture();
      return;
    }
    if (capturing) cancelCapture();
    capturing = id;
    buildKeyList();
    input.beginCapture((code) => {
      capturing = null;
      if (code !== 'Escape') {
        const b = input.bindings;
        // 同一按键从其他动作里移除（每个动作至少保留一个键）
        for (const a of ACTIONS) {
          if (a.id === id) continue;
          const next = (b[a.id] || []).filter((c) => c !== code);
          b[a.id] = next.length > 0 ? next : [DEFAULT_BINDINGS[a.id][0]];
        }
        // 替换该动作的主键，保留其余备用键
        const rest = (b[id] || []).slice(1).filter((c) => c !== code);
        b[id] = [code, ...rest];
        saveBindings(b);
        input.setBindings(b);
      }
      buildKeyList();
    });
  }

  el.resetKeys.addEventListener('click', () => {
    cancelCapture();
    const b = cloneBindings(DEFAULT_BINDINGS);
    saveBindings(b);
    input.setBindings(b);
    buildKeyList();
  });

  // ---------- 开关 ----------
  function show() {
    open = true;
    root.hidden = false;
    document.body.classList.add('menu-open');
    input.clearKeys();
    renderSettings();
    buildKeyList();
    el.close.focus({ preventScroll: true });
  }

  function hide() {
    open = false;
    cancelCapture();
    root.hidden = true;
    document.body.classList.remove('menu-open');
    input.clearKeys();
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  }

  function toggle() {
    if (open) hide();
    else show();
  }

  el.close.addEventListener('click', hide);

  return {
    toggle,
    open: () => open,
    setTab,
    refresh() {
      renderSettings();
      buildKeyList();
    },
  };
}
