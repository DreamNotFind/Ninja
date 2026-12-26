// 阵亡后屏幕中央弹出的武器列表：显示名称与贴图，鼠标点击选择（不设快捷键，方便之后扩充很多枪）
import { WEAPONS } from '../game/weapons.js';
import { createGunArt } from './weaponcards.js';

/**
 * @param {object} o
 * @param {object} o.palette  角色配色（枪械贴图用）
 * @param {(index:number)=>void} o.onPick  点击某把武器
 */
export function createDeathPicker({ palette, onPick }) {
  const root = document.getElementById('death-picker');
  const list = document.getElementById('dp-list');
  const respawnText = document.getElementById('respawn-text');

  // 按武器表动态生成卡片：以后加枪只要往 WEAPONS 里添数据即可
  const cards = WEAPONS.map((w, i) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'dp-card';
    btn.dataset.index = String(i);
    btn.style.setProperty('--wc', w.color);

    const tag = document.createElement('span');
    tag.className = 'dp-tag';
    tag.textContent = '已选';

    const name = document.createElement('span');
    name.className = 'dp-name';
    name.textContent = w.name;

    const meta = document.createElement('span');
    meta.className = 'dp-meta';
    meta.textContent = `伤害 ${w.pellets > 1 ? `${w.damage}×${w.pellets}` : w.damage} · 弹夹 ${w.mag}`;

    btn.append(tag, createGunArt(w.id, palette, w.color, 160, 58), name, meta);
    btn.addEventListener('click', () => onPick(i));
    list.appendChild(btn);
    return btn;
  });

  let shown = false;
  let selected = -1;

  // 每帧调用：按存活状态开关面板，并同步倒计时与选中项
  function update(p) {
    const dead = !p.alive;
    if (dead !== shown) {
      shown = dead;
      root.classList.toggle('show', dead);
      root.setAttribute('aria-hidden', String(!dead));
    }
    if (!dead) return;

    respawnText.textContent = `${Math.max(0, p.respawn).toFixed(1)} 秒后重生`;
    if (selected !== p.weapon) {
      selected = p.weapon;
      cards.forEach((c, i) => {
        const on = i === selected;
        c.classList.toggle('selected', on);
        c.setAttribute('aria-pressed', String(on));
      });
    }
  }

  return { update };
}
