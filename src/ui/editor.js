// 地图编辑器：在画布上绘制矩形 / 椭圆 / 多边形 / 橡皮擦，选择（框选、Ctrl 多选、整体拖动、复制粘贴），
// 材质，撤销重做，保存到本地（mapstore）、导出 / 导入 .json 文件、加载、删除、设为当前并使用。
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
const PAN_SPEED = 620; // WASD 平移画布速度（屏幕像素/秒）
const PAN_THRESHOLD = 3; // 右键移动超过多少屏幕像素才算拖动平移
const PASTE_STEP = 40; // Ctrl+V 每次粘贴的错开距离

const TOOL_NAMES = { select: '选择', rect: '矩形', ellipse: '椭圆', poly: '多边形', eraser: '橡皮擦' };
const SHAPE_NAMES = { rect: '矩形', ellipse: '椭圆', poly: '多边形' };
const TOOL_TIPS = {
  select: '左键点选并拖动；空白处按住左键拖出选框，选中矩形内的图形；Ctrl+左键加选 / 减选，选中多个可一起拖动；Ctrl+C 复制、Ctrl+V 粘贴；右键拖动平移画布；方向键微调（Shift 10px）；Delete 删除。',
  rect: '按住左键拖出矩形（Shift 正方形），松开完成。右键拖动平移画布。',
  ellipse: '按住左键拖出外接矩形，松开得到椭圆 / 圆（Shift 正圆）。右键拖动平移画布。',
  poly: '左键逐点添加；点回起点、双击或回车闭合；右键（未拖动时）/ Backspace 撤回一点；Esc 取消；按住右键拖动平移画布。',
  eraser: '点中或按住划过图形即可删除（可撤销）。右键拖动平移画布。',
};
const TOOL_BY_KEY = {
  Digit1: 'select', Digit2: 'rect', Digit3: 'ellipse', Digit4: 'poly', Digit5: 'eraser',
  Numpad1: 'select', Numpad2: 'rect', Numpad3: 'ellipse', Numpad4: 'poly', Numpad5: 'eraser',
};
const PAN_CODES = ['KeyW', 'KeyA', 'KeyS', 'KeyD'];
const PAN_SET = new Set(PAN_CODES);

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
    exportBtn: document.getElementById('ed-export'),
    importBtn: document.getElementById('ed-import'),
    file: document.getElementById('ed-import-file'),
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
  let selected = []; // 选中图形索引（升序，可多选）
  let hover = -1;
  let tool = 'select';
  let mat = 'stone';
  let snapOn = true;
  let history = [];
  let hIndex = -1;
  let poly = null; // { points: [{x,y}] }
  let drag = null; // 当前拖拽会话
  let clipboard = null; // { shapes:[...], bounds:{x,y,w,h} } 编辑器内部剪贴板
  let pasteCount = 0;
  let spaceDown = false;
  let armed = null; // 顶部/列表按钮的二次确认
  const panKeys = { KeyW: false, KeyA: false, KeyS: false, KeyD: false };
  let panRaf = 0;
  let panLast = 0;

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

  // ---------- 选择辅助 ----------
  function cleanSelection() {
    if (!doc) {
      selected = [];
      return;
    }
    const n = doc.solids.length;
    selected = [...new Set(selected)].filter((i) => Number.isInteger(i) && i >= 0 && i < n).sort((a, b) => a - b);
  }
  function isSelected(i) {
    return selected.includes(i);
  }
  function unionBounds(shapes) {
    let b = null;
    for (const s of shapes) {
      const sb = shapeBounds(s);
      if (!b) {
        b = { x: sb.x, y: sb.y, w: sb.w, h: sb.h };
      } else {
        const x1 = Math.max(b.x + b.w, sb.x + sb.w);
        const y1 = Math.max(b.y + b.h, sb.y + sb.h);
        b.x = Math.min(b.x, sb.x);
        b.y = Math.min(b.y, sb.y);
        b.w = x1 - b.x;
        b.h = y1 - b.y;
      }
    }
    return b;
  }
  function selectionBounds() {
    if (!doc || selected.length === 0) return null;
    return unionBounds(selected.filter((i) => doc.solids[i]).map((i) => doc.solids[i]));
  }
  function boundsInside(b, x0, y0, x1, y1) {
    return b.x >= x0 - 0.01 && b.y >= y0 - 0.01 && b.x + b.w <= x1 + 0.01 && b.y + b.h <= y1 + 0.01;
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
    selected = [];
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
    selected = [doc.solids.length - 1];
    hover = -1;
    commit();
    return true;
  }
  function deleteSelected() {
    if (!doc) return;
    cleanSelection();
    if (selected.length === 0) return;
    const gone = new Set(selected);
    doc.solids = doc.solids.filter((_, i) => !gone.has(i));
    selected = [];
    hover = -1;
    commit();
  }

  function loadDef(def, { asNew = false } = {}) {
    const d = normalizeMapDef(def);
    doc = {
      id: asNew ? null : d.id || null,
      name: d.name,
      w: d.w,
      h: d.h,
      solids: d.solids,
    };
    savedSig = doc.id ? sig() : '';
    selected = [];
    hover = -1;
    poly = null;
    drag = null;
    clipboard = null;
    pasteCount = 0;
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

  // ---------- WASD 平移画布 ----------
  function panAny() {
    return panKeys.KeyW || panKeys.KeyA || panKeys.KeyS || panKeys.KeyD;
  }
  function stopPan() {
    for (const c of PAN_CODES) panKeys[c] = false;
    if (panRaf) {
      cancelAnimationFrame(panRaf);
      panRaf = 0;
    }
    panLast = 0;
  }
  function ensurePan() {
    if (panRaf) return;
    panLast = 0;
    panRaf = requestAnimationFrame(panTick);
  }
  function panTick(ts) {
    panRaf = 0;
    if (!isOpen || !doc || !panAny()) {
      panLast = 0;
      return;
    }
    const dt = panLast ? Math.min(0.05, (ts - panLast) / 1000) : 1 / 60;
    panLast = ts;
    const dx = (panKeys.KeyD ? 1 : 0) - (panKeys.KeyA ? 1 : 0);
    const dy = (panKeys.KeyS ? 1 : 0) - (panKeys.KeyW ? 1 : 0);
    if (dx !== 0 || dy !== 0) {
      // 屏幕速度恒定（放大时世界位移相应变小）
      const speed = PAN_SPEED / cam.zoom;
      cam.x += dx * speed * dt;
      cam.y += dy * speed * dt;
      clampCam();
      atFit = false;
      scheduleDraw();
    }
    if (panAny()) panRaf = requestAnimationFrame(panTick);
    else panLast = 0;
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
      `数字 1-5 切换工具 · WASD / 右键拖动平移 · 滚轮缩放 · 吸附 ${GRID}px · Ctrl+Z / Ctrl+Y 撤销重做`;
  }

  function updateUI() {
    if (!doc) return;
    cleanSelection();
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
    el.del.disabled = selected.length === 0;

    for (const b of el.tools.querySelectorAll('.ed-tool')) {
      b.classList.toggle('active', b.dataset.tool === tool);
    }
    for (const b of el.mats.querySelectorAll('.ed-mat')) {
      b.classList.toggle('active', b.dataset.mat === mat);
    }

    // 状态栏信息
    if (poly) {
      el.info.textContent = `多边形：已加 ${poly.points.length} 个点（回车 / 双击 / 点起点闭合，Esc 取消）`;
    } else if (selected.length === 1) {
      const s = doc.solids[selected[0]];
      const b = shapeBounds(s);
      el.info.textContent = `已选：${SHAPE_NAMES[s.shape || 'rect']} · ${getMaterial(s.mat).name} · ${Math.round(b.w)}×${Math.round(b.h)}`;
    } else if (selected.length > 1) {
      const b = selectionBounds();
      el.info.textContent = b
        ? `已选 ${selected.length} 个图形 · 包围盒 ${Math.round(b.w)}×${Math.round(b.h)}（可一起拖动）`
        : `已选 ${selected.length} 个图形`;
    } else {
      el.info.textContent = `未选中 · 共 ${doc.solids.length} 个图形`;
    }

    // 光标
    let cursor = 'crosshair';
    if (drag && (drag.type === 'pan' || drag.type === 'rpan' || drag.type === 'move')) {
      cursor = drag.type === 'rpan' && !drag.moved ? 'default' : 'grabbing';
    } else if (tool === 'select') {
      cursor = hover >= 0 ? 'move' : 'default';
    } else if (tool === 'eraser') {
      cursor = 'pointer';
    }
    canvas.style.cursor = cursor;
  }

  // ---------- 工具 / 材质 ----------
  function setTool(t) {
    if (!TOOL_NAMES[t] || tool === t) return;
    if (poly) poly = null;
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
    if (tool === 'select' && doc) {
      cleanSelection();
      if (selected.length > 0) {
        let changed = false;
        for (const i of selected) {
          if (doc.solids[i].mat !== id) {
            doc.solids[i].mat = id;
            changed = true;
          }
        }
        if (changed) {
          commit();
          return;
        }
      }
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
    if (!drag && hover >= 0 && hover < doc.solids.length && !isSelected(hover) && (tool === 'eraser' || tool === 'select')) {
      strokeShape(
        doc.solids[hover],
        tool === 'eraser' ? 'rgba(255,93,112,0.9)' : 'rgba(220,230,255,0.55)',
        2,
        null
      );
    }

    // 选中轮廓（支持多选）+ 包围盒角点
    cleanSelection();
    if (selected.length > 0) {
      for (const i of selected) {
        const s = doc.solids[i];
        if (!s) continue;
        strokeShape(s, 'rgba(255,209,102,0.32)', 6, null);
        strokeShape(s, '#ffd166', 2.2, [6, 4]);
      }
      const b = selectionBounds();
      if (b) {
        if (selected.length > 1) {
          const pad = 5 / k;
          ctx.save();
          ctx.strokeStyle = 'rgba(255,209,102,0.55)';
          ctx.lineWidth = 1.2 / k;
          ctx.setLineDash([5 / k, 4 / k]);
          ctx.strokeRect(b.x - pad, b.y - pad, b.w + pad * 2, b.h + pad * 2);
          ctx.restore();
        }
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
      ctx.restore();
    }

    // 框选矩形
    if (drag && drag.type === 'marquee' && drag.moved) {
      const x0 = Math.min(drag.startWX, drag.curWX);
      const y0 = Math.min(drag.startWY, drag.curWY);
      const x1 = Math.max(drag.startWX, drag.curWX);
      const y1 = Math.max(drag.startWY, drag.curWY);
      ctx.save();
      ctx.fillStyle = 'rgba(94,234,212,0.10)';
      ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
      ctx.strokeStyle = '#5eead4';
      ctx.lineWidth = 1.6 / k;
      ctx.setLineDash([7 / k, 5 / k]);
      ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
      ctx.restore();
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
    selected = selected.filter((k) => k !== i).map((k) => (k > i ? k - 1 : k));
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

  // ---------- 复制 / 粘贴 ----------
  function copySelection() {
    if (!doc) return false;
    cleanSelection();
    if (selected.length === 0) {
      toast('先选中要复制的图形');
      return false;
    }
    const shapes = selected.map((i) => JSON.parse(JSON.stringify(doc.solids[i])));
    const bounds = unionBounds(shapes);
    clipboard = { shapes, bounds };
    pasteCount = 0;
    toast(`已复制 ${shapes.length} 个图形`);
    return true;
  }

  function pasteClipboard() {
    if (!doc) return false;
    if (!clipboard || clipboard.shapes.length === 0) {
      toast('剪贴板是空的，先选中图形按 Ctrl+C 复制');
      return false;
    }
    const shapes = clipboard.shapes;
    if (doc.solids.length + shapes.length > MAX_SOLIDS) {
      toast(`一张地图最多 ${MAX_SOLIDS} 个图形，放不下这次粘贴`);
      return false;
    }
    const b = clipboard.bounds;
    pasteCount++;
    let dx = PASTE_STEP * pasteCount;
    let dy = PASTE_STEP * pasteCount;
    // 右下放不下时改往左上错开，最后再整体夹回地图内
    if (b.x + b.w + dx > doc.w) dx = -PASTE_STEP * pasteCount;
    if (b.y + b.h + dy > doc.h) dy = -PASTE_STEP * pasteCount;
    if (b.w <= doc.w) dx = clamp(b.x + dx, 0, doc.w - b.w) - b.x;
    else dx = -b.x;
    if (b.h <= doc.h) dy = clamp(b.y + dy, 0, doc.h - b.h) - b.y;
    else dy = -b.y;

    const newIndices = [];
    for (const s of shapes) {
      const c = JSON.parse(JSON.stringify(s));
      translateShape(c, dx, dy);
      const v = validateShape(c);
      if (!v) continue;
      doc.solids.push(v);
      newIndices.push(doc.solids.length - 1);
    }
    if (newIndices.length === 0) {
      toast('粘贴失败：图形超出地图范围');
      return false;
    }
    selected = newIndices;
    hover = -1;
    commit();
    toast(`已粘贴 ${newIndices.length} 个图形`);
    return true;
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

  function startMoveDrag(indices, m) {
    const orig = indices.map((i) => JSON.parse(JSON.stringify(doc.solids[i])));
    drag = {
      type: 'move',
      button: 0,
      indices: indices.slice(),
      orig,
      bounds: unionBounds(orig),
      startWX: m.wx,
      startWY: m.wy,
      appliedX: 0,
      appliedY: 0,
      moved: false,
    };
  }

  function startMarquee(m, additive) {
    // 没有按 Ctrl 的框选：从空选择开始；按住 Ctrl 拖框是在已选基础上加选
    const base = additive ? selected.filter((i) => doc.solids[i]).slice() : [];
    if (!additive) selected = [];
    drag = {
      type: 'marquee',
      button: 0,
      startWX: m.wx,
      startWY: m.wy,
      curWX: m.wx,
      curWY: m.wy,
      base,
      moved: false,
    };
  }

  function onCanvasMouseDown(e) {
    if (!isOpen || !doc) return;
    const m = mouseWorld(e);
    mouseWX = m.wx;
    mouseWY = m.wy;
    mouseInside = true;

    // 中键：平移画布
    if (e.button === 1) {
      e.preventDefault();
      disarm();
      drag = { type: 'pan', button: 1, startCX: e.clientX, startCY: e.clientY, camX: cam.x, camY: cam.y };
      atFit = false;
      updateUI();
      return;
    }
    // 右键：按住拖动平移画布（没拖动就松开时，多边形撤一点 / 选择工具取消选中）
    if (e.button === 2) {
      e.preventDefault();
      disarm();
      drag = { type: 'rpan', button: 2, startCX: e.clientX, startCY: e.clientY, camX: cam.x, camY: cam.y, moved: false };
      return;
    }
    if (e.button !== 0) return;
    e.preventDefault();

    // 空格 + 左键：平移画布
    if (spaceDown) {
      disarm();
      drag = { type: 'pan', button: 0, startCX: e.clientX, startCY: e.clientY, camX: cam.x, camY: cam.y };
      atFit = false;
      updateUI();
      return;
    }

    disarm();

    if (tool === 'select') {
      const hit = pick(m.wx, m.wy);
      const ctrl = e.ctrlKey || e.metaKey;
      if (ctrl) {
        // Ctrl + 左键：点中图形加选 / 减选；点空白处则可拖出加选框
        if (hit >= 0) {
          if (isSelected(hit)) selected = selected.filter((i) => i !== hit);
          else selected = [...selected, hit].sort((a, b) => a - b);
          updateUI();
          scheduleDraw();
        } else {
          startMarquee(m, true);
          updateUI();
          scheduleDraw();
        }
        return;
      }
      if (hit >= 0) {
        // 点中已选中的图形：保留多选并整体拖动；点中未选中的图形：只选中它再拖动
        if (!isSelected(hit)) selected = [hit];
        startMoveDrag(selected.slice(), m);
      } else {
        // 空白处按住左键：拖出矩形选框
        startMarquee(m, false);
      }
      updateUI();
      scheduleDraw();
      return;
    }

    if (tool === 'rect' || tool === 'ellipse') {
      const p = snapPoint(m.wx, m.wy);
      drag = { type: tool, button: 0, startX: p.x, startY: p.y, curX: p.x, curY: p.y, shift: e.shiftKey };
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
      drag = { type: 'erase', button: 0, changed: false };
      if (eraseAt(m.wx, m.wy)) {
        drag.changed = true;
        updateUI();
        scheduleDraw();
      }
      return;
    }
  }

  function updateMarqueeSelection(d) {
    const x0 = Math.min(d.startWX, d.curWX);
    const y0 = Math.min(d.startWY, d.curWY);
    const x1 = Math.max(d.startWX, d.curWX);
    const y1 = Math.max(d.startWY, d.curWY);
    const next = new Set(d.base);
    if (d.moved) {
      for (let i = 0; i < doc.solids.length; i++) {
        if (boundsInside(shapeBounds(doc.solids[i]), x0, y0, x1, y1)) next.add(i);
      }
    }
    const arr = [...next].sort((a, b) => a - b);
    if (arr.length !== selected.length || arr.some((v, i) => v !== selected[i])) {
      selected = arr;
      updateUI();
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
      } else if (drag.type === 'rpan') {
        const dxs = e.clientX - drag.startCX;
        const dys = e.clientY - drag.startCY;
        if (!drag.moved && Math.hypot(dxs, dys) >= PAN_THRESHOLD) {
          drag.moved = true;
          atFit = false;
          canvas.style.cursor = 'grabbing';
        }
        if (drag.moved) {
          cam.x = drag.camX - dxs / cam.zoom;
          cam.y = drag.camY - dys / cam.zoom;
          clampCam();
          scheduleDraw();
        }
      } else if (drag.type === 'move') {
        const rawDx = m.wx - drag.startWX;
        const rawDy = m.wy - drag.startWY;
        const b = drag.bounds;
        let tx = snapOn ? Math.round((b.x + rawDx) / GRID) * GRID - b.x : rawDx;
        let ty = snapOn ? Math.round((b.y + rawDy) / GRID) * GRID - b.y : rawDy;
        const minTx = Math.min(0, -b.x);
        const maxTx = Math.max(minTx, doc.w - b.x - b.w);
        const minTy = Math.min(0, -b.y);
        const maxTy = Math.max(minTy, doc.h - b.y - b.h);
        tx = clamp(tx, minTx, maxTx);
        ty = clamp(ty, minTy, maxTy);
        if (tx !== drag.appliedX || ty !== drag.appliedY) {
          for (let k = 0; k < drag.indices.length; k++) {
            const ns = JSON.parse(JSON.stringify(drag.orig[k]));
            translateShape(ns, tx, ty);
            doc.solids[drag.indices[k]] = ns;
          }
          drag.appliedX = tx;
          drag.appliedY = ty;
          drag.moved = true;
          updateUI();
          scheduleDraw();
        }
      } else if (drag.type === 'marquee') {
        drag.curWX = m.wx;
        drag.curWY = m.wy;
        if (!drag.moved) {
          const s = toScreen(drag.startWX, drag.startWY);
          const sx = e.clientX - canvas.getBoundingClientRect().left;
          const sy = e.clientY - canvas.getBoundingClientRect().top;
          if (Math.hypot(s.x - sx, s.y - sy) >= PAN_THRESHOLD) drag.moved = true;
        }
        updateMarqueeSelection(drag);
        scheduleDraw();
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

    // 未拖拽：悬停高亮与光标（Ctrl 悬停时提示可加选 / 减选）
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
          for (let k = 0; k < d.indices.length; k++) doc.solids[d.indices[k]] = d.orig[k];
          selected = d.indices.slice();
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
    } else if (d.type === 'marquee') {
      updateUI();
      scheduleDraw();
    } else {
      // pan 等
      updateUI();
      scheduleDraw();
    }
    if (doc) updateUI();
  }

  // 右键没有拖动就松开：多边形撤一点；选择工具取消选中
  function finishRightPan() {
    const moved = drag ? drag.moved : false;
    drag = null;
    if (!moved) {
      if (tool === 'poly' && poly) {
        popPolyPoint();
        return;
      }
      if (tool === 'select') {
        selected = [];
        hover = -1;
      }
    }
    updateUI();
    scheduleDraw();
  }

  function onWindowMouseUp(e) {
    if (!isOpen || !drag) return;
    if (e && e.button !== undefined && e.button !== drag.button) return;
    if (drag.type === 'rpan') {
      finishRightPan();
      return;
    }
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
  }

  // ---------- 键盘 ----------
  function nudge(dx, dy, e) {
    if (!doc) return;
    cleanSelection();
    const b = selectionBounds();
    if (selected.length === 0 || !b) return;
    e.preventDefault();
    const minMx = Math.min(0, -b.x);
    const maxMx = Math.max(minMx, doc.w - b.x - b.w);
    const minMy = Math.min(0, -b.y);
    const maxMy = Math.max(minMy, doc.h - b.y - b.h);
    const mx = clamp(dx, minMx, maxMx);
    const my = clamp(dy, minMy, maxMy);
    if (mx === 0 && my === 0) return;
    for (const i of selected) translateShape(doc.solids[i], mx, my);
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
      if (drag) return;
      if (e.shiftKey) redo();
      else undo();
      return;
    }
    if (ctrl && e.code === 'KeyY') {
      e.preventDefault();
      if (drag) return;
      redo();
      return;
    }
    if (ctrl && e.code === 'KeyC') {
      e.preventDefault();
      if (!drag) copySelection();
      return;
    }
    if (ctrl && e.code === 'KeyV') {
      e.preventDefault();
      if (!drag) pasteClipboard();
      return;
    }
    if (ctrl || e.altKey) return;

    // WASD：按住平移画布
    if (PAN_SET.has(e.code)) {
      e.preventDefault();
      if (!panKeys[e.code]) {
        panKeys[e.code] = true;
        ensurePan();
      }
      return;
    }

    if (e.code === 'Space') {
      e.preventDefault();
      spaceDown = true;
      return;
    }

    // 数字 1-5 切换工具：1 选择 / 2 矩形 / 3 椭圆 / 4 多边形 / 5 橡皮擦
    const tk = TOOL_BY_KEY[e.code];
    if (tk) {
      e.preventDefault();
      setTool(tk);
      return;
    }

    switch (e.code) {
      case 'Delete':
        e.preventDefault();
        if (poly) popPolyPoint();
        else deleteSelected();
        break;
      case 'Backspace':
        if (poly) {
          e.preventDefault();
          popPolyPoint();
        } else if (selected.length > 0) {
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
          selected = [];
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
    if (PAN_SET.has(e.code)) {
      panKeys[e.code] = false;
      if (!panAny()) stopPan();
    }
  }

  function onWindowBlur() {
    spaceDown = false;
    stopPan();
    if (!drag) return;
    if (drag.type === 'pan' || drag.type === 'rpan' || drag.type === 'marquee') {
      drag = null;
      updateUI();
      scheduleDraw();
    } else {
      finishDrag(true);
    }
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
    cleanSelection();
    hover = -1;
    resetHistory();
    refreshList();
    updateUI();
    scheduleDraw();
    if (wasBuiltin) toast(`内置地图已另存为「${doc.name}」，可在右侧列表看到`);
    else if (wasNew) toast(`已保存「${doc.name}」到本地`);
    else toast(`已保存「${doc.name}」`);
    return saved;
  }

  function safeFileName(name) {
    const base = String(name || '').replace(/\s+/g, ' ').trim() || '未命名地图';
    return base.replace(/[\\/:*?"<>|]/g, '_').slice(0, 40) || '未命名地图';
  }

  // 导出为 .json 文件下载到本机（不依赖浏览器本地存储，可备份 / 分享 / 再导入）
  function doExport() {
    if (!doc) return null;
    if (doc.solids.length === 0) {
      toast('地图是空的，先画点图形再导出');
      return null;
    }
    const name = (doc.name || '').trim() || '未命名地图';
    const json = store.serializeMapFile({ name, w: doc.w, h: doc.h, solids: doc.solids });
    const filename = `${safeFileName(name)}.json`;
    try {
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (err) {
      toast('导出失败：当前浏览器不支持文件下载');
      return null;
    }
    toast(`已导出地图文件「${filename}」`);
    return filename;
  }

  function pickImportFile() {
    if (!el.file) return;
    el.file.value = '';
    el.file.click();
  }

  async function onFilePicked(e) {
    const f = e.target.files && e.target.files[0];
    if (el.file) el.file.value = '';
    if (!f || !isOpen) return;
    let text = '';
    try {
      text = await f.text();
    } catch (err) {
      toast('读取文件失败');
      return;
    }
    if (!isOpen) return;
    const res = store.parseMapFile(text);
    if (!res.ok) {
      toast(`导入失败：${res.error}`);
      return;
    }
    loadDef(res.def, { asNew: true });
    atFit = true;
    fitView();
    updateTip();
    updateUI();
    refreshList();
    scheduleDraw();
    toast(`已导入「${doc.name}」，点「保存」或「使用当前地图」应用`);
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
  if (el.exportBtn) el.exportBtn.addEventListener('click', doExport);
  if (el.importBtn) {
    el.importBtn.addEventListener('click', () => {
      if (isDirty()) armClick(el.importBtn, '确认导入，放弃修改', pickImportFile);
      else pickImportFile();
    });
  }
  if (el.file) el.file.addEventListener('change', onFilePicked);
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
    stopPan();
    cancelPoly();
    if (drag) drag = null;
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
      selected: selected.slice(),
      selectedCount: selected.length,
      hover,
      snap: snapOn,
      solids: doc ? doc.solids.length : 0,
      id: doc ? doc.id : null,
      dirty: isDirty(),
      undo: hIndex,
      redo: history.length - 1 - hIndex,
      clipboard: clipboard ? clipboard.shapes.length : 0,
      polyPoints: poly ? poly.points.length : 0,
      panning: panAny(),
      drag: drag ? drag.type : null,
    }),
    setTool,
    setMat,
    undo,
    redo,
    copy: copySelection,
    paste: pasteClipboard,
    exportFile: doExport,
  };
}
