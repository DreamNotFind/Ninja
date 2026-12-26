// 武器卡片共用：枪械贴图 canvas 与数据文案（阵亡选枪面板、ESC 武器库共用）
import { drawGunIcon } from '../render/gun.js';

const DPR = 2; // 贴图按 2x 绘制，缩到 CSS 尺寸后依然清晰

// 生成一张枪械贴图 canvas：palette 为角色配色，accent 取武器主题色，保证每把枪有自己的点缀色
export function createGunArt(id, palette, accent, cssW, cssH) {
  const cv = document.createElement('canvas');
  cv.width = Math.round(cssW * DPR);
  cv.height = Math.round(cssH * DPR);
  cv.style.width = `${cssW}px`;
  cv.style.height = `${cssH}px`;
  drawGunIcon(cv.getContext('2d'), id, { ...palette, gunAccent: accent }, cv.width, cv.height);
  return cv;
}

// 武器类型短标签
export function weaponKind(w) {
  if (w.auto) return w.pellets > 1 ? '全自动 · 霰弹' : '全自动';
  return w.pellets > 1 ? '泵动 · 霰弹' : '半自动';
}

// 武器库用的详细数据行（label 名称 / value 显示值 / hint 鼠标悬停说明）
export function weaponStatRows(w) {
  const dps = (w.damage * w.pellets) / w.interval;
  const rpm = 60 / w.interval;
  const spreadDeg = (w.spread * 180) / Math.PI;
  return [
    {
      label: '伤害',
      value: w.pellets > 1 ? `${w.damage} × ${w.pellets}` : String(w.damage),
      hint: w.pellets > 1 ? `单颗弹丸 ${w.damage}，8 颗全中 ${w.damage * w.pellets}` : '每次命中扣除的生命',
    },
    { label: '射速', value: `${Math.round(rpm)} 发/分`, hint: `两发间隔 ${w.interval} 秒，${w.auto ? '按住连发' : '每次点击一发'}` },
    {
      label: '爆头',
      value: `×${(w.headshot || 1).toFixed(2).replace(/0$/, '')}`,
      hint: `命中头部时伤害 ×${w.headshot || 1}（单发/单颗 ${Math.round(w.damage * (w.headshot || 1) * 100) / 100}）`,
      hot: true,
    },
    { label: '理论 DPS', value: dps.toFixed(1), hint: '全部命中时每秒伤害' },
    { label: '弹夹', value: `${w.mag} 发`, hint: '一个弹夹的子弹数' },
    { label: '换弹', value: `${w.reload.toFixed(2)} s`, hint: '换弹期间不能开火' },
    { label: '弹速', value: `${w.speed}`, hint: '子弹飞行速度（px/s），越快越难躲' },
    { label: '射程', value: `${w.range}`, hint: '子弹最远飞行距离（px）' },
    { label: '散布', value: `${spreadDeg.toFixed(1)}°`, hint: '瞄准方向的随机偏移角度，越小越准' },
    { label: '击退', value: String(w.knock), hint: '命中时的击退与枪身后坐强度' },
  ];
}
