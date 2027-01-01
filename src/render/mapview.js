// 大地图总览（按住 M 显示，松开收起）：显示整张地图、全部地形（矩形/椭圆/多边形）、双方位置与朝向、当前镜头视野
import { TAU } from '../core/math.js';
import { getMaterial } from '../game/materials.js';
import { traceSolidPath } from './solidart.js';

const FONT = '"Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function drawMapOverlay(ctx, view, world, match, local, camera, time, mapKey = 'M') {
  const W = view.cssW;
  const H = view.cssH;

  ctx.save();
  // 半透明压暗背景
  ctx.fillStyle = 'rgba(4, 7, 20, 0.84)';
  ctx.fillRect(0, 0, W, H);

  // 地图面板布局
  const padX = Math.max(40, W * 0.06);
  const padTop = 78;
  const padBottom = 54; // 地图打开时 HUD 会隐藏，只留一圈边距
  const scale = Math.min((W - padX * 2) / world.w, (H - padTop - padBottom) / world.h);
  const mw = world.w * scale;
  const mh = world.h * scale;
  const ox = (W - mw) / 2;
  const oy = padTop + (H - padTop - padBottom - mh) / 2;
  const X = (wx) => ox + wx * scale;
  const Y = (wy) => oy + wy * scale;

  // 面板底
  ctx.fillStyle = '#0a0f26';
  rr(ctx, ox - 10, oy - 10, mw + 20, mh + 20, 14);
  ctx.fill();
  ctx.strokeStyle = 'rgba(94, 234, 212, 0.35)';
  ctx.lineWidth = 1.5;
  rr(ctx, ox - 10, oy - 10, mw + 20, mh + 20, 14);
  ctx.stroke();

  // 地图内容（裁剪到面板内，地面会略微超出世界边界）
  ctx.save();
  ctx.beginPath();
  ctx.rect(ox, oy, mw, mh);
  ctx.clip();

  ctx.fillStyle = '#0d1430';
  ctx.fillRect(ox, oy, mw, mh);

  // 网格（每 400 世界单位）
  ctx.strokeStyle = 'rgba(120, 150, 230, 0.07)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let gx = 0; gx <= world.w; gx += 400) {
    ctx.moveTo(X(gx), oy);
    ctx.lineTo(X(gx), oy + mh);
  }
  for (let gy = 0; gy <= world.h; gy += 400) {
    ctx.moveTo(ox, Y(gy));
    ctx.lineTo(ox + mw, Y(gy));
  }
  ctx.stroke();

  // 地形：按真实形状（矩形/椭圆/多边形）填充材质代表色
  ctx.save();
  ctx.translate(ox, oy);
  ctx.scale(scale, scale);
  for (const s of world.solids) {
    traceSolidPath(ctx, s);
    ctx.fillStyle = getMaterial(s.mat).mapColor;
    ctx.fill();
  }
  ctx.restore();

  // 出生点：自由击杀显示普通重生点（青色）；组队模式显示蓝队（左侧）/ 红队（右侧）重生点
  if (match.mode === 'teams' && world.teamSpawns) {
    for (const [team, color] of [
      ['blue', '#5aa7ff'],
      ['red', '#ff6b78'],
    ]) {
      for (const sp of world.teamSpawns[team] || []) {
        ctx.beginPath();
        ctx.arc(X(sp.x), Y(sp.y - 20), 4.2, 0, TAU);
        ctx.fillStyle = color;
        ctx.globalAlpha = 0.55;
        ctx.fill();
        ctx.globalAlpha = 0.95;
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  } else {
    ctx.strokeStyle = 'rgba(94, 234, 212, 0.4)';
    ctx.lineWidth = 1.2;
    for (const sp of world.spawnPoints) {
      ctx.beginPath();
      ctx.arc(X(sp.x), Y(sp.y - 20), 4, 0, TAU);
      ctx.stroke();
    }
  }

  // 当前镜头视野
  const vx = X(camera.x - view.viewW / 2);
  const vy = Y(camera.y - view.viewH / 2);
  const vw = view.viewW * scale;
  const vh = view.viewH * scale;
  ctx.strokeStyle = 'rgba(225, 232, 255, 0.42)';
  ctx.lineWidth = 1.2;
  ctx.setLineDash([5, 4]);
  rr(ctx, vx, vy, vw, vh, 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // 角色标记（联机：每人使用自己的主题色 / 队伍色；本地玩家额外有脉冲圈与准星箭头）
  for (const p of match.players) {
    if (!p.alive) continue;
    const isLocal = p === local;
    const px = X(p.x);
    const py = Y(p.y - p.height * 0.5);
    const color = (p.palette && p.palette.tag) || (isLocal ? '#5eead4' : '#ffb347');

    // 朝向/瞄准指示线
    const len = 44;
    const ax = px + Math.cos(p.aim) * len;
    const ay = py + Math.sin(p.aim) * len;
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.85;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(ax, ay);
    ctx.stroke();
    // 箭头
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(ax, ay, 2.6, 0, TAU);
    ctx.fill();
    ctx.globalAlpha = 1;

    // 本地玩家外圈脉冲
    if (isLocal) {
      const pulse = 10 + Math.sin(time * 4) * 2.5;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(px, py, pulse, 0, TAU);
      ctx.stroke();
    }

    // 本体圆点 + 外描边
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(px, py, isLocal ? 6 : 5, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = 'rgba(6, 10, 26, 0.9)';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // 名称
    ctx.font = `600 12px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = 'rgba(6, 10, 26, 0.7)';
    const tw = ctx.measureText(p.name).width;
    rr(ctx, px - tw / 2 - 5, py - 28, tw + 10, 17, 8);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.fillText(p.name, px, py - 13);
  }
  ctx.restore();

  // 世界边界细框
  ctx.strokeStyle = 'rgba(140, 170, 255, 0.28)';
  ctx.lineWidth = 1;
  ctx.strokeRect(ox + 0.5, oy + 0.5, mw - 1, mh - 1);

  // 标题
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#dfe6ff';
  ctx.font = `700 17px ${FONT}`;
  ctx.fillText('地  图', W / 2 - 26, oy - 28);
  ctx.fillStyle = 'rgba(190, 204, 255, 0.6)';
  ctx.font = `500 12px ${FONT}`;
  ctx.textAlign = 'left';
  ctx.fillText(`松开 ${mapKey} 关闭`, W / 2 + 16, oy - 29);

  // 图例（右上角空白处）
  const legend = match.net
    ? [
        { type: 'dot', color: (local && local.palette && local.palette.tag) || '#5eead4', label: '你' },
        { type: 'dot', color: match.mode === 'teams' ? '#8fc1ff' : '#c9d4ff', label: match.mode === 'teams' ? '红 / 蓝队' : '其他玩家（各自主题色）' },
        { type: 'view', label: '当前视野' },
      ]
    : [
        { type: 'dot', color: '#ff4d5e', label: '你' },
        { type: 'dot', color: '#ffb347', label: '人机' },
        { type: 'view', label: '当前视野' },
      ];
  ctx.font = `500 12px ${FONT}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  const gapItem = 18;
  const widths = legend.map((it) => 21 + ctx.measureText(it.label).width);
  const total = widths.reduce((a, b) => a + b, 0) + gapItem * (legend.length - 1);
  let lx = W - padX - total;
  const ly = 28;
  legend.forEach((it, i) => {
    if (it.type === 'dot') {
      ctx.fillStyle = it.color;
      ctx.beginPath();
      ctx.arc(lx + 6, ly, 4.5, 0, TAU);
      ctx.fill();
    } else {
      ctx.strokeStyle = 'rgba(225, 232, 255, 0.55)';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(lx + 1, ly - 6, 18, 12);
      ctx.setLineDash([]);
    }
    ctx.fillStyle = 'rgba(210, 220, 255, 0.72)';
    ctx.fillText(it.label, lx + 21, ly + 0.5);
    lx += widths[i] + gapItem;
  });
  ctx.textBaseline = 'alphabetic';

  ctx.restore();
}
