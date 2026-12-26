// 地图编辑器：在画布上绘制矩形 / 椭圆 / 多边形 / 橡皮擦，选择移动，材质，撤销重做，
// 保存到本地（mapstore）、加载、删除、设为当前并使用。
// 渲染直接复用游戏里的 drawSolid，保证编辑器所见即游戏所得。
import { clamp } from '../core/math.js';
import { MATERIALS, getMaterial } from '../game/materials.js';
import {
  normalizeMapDef, createBlankMap, MIN_SHAPE_SIZE, MAX_SOLIDS, BUILTIN_ID, NAME_MAX,
} from '../game/mapdef.js';
import { solidContainsPoint, translateShape, shapeBounds, polygonArea } from '../game/geometry.js';
import { drawSolid, traceSolidPath } from '../render/solidart.js';
import * as store from './mapstore.js';

const GRID = 10;
const HISTORY_MAX = 100;
const ZOOM_MIN = 0.04;
const ZOOM_MAX = 4;
const CLOSE_PX = 12; // 多边形点回起点闭合的屏幕半径

const TOOL_NAMES = { select: '选择', rect: '矩形', ellipse: '椭圆', poly: '多边形', eraser: '橡皮擦' };
const SHAPE_NAMES = { rect: '矩形', ellipse: '椭圆', poly: '多边形' };
const TOOL_TIPS = {
  select: '左键点选图形并拖动移动（点材质可给选中图形换色）；拖动空白平移；方向键微调（Shift 10px）；Delete 删除。',
  rect: '按住左键拖出矩形（Shift 正方形），松开完成。',
  ellipse: '按住左键拖出外接矩形，松开得到椭圆 / 圆（Shift 正圆）。',
  poly: '左键逐点添加；点回起点、双击或回车闭合；右键 / Backspace 撤回一点；Esc 取消。',
  eraser: '点中或按住划过图形即可删除（可撤销）。',
};

