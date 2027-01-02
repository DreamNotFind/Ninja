// 武器卡片共用：枪械贴图 canvas 与数据文案（阵亡选枪面板、ESC 武器库共用）
import { drawGunIcon } from '../render/gun.js';
import { weaponDps, weaponTtk, TTK_TARGET_HP } from '../game/weapons.js';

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

// 武器类型短标签：槽位 + 武器种类
export function weaponKind(w) {
  const slot = w.slot === 'secondary' ? '副武器' : '主武器';
  return `${slot} · ${w.typeLabel || (w.auto ? '全自动' : '半自动')}`;
}

// 阵亡选枪卡片上的两行小字
export function cardMeta(w) {
  if (w.explode) return `直击 ${w.damage} · 爆风 ${w.explode.damage}`;
  if (w.net) return `直击 ${w.damage} · 刺网 ${w.net.damage}/${w.net.tick}s`;
  const dmg = w.pellets > 1 ? `${w.damage}×${w.pellets}` : `${w.damage}`;
  return `伤害 ${dmg} · 弹夹 ${w.mag}`;
}

// 武器库用的详细数据行（label 名称 / value 显示值 / hint 鼠标悬停说明 / hot 高亮）
export function weaponStatRows(w) {
  const { direct, burst, sustain } = weaponDps(w);
  const ttk = weaponTtk(w);
  const rpm = 60 / w.interval;
  const spreadDeg = (w.spread * 180) / Math.PI;
  // 理论 TTK：一击必杀时显示「0 s（1 发）」，否则显示从首发命中的击杀耗时
  const ttkValue = ttk.shots <= 1 ? '0 s（1 发）' : `${ttk.body.toFixed(2)} s`;
  const ttkHow = w.explode
    ? `直击 + 爆心爆风 ${ttk.shotBody} 点`
    : w.net
      ? `只算直击 ${w.damage} 点（刺网持续割伤不计入）`
      : w.pellets > 1
        ? `${w.pellets} 颗全中 ${ttk.shotBody} 点`
        : `每发 ${w.damage} 点`;
  const ttkHint = `满血 ${TTK_TARGET_HP} 点目标、${ttkHow}：躯干 ${ttk.shots} 发 ≈ ${ttk.body.toFixed(2)} s；全部爆头 ${ttk.headShots} 发 ≈ ${ttk.head.toFixed(2)} s（首发即命中，未计换弹 / 飞行时间；燃烧、刺网等持续伤害不计入）`;
  const rows = [
    {
      label: '伤害',
      value: w.explode ? `直击 ${w.damage}` : w.net ? `直击 ${w.damage}` : w.pellets > 1 ? `${w.damage} × ${w.pellets}` : String(w.damage),
      hint:
        w.explode
          ? `火箭弹直接命中造成 ${w.damage}，随后爆炸还有爆风伤害`
          : w.net
            ? `刺网弹直接命中敌人造成 ${w.damage}（不铺网）；打在地面上才铺开刺网`
            : w.pellets > 1
              ? `单颗弹丸 ${w.damage}，${w.pellets} 颗全中 ${w.damage * w.pellets}`
              : '每次命中扣除的生命',
    },
    { label: '射速', value: `${Math.round(rpm)} 发/分`, hint: `两发间隔 ${w.interval} 秒，${w.auto ? '按住连发' : '每次点击一发'}` },
    {
      label: '爆头',
      value: `×${(w.headshot || 1).toFixed(2).replace(/0$/, '')}`,
      hint: `命中头部时伤害 ×${w.headshot || 1}（单发/单颗 ${Math.round(w.damage * (w.headshot || 1) * 100) / 100}）`,
      hot: true,
    },
    {
      label: '理论 DPS',
      value: (w.explode ? burst : direct).toFixed(1),
      hint: w.explode ? '直击 + 爆心爆风全中的每秒伤害（未计换弹）' : w.net ? '直击命中的每秒伤害（未计刺网持续割伤与换弹）' : '全部命中时每秒伤害（未计换弹）',
    },
    {
      label: '理论 TTK',
      value: ttkValue,
      hint: ttkHint,
      hot: true,
    },
  ];

  if (w.net) {
    rows.push({
      label: '刺网',
      value: `${w.net.damage} 点 / ${w.net.tick}s · ${w.net.life}s`,
      hint: `刺网弹落在地面铺开 ${w.net.life} 秒（半径 ${w.net.radius}、高 ${w.net.height}）：踩中立刻割 ${w.net.damage} 点，持续停留每 ${w.net.tick} 秒再割 ${w.net.damage} 点（一张网站满共 ${w.net.damage * Math.round(w.net.life / w.net.tick)} 点）；不同刺网各自结算，相邻刺网落地会合并刷新；自己踩到也会受伤`,
      hot: true,
    });
  }

  if (w.gravity) {
    rows.push({
      label: '弹道',
      value: '重力下坠',
      hint: `弹丸飞行中受重力（${w.gravity} px/s²）下坠，弹道为抛物线：远距离需要抬枪补偿；射程按实际飞行路程计`,
    });
  }

  if (w.explode) {
    rows.push({
      label: '爆风',
      value: `${w.explode.damage} / 半径 ${w.explode.radius}`,
      hint: `爆心 ${w.explode.damage} 递减到边缘 ${w.explode.min}；会被墙挡住；自伤 ×${w.explode.selfMult}，可借爆风火箭跳`,
      hot: true,
    });
  }
  if (w.pierce) {
    rows.push({
      label: '穿透',
      value: `贯穿 ${w.pierce + 1} 人`,
      hint: `一发可连续命中 ${w.pierce + 1} 个敌人（同一目标只命中一次）`,
      hot: true,
    });
  }
  if (w.heal) {
    rows.push({ label: '吸血', value: `+${w.heal} / 命中`, hint: '命中敌人时给自己回复生命（不超过生命上限）', hot: true });
  }
  if (w.slow) {
    rows.push({
      label: '减速',
      value: `-${Math.round(w.slow.amount * 100)}% · ${w.slow.time}s`,
      hint: '命中使敌人移动速度降低，持续数秒',
      hot: true,
    });
  }

  rows.push(
    { label: '弹夹', value: `${w.mag} 发`, hint: '一个弹夹的子弹数' },
    { label: '换弹', value: `${w.reload.toFixed(2)} s`, hint: '换弹期间不能开火；切枪会打断换弹' },
    { label: '持续 DPS', value: sustain.toFixed(1), hint: '打空一个弹夹 + 一次换弹的周期内平均每秒伤害' },
    { label: '弹速', value: `${w.speed}`, hint: '子弹初速（px/s），越快越难躲；带重力的弹道会随飞行下坠' },
    { label: '射程', value: `${w.range}`, hint: '子弹最远飞行距离（px，按飞过的路程计）' },
    { label: '散布', value: `${spreadDeg.toFixed(1)}°`, hint: '瞄准方向的随机偏移角度，越小越准' },
    { label: '击退', value: String(w.knock), hint: '命中时的击退与枪身后坐强度' },
  );
  return rows;
}
