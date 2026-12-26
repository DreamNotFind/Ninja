// 主 / 副武器装配与切换（纯逻辑，无 DOM 依赖）
// 每个角色同时携带一把主武器与一把副武器，各自独立记录剩余弹药；存活时按 1 / 2 切槽、Q 互换，阵亡时可换任意槽位的枪。
import {
  WEAPONS, weaponIndex, getWeapon, DEFAULT_PRIMARY, DEFAULT_SECONDARY, PRIMARY_INDICES, SECONDARY_INDICES,
} from './weapons.js';

// 取合法的主 / 副武器下标：id 不属于对应槽位（或无效）时回退默认武器
function slotWeaponIndex(id, slot, fallbackId) {
  const w = getWeapon(id);
  return w && w.slot === slot ? weaponIndex(w.id) : weaponIndex(fallbackId);
}

// 给角色装上初始主/副武器（p.weapon / p.ammo 始终表示当前激活槽位的武器与弹药）
// slot 可指定初始激活槽位 'primary' | 'secondary'（沿用上次使用的槽位）
export function initLoadout(p, primaryId = DEFAULT_PRIMARY, secondaryId = DEFAULT_SECONDARY, slot = 'primary') {
  const pi = slotWeaponIndex(primaryId, 'primary', DEFAULT_PRIMARY);
  const si = slotWeaponIndex(secondaryId, 'secondary', DEFAULT_SECONDARY);
  p.slots = {
    primary: { weapon: pi, ammo: WEAPONS[pi].mag },
    secondary: { weapon: si, ammo: WEAPONS[si].mag },
  };
  p.slot = slot === 'secondary' ? 'secondary' : 'primary';
  const cur = p.slots[p.slot];
  p.weapon = cur.weapon;
  p.ammo = cur.ammo;
}

// 把当前激活的武器/弹药写回所在槽位（切枪前调用）
export function storeActive(p) {
  if (!p.slots) return;
  const s = p.slots[p.slot];
  if (s) {
    s.weapon = p.weapon;
    s.ammo = p.ammo;
  }
}

// 切换激活槽位：'primary'（1）| 'secondary'（2）。存活时可用，换弹会被打断（已装填进度作废），有短暂切枪延迟
export function switchSlot(match, p, slot) {
  if (!p || !p.alive || !p.slots) return false;
  if (slot !== 'primary' && slot !== 'secondary') return false;
  if (p.slot === slot) return false;
  storeActive(p);
  const next = p.slots[slot];
  if (!next || !WEAPONS[next.weapon]) return false;
  p.slot = slot;
  p.weapon = next.weapon;
  p.ammo = Number.isFinite(next.ammo) ? next.ammo : WEAPONS[next.weapon].mag;
  p.reloadT = 0;
  p.fireBuffer = 0;
  p.triggerPressed = false;
  p.recoil = 0;
  // 切枪延迟 0.12s：与单发武器预输入缓冲（0.12s）一致，切枪同帧点击也能在延迟结束后打出
  p.nextFire = Math.max(p.nextFire || 0, 0.12);
  if (match && match.events) {
    match.events.push({ type: 'weaponSwitch', id: p.id, slot, weapon: WEAPONS[p.weapon].id });
  }
  return true;
}

// Q：在主 / 副武器之间互换
export function swapSlot(match, p) {
  if (!p || !p.slots) return false;
  return switchSlot(match, p, p.slot === 'primary' ? 'secondary' : 'primary');
}

// 阵亡倒计时里换枪（由选枪面板点击调用；存活时无效）：按武器所属槽位替换，该槽位补满弹夹
export function selectWeapon(match, p, index) {
  if (!p || p.alive || !p.slots) return false;
  if (!Number.isInteger(index) || index < 0 || index >= WEAPONS.length) return false;
  const w = WEAPONS[index];
  const slot = w.slot === 'secondary' ? 'secondary' : 'primary';
  const cur = p.slots[slot];
  if (cur.weapon === index) return false;
  cur.weapon = index;
  cur.ammo = w.mag;
  if (p.slot === slot) {
    p.weapon = index;
    p.ammo = w.mag;
    p.reloadT = 0;
    p.nextFire = 0;
    p.fireBuffer = 0;
    p.muzzleFlash = 0;
    p.recoil = 0;
  }
  if (match && match.events) match.events.push({ type: 'weaponSelect', id: p.id, weapon: w.id, slot });
  return true;
}

// 重生时把两个槽位的弹药都补满，并让 p.weapon / p.ammo 对齐当前槽位
export function refillSlots(p) {
  for (const k of ['primary', 'secondary']) {
    const s = p.slots[k];
    s.ammo = WEAPONS[s.weapon].mag;
  }
  p.weapon = p.slots[p.slot].weapon;
  p.ammo = WEAPONS[p.weapon].mag;
}

// 人机：随机一把主武器 + 一把副武器
export function randomizeBotLoadout(p, rng = Math.random) {
  const pi = PRIMARY_INDICES[Math.floor(rng() * PRIMARY_INDICES.length)];
  const si = SECONDARY_INDICES[Math.floor(rng() * SECONDARY_INDICES.length)];
  p.slots = {
    primary: { weapon: pi, ammo: WEAPONS[pi].mag },
    secondary: { weapon: si, ammo: WEAPONS[si].mag },
  };
  p.slot = 'primary';
  p.weapon = pi;
  p.ammo = WEAPONS[pi].mag;
}
