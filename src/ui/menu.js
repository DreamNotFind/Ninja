// ESC 菜单面板：左侧「设置」「按键」「武器库」三个选项；打开时对局暂停
import { ACTIONS, DEFAULT_BINDINGS, cloneBindings, keyLabel, saveBindings } from '../core/input.js';
import { WEAPONS } from '../game/weapons.js';
import { createGunArt, weaponKind, weaponStatRows } from './weaponcards.js';

/**
 * @param {object} o
 * @param {Input} o.input
 * @param {object} o.settings  可被原地修改的设置对象
 * @param {object} o.defaults  默认设置
 * @param {(s:object, reset?:boolean)=>void} o.onSettingsChange 设置改动后回调（应用+保存）
 * @param {object} o.palette   角色配色（武器库贴图用）
 * @param {()=>number} o.getEquipped 当前装备的武器下标（武器库标「已装备」）
 * @param {()=>void} [o.onHome] 点击「返回主页」
 */
export function createMenu({ input, settings, defaults, onSettingsChange, palette, getEquipped, onHome }) {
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
    armoryGrid: document.getElementById('armory-grid'),
    armoryCount: document.getElementById('armory-count'),
    close: document.getElementById('menu-close'),
    home: document.getElementById('menu-home'),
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

  // ---------- 武器库 ----------
  const armoryCards = [];

  function buildArmory() {
    el.armoryGrid.innerHTML = '';
    armoryCards.length = 0;
    const groups = [
      { slot: 'primary', title: '主武器', note: '按 1 切换' },
      { slot: 'secondary', title: '副武器', note: '按 2 切换' },
    ];
    for (const g of groups) {
      const items = [];
      WEAPONS.forEach((w, i) => {
        if ((w.slot || 'primary') === g.slot) items.push({ w, i });
      });
      const sec = document.createElement('section');
      sec.className = 'armory-group';
      sec.dataset.slot = g.slot;
      const title = document.createElement('h3');
      title.className = 'armory-group-title';
      title.textContent = `${g.title}（${items.length}）`;
      const note = document.createElement('small');
      note.textContent = `${g.note} · 存活时按 Q 在主 / 副武器间互换；阵亡后也可点击下方卡片更换`;
      title.appendChild(note);
      const grid = document.createElement('div');
      grid.className = 'armory-grid';

      for (const { w, i } of items) {
        const card = document.createElement('article');
        card.className = 'armory-card';
        card.style.setProperty('--wc', w.color);

        const art = document.createElement('div');
        art.className = 'armory-art';
        art.appendChild(createGunArt(w.id, palette, w.color, 240, 104));

        const head = document.createElement('div');
        head.className = 'armory-head';
        const nameEl = document.createElement('h3');
        nameEl.textContent = w.name;
        const kind = document.createElement('span');
        kind.className = 'armory-type';
        kind.textContent = weaponKind(w);
        const eq = document.createElement('span');
        eq.className = 'armory-eq';
        eq.textContent = '已装备';
        head.append(nameEl, kind, eq);

        const desc = document.createElement('p');
        desc.className = 'armory-desc';
        desc.textContent = w.desc || '';

        const stats = document.createElement('div');
        stats.className = 'armory-stats';
        for (const row of weaponStatRows(w)) {
          const item = document.createElement('div');
          item.title = row.hint || '';
          if (row.hot) item.className = 'hot';
          const label = document.createElement('span');
          label.textContent = row.label;
          const val = document.createElement('b');
          val.textContent = row.value;
          item.append(label, val);
          stats.appendChild(item);
        }

        card.append(art, head, desc, stats);
        card.addEventListener('click', () => card.blur());
        grid.appendChild(card);
        armoryCards.push(card);
      }
      sec.append(title, grid);
      el.armoryGrid.appendChild(sec);
    }
    if (el.armoryCount) el.armoryCount.textContent = String(WEAPONS.length);
  }

  // 刷新「已装备」标记（打开菜单、切枪后都会同步）：getEquipped 可返回单个下标或下标数组（主 + 副武器）
  function refreshArmory() {
    const cur = getEquipped ? getEquipped() : [];
    const list = Array.isArray(cur) ? cur : [cur];
    armoryCards.forEach((c, i) => c.classList.toggle('equipped', list.includes(i)));
  }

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
  function show(tabId) {
    if (tabId) setTab(tabId);
    open = true;
    root.hidden = false;
    document.body.classList.add('menu-open');
    input.clearKeys();
    renderSettings();
    buildKeyList();
    refreshArmory();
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
  if (el.home) {
    el.home.addEventListener('click', () => {
      hide();
      if (onHome) onHome();
    });
  }

  buildArmory();

  return {
    toggle,
    show,
    hide,
    open: () => open,
    setTab,
    refresh() {
      renderSettings();
      buildKeyList();
      refreshArmory();
    },
  };
}
