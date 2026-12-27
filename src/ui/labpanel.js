// 单人训练修改器面板：F2 开关；增益开关 / 倍率滑杆 / 主副武器 / 预设，改动即写入 localStorage
import { WEAPONS } from '../game/weapons.js';
import {
  lab as offline, saveLab, LAB_SWITCHES, LAB_SLIDERS, LAB_PRESETS, LAB_DEFAULTS,
} from '../game/lab.js';

/**
 * @param {object} o
 * @param {object} o.game  主入口暴露的调试句柄（含 mode / netMode / local / match / startGame / loadout / toast / menu / readme / input）
 */
export function installLabPanel(game) {
  const $ = (id) => document.getElementById(id);
  let lab = offline;
  const panel = $('lab');
  const launch = $('lab-launch');
  const main = $('lab-main');
  const side = $('lab-side');
  const switchesEl = $('lab-switches');
  const tuneEl = $('lab-tune');
  const presetsEl = $('lab-presets');
  const botRow = $('lab-bot-row');

  if (!panel) return { open: () => false, close() {}, isOpen: () => false };

  // 武器下拉：主 / 副武器两组
  WEAPONS.forEach((w, i) => {
    const opt = new Option(w.name, String(i));
    (w.slot === 'primary' ? main : side).add(opt);
  });

  // 人机固定武器下拉：随机（默认）+ 对应槽位的武器
  for (const [id, key, slot, randomName] of [
    ['lab-bot-main', 'botPrimary', 'primary', '随机主武器'],
    ['lab-bot-side', 'botSecondary', 'secondary', '随机副武器'],
  ]) {
    const el = $(id);
    if (!el) continue;
    el.add(new Option(randomName, '-1'));
    WEAPONS.forEach((w, i) => {
      if (w.slot === slot) el.add(new Option(w.name, String(i)));
    });
    el.onchange = () => {
      lab[key] = Number(el.value);
      sync();
    };
  }

  // 增益开关
  for (const [id, title, desc] of LAB_SWITCHES) {
    const b = document.createElement('button');
    b.type = 'button';
    b.id = `lab-${id}`;
    b.setAttribute('role', 'switch');
    b.innerHTML = `<span><strong>${title}</strong><small>${desc}</small></span><i></i>`;
    b.onclick = () => {
      lab[id] = !lab[id];
      sync();
    };
    switchesEl.appendChild(b);
  }

  // 倍率滑杆
  for (const [id, title, min, max, step] of LAB_SLIDERS) {
    const l = document.createElement('label');
    l.innerHTML = `<span>${title}</span><output id="lab-v-${id}"></output><input type="range" id="lab-${id}" min="${min}" max="${max}" step="${step}" />`;
    l.lastChild.oninput = (e) => {
      lab[id] = Number(e.target.value);
      sync();
    };
    tuneEl.appendChild(l);
  }

  // 预设：保留人机固定武器选择
  for (const [name, values] of LAB_PRESETS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = name;
    b.onclick = () => {
      const botPick = { botPrimary: lab.botPrimary, botSecondary: lab.botSecondary };
      Object.assign(lab, LAB_DEFAULTS, values, botPick);
      sync();
    };
    presetsEl.appendChild(b);
  }

  function sync() {
    for (const [id] of LAB_SWITCHES) $(`lab-${id}`).setAttribute('aria-checked', String(!!lab[id]));
    for (const [id, , min, max] of LAB_SLIDERS) {
      const r = $(`lab-${id}`);
      if (!r) continue;
      r.value = lab[id];
      r.style.setProperty('--pct', `${((lab[id] - min) * 100) / (max - min)}%`);
      $(`lab-v-${id}`).value = `${lab[id]}×`;
    }
    const botMain = $('lab-bot-main');
    const botSide = $('lab-bot-side');
    if (botMain) botMain.value = String(lab.botPrimary ?? -1);
    if (botSide) botSide.value = String(lab.botSecondary ?? -1);
    if (game.netMode) lab.target = false;
    const count = Object.keys(LAB_DEFAULTS).filter(k => lab[k] !== LAB_DEFAULTS[k]).length;
    const state = count ? `已启用 ${count} 项` : '原始参数';
    const summary = $('lab-summary');
    if (summary) summary.textContent = `${state} · F2 调整生命、弹药、武器与倍率`;
    $('lab-count').textContent = state;
    $('lab-on').textContent = count ? ` · ${count}` : '';
    presetsEl.querySelectorAll('button').forEach((b, i) => {
      const preset = { ...LAB_DEFAULTS, ...LAB_PRESETS[i][1] };
      b.setAttribute('aria-pressed', String(Object.keys(LAB_DEFAULTS).every((k) => preset[k] === lab[k])));
    });
    if (lab === offline) saveLab();
  }

  function open() {
    if (game.mode !== 'play' || game.menu.open() || game.readme?.isOpen() || panel.open) return;
    const online = game.netMode;
    if (online && !game.net.you?.host) return game.toast('只有房主可以配置全员修改器');
    if (online && (game.chat.isOpen() || game.host.isOpen() || game.pickerOpen)) return;
    lab = online ? { ...LAB_DEFAULTS, ...game.match.roomLab } : offline;
    $('lab-target').style.display = online ? 'none' : '';
    if (botRow) botRow.style.display = online ? 'none' : '';
    $('lab-title').textContent = online ? '全员修改器' : '单人修改器';
    $('lab-note').textContent = online ? '影响所有玩家 · F2 取消' : '自动保存 · F2 收起';
    sync();
    game.input.clearKeys();
    const p = game.local;
    const saved = game.loadout.saved();
    for (const [el, k] of [[main, 'primary'], [side, 'secondary']]) {
      el.querySelector('option[value="-1"]')?.remove();
      if (online) el.add(new Option('自由选择', '-1'), 0);
      el.value = String(online ? lab[k] ?? -1 : p ? p.slots[k].weapon : WEAPONS.findIndex((w) => w.id === saved[k]));
      el.onchange = online ? null : () => equip(Number(el.value));
    }
    $('lab-play').textContent = online ? '应用到全员' : '继续对局';
    $('lab-phase').textContent = online ? '房主配置 · 对局不暂停' : '单人练习';
    panel.showModal();
  }

  function close() {
    panel.close();
    if (lab !== offline) {
      lab = offline;
      $('lab-on').textContent = '';
    }
    game.input.clearKeys();
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  }

  // 在面板里换主 / 副武器：局内直接切枪，未开局则写入上次使用记录
  function equip(index) {
    if (game.netMode || !WEAPONS[index]) return;
    if (game.local) {
      if (game.loadout.select(index)) {
        // select 在单机下已保存
      }
    } else {
      const v = game.loadout.saved();
      const w = WEAPONS[index];
      v[w.slot] = w.id;
      try { localStorage.setItem('ninja.loadout.v1', JSON.stringify(v)); } catch { /* 忽略 */ }
    }
  }

  $('lab-reset').onclick = () => {
    if (game.netMode) main.value = side.value = '-1';
    const botPick = { botPrimary: lab.botPrimary, botSecondary: lab.botSecondary };
    Object.assign(lab, LAB_DEFAULTS, botPick);
    sync();
  };
  $('lab-close').onclick = close;
  $('lab-play').onclick = () => {
    if (game.netMode) {
      if (!game.net.you?.host) return close();
      const rules = { ...lab, target:false, primary:Number(main.value), secondary:Number(side.value) };
      if (!game.net.sendHost('rules', { rules })) return game.toast('发送失败，请检查连接');
    }
    close();
    if (game.mode === 'home') $('home-play').click();
  };
  panel.oncancel = (e) => { e.preventDefault(); close(); };
  panel.onclick = (e) => { if (e.target === panel) close(); };
  launch.onclick = open;

  window.addEventListener('keydown', (e) => {
    if (e.code === 'F2' && !e.altKey && !e.ctrlKey && !e.metaKey) {
      if (game.mode !== 'play' || game.menu.open() || (game.readme && game.readme.isOpen())) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) (panel.open ? close() : open());
    } else if (panel.open) {
      e.stopImmediatePropagation();
      if (e.code === 'Escape') { e.preventDefault(); close(); }
    }
  }, true);

  sync();

  return { open, close, isOpen: () => panel.open, sync };
}
