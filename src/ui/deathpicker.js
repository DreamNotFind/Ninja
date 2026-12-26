// 选枪面板：阵亡后自动弹出；存活时按 B 也可打开（选好后记入待生效预约，下一次重生时替换对应槽位并补满弹夹）
// 按「主武器 / 副武器」分组显示名称与贴图，鼠标点击选择对应槽位的枪；面板始终显示「下一次重生将携带」的装备
import { WEAPONS } from '../game/weapons.js';
import { createGunArt, cardMeta } from './weaponcards.js';

const SLOT_TEXT = {
  primary: { role: '主武器', hint: '存活时按 1 或按 Q 切回主武器' },
  secondary: { role: '副武器', hint: '存活时按 2 或按 Q 切换到副武器' },
};

/**
 * @param {object} o
 * @param {object} o.palette  角色配色（枪械贴图用）
 * @param {(index:number)=>void} o.onPick  点击某把武器（WEAPONS 下标）
 */
export function createDeathPicker({ palette, onPick }) {
  const root = document.getElementById('death-picker');
  const list = document.getElementById('dp-list');
  const respawnText = document.getElementById('respawn-text');
  const titleEl = document.getElementById('dp-title');
  const subEl = document.getElementById('dp-sub');

  list.innerHTML = '';
  const cards = [];
  const sections = {};

  for (const slot of ['primary', 'secondary']) {
    const sec = document.createElement('section');
    sec.className = 'dp-sec';
    sec.dataset.slot = slot;
    const head = document.createElement('header');
    head.className = 'dp-sec-head';
    const role = document.createElement('b');
    role.textContent = SLOT_TEXT[slot].role;
    const hint = document.createElement('span');
    hint.textContent = SLOT_TEXT[slot].hint;
    head.append(role, hint);
    const grid = document.createElement('div');
    grid.className = 'dp-grid';

    WEAPONS.forEach((w, i) => {
      if ((w.slot || 'primary') !== slot) return;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'dp-card';
      btn.dataset.index = String(i);
      btn.dataset.slot = slot;
      btn.style.setProperty('--wc', w.color);

      const tag = document.createElement('span');
      tag.className = 'dp-tag';
      tag.textContent = '已选';

      const name = document.createElement('span');
      name.className = 'dp-name';
      name.textContent = w.name;

      const meta = document.createElement('span');
      meta.className = 'dp-meta';
      meta.textContent = cardMeta(w);

      btn.append(tag, createGunArt(w.id, palette, w.color, 150, 54), name, meta);
      btn.addEventListener('click', () => onPick(i));
      grid.appendChild(btn);
      cards.push({ btn, index: i, slot, on: false, act: false, pending: false, tag });
    });

    sec.append(head, grid);
    list.appendChild(sec);
    sections[slot] = sec;
  }

  let shown = false;
  let aliveMode = false;

  function setAliveMode(v) {
    if (aliveMode === v) return;
    aliveMode = v;
    root.classList.toggle('alive', v);
    if (titleEl) titleEl.textContent = v ? '选择武器' : '已阵亡';
    if (subEl) {
      subEl.textContent = v
        ? '点击选择武器，下一次重生时生效 · 再按 B 或 Esc 关闭'
        : '点击选择下一把武器，重生时携带';
    }
  }

  // 每帧调用：阵亡时自动显示；存活时仅当 open=true（按 B 打开）显示
  function update(p, open = false) {
    const dead = !p.alive;
    const show = dead || !!open;
    if (show !== shown) {
      shown = show;
      root.classList.toggle('show', show);
      root.setAttribute('aria-hidden', String(!show));
    }
    if (!show) return;

    setAliveMode(!dead);
    if (dead) respawnText.textContent = `${Math.max(0, p.respawn).toFixed(1)} 秒后重生`;
    else respawnText.textContent = '按 B 关闭';

    // 面板展示「下一次重生将携带的武器」：存活时预约的待生效武器优先于当前已装备
    const pending = p.pending || null;
    const curPrim = p.slots ? p.slots.primary.weapon : p.weapon;
    const curSec = p.slots ? p.slots.secondary.weapon : -1;
    const prim = pending && Number.isInteger(pending.primary) ? pending.primary : curPrim;
    const sec = pending && Number.isInteger(pending.secondary) ? pending.secondary : curSec;
    for (const c of cards) {
      const on = c.index === prim || c.index === sec;
      if (c.on !== on) {
        c.on = on;
        c.btn.classList.toggle('selected', on);
        c.btn.setAttribute('aria-pressed', String(on));
      }
      const isPending = !!pending && pending[c.slot] === c.index;
      if (c.pending !== isPending) {
        c.pending = isPending;
        c.btn.classList.toggle('pending', isPending);
        c.tag.textContent = isPending ? '待生效' : '已选';
      }
      const act = on && p.slot === c.slot;
      if (c.act !== act) {
        c.act = act;
        c.btn.classList.toggle('active-slot', act);
      }
    }
    for (const slot of ['primary', 'secondary']) {
      const secEl = sections[slot];
      if (secEl) secEl.classList.toggle('active', p.slot === slot);
    }
  }

  return { update, isShown: () => shown };
}
