// 阵亡后屏幕中央弹出的武器列表：按「主武器 / 副武器」分组显示名称与贴图，鼠标点击选择对应槽位的枪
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
      cards.push({ btn, index: i, slot, on: false, act: false });
    });

    sec.append(head, grid);
    list.appendChild(sec);
    sections[slot] = sec;
  }

  let shown = false;

  // 每帧调用：按存活状态开关面板，并同步倒计时与两个槽位的已选武器
  function update(p) {
    const dead = !p.alive;
    if (dead !== shown) {
      shown = dead;
      root.classList.toggle('show', dead);
      root.setAttribute('aria-hidden', String(!dead));
    }
    if (!dead) return;

    respawnText.textContent = `${Math.max(0, p.respawn).toFixed(1)} 秒后重生`;
    const prim = p.slots ? p.slots.primary.weapon : p.weapon;
    const sec = p.slots ? p.slots.secondary.weapon : -1;
    for (const c of cards) {
      const on = c.index === prim || c.index === sec;
      if (c.on !== on) {
        c.on = on;
        c.btn.classList.toggle('selected', on);
        c.btn.setAttribute('aria-pressed', String(on));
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

  return { update };
}
