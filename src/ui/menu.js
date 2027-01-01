// ESC 菜单面板：左侧「设置」「按键」「武器库」三个选项；打开时对局暂停
import { ACTIONS, DEFAULT_BINDINGS, cloneBindings, keyLabel, saveBindings } from '../core/input.js';
import { WEAPONS } from '../game/weapons.js';
import { getBotSkill } from '../game/bot.js';
import { createGunArt, weaponKind, weaponStatRows, cardMeta } from './weaponcards.js';

/**
 * @param {object} o
 * @param {Input} o.input
 * @param {object} o.settings  可被原地修改的设置对象
 * @param {object} o.defaults  默认设置
 * @param {(s:object, reset?:boolean)=>void} o.onSettingsChange 设置改动后回调（应用+保存）
 * @param {(which:'master'|'game'|'ui')=>void} [o.onSliderPreview] 调节音量滑块时的试听音（传入对应通道）
 * @param {object} o.palette   角色配色（武器库贴图用）
 * @param {()=>number} o.getEquipped 当前装备的武器下标（武器库标「已装备」）
 * @param {()=>void} [o.onHome] 点击「返回主页」
 */
export function createMenu({ input, settings, defaults, onSettingsChange, onSliderPreview, palette, getEquipped, onHome }) {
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
    sound: document.getElementById('set-game-volume'),
    soundVal: document.getElementById('set-game-volume-val'),
    uiSound: document.getElementById('set-ui-volume'),
    uiSoundVal: document.getElementById('set-ui-volume-val'),
    volume: document.getElementById('set-volume'),
    volumeVal: document.getElementById('set-volume-val'),
    botGroup: document.getElementById('set-bot'),
    botDesc: document.getElementById('set-bot-desc'),
    resetSettings: document.getElementById('reset-settings'),
    keyList: document.getElementById('key-list'),
    resetKeys: document.getElementById('reset-keys'),
    armoryGrid: document.getElementById('armory-grid'),
    armoryCount: document.getElementById('armory-count'),
    armoryTip: document.getElementById('armory-tip'),
    close: document.getElementById('menu-close'),
    home: document.getElementById('menu-home'),
  };

  let open = false;
  let capturing = null; // 正在等待新按键的 action id

  // ---------- 标签页 ----------
  function setTab(id) {
    tabs.forEach((t) => t.classList.toggle('active', t.dataset.tab === id));
    pages.forEach((p) => { p.hidden = p.dataset.page !== id; });
    hideTip();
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
    // 三路音量滑块：总音量 / 游戏音效 / 提示音效（均为百分比）
    const volumePct = Math.round((settings.volume ?? 0.7) * 100);
    el.volume.value = String(volumePct);
    el.volumeVal.textContent = `${volumePct}%`;
    const gamePct = Math.round((settings.gameVolume ?? 1) * 100);
    el.sound.value = String(gamePct);
    el.soundVal.textContent = `${gamePct}%`;
    const uiPct = Math.round((settings.uiVolume ?? 1) * 100);
    el.uiSound.value = String(uiPct);
    el.uiSoundVal.textContent = `${uiPct}%`;
    // 人机实力档位
    const sk = getBotSkill(settings.botSkill);
    if (el.botDesc) el.botDesc.textContent = sk.desc;
    if (el.botGroup) {
      for (const b of el.botGroup.querySelectorAll('.seg-btn')) {
        const on = b.dataset.bot === sk.id;
        b.classList.toggle('active', on);
        b.setAttribute('aria-checked', String(on));
      }
    }
  }

  if (el.botGroup) {
    el.botGroup.addEventListener('click', (e) => {
      const b = e.target.closest('.seg-btn');
      if (!b) return;
      settings.botSkill = b.dataset.bot;
      renderSettings();
      onSettingsChange(settings);
    });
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
  // 音量滑块：拖动时先应用新音量，再按所在通道播放刻度试听音（总音量走当前未静音的通道）
  const previewSlider = (which) => {
    if (onSliderPreview) onSliderPreview(which);
  };
  el.volume.addEventListener('input', () => {
    settings.volume = Number(el.volume.value) / 100;
    el.volumeVal.textContent = `${Math.round(settings.volume * 100)}%`;
    onSettingsChange(settings);
    previewSlider('master');
  });
  el.sound.addEventListener('input', () => {
    settings.gameVolume = Number(el.sound.value) / 100;
    el.soundVal.textContent = `${Math.round(settings.gameVolume * 100)}%`;
    onSettingsChange(settings);
    previewSlider('game');
  });
  el.uiSound.addEventListener('input', () => {
    settings.uiVolume = Number(el.uiSound.value) / 100;
    el.uiSoundVal.textContent = `${Math.round(settings.uiVolume * 100)}%`;
    onSettingsChange(settings);
    previewSlider('ui');
  });
  el.resetSettings.addEventListener('click', () => {
    Object.assign(settings, defaults);
    renderSettings();
    onSettingsChange(settings, true);
  });
  // 创建时就把当前设置同步到控件，保证打开菜单前 DOM 里的滑块 / 开关也是最新值
  renderSettings();

  // ---------- 武器库 ----------
  // 与阵亡选枪面板同一套卡片总览全部武器（主 / 副两组），详细信息只在鼠标悬停（或键盘聚焦）时以浮层显示
  const armoryTiles = []; // 按 WEAPONS 下标一一对应
  let tipIndex = -1;

  function equippedList() {
    const cur = getEquipped ? getEquipped() : [];
    return Array.isArray(cur) ? cur : [cur];
  }

  function fillTip(w) {
    const tip = el.armoryTip;
    if (!tip) return;
    tip.innerHTML = '';
    tip.style.setProperty('--wc', w.color);
    const head = document.createElement('div');
    head.className = 'armory-tip-head';
    const dot = document.createElement('i');
    dot.className = 'armory-tip-dot';
    const name = document.createElement('h3');
    name.textContent = w.name;
    const kind = document.createElement('span');
    kind.className = 'armory-tip-kind';
    kind.textContent = weaponKind(w);
    const eq = document.createElement('span');
    eq.className = 'armory-tip-eq';
    eq.textContent = '已装备';
    head.append(dot, name, kind, eq);

    const desc = document.createElement('p');
    desc.className = 'armory-tip-desc';
    desc.textContent = w.desc || '';

    const stats = document.createElement('div');
    stats.className = 'armory-tip-stats';
    for (const row of weaponStatRows(w)) {
      const item = document.createElement('div');
      if (row.hot) item.className = 'hot';
      const label = document.createElement('span');
      label.textContent = row.label;
      const val = document.createElement('b');
      val.textContent = row.value;
      item.append(label, val);
      stats.appendChild(item);
    }
    tip.append(head, desc, stats);
    tip.classList.toggle('equipped', equippedList().includes(WEAPONS.indexOf(w)));
  }

  // 浮层贴着被悬停的卡片显示（优先卡片右侧，放不下换左侧），不跟随鼠标抖动
  function placeTip(card) {
    const tip = el.armoryTip;
    if (!tip || tip.hidden || !card) return;
    const pad = 10;
    const gap = 12;
    const cr = card.getBoundingClientRect();
    const tw = tip.offsetWidth;
    const th = tip.offsetHeight;
    let x = cr.right + gap;
    if (x + tw > window.innerWidth - pad) x = cr.left - tw - gap;
    if (x < pad) x = pad;
    let y = cr.top - 6;
    if (y + th > window.innerHeight - pad) y = window.innerHeight - th - pad;
    y = Math.max(pad, y);
    tip.style.left = `${Math.round(x)}px`;
    tip.style.top = `${Math.round(y)}px`;
  }

  function showTip(index, card) {
    const tip = el.armoryTip;
    const w = WEAPONS[index];
    if (!tip || !w) return;
    tipIndex = index;
    fillTip(w);
    tip.hidden = false;
    placeTip(card);
  }

  function hideTip() {
    tipIndex = -1;
    if (el.armoryTip) el.armoryTip.hidden = true;
  }

  function buildArmory() {
    el.armoryGrid.innerHTML = '';
    armoryTiles.length = 0;
    hideTip();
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
      note.textContent = `${g.note} · 存活时按 Q 在主 / 副武器间互换；鼠标停在卡片上查看详细数据`;
      title.appendChild(note);
      const grid = document.createElement('div');
      grid.className = 'dp-grid';

      for (const { w, i } of items) {
        // 卡片外观复用阵亡选枪面板的 .dp-card（名称 + 贴图 + 两行小字），不可点击，只作总览
        const card = document.createElement('div');
        card.className = 'dp-card armory-tile';
        card.dataset.index = String(i);
        card.dataset.slot = g.slot;
        card.tabIndex = 0;
        card.style.setProperty('--wc', w.color);

        const tag = document.createElement('span');
        tag.className = 'dp-tag';
        tag.textContent = '已装备';
        const nameEl = document.createElement('span');
        nameEl.className = 'dp-name';
        nameEl.textContent = w.name;
        const meta = document.createElement('span');
        meta.className = 'dp-meta';
        meta.textContent = cardMeta(w);

        card.append(tag, createGunArt(w.id, palette, w.color, 150, 54), nameEl, meta);
        card.addEventListener('mouseenter', () => showTip(i, card));
        card.addEventListener('mouseleave', hideTip);
        card.addEventListener('focus', () => showTip(i, card));
        card.addEventListener('blur', hideTip);
        grid.appendChild(card);
        armoryTiles[i] = card;
      }
      sec.append(title, grid);
      el.armoryGrid.appendChild(sec);
    }
    if (el.armoryCount) el.armoryCount.textContent = String(WEAPONS.length);
  }

  // 武器库页面滚动时让浮层跟着卡片走
  const armoryPage = root.querySelector('.menu-page[data-page="armory"]');
  if (armoryPage) {
    armoryPage.addEventListener(
      'scroll',
      () => {
        if (tipIndex >= 0 && el.armoryTip && !el.armoryTip.hidden) placeTip(armoryTiles[tipIndex]);
      },
      { passive: true },
    );
  }

  // 刷新「已装备」标记（打开菜单、切枪后都会同步）：getEquipped 可返回单个下标或下标数组（主 + 副武器）
  function refreshArmory() {
    const list = equippedList();
    armoryTiles.forEach((c, i) => c.classList.toggle('equipped', list.includes(i)));
    if (tipIndex >= 0 && el.armoryTip && !el.armoryTip.hidden) fillTip(WEAPONS[tipIndex]);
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
    hideTip();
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
