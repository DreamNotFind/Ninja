// 单人训练修改器面板：F2 开关；增益开关 / 倍率滑杆 / 主副武器 / 预设，改动即写入 localStorage
import { WEAPONS } from '../game/weapons.js';
import {
  lab, saveLab, LAB_SWITCHES, LAB_SLIDERS, LAB_PRESETS, LAB_DEFAULTS, labActiveCount,
} from '../game/lab.js';

/**
 * @param {object} o
 * @param {object} o.game  主入口暴露的调试句柄（含 mode / netMode / local / match / startGame / loadout / toast / menu / readme / input）
 */
export function installLabPanel(game) {
  const $ = (id) => document.getElementById(id);
  const panel = $('lab');
  const launch = $('lab-launch');
  const main = $('lab-main');
  const side = $('lab-side');
  const switchesEl = $('lab-switches');
  const tuneEl = $('lab-tune');
  const presetsEl = $('lab-presets');

  if (!panel) return { open: () => false, close() {}, isOpen: () => false };

  // 武器下拉：主 / 副武器两组
  WEAPONS.forEach((w, i) => {
    const opt = new Option(w.name, String(i));
    (w.slot === 'primary' ? main : side).add(opt);
  });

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

  // 预设
  for (const [name, values] of LAB_PRESETS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = name;
    b.onclick = () => {
      Object.assign(lab, LAB_DEFAULTS, values);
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
    const count = labActiveCount();
    const state = count ? `已启用 ${count} 项` : '原始参数';
    const summary = $('lab-summary');
    if (summary) summary.textContent = `${state} · F2 调整生命、弹药、武器与倍率`;
    $('lab-count').textContent = state;
    $('lab-on').textContent = count ? ` · ${count}` : '';
    presetsEl.querySelectorAll('button').forEach((b, i) => {
      const preset = { ...LAB_DEFAULTS, ...LAB_PRESETS[i][1] };
      b.setAttribute('aria-pressed', String(Object.keys(LAB_DEFAULTS).every((k) => preset[k] === lab[k])));
    });
    saveLab();
  }

  function open() {
    if (game.netMode || game.mode === 'editor' || game.menu.open() || (game.readme && game.readme.isOpen()) || panel.open) return;
    game.input.clearKeys();
    const p = game.local;
    const saved = game.loadout.saved();
    for (const [el, k] of [[main, 'primary'], [side, 'secondary']]) {
      el.value = String(p ? p.slots[k].weapon : WEAPONS.findIndex((w) => w.id === saved[k]));
      el.onchange = () => equip(Number(el.value));
    }
    $('lab-play').textContent = p ? '继续对局' : '开始单人游戏';
    $('lab-phase').textContent = p ? '已暂停' : '单人练习';
    panel.showModal();
  }

  function close() {
    panel.close();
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

  $('lab-reset').onclick = () => { Object.assign(lab, LAB_DEFAULTS); sync(); };
  $('lab-close').onclick = close;
  $('lab-play').onclick = () => {
    close();
    if (game.mode === 'home') $('home-play').click();
  };
  panel.oncancel = (e) => { e.preventDefault(); close(); };
  panel.onclick = (e) => { if (e.target === panel) close(); };
  launch.onclick = open;

  window.addEventListener('keydown', (e) => {
    if (e.code === 'F2' && !e.altKey && !e.ctrlKey && !e.metaKey) {
      if (game.mode === 'editor' || game.menu.open() || (game.readme && game.readme.isOpen())) return;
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