export function createEditor({ onUse, onHome, toast = () => {} }) {
  const root = document.getElementById('editor');
  const stageEl = root.querySelector('.ed-stage');
  const canvas = document.getElementById('ed-canvas');
  const ctx = canvas.getContext('2d');

  const el = {
    name: document.getElementById('ed-name'),
    dirty: document.getElementById('ed-dirty'),
    undo: document.getElementById('ed-undo'),
    redo: document.getElementById('ed-redo'),
    del: document.getElementById('ed-delete'),
    newBtn: document.getElementById('ed-new'),
    save: document.getElementById('ed-save'),
    use: document.getElementById('ed-use'),
    home: document.getElementById('ed-home'),
    tools: document.getElementById('ed-tools'),
    mats: document.getElementById('ed-mats'),
    snap: document.getElementById('ed-snap'),
    fit: document.getElementById('ed-fit'),
    tip: document.getElementById('ed-tip'),
    coords: document.getElementById('ed-coords'),
    zoom: document.getElementById('ed-zoom'),
    info: document.getElementById('ed-info'),
    list: document.getElementById('ed-list'),
    count: document.getElementById('ed-count'),
  };

  // ---------- 状态 ----------
  let isOpen = false;
  let doc = null; // { id, name, w, h, solids }
  let savedSig = '';
  let selected = -1;
  let hover = -1;
  let tool = 'select';
  let mat = 'stone';
  let snapOn = true;
  let history = [];
  let hIndex = -1;
  let poly = null; // { points: [{x,y}] }
  let drag = null; // 当前拖拽会话
  let spaceDown = false;
  let armed = null; // 顶部/列表按钮的二次确认

  const cam = { x: 0, y: 0, zoom: 1 };
  let baseZoom = 1;
  let atFit = true;
  let cw = 0;
  let ch = 0;
  let dpr = 1;
  let mouseWX = 0;
  let mouseWY = 0;
  let mouseInside = false;
  let needsDraw = false;
  let rafId = 0;

  // ---------- 坐标换算 ----------
  function toScreen(wx, wy) {
    return { x: (wx - cam.x) * cam.zoom + cw / 2, y: (wy - cam.y) * cam.zoom + ch / 2 };
  }
  function toWorld(sx, sy) {
    return { x: (sx - cw / 2) / cam.zoom + cam.x, y: (sy - ch / 2) / cam.zoom + cam.y };
  }
  function snapV(v) {
    return snapOn ? Math.round(v / GRID) * GRID : Math.round(v);
  }
  function snapPoint(wx, wy) {
    return { x: clamp(snapV(wx), 0, doc.w), y: clamp(snapV(wy), 0, doc.h) };
  }

  // ---------- 文档 / 历史 ----------
  function sig() {
    return JSON.stringify({ name: doc.name, solids: doc.solids });
  }
  function isDirty() {
    return !!doc && (doc.id === null || sig() !== savedSig);
  }
  function cloneSolids() {
    return JSON.parse(JSON.stringify(doc.solids));
  }
  function resetHistory() {
    history = [cloneSolids()];
    hIndex = 0;
  }
  // 修改完成后调用：记录快照（与当前相同则不记）、刷新界面与列表
  function commit() {
    if (hIndex >= 0 && JSON.stringify(doc.solids) !== JSON.stringify(history[hIndex])) {
      history.splice(hIndex + 1);
      history.push(cloneSolids());
      if (history.length > HISTORY_MAX) history.shift();
      hIndex = history.length - 1;
    }
    updateUI();
    refreshList();
    scheduleDraw();
  }
  function undo() {
    if (!doc || hIndex <= 0) return;
    hIndex--;
    doc.solids = JSON.parse(JSON.stringify(history[hIndex]));
    afterHistoryJump();
  }
  function redo() {
    if (!doc || hIndex >= history.length - 1) return;
    hIndex++;
    doc.solids = JSON.parse(JSON.stringify(history[hIndex]));
    afterHistoryJump();
  }
  function afterHistoryJump() {
    selected = -1;
    hover = -1;
    poly = null;
    drag = null;
    updateUI();
    refreshList();
    scheduleDraw();
  }

  function validateShape(raw) {
    const def = normalizeMapDef({ w: doc.w, h: doc.h, name: 'x', solids: [raw] });
    return def.solids[0] || null;
  }
  function addShape(raw) {
    if (doc.solids.length >= MAX_SOLIDS) {
      toast(`一张地图最多 ${MAX_SOLIDS} 个图形`);
      scheduleDraw();
      return false;
    }
    const s = validateShape(raw);
    if (!s) {
      toast(`图形太小了（至少 ${MIN_SHAPE_SIZE}×${MIN_SHAPE_SIZE}）`);
      scheduleDraw();
      return false;
    }
    doc.solids.push(s);
    selected = doc.solids.length - 1;
    commit();
    return true;
  }
  function deleteSelected() {
    if (!doc || selected < 0 || selected >= doc.solids.length) return;
    doc.solids.splice(selected, 1);
    selected = -1;
    hover = -1;
    commit();
  }

  function loadDef(def, { asNew = false } = {}) {
    const d = normalizeMapDef(def);
    doc = {
      id: asNew ? null : d.id || null,
      name: asNew ? d.name : d.name,
      w: d.w,
      h: d.h,
      solids: d.solids,
    };
    savedSig = doc.id ? sig() : '';
    selected = -1;
    hover = -1;
    poly = null;
    drag = null;
    el.name.value = doc.name;
    resetHistory();
  }

  function openMap(id) {
    const def = store.getMap(id);
    if (!def) return false;
    loadDef(def);
    atFit = true;
    fitView();
    updateUI();
    refreshList();
    scheduleDraw();
    return true;
  }

  // ---------- 视图 ----------
  function fitView() {
    if (!doc || cw <= 0 || ch <= 0) return;
    const pad = 34;
    const z = Math.min((cw - pad * 2) / doc.w, (ch - pad * 2) / doc.h);
    baseZoom = Math.max(0.02, z);
    cam.zoom = baseZoom;
    cam.x = doc.w / 2;
    cam.y = doc.h / 2 - 6;
    atFit = true;
    scheduleDraw();
  }

  function clampCam() {
    // 允许一定越界但别把地图完全拖丢
    cam.x = clamp(cam.x, -doc.w * 0.3, doc.w * 1.3);
    cam.y = clamp(cam.y, -doc.h * 0.3, doc.h * 1.3);
  }

  function zoomAt(sx, sy, factor) {
    const before = toWorld(sx, sy);
    cam.zoom = clamp(cam.zoom * factor, ZOOM_MIN, ZOOM_MAX);
    cam.x = before.x - (sx - cw / 2) / cam.zoom;
    cam.y = before.y - (sy - ch / 2) / cam.zoom;
    clampCam();
    atFit = false;
    scheduleDraw();
  }

  function resizeCanvas() {
    const r = stageEl.getBoundingClientRect();
    const nw = Math.max(120, Math.floor(r.width));
    const nh = Math.max(120, Math.floor(r.height));
    const nd = Math.min(window.devicePixelRatio || 1, 2);
    if (nw === cw && nh === ch && nd === dpr && canvas.width === Math.round(nw * nd)) return;
    cw = nw;
    ch = nh;
    dpr = nd;
    canvas.width = Math.round(cw * dpr);
    canvas.height = Math.round(ch * dpr);
    if (doc && atFit) fitView();
    else scheduleDraw();
  }

  // ---------- 界面 ----------
  function badge(text, cls) {
    const s = document.createElement('span');
    s.className = 'ed-badge' + (cls ? ' ' + cls : '');
    s.textContent = text;
    return s;
  }

  function fmtTime(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    const now = new Date();
    const p = (n) => String(n).padStart(2, '0');
    const hm = `${p(d.getHours())}:${p(d.getMinutes())}`;
    if (d.toDateString() === now.toDateString()) return `今天 ${hm}`;
    return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${hm}`;
  }

  function refreshList() {
    if (!el.list) return;
    const maps = store.listMaps();
    el.count.textContent = `${maps.length} 张`;
    el.list.innerHTML = '';
    const currentId = store.getCurrentId();
    for (const m of maps) {
      const item = document.createElement('div');
      item.className = 'ed-map-item';
      const editing = !!doc && doc.id === m.id;
      if (editing) item.classList.add('active');
      item.dataset.mapId = m.id;

      const head = document.createElement('div');
      head.className = 'ed-map-head';
      const b = document.createElement('b');
      b.textContent = m.name;
      b.title = m.name;
      head.appendChild(b);
      if (m.id === BUILTIN_ID) head.appendChild(badge('内置', 'builtin'));
      if (editing) head.appendChild(badge('编辑中', 'edit'));
      if (currentId === m.id) head.appendChild(badge('当前', ''));

      const meta = document.createElement('div');
      meta.className = 'ed-map-meta';
      meta.textContent = `${m.w}×${m.h} · ${m.solids.length} 个图形` + (m.id === BUILTIN_ID ? '' : ` · ${fmtTime(m.updatedAt)}`);

      const actions = document.createElement('div');
      actions.className = 'ed-map-actions';

      const btnLoad = document.createElement('button');
      btnLoad.type = 'button';
      btnLoad.className = 'ed-mini';
      btnLoad.textContent = editing ? '重载' : '加载';
      btnLoad.title = editing ? '放弃当前修改，重新载入已保存的这张地图' : '加载到编辑器修改';
      btnLoad.addEventListener('click', () => {
        if (doc && doc.id === m.id && !isDirty()) return;
        if (isDirty()) armClick(btnLoad, '放弃修改并加载', () => doLoadFromList(m.id));
        else doLoadFromList(m.id);
      });

      const btnUse = document.createElement('button');
      btnUse.type = 'button';
      btnUse.className = 'ed-mini primary';
      btnUse.textContent = '使用';
      btnUse.addEventListener('click', () => {
        if (doc && doc.id === m.id) {
          handleUseClick();
          return;
        }
        if (isDirty()) armClick(btnUse, '放弃修改并使用', () => useStoredMap(m.id));
        else useStoredMap(m.id);
      });

      actions.append(btnLoad, btnUse);
      if (m.id !== BUILTIN_ID) {
        const btnDel = document.createElement('button');
        btnDel.type = 'button';
        btnDel.className = 'ed-mini danger';
        btnDel.textContent = '删除';
        btnDel.addEventListener('click', () => {
          armClick(btnDel, '确认删除', () => removeMap(m.id));
        });
        actions.appendChild(btnDel);
      }

      item.append(head, meta, actions);
      el.list.appendChild(item);
    }
  }

  function doLoadFromList(id) {
    if (openMap(id)) {
      const d = store.getMap(id);
      toast(`已加载「${d ? d.name : ''}」到编辑器`);
    }
  }

  function removeMap(id) {
    if (!store.deleteMap(id)) {
      toast('删除失败：地图不存在或是内置地图');
      refreshList();
      return;
    }
    if (doc && doc.id === id) {
      // 正在编辑这张地图：内容留在画布上，变为「未保存」的新地图
      doc.id = null;
      savedSig = '';
      toast('已删除该地图，画布内容保留，可重新保存');
    } else {
      toast('已删除地图');
    }
    updateUI();
    refreshList();
    scheduleDraw();
  }

  function useStoredMap(id) {
    if (!store.setCurrent(id)) {
      toast('地图不存在');
      return;
    }
    const def = store.getCurrentDef();
    hide();
    onUse(def);
  }

  function armClick(btn, confirmLabel, fn) {
    if (armed && armed.btn === btn) {
      const f = armed.fn;
      disarm();
      f();
      return;
    }
    disarm();
    const orig = btn.textContent;
    btn.textContent = confirmLabel;
    btn.classList.add('armed');
    armed = {
      btn,
      label: orig,
      fn,
      timer: setTimeout(disarm, 2600),
    };
  }
  function disarm() {
    if (!armed) return;
    clearTimeout(armed.timer);
    armed.btn.classList.remove('armed');
    if (armed.label !== undefined) armed.btn.textContent = armed.label;
    armed = null;
  }

  function updateTip() {
    if (!el.tip) return;
    el.tip.innerHTML =
      `<b>${TOOL_NAMES[tool]}</b> ${TOOL_TIPS[tool]}<br/>` +
      `滚轮缩放 · 中键或空格+拖动平移 · 吸附 ${GRID}px · Ctrl+Z / Ctrl+Y 撤销重做`;
  }

  function updateUI() {
    if (!doc) return;
    // 保存状态
    const dirty = isDirty();
    if (dirty) {
      el.dirty.textContent = '未保存';
      el.dirty.classList.add('on');
    } else if (doc.id === BUILTIN_ID) {
      el.dirty.textContent = '内置地图';
      el.dirty.classList.remove('on');
    } else {
      el.dirty.textContent = '已保存';
      el.dirty.classList.remove('on');
    }
    el.undo.disabled = hIndex <= 0;
    el.redo.disabled = hIndex >= history.length - 1;
    el.del.disabled = selected < 0 || selected >= doc.solids.length;

    for (const b of el.tools.querySelectorAll('.ed-tool')) {
      b.classList.toggle('active', b.dataset.tool === tool);
    }
    for (const b of el.mats.querySelectorAll('.ed-mat')) {
      b.classList.toggle('active', b.dataset.mat === mat);
    }

    // 状态栏信息
    if (poly) {
      el.info.textContent = `多边形：已加 ${poly.points.length} 个点（回车 / 双击 / 点起点闭合，Esc 取消）`;
    } else if (selected >= 0 && selected < doc.solids.length) {
      const s = doc.solids[selected];
      const b = shapeBounds(s);
      el.info.textContent = `已选：${SHAPE_NAMES[s.shape || 'rect']} · ${getMaterial(s.mat).name} · ${Math.round(b.w)}×${Math.round(b.h)}`;
    } else {
      el.info.textContent = `未选中 · 共 ${doc.solids.length} 个图形`;
    }

    // 光标
    let cursor = 'crosshair';
    if (tool === 'select') cursor = drag && drag.type === 'move' ? 'grabbing' : hover >= 0 ? 'move' : 'default';
    else if (tool === 'eraser') cursor = 'pointer';
    canvas.style.cursor = cursor;
  }

  // ---------- 工具 / 材质 ----------
  function setTool(t) {
    if (!TOOL_NAMES[t] || tool === t) return;
    if (poly) {
      poly = null;
    }
    if (drag) finishDrag(false);
    tool = t;
    updateTip();
    updateUI();
    scheduleDraw();
  }

  function setMat(id) {
    if (getMaterial(id).id !== id) return;
    mat = id;
    // 只有「选择」工具下，点材质才给选中图形换材质；绘图工具下只是换画笔材质，避免误改刚画的图形
    if (tool === 'select' && doc && selected >= 0 && selected < doc.solids.length && doc.solids[selected].mat !== id) {
      doc.solids[selected].mat = id;
      commit();
      return;
    }
    updateUI();
    scheduleDraw();
  }

  // ---------- 材质色板 ----------
  function buildMats() {
    el.mats.innerHTML = '';
    for (const m of MATERIALS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ed-mat';
      btn.dataset.mat = m.id;
      btn.title = `${m.name}：${m.desc}`;
      const cv = document.createElement('canvas');
      cv.width = 104;
      cv.height = 68;
      const c = cv.getContext('2d');
      c.scale(2, 2);
      c.fillStyle = '#0b1126';
      c.fillRect(0, 0, 52, 34);
      drawSolid(
        c,
        { shape: 'rect', mat: m.id, x: 3, y: 4, w: 46, h: 26 },
        { strokeScale: 0.8 }
      );
      const name = document.createElement('span');
      name.textContent = m.name;
      btn.append(cv, name);
      btn.addEventListener('click', () => setMat(m.id));
      el.mats.appendChild(btn);
    }
  }

  // ---------- 绘制 ----------
  function scheduleDraw() {
    if (!isOpen) return;
    needsDraw = true;
    if (!rafId) {
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        if (needsDraw && isOpen) draw();
      });
    }
  }

  function previewShape(d) {
    const r = previewRectRaw(d);
    if (r.w <= 0 || r.h <= 0) return null;
    if (d.type === 'rect') return { shape: 'rect', mat, x: r.x, y: r.y, w: r.w, h: r.h };
    return { shape: 'ellipse', mat, cx: r.x + r.w / 2, cy: r.y + r.h / 2, rx: r.w / 2, ry: r.h / 2, x: r.x, y: r.y, w: r.w, h: r.h };
  }

  // 不夹在世界边界内的预览（按 Shift 时再收进地图）
  function previewRectRaw(d) {
    let x1 = d.curX;
    let y1 = d.curY;
    if (d.shift) {
      const dx = x1 - d.startX;
      const dy = y1 - d.startY;
      const side = Math.max(Math.abs(dx), Math.abs(dy));
      x1 = clamp(d.startX + (dx < 0 ? -side : side), 0, doc.w);
      y1 = clamp(d.startY + (dy < 0 ? -side : side), 0, doc.h);
    }
    return {
      x: Math.min(d.startX, x1),
      y: Math.min(d.startY, y1),
      w: Math.abs(x1 - d.startX),
      h: Math.abs(y1 - d.startY),
    };
  }

  function strokeShape(s, color, widthCss, dashCss) {
    const k = cam.zoom;
    ctx.save();
    traceSolidPath(ctx, s);
    ctx.lineJoin = 'round';
    ctx.strokeStyle = color;
    ctx.lineWidth = widthCss / k;
    if (dashCss) ctx.setLineDash(dashCss.map((v) => v / k));
    ctx.stroke();
    ctx.restore();
  }

  function drawGrid() {
    const k = cam.zoom;
    const step = 100;
    if (step * k < 7) return;
    ctx.save();
    ctx.lineWidth = 1 / k;
    for (let x = 0; x <= doc.w; x += step) {
      const major = x % 500 === 0;
      ctx.strokeStyle = major ? 'rgba(120,150,230,0.20)' : 'rgba(120,150,230,0.075)';
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, doc.h);
      ctx.stroke();
    }
    for (let y = 0; y <= doc.h; y += step) {
      const major = y % 500 === 0;
      ctx.strokeStyle = major ? 'rgba(120,150,230,0.20)' : 'rgba(120,150,230,0.075)';
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(doc.w, y);
      ctx.stroke();
    }
    ctx.restore();
  }

  function draw() {
    needsDraw = false;
    if (!isOpen || !doc || cw <= 0 || ch <= 0) return;
    const k = cam.zoom;
    const strokeScale = Math.max(1, 1.5 / k);

    // 背景
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#070b18';
    ctx.fillRect(0, 0, cw, ch);

    // 世界坐标变换
    ctx.setTransform(dpr * k, 0, 0, dpr * k, dpr * (cw / 2 - cam.x * k), dpr * (ch / 2 - cam.y * k));

    // 地图范围 + 网格
    ctx.fillStyle = '#0c1229';
    ctx.fillRect(0, 0, doc.w, doc.h);
    drawGrid();

    // 实体
    for (const s of doc.solids) drawSolid(ctx, s, { strokeScale });

    // 悬停轮廓
    if (hover >= 0 && hover < doc.solids.length && hover !== selected && (tool === 'eraser' || tool === 'select')) {
      strokeShape(
        doc.solids[hover],
        tool === 'eraser' ? 'rgba(255,93,112,0.9)' : 'rgba(220,230,255,0.55)',
        2,
        null
      );
    }

    // 选中轮廓 + 包围盒角点
    if (selected >= 0 && selected < doc.solids.length) {
      const s = doc.solids[selected];
      strokeShape(s, 'rgba(255,209,102,0.35)', 6, null);
      strokeShape(s, '#ffd166', 2.2, [6, 4]);
      const b = shapeBounds(s);
      const hs = 4 / k;
      ctx.fillStyle = '#ffd166';
      ctx.strokeStyle = 'rgba(7,11,24,0.9)';
      ctx.lineWidth = 1.2 / k;
      for (const [px, py] of [
        [b.x, b.y],
        [b.x + b.w, b.y],
        [b.x, b.y + b.h],
        [b.x + b.w, b.y + b.h],
      ]) {
        ctx.beginPath();
        ctx.rect(px - hs, py - hs, hs * 2, hs * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    // 矩形 / 椭圆绘制预览
    if (drag && (drag.type === 'rect' || drag.type === 'ellipse')) {
      const p = previewShape(drag);
      if (p) {
        ctx.save();
        ctx.globalAlpha = 0.72;
        drawSolid(ctx, p, { strokeScale });
        ctx.restore();
        strokeShape(p, '#5eead4', 2, [7, 5]);
      }
    }

    // 多边形绘制中
    if (poly && poly.points.length > 0) {
      const pts = poly.points;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      if (mouseInside) ctx.lineTo(mouseWX, mouseWY);
      ctx.closePath();
      if (pts.length >= 2) {
        ctx.fillStyle = 'rgba(94,234,212,0.10)';
        ctx.fill();
      }
      ctx.strokeStyle = '#5eead4';
      ctx.lineWidth = 2 / k;
      ctx.lineJoin = 'round';
      ctx.stroke();
      // 各点
      for (let i = 0; i < pts.length; i++) {
        const first = i === 0;
        ctx.beginPath();
        ctx.arc(pts[i].x, pts[i].y, (first && pts.length >= 3 ? 6 : 4) / k, 0, Math.PI * 2);
        ctx.fillStyle = first && pts.length >= 3 ? '#ffd166' : '#5eead4';
        ctx.fill();
      }
    }

    // 地图边框
    ctx.save();
    ctx.strokeStyle = 'rgba(140,165,240,0.5)';
    ctx.lineWidth = 1.6 / k;
    ctx.strokeRect(0, 0, doc.w, doc.h);
    ctx.restore();

    // 状态栏缩放
    if (el.zoom) el.zoom.textContent = `${Math.round((cam.zoom / baseZoom) * 100)}%`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  // ---------- 拾取 ----------
  function pick(wx, wy) {
    if (!doc) return -1;
    for (let i = doc.solids.length - 1; i >= 0; i--) {
      if (solidContainsPoint(doc.solids[i], wx, wy)) return i;
    }
    return -1;
  }

  function eraseAt(wx, wy) {
    const i = pick(wx, wy);
    if (i < 0) return false;
    doc.solids.splice(i, 1);
    if (selected === i) selected = -1;
    else if (selected > i) selected--;
    hover = -1;
    return true;
  }

  // ---------- 多边形 ----------
  function popPolyPoint() {
    if (!poly) return;
    poly.points.pop();
    if (poly.points.length === 0) poly = null;
    updateUI();
    scheduleDraw();
  }
  function cancelPoly() {
    if (!poly) return;
    poly = null;
    updateUI();
    scheduleDraw();
  }
  function finishPoly() {
    if (!poly) return;
    const clean = [];
    for (const p of poly.points) {
      const last = clean[clean.length - 1];
      if (!last || Math.hypot(p.x - last.x, p.y - last.y) > 0.5) clean.push({ x: p.x, y: p.y });
    }
    if (clean.length > 1) {
      const a = clean[0];
      const b = clean[clean.length - 1];
      if (Math.hypot(a.x - b.x, a.y - b.y) <= 0.5) clean.pop();
    }
    poly = null;
    if (clean.length < 3) {
      toast('多边形至少需要 3 个点');
      updateUI();
      scheduleDraw();
      return;
    }
    if (polygonArea(clean) < 20) {
      toast('多边形面积太小，已取消');
      updateUI();
      scheduleDraw();
      return;
    }
    if (!addShape({ shape: 'poly', mat, points: clean })) {
      updateUI();
      scheduleDraw();
    }
  }

  // ---------- 鼠标交互 ----------
  function mouseWorld(e) {
    const r = canvas.getBoundingClientRect();
    const sx = e.clientX - r.left;
    const sy = e.clientY - r.top;
    const w = toWorld(sx, sy);
    return { sx, sy, wx: w.x, wy: w.y, inside: sx >= 0 && sy >= 0 && sx <= r.width && sy <= r.height };
  }

  function updateCoords() {
    if (el.coords) el.coords.textContent = `x ${Math.round(mouseWX)}, y ${Math.round(mouseWY)}`;
  }

  function onCanvasMouseDown(e) {
    if (!isOpen || !doc) return;
    disarm();
    const m = mouseWorld(e);
    mouseWX = m.wx;
    mouseWY = m.wy;
    mouseInside = true;
    // 中键 或 空格+左键：平移
    if (e.button === 1 || (e.button === 0 && spaceDown)) {
      e.preventDefault();
      drag = { type: 'pan', startCX: e.clientX, startCY: e.clientY, camX: cam.x, camY: cam.y };
      atFit = false;
      updateUI();
      return;
    }
    if (e.button !== 0) return;
    e.preventDefault();

    if (tool === 'select') {
      const hit = pick(m.wx, m.wy);
      if (hit >= 0) {
        const s = doc.solids[hit];
        selected = hit;
        drag = {
          type: 'move',
          index: hit,
          startWX: m.wx,
          startWY: m.wy,
          orig: JSON.parse(JSON.stringify(s)),
          bounds: shapeBounds(s),
          appliedX: 0,
          appliedY: 0,
          moved: false,
        };
      } else {
        selected = -1;
        drag = { type: 'pan', startCX: e.clientX, startCY: e.clientY, camX: cam.x, camY: cam.y };
        atFit = false;
      }
      updateUI();
      scheduleDraw();
      return;
    }

    if (tool === 'rect' || tool === 'ellipse') {
      const p = snapPoint(m.wx, m.wy);
      drag = { type: tool, startX: p.x, startY: p.y, curX: p.x, curY: p.y, shift: e.shiftKey };
      scheduleDraw();
      return;
    }

    if (tool === 'poly') {
      const p = snapPoint(m.wx, m.wy);
      if (poly && poly.points.length >= 3) {
        const a = toScreen(poly.points[0].x, poly.points[0].y);
        const b = toScreen(p.x, p.y);
        if (Math.hypot(a.x - b.x, a.y - b.y) <= CLOSE_PX) {
          finishPoly();
          return;
        }
      }
      if (!poly) poly = { points: [] };
      const last = poly.points[poly.points.length - 1];
      if (!last || Math.hypot(last.x - p.x, last.y - p.y) > 0.5) poly.points.push({ x: p.x, y: p.y });
      updateUI();
      scheduleDraw();
      return;
    }

    if (tool === 'eraser') {
      drag = { type: 'erase', changed: false };
      if (eraseAt(m.wx, m.wy)) {
        drag.changed = true;
        updateUI();
        scheduleDraw();
      }
      return;
    }
  }

  function onWindowMouseMove(e) {
    if (!isOpen || !doc) return;
    const m = mouseWorld(e);
    mouseWX = m.wx;
    mouseWY = m.wy;
    mouseInside = m.inside;
    updateCoords();

    if (drag) {
      if (drag.type === 'pan') {
        cam.x = drag.camX - (e.clientX - drag.startCX) / cam.zoom;
        cam.y = drag.camY - (e.clientY - drag.startCY) / cam.zoom;
        clampCam();
        scheduleDraw();
      } else if (drag.type === 'move') {
        const rawDx = m.wx - drag.startWX;
        const rawDy = m.wy - drag.startWY;
        const b = drag.bounds;
        let tx = snapOn ? Math.round((b.x + rawDx) / GRID) * GRID - b.x : rawDx;
        let ty = snapOn ? Math.round((b.y + rawDy) / GRID) * GRID - b.y : rawDy;
        tx = clamp(tx, -b.x, doc.w - b.x - b.w);
        ty = clamp(ty, -b.y, doc.h - b.y - b.h);
        if (tx !== drag.appliedX || ty !== drag.appliedY) {
          const ns = JSON.parse(JSON.stringify(drag.orig));
          translateShape(ns, tx, ty);
          doc.solids[drag.index] = ns;
          drag.appliedX = tx;
          drag.appliedY = ty;
          drag.moved = true;
          updateUI();
          scheduleDraw();
        }
      } else if (drag.type === 'rect' || drag.type === 'ellipse') {
        const p = snapPoint(m.wx, m.wy);
        drag.curX = p.x;
        drag.curY = p.y;
        drag.shift = e.shiftKey;
        scheduleDraw();
      } else if (drag.type === 'erase') {
        if (eraseAt(m.wx, m.wy)) {
          drag.changed = true;
          updateUI();
          scheduleDraw();
        }
      }
      return;
    }

    // 未拖拽：悬停高亮与光标
    const h = tool === 'select' || tool === 'eraser' ? pick(m.wx, m.wy) : -1;
    if (h !== hover) {
      hover = h;
      updateUI();
      scheduleDraw();
    }
    if (poly) scheduleDraw();
  }

  function finishDrawShape(d) {
    const raw = previewShape(d);
    if (!raw) {
      scheduleDraw();
      return;
    }
    const w = raw.w;
    const h = raw.h;
    const minPx = 3 / cam.zoom;
    if (w < minPx && h < minPx) {
      scheduleDraw();
      return;
    }
    if (w < MIN_SHAPE_SIZE || h < MIN_SHAPE_SIZE) {
      toast(`图形太小了（至少 ${MIN_SHAPE_SIZE}×${MIN_SHAPE_SIZE}）`);
      scheduleDraw();
      return;
    }
    addShape(raw);
  }

  function finishDrag(commitMove) {
    if (!drag) return;
    const d = drag;
    drag = null;
    if (d.type === 'move') {
      if (d.moved) {
        if (commitMove === false) {
          // 取消拖拽（Esc / 失焦）：回到原位
          doc.solids[d.index] = d.orig;
          selected = d.index;
          updateUI();
          scheduleDraw();
        } else {
          commit();
        }
      } else {
        updateUI();
        scheduleDraw();
      }
    } else if (d.type === 'erase') {
      if (d.changed) commit();
      else scheduleDraw();
    } else if (d.type === 'rect' || d.type === 'ellipse') {
      if (commitMove === false) {
        scheduleDraw();
      } else {
        finishDrawShape(d);
      }
    } else {
      scheduleDraw();
    }
    if (doc) updateUI();
  }

  function onWindowMouseUp(e) {
    if (!isOpen || !drag) return;
    if (e && e.button !== undefined && e.button !== 0 && e.button !== 1) return;
    finishDrag(true);
  }

  function onWheel(e) {
    if (!isOpen) return;
    e.preventDefault();
    const r = canvas.getBoundingClientRect();
    const sx = e.clientX - r.left;
    const sy = e.clientY - r.top;
    zoomAt(sx, sy, Math.exp(-e.deltaY * 0.0012));
  }

  function onDblClick(e) {
    if (!isOpen || tool !== 'poly' || !poly) return;
    e.preventDefault();
    finishPoly();
  }

  function onContextMenu(e) {
    if (!isOpen) return;
    e.preventDefault();
    if (tool === 'poly' && poly) {
      popPolyPoint();
    } else if (tool === 'select' && selected >= 0) {
      selected = -1;
      updateUI();
      scheduleDraw();
    }
  }

  // ---------- 键盘 ----------
  function nudge(dx, dy, e) {
    if (!doc || selected < 0 || selected >= doc.solids.length) return;
    e.preventDefault();
    const s = doc.solids[selected];
    const b = shapeBounds(s);
    const mx = clamp(dx, -b.x, doc.w - b.x - b.w);
    const my = clamp(dy, -b.y, doc.h - b.y - b.h);
    if (mx === 0 && my === 0) return;
    translateShape(s, mx, my);
    commit();
  }

  function onKeyDown(e) {
    if (!isOpen || !doc) return;
    const t = e.target;
    const tag = t && t.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
      if (e.code === 'Escape' && t.blur) t.blur();
      return;
    }
    const ctrl = e.ctrlKey || e.metaKey;
    if (ctrl && e.code === 'KeyZ') {
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
      return;
    }
    if (ctrl && e.code === 'KeyY') {
      e.preventDefault();
      redo();
      return;
    }
    if (ctrl || e.altKey) return;

    if (e.code === 'Space') {
      e.preventDefault();
      spaceDown = true;
      return;
    }

    switch (e.code) {
      case 'KeyV': setTool('select'); break;
      case 'KeyR': setTool('rect'); break;
      case 'KeyE': setTool('ellipse'); break;
      case 'KeyP': setTool('poly'); break;
      case 'KeyX': setTool('eraser'); break;
      case 'Delete':
        e.preventDefault();
        if (poly) popPolyPoint();
        else deleteSelected();
        break;
      case 'Backspace':
        if (poly) {
          e.preventDefault();
          popPolyPoint();
        } else if (selected >= 0) {
          e.preventDefault();
          deleteSelected();
        }
        break;
      case 'Escape':
        if (poly) {
          cancelPoly();
        } else if (drag) {
          finishDrag(false);
        } else {
          selected = -1;
          hover = -1;
          updateUI();
          scheduleDraw();
        }
        break;
      case 'Enter':
        if (poly) {
          e.preventDefault();
          finishPoly();
        }
        break;
      case 'ArrowLeft': nudge(-(e.shiftKey ? 10 : 1), 0, e); break;
      case 'ArrowRight': nudge(e.shiftKey ? 10 : 1, 0, e); break;
      case 'ArrowUp': nudge(0, -(e.shiftKey ? 10 : 1), e); break;
      case 'ArrowDown': nudge(0, e.shiftKey ? 10 : 1, e); break;
      default: break;
    }
  }

  function onKeyUp(e) {
    if (e.code === 'Space') spaceDown = false;
  }
  function onWindowBlur() {
    spaceDown = false;
    if (drag) finishDrag(true);
  }

  // ---------- 顶部动作 ----------
  function doSave() {
    if (!doc) return null;
    if (doc.solids.length === 0) {
      toast('地图里至少需要一个图形（比如一条地面），先画一个再保存');
      return null;
    }
    const wasBuiltin = doc.id === BUILTIN_ID;
    const wasNew = doc.id === null;
    let saved;
    try {
      saved = store.saveMap({
        id: doc.id,
        name: (doc.name || '').trim() || '未命名地图',
        w: doc.w,
        h: doc.h,
        solids: doc.solids,
      });
    } catch (err) {
      toast('保存失败：本地存储不可用或空间不足');
      return null;
    }
    doc.id = saved.id;
    doc.name = saved.name;
    doc.solids = saved.solids;
    savedSig = sig();
    el.name.value = doc.name;
    resetHistory();
    refreshList();
    updateUI();
    scheduleDraw();
    if (wasBuiltin) toast(`内置地图已另存为「${doc.name}」，可在右侧列表看到`);
    else if (wasNew) toast(`已保存「${doc.name}」到本地`);
    else toast(`已保存「${doc.name}」`);
    return saved;
  }

  function handleUseClick() {
    if (!doc) return;
    if (doc.solids.length === 0) {
      toast('地图里至少需要一个图形，先画一个再开始游戏');
      return;
    }
    let def = null;
    if (isDirty()) {
      def = doSave();
      if (!def) return;
    } else if (doc.id) {
      def = store.getMap(doc.id);
    }
    if (!def) {
      def = doSave();
      if (!def) return;
    }
    if (!store.setCurrent(def.id)) {
      toast('无法设为当前地图，请重试');
      return;
    }
    hide();
    onUse(store.getCurrentDef());
  }

  function leaveToHome() {
    hide();
    onHome();
  }

  function newBlankMap() {
    const def = createBlankMap('新地图');
    loadDef(def, { asNew: true });
    tool = tool === 'select' ? 'rect' : tool;
    atFit = true;
    fitView();
    updateTip();
    updateUI();
    refreshList();
    scheduleDraw();
    toast('已新建空白地图（自带一条地面）');
  }

  // ---------- 事件绑定 ----------
  buildMats();

  el.tools.addEventListener('click', (e) => {
    const b = e.target.closest('.ed-tool');
    if (b) setTool(b.dataset.tool);
  });
  el.snap.addEventListener('change', () => {
    snapOn = el.snap.checked;
  });
  el.fit.addEventListener('click', () => {
    atFit = true;
    fitView();
  });
  el.undo.addEventListener('click', undo);
  el.redo.addEventListener('click', redo);
  el.del.addEventListener('click', deleteSelected);
  el.save.addEventListener('click', doSave);
  el.use.addEventListener('click', handleUseClick);
  el.home.addEventListener('click', () => {
    if (isDirty()) armClick(el.home, '确认返回，放弃修改', leaveToHome);
    else leaveToHome();
  });
  el.newBtn.addEventListener('click', () => {
    if (isDirty()) armClick(el.newBtn, '确认新建，放弃修改', newBlankMap);
    else newBlankMap();
  });

  el.name.addEventListener('input', () => {
    if (!doc) return;
    doc.name = el.name.value.replace(/\s+/g, ' ').slice(0, NAME_MAX + 8);
    updateUI();
  });
  el.name.addEventListener('blur', () => {
    if (!doc) return;
    doc.name = (el.name.value || '').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX) || '未命名地图';
    el.name.value = doc.name;
    updateUI();
  });
  el.name.addEventListener('keydown', (e) => {
    if (e.code === 'Enter') {
      e.preventDefault();
      el.name.blur();
    }
  });

  canvas.addEventListener('mousedown', onCanvasMouseDown);
  canvas.addEventListener('dblclick', onDblClick);
  canvas.addEventListener('contextmenu', onContextMenu);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('mouseleave', () => {
    mouseInside = false;
    if (!drag && hover !== -1) {
      hover = -1;
      updateUI();
      scheduleDraw();
    } else if (poly) {
      scheduleDraw();
    }
  });
  canvas.addEventListener('mouseenter', () => {
    mouseInside = true;
    if (poly) scheduleDraw();
  });
  window.addEventListener('mousemove', onWindowMouseMove);
  window.addEventListener('mouseup', onWindowMouseUp);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onWindowBlur);
  window.addEventListener('resize', () => {
    if (isOpen) resizeCanvas();
  });
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => {
      if (isOpen) resizeCanvas();
    });
    ro.observe(stageEl);
  }

  // ---------- 开关 ----------
  function open() {
    if (isOpen) return;
    isOpen = true;
    root.hidden = false;
    document.body.classList.add('in-editor');
    resizeCanvas();
    if (!doc || !isDirty()) {
      openMap(store.getCurrentId());
    } else {
      if (atFit) fitView();
      else {
        resizeCanvas();
        scheduleDraw();
      }
    }
    updateTip();
    updateUI();
    refreshList();
    scheduleDraw();
  }

  function hide() {
    if (!isOpen) return;
    isOpen = false;
    disarm();
    cancelPoly();
    if (drag) {
      drag = null;
    }
    spaceDown = false;
    root.hidden = true;
    document.body.classList.remove('in-editor');
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    needsDraw = false;
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  }

  return {
    open,
    close: hide,
    isOpen: () => isOpen,
    isDirty,
    openMap,
    getDoc: () => (doc ? JSON.parse(JSON.stringify(doc)) : null),
    getView: () => ({ x: cam.x, y: cam.y, zoom: cam.zoom, baseZoom, cw, ch }),
    getState: () => ({
      tool,
      mat,
      selected,
      hover,
      snap: snapOn,
      solids: doc ? doc.solids.length : 0,
      id: doc ? doc.id : null,
      dirty: isDirty(),
      undo: hIndex,
      redo: history.length - 1 - hIndex,
    }),
    setTool,
    setMat,
    undo,
    redo,
  };
}
