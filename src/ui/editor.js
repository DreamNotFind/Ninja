// 地图编辑器：在画布上绘制矩形 / 椭圆 / 多边形 / 模型 / 橡皮擦，选择（框选、Ctrl 多选、整体拖动、复制粘贴），
// 材质（暗 / 亮 15 种）、背景主题（暗 / 亮 8 种）、装饰模型（12 种，不碰撞）、地图尺寸档位，
// 撤销重做，保存到本地（mapstore）、导出 / 导入 .json 文件、加载、删除、设为当前并使用。
// 左侧栏只放「背景 / 材质 / 模型」三个入口，点击后在画布右侧展开素材抽屉。
// 编辑器里的模型以 50% 透明度绘制（游戏地图内同样是 50%）；渲染直接复用 drawSolid / drawProp / drawBackdrop，所见即所得。
import { clamp } from '../core/math.js';
import { MATERIALS, getMaterial } from '../game/materials.js';
import { BACKGROUNDS, getBackground, normalizeBackground } from '../game/backgrounds.js';
import { PROPS, getProp, DEFAULT_PROP } from '../game/props.js';
import {
  normalizeMapDef, createBlankMap, MIN_SHAPE_SIZE, MAX_SOLIDS, MAX_PROPS, MAX_POLY_POINTS,
  BUILTIN_ID, NAME_MAX, MAP_W, MAP_H, MAP_MIN_W, MAP_MIN_H, MAP_MAX_W, MAP_MAX_H, MAP_PRESETS,
} from '../game/mapdef.js';
import { solidContainsPoint, translateShape, shapeBounds, polygonArea } from '../game/geometry.js';
import { drawSolid, traceSolidPath } from '../render/solidart.js';
import { createBackground, drawBackdrop } from '../render/background.js';
import { drawProp, drawPropIcon, PROP_ALPHA } from '../render/propart.js';
import * as store from './mapstore.js';

const GRID = 10;
const HISTORY_MAX = 100;
const ZOOM_MIN = 0.04;
const ZOOM_MAX = 4;
const CLOSE_PX = 12; // 多边形点回起点闭合的屏幕半径
const PAN_SPEED = 620; // WASD 平移画布速度（屏幕像素/秒）
const PAN_THRESHOLD = 3; // 右键移动超过多少屏幕像素才算拖动平移
const PASTE_STEP = 40; // Ctrl+V 每次粘贴的错开距离
const BG_DRAW_TIME = 1.6; // 编辑器里模型 / 背景的静态动画时刻
const BG_PICK_TIME = 1.2;
const PROP_EDITOR_ALPHA = PROP_ALPHA; // 模型显示透明度（与游戏地图内一致，均为 50%）

// 左侧三个素材入口 → 右侧抽屉
const PICKERS = {
  bg: { title: '背景主题', sub: '点击切换地图背景（暗色系 / 亮色系共 8 套，可撤销）' },
  mat: { title: '材质', sub: '选择画笔材质（暗色 9 种 / 亮色 6 种）；选择工具下点选会把选中图形换成该材质' },
  prop: { title: '装饰模型', sub: '选择后自动切到模型工具，点击画布放置（Shift 翻转）；以 50% 透明度显示，不参与碰撞' },
};

const TOOL_NAMES = { select: '选择', rect: '矩形', ellipse: '椭圆', poly: '多边形', prop: '模型', eraser: '橡皮擦' };
const SHAPE_NAMES = { rect: '矩形', ellipse: '椭圆', poly: '多边形' };
const TOOL_TIPS = {
  select: '点选 / 拖动对象，空白处拖框多选，Ctrl+左键加减选；F 翻转模型；右键拖动平移。',
  rect: '按住左键拖出矩形（Shift 正方形）。',
  ellipse: '按住左键拖出外接矩形得到椭圆（Shift 正圆）。',
  poly: '逐点左键添加；点起点 / 双击 / 回车闭合；右键或 Backspace 退一点；Esc 取消。',
  prop: '左键放置模型（Shift 翻转，半透明显示）；点击左侧「模型」换类型。',
  eraser: '点中或按住划过图形 / 模型即可删除（可撤销）。',
};
const TOOL_BY_KEY = {
  Digit1: 'select', Digit2: 'rect', Digit3: 'ellipse', Digit4: 'poly', Digit5: 'eraser', Digit6: 'prop',
  Numpad1: 'select', Numpad2: 'rect', Numpad3: 'ellipse', Numpad4: 'poly', Numpad5: 'eraser', Numpad6: 'prop',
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
    bgs: document.getElementById('ed-bgs'),
    props: document.getElementById('ed-props'),
    preset: document.getElementById('ed-preset'),
    w: document.getElementById('ed-w'),
    h: document.getElementById('ed-h'),
    applySize: document.getElementById('ed-apply-size'),
    snap: document.getElementById('ed-snap'),
    fit: document.getElementById('ed-fit'),
    tip: document.getElementById('ed-tip'),
    coords: document.getElementById('ed-coords'),
    zoom: document.getElementById('ed-zoom'),
    info: document.getElementById('ed-info'),
    list: document.getElementById('ed-list'),
    count: document.getElementById('ed-count'),
    pickers: root.querySelector('.ed-pickers'),
    curBg: document.getElementById('ed-cur-bg'),
    curBgName: document.getElementById('ed-cur-bg-name'),
    curMat: document.getElementById('ed-cur-mat'),
    curMatName: document.getElementById('ed-cur-mat-name'),
    curProp: document.getElementById('ed-cur-prop'),
    curPropName: document.getElementById('ed-cur-prop-name'),
    drawer: document.getElementById('ed-drawer'),
    drawerTitle: document.getElementById('ed-drawer-title'),
    drawerSub: document.getElementById('ed-drawer-sub'),
    drawerClose: document.getElementById('ed-drawer-close'),
  };
  const drawerPanes = el.drawer ? [...el.drawer.querySelectorAll('[data-pane]')] : [];

  // ---------- 状态 ----------
  let isOpen = false;
  let doc = null; // { id, name, w, h, bg, solids, props }
  let savedSig = '';
  let selected = []; // 选中的图形索引（升序，可多选）
  let selProps = []; // 选中的模型索引（升序）
  let hover = -1;
  let hoverProp = -1;
  let tool = 'select';
  let mat = 'stone';
  let propType = DEFAULT_PROP;
  let snapOn = true;
  let history = [];
  let hIndex = -1;
  let poly = null; // { points: [{x,y}] }
  let drag = null; // 当前拖拽会话
  let clipboard = null; // { shapes:[...], props:[...], bounds:{x,y,w,h} } 编辑器内部剪贴板
  let pasteCount = 0;
  let spaceDown = false;
  let shiftDown = false;
  let drawer = null; // 左侧栏右侧展开的素材抽屉：null | 'bg' | 'mat' | 'prop'
  const pickerShown = { bg: null, mat: null, prop: null }; // 入口缩略图缓存，避免每次 updateUI 重画
  let armed = null; // 顶部/列表按钮的二次确认
  const panKeys = { KeyW: false, KeyA: false, KeyS: false, KeyD: false };
  let panRaf = 0;
  let panLast = 0;
  const bgCache = new Map(); // 背景主题 id -> createBackground() 实例（缓存星星 / 粒子布局）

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
      selProps = [];
      return;
    }
    const n = doc.solids.length;
    selected = [...new Set(selected)].filter((i) => Number.isInteger(i) && i >= 0 && i < n).sort((a, b) => a - b);
    const pn = doc.props.length;
    selProps = [...new Set(selProps)].filter((i) => Number.isInteger(i) && i >= 0 && i < pn).sort((a, b) => a - b);
  }
  function isSelected(i) {
    return selected.includes(i);
  }
  function isPropSelected(i) {
    return selProps.includes(i);
  }
  function totalSelected() {
    return selected.length + selProps.length;
  }
  // 模型的包围盒（(x,y) 为底部落地点，向上为负 y）
  function propBounds(p) {
    const d = getProp(p.type) || getProp(DEFAULT_PROP);
    return { x: p.x - d.w / 2, y: p.y - d.h, w: d.w, h: d.h };
  }
  function unionBoxes(boxes) {
    let b = null;
    for (const sb of boxes) {
      if (!sb) continue;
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
  function unionBounds(shapes) {
    return unionBoxes(shapes.map((s) => shapeBounds(s)));
  }
  function selectionBounds() {
    if (!doc || totalSelected() === 0) return null;
    const boxes = [];
    for (const i of selected) if (doc.solids[i]) boxes.push(shapeBounds(doc.solids[i]));
    for (const i of selProps) if (doc.props[i]) boxes.push(propBounds(doc.props[i]));
    return unionBoxes(boxes);
  }
  function boundsInside(b, x0, y0, x1, y1) {
    return b.x >= x0 - 0.01 && b.y >= y0 - 0.01 && b.x + b.w <= x1 + 0.01 && b.y + b.h <= y1 + 0.01;
  }

  // ---------- 文档 / 历史 ----------
  // 文档签名：名称 + 背景 + 图形 + 模型（尺寸变化也会体现在图形/模型坐标外，另加 w/h）
  function sig() {
    return JSON.stringify({ name: doc.name, w: doc.w, h: doc.h, bg: doc.bg, solids: doc.solids, props: doc.props });
  }
  function isDirty() {
    return !!doc && (doc.id === null || sig() !== savedSig);
  }
  // 历史快照：图形 + 模型 + 背景（尺寸改动随图形/模型一起快照）
  function cloneState() {
    return JSON.parse(JSON.stringify({ w: doc.w, h: doc.h, bg: doc.bg, solids: doc.solids, props: doc.props }));
  }
  function applyState(s) {
    doc.w = s.w;
    doc.h = s.h;
    doc.bg = s.bg;
    doc.solids = JSON.parse(JSON.stringify(s.solids));
    doc.props = JSON.parse(JSON.stringify(s.props));
  }
  function resetHistory() {
    history = [cloneState()];
    hIndex = 0;
  }
  // 修改完成后调用：记录快照（与当前相同则不记）、刷新界面与列表
  function commit() {
    if (hIndex >= 0) {
      const cur = cloneState();
      if (JSON.stringify(cur) !== JSON.stringify(history[hIndex])) {
        history.splice(hIndex + 1);
        history.push(cur);
        if (history.length > HISTORY_MAX) history.shift();
        hIndex = history.length - 1;
      }
    }
    updateUI();
    refreshList();
    scheduleDraw();
  }
  function undo() {
    if (!doc || hIndex <= 0) return;
    hIndex--;
    applyState(history[hIndex]);
    afterHistoryJump();
  }
  function redo() {
    if (!doc || hIndex >= history.length - 1) return;
    hIndex++;
    applyState(history[hIndex]);
    afterHistoryJump();
  }
  function afterHistoryJump() {
    selected = [];
    selProps = [];
    hover = -1;
    hoverProp = -1;
    poly = null;
    drag = null;
    syncSizeUI();
    updateUI();
    refreshList();
    if (atFit) fitView();
    else scheduleDraw();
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
    selProps = [];
    hover = -1;
    commit();
    return true;
  }
  // 放置一个装饰模型（不参与碰撞）：返回是否成功
  function addProp(type, wx, wy, flip = false) {
    if (!doc) return false;
    if (!getProp(type)) return false;
    if (doc.props.length >= MAX_PROPS) {
      toast(`一张地图最多 ${MAX_PROPS} 个模型`);
      scheduleDraw();
      return false;
    }
    const x = clamp(snapV(wx), 0, doc.w);
    const y = clamp(snapV(wy), 0, doc.h);
    doc.props.push({ type, x, y, flip: !!flip });
    selProps = [doc.props.length - 1];
    selected = [];
    hoverProp = doc.props.length - 1;
    hover = -1;
    commit();
    return true;
  }
  function deleteSelected() {
    if (!doc) return;
    cleanSelection();
    if (totalSelected() === 0) return;
    if (selected.length > 0) {
      const gone = new Set(selected);
      doc.solids = doc.solids.filter((_, i) => !gone.has(i));
    }
    if (selProps.length > 0) {
      const goneP = new Set(selProps);
      doc.props = doc.props.filter((_, i) => !goneP.has(i));
    }
    selected = [];
    selProps = [];
    hover = -1;
    hoverProp = -1;
    commit();
  }

  function loadDef(def, { asNew = false } = {}) {
    const d = normalizeMapDef(def);
    doc = {
      id: asNew ? null : d.id || null,
      name: d.name,
      w: d.w,
      h: d.h,
      bg: d.bg,
      solids: d.solids,
      props: d.props,
    };
    savedSig = doc.id ? sig() : '';
    selected = [];
    selProps = [];
    hover = -1;
    hoverProp = -1;
    poly = null;
    drag = null;
    clipboard = null;
    pasteCount = 0;
    el.name.value = doc.name;
    resetHistory();
    syncSizeUI();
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
      const bgName = getBackground(m.bg).name;
      meta.textContent =
        `${m.w}×${m.h} · ${m.solids.length} 图形 · ${(m.props || []).length} 模型 · ${bgName}` +
        (m.id === BUILTIN_ID ? '' : ` · ${fmtTime(m.updatedAt)}`);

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

  // ---------- 素材入口（左栏）与右侧抽屉 ----------
  function syncDrawer() {
    if (!el.drawer) return;
    el.drawer.hidden = !drawer;
    for (const p of drawerPanes) p.hidden = p.dataset.pane !== drawer;
    if (el.pickers) {
      for (const b of el.pickers.querySelectorAll('.ed-picker')) {
        const on = b.dataset.picker === drawer;
        b.classList.toggle('active', on);
        b.setAttribute('aria-expanded', String(on));
      }
    }
    if (drawer && PICKERS[drawer]) {
      if (el.drawerTitle) el.drawerTitle.textContent = PICKERS[drawer].title;
      if (el.drawerSub) el.drawerSub.textContent = PICKERS[drawer].sub;
      const body = el.drawer.querySelector('.ed-drawer-body');
      if (body) body.scrollTop = 0;
    }
  }

  // 点击左侧「背景 / 材质 / 模型」：再点一次同一个按钮收起；点别的切换抽屉内容
  function openDrawer(kind) {
    if (!PICKERS[kind]) return;
    drawer = drawer === kind ? null : kind;
    syncDrawer();
    if (drawer && el.drawer) {
      const active = el.drawer.querySelector(`[data-pane="${drawer}"] .active`);
      if (active && active.scrollIntoView) active.scrollIntoView({ block: 'nearest' });
    }
  }

  function closeDrawer() {
    if (!drawer) return;
    drawer = null;
    syncDrawer();
  }

  // 刷新左栏三个入口的当前缩略图与名称（仅在变化时重画）
  function updatePickers() {
    if (!doc) return;
    if (pickerShown.bg !== doc.bg && el.curBg) {
      pickerShown.bg = doc.bg;
      const c = el.curBg.getContext('2d');
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.clearRect(0, 0, el.curBg.width, el.curBg.height);
      c.save();
      c.scale(2, 2);
      drawBackdrop(c, { cssW: 48, cssH: 34 }, { x: 1800, y: 1200 }, BG_PICK_TIME, bgStateFor(doc.bg));
      c.restore();
      if (el.curBgName) el.curBgName.textContent = getBackground(doc.bg).name;
    }
    if (pickerShown.mat !== mat && el.curMat) {
      pickerShown.mat = mat;
      const m = getMaterial(mat);
      const c = el.curMat.getContext('2d');
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.clearRect(0, 0, el.curMat.width, el.curMat.height);
      c.save();
      c.scale(2, 2);
      c.fillStyle = m.tone === 'light' ? '#1c2748' : '#0b1126';
      c.fillRect(0, 0, 48, 34);
      drawSolid(c, { shape: 'rect', mat: m.id, x: 3, y: 4, w: 42, h: 26 }, { strokeScale: 0.8 });
      c.restore();
      if (el.curMatName) el.curMatName.textContent = m.name;
    }
    if (pickerShown.prop !== propType && el.curProp) {
      pickerShown.prop = propType;
      const p = getProp(propType) || getProp(DEFAULT_PROP);
      const c = el.curProp.getContext('2d');
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.clearRect(0, 0, el.curProp.width, el.curProp.height);
      c.save();
      c.scale(2, 2);
      drawPropIcon(c, p.id, 48, 34, BG_DRAW_TIME, { pad: 2 });
      c.restore();
      if (el.curPropName) el.curPropName.textContent = p.name;
    }
  }

  function updateTip() {
    if (!el.tip) return;
    const cur = getProp(propType) || getProp(DEFAULT_PROP);
    const extra = tool === 'prop' ? `当前模型：<b>${cur.name}</b> · ` : '';
    el.tip.innerHTML =
      `<b>${TOOL_NAMES[tool]}</b> ${TOOL_TIPS[tool]}<br/>` +
      `<span class="ed-tip-keys">${extra}1-6 切工具 · WASD / 右键平移 · 滚轮缩放 · 吸附 ${GRID}px · Ctrl+Z / Y 撤销重做</span>`;
  }

  function updateUI() {
    if (!doc) return;
    cleanSelection();
    updatePickers();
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
    el.del.disabled = totalSelected() === 0;

    for (const b of el.tools.querySelectorAll('.ed-tool')) {
      b.classList.toggle('active', b.dataset.tool === tool);
    }
    for (const b of el.mats.querySelectorAll('.ed-mat')) {
      b.classList.toggle('active', b.dataset.mat === mat);
    }
    if (el.props) {
      for (const b of el.props.querySelectorAll('.ed-prop')) {
        b.classList.toggle('active', b.dataset.prop === propType);
      }
    }
    if (el.bgs) {
      for (const b of el.bgs.querySelectorAll('.ed-bg')) {
        b.classList.toggle('active', b.dataset.bg === doc.bg);
      }
    }

    // 状态栏信息
    if (poly) {
      el.info.textContent = `多边形：已加 ${poly.points.length} 个点（回车 / 双击 / 点起点闭合，Esc 取消）`;
    } else if (totalSelected() === 1 && selected.length === 1) {
      const s = doc.solids[selected[0]];
      const b = shapeBounds(s);
      el.info.textContent = `已选：${SHAPE_NAMES[s.shape || 'rect']} · ${getMaterial(s.mat).name} · ${Math.round(b.w)}×${Math.round(b.h)}`;
    } else if (totalSelected() === 1 && selProps.length === 1) {
      const pr = doc.props[selProps[0]];
      const d = getProp(pr.type);
      el.info.textContent = `已选：模型 ${d ? d.name : pr.type}${pr.flip ? '（已翻转）' : ''} · 拖动移动 / F 翻转 / Delete 删除`;
    } else if (totalSelected() > 1) {
      const b = selectionBounds();
      const parts = [];
      if (selected.length) parts.push(`图形 ${selected.length}`);
      if (selProps.length) parts.push(`模型 ${selProps.length}`);
      el.info.textContent = b
        ? `已选 ${totalSelected()} 个对象（${parts.join(' + ')}）· 包围盒 ${Math.round(b.w)}×${Math.round(b.h)}（可一起拖动）`
        : `已选 ${totalSelected()} 个对象`;
    } else {
      el.info.textContent = `未选中 · ${doc.solids.length} 图形 · ${doc.props.length} 模型 · 背景 ${getBackground(doc.bg).name}`;
    }

    // 光标
    let cursor = 'crosshair';
    if (drag && (drag.type === 'pan' || drag.type === 'rpan' || drag.type === 'move')) {
      cursor = drag.type === 'rpan' && !drag.moved ? 'default' : 'grabbing';
    } else if (tool === 'select') {
      cursor = hover >= 0 || hoverProp >= 0 ? 'move' : 'default';
    } else if (tool === 'eraser') {
      cursor = 'pointer';
    } else if (tool === 'prop') {
      cursor = 'copy';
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

  // 选择模型类型（点击调色板时也会自动切到「模型」工具）
  function setPropType(id) {
    const p = getProp(id);
    if (!p) return;
    propType = p.id;
    // 从抽屉里选了模型就收起抽屉，方便直接回到画布放置
    if (drawer === 'prop') closeDrawer();
    if (tool !== 'prop') setTool('prop');
    else {
      updateTip();
      updateUI();
      scheduleDraw();
    }
  }

  // 切换背景主题：直接修改文档（计入历史，可撤销）
  function setBg(id) {
    if (!doc) return;
    const nid = normalizeBackground(id);
    if (doc.bg === nid) return;
    doc.bg = nid;
    commit();
  }

  // ---------- 地图尺寸 ----------
  function readSize() {
    const bw = doc ? doc.w : MAP_W;
    const bh = doc ? doc.h : MAP_H;
    const w = Number(el.w && el.w.value);
    const h = Number(el.h && el.h.value);
    return {
      w: Math.round(clamp(Number.isFinite(w) && w > 0 ? w : bw, MAP_MIN_W, MAP_MAX_W)),
      h: Math.round(clamp(Number.isFinite(h) && h > 0 ? h : bh, MAP_MIN_H, MAP_MAX_H)),
    };
  }
  function syncSizeUI() {
    if (!doc) return;
    if (el.w) el.w.value = String(doc.w);
    if (el.h) el.h.value = String(doc.h);
    if (el.preset) {
      let pid = 'custom';
      for (const p of MAP_PRESETS) {
        if (p.w === doc.w && p.h === doc.h) {
          pid = p.id;
          break;
        }
      }
      el.preset.value = pid;
    }
  }
  function applySize() {
    if (!doc) return;
    const { w, h } = readSize();
    if (w === doc.w && h === doc.h) {
      syncSizeUI();
      return;
    }
    doc.w = w;
    doc.h = h;
    // 模型必须留在地图内；图形允许暂时越界（给出提示，可撤销）
    for (const p of doc.props) {
      p.x = clamp(p.x, 0, w);
      p.y = clamp(p.y, 0, h);
    }
    let out = 0;
    for (const s of doc.solids) {
      if (s.x + s.w > w + 1 || s.y + s.h > h + 1) out++;
    }
    syncSizeUI();
    commit();
    if (atFit) fitView();
    else scheduleDraw();
    if (out > 0) toast(`地图尺寸已改为 ${w}×${h}，有 ${out} 个图形超出新边界`);
    else toast(`地图尺寸已改为 ${w}×${h}`);
  }

  // ---------- 材质色板（暗色 / 亮色分组） ----------
  function buildMats() {
    el.mats.innerHTML = '';
    const groups = [
      { tone: 'dark', label: '暗色系' },
      { tone: 'light', label: '亮色系' },
    ];
    for (const g of groups) {
      const list = MATERIALS.filter((m) => (m.tone || 'dark') === g.tone);
      if (list.length === 0) continue;
      const group = document.createElement('div');
      group.className = 'ed-mat-group';
      group.dataset.tone = g.tone;
      const head = document.createElement('div');
      head.className = 'ed-mat-head';
      head.textContent = g.label;
      const grid = document.createElement('div');
      grid.className = 'ed-mat-grid';
      for (const m of list) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ed-mat ' + g.tone;
        btn.dataset.mat = m.id;
        btn.title = `${m.name}（${g.label}）：${m.desc || ''}`;
        const cv = document.createElement('canvas');
        cv.width = 104;
        cv.height = 68;
        const c = cv.getContext('2d');
        c.scale(2, 2);
        c.fillStyle = g.tone === 'light' ? '#1c2748' : '#0b1126';
        c.fillRect(0, 0, 52, 34);
        drawSolid(c, { shape: 'rect', mat: m.id, x: 3, y: 4, w: 46, h: 26 }, { strokeScale: 0.8 });
        const name = document.createElement('span');
        name.textContent = m.name;
        btn.append(cv, name);
        btn.addEventListener('click', () => setMat(m.id));
        grid.appendChild(btn);
      }
      group.append(head, grid);
      el.mats.appendChild(group);
    }
  }

  // ---------- 背景主题色板（暗色 / 亮色分组） ----------
  function bgStateFor(id) {
    let s = bgCache.get(id);
    if (!s) {
      s = createBackground(id);
      bgCache.set(id, s);
    }
    return s;
  }

  function buildBgs() {
    if (!el.bgs) return;
    el.bgs.innerHTML = '';
    const groups = [
      { tone: 'dark', label: '暗色系' },
      { tone: 'light', label: '亮色系' },
    ];
    for (const g of groups) {
      const list = BACKGROUNDS.filter((b) => b.tone === g.tone);
      if (list.length === 0) continue;
      const group = document.createElement('div');
      group.className = 'ed-bg-group';
      group.dataset.tone = g.tone;
      const head = document.createElement('div');
      head.className = 'ed-bg-head';
      head.textContent = g.label;
      const grid = document.createElement('div');
      grid.className = 'ed-bg-grid';
      for (const b of list) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ed-bg ' + g.tone;
        btn.dataset.bg = b.id;
        btn.title = `${b.name}（${g.label}）：${b.desc || ''}`;
        const cv = document.createElement('canvas');
        cv.width = 176;
        cv.height = 96;
        const c = cv.getContext('2d');
        drawBackdrop(c, { cssW: 176, cssH: 96 }, { x: 1800, y: 1200 }, BG_PICK_TIME, bgStateFor(b.id));
        const name = document.createElement('span');
        name.textContent = b.name;
        btn.append(cv, name);
        btn.addEventListener('click', () => setBg(b.id));
        grid.appendChild(btn);
      }
      group.append(head, grid);
      el.bgs.appendChild(group);
    }
  }

  // ---------- 模型调色板 ----------
  function buildProps() {
    if (!el.props) return;
    el.props.innerHTML = '';
    for (const p of PROPS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ed-prop';
      btn.dataset.prop = p.id;
      btn.title = `${p.name}：${p.desc || ''}（${p.w}×${p.h}）`;
      const cv = document.createElement('canvas');
      cv.width = 88;
      cv.height = 84;
      const c = cv.getContext('2d');
      c.scale(2, 2);
      drawPropIcon(c, p.id, 44, 42, BG_DRAW_TIME);
      const name = document.createElement('span');
      name.textContent = p.name;
      btn.append(cv, name);
      btn.addEventListener('click', () => setPropType(p.id));
      el.props.appendChild(btn);
    }
  }

  // ---------- 尺寸档位下拉 ----------
  function buildSizePicker() {
    if (!el.preset) return;
    el.preset.innerHTML = '';
    for (const p of MAP_PRESETS) {
      const o = document.createElement('option');
      o.value = p.id;
      o.textContent = `${p.name} · ${p.w}×${p.h}`;
      el.preset.appendChild(o);
    }
    const oc = document.createElement('option');
    oc.value = 'custom';
    oc.textContent = `自定义（${MAP_MIN_W}–${MAP_MAX_W} × ${MAP_MIN_H}–${MAP_MAX_H}）`;
    el.preset.appendChild(oc);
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
    const light = getBackground(doc.bg).tone === 'light';
    const major = light ? 'rgba(20, 44, 88, 0.24)' : 'rgba(150, 180, 255, 0.22)';
    const minor = light ? 'rgba(20, 44, 88, 0.09)' : 'rgba(120, 150, 230, 0.08)';
    ctx.save();
    ctx.lineWidth = 1 / k;
    for (let x = 0; x <= doc.w; x += step) {
      ctx.strokeStyle = x % 500 === 0 ? major : minor;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, doc.h);
      ctx.stroke();
    }
    for (let y = 0; y <= doc.h; y += step) {
      ctx.strokeStyle = y % 500 === 0 ? major : minor;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(doc.w, y);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawPropBox(b, color, widthCss, dashCss) {
    const k = cam.zoom;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = widthCss / k;
    if (dashCss) ctx.setLineDash(dashCss.map((v) => v / k));
    ctx.strokeRect(b.x, b.y, b.w, b.h);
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

    // 地图范围 + 主题背景（裁剪在地图矩形内，随视图缩放）
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, doc.w, doc.h);
    ctx.clip();
    ctx.setTransform(dpr, 0, 0, dpr, dpr * (cw / 2 - cam.x * k), dpr * (ch / 2 - cam.y * k));
    drawBackdrop(
      ctx,
      { cssW: Math.max(1, doc.w * k), cssH: Math.max(1, doc.h * k) },
      { x: 1800, y: 1200 },
      BG_DRAW_TIME,
      bgStateFor(doc.bg)
    );
    ctx.restore();
    ctx.setTransform(dpr * k, 0, 0, dpr * k, dpr * (cw / 2 - cam.x * k), dpr * (ch / 2 - cam.y * k));
    // 轻微压暗，让网格与图形更清晰
    ctx.fillStyle = 'rgba(7, 11, 24, 0.10)';
    ctx.fillRect(0, 0, doc.w, doc.h);
    drawGrid();

    const vx0 = cam.x - cw / (2 * k);
    const vx1 = cam.x + cw / (2 * k);
    const vy0 = cam.y - ch / (2 * k);
    const vy1 = cam.y + ch / (2 * k);

    // 实体
    for (const s of doc.solids) {
      if (s.x + s.w + 40 < vx0 || s.x - 40 > vx1 || s.y + s.h + 40 < vy0 || s.y - 40 > vy1) continue;
      drawSolid(ctx, s, { strokeScale });
    }

    // 装饰模型（画在地形之上，与游戏内一致；统一 50% 透明度，便于看清遮挡关系）
    for (let i = 0; i < doc.props.length; i++) {
      const pr = doc.props[i];
      if (pr.x + 180 < vx0 || pr.x - 180 > vx1 || pr.y + 20 < vy0 || pr.y - 260 > vy1) continue;
      drawProp(ctx, pr, BG_DRAW_TIME, { alpha: PROP_EDITOR_ALPHA });
    }

    // 悬停轮廓
    if (!drag && hoverProp >= 0 && hoverProp < doc.props.length && !isPropSelected(hoverProp) && (tool === 'eraser' || tool === 'select')) {
      drawPropBox(
        propBounds(doc.props[hoverProp]),
        tool === 'eraser' ? 'rgba(255,93,112,0.9)' : 'rgba(220,230,255,0.6)',
        1.8,
        [6, 4]
      );
    }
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
    if (totalSelected() > 0) {
      for (const i of selected) {
        const s = doc.solids[i];
        if (!s) continue;
        strokeShape(s, 'rgba(255,209,102,0.32)', 6, null);
        strokeShape(s, '#ffd166', 2.2, [6, 4]);
      }
      const b = selectionBounds();
      if (b) {
        if (totalSelected() > 1) {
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

    // 选中的模型轮廓
    for (const i of selProps) {
      const pr = doc.props[i];
      if (!pr) continue;
      const b = propBounds(pr);
      drawPropBox(b, 'rgba(255,209,102,0.30)', 6, null);
      drawPropBox(b, '#ffd166', 2.2, [6, 4]);
    }

    // 模型工具的放置预览（按住 Shift 为水平翻转）
    if (tool === 'prop' && !drag && mouseInside) {
      const p = snapPoint(mouseWX, mouseWY);
      const ghost = { type: propType, x: p.x, y: p.y, flip: shiftDown };
      drawProp(ctx, ghost, BG_DRAW_TIME, { alpha: PROP_EDITOR_ALPHA });
      drawPropBox(propBounds(ghost), 'rgba(94,234,212,0.75)', 1.6, [6, 4]);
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

  function pickProp(wx, wy) {
    if (!doc) return -1;
    for (let i = doc.props.length - 1; i >= 0; i--) {
      const b = propBounds(doc.props[i]);
      if (wx >= b.x && wx <= b.x + b.w && wy >= b.y && wy <= b.y + b.h) return i;
    }
    return -1;
  }

  function eraseAt(wx, wy) {
    const pi = pickProp(wx, wy);
    if (pi >= 0) {
      doc.props.splice(pi, 1);
      selProps = selProps.filter((k) => k !== pi).map((k) => (k > pi ? k - 1 : k));
      selected = [];
      hoverProp = -1;
      return true;
    }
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

  // ---------- 复制 / 粘贴（图形与模型一起） ----------
  function copySelection() {
    if (!doc) return false;
    cleanSelection();
    if (totalSelected() === 0) {
      toast('先选中要复制的图形或模型');
      return false;
    }
    const shapes = selected.map((i) => JSON.parse(JSON.stringify(doc.solids[i])));
    const props = selProps.map((i) => JSON.parse(JSON.stringify(doc.props[i])));
    const boxes = [...shapes.map(shapeBounds), ...props.map(propBounds)];
    const bounds = unionBoxes(boxes);
    clipboard = { shapes, props, bounds };
    pasteCount = 0;
    const n = shapes.length + props.length;
    toast(`已复制 ${n} 个对象` + (shapes.length && props.length ? `（图形 ${shapes.length} + 模型 ${props.length}）` : ''));
    return true;
  }

  function pasteClipboard() {
    if (!doc) return false;
    if (!clipboard || clipboard.shapes.length + (clipboard.props ? clipboard.props.length : 0) === 0) {
      toast('剪贴板是空的，先选中图形或模型按 Ctrl+C 复制');
      return false;
    }
    const shapes = clipboard.shapes;
    const props = clipboard.props || [];
    if (doc.solids.length + shapes.length > MAX_SOLIDS) {
      toast(`一张地图最多 ${MAX_SOLIDS} 个图形，放不下这次粘贴`);
      return false;
    }
    if (doc.props.length + props.length > MAX_PROPS) {
      toast(`一张地图最多 ${MAX_PROPS} 个模型，放不下这次粘贴`);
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
    const newProps = [];
    for (const p of props) {
      doc.props.push({
        type: p.type,
        x: clamp(p.x + dx, 0, doc.w),
        y: clamp(p.y + dy, 0, doc.h),
        flip: !!p.flip,
      });
      newProps.push(doc.props.length - 1);
    }
    if (newIndices.length === 0 && newProps.length === 0) {
      toast('粘贴失败：对象超出地图范围');
      return false;
    }
    selected = newIndices;
    selProps = newProps;
    hover = -1;
    hoverProp = -1;
    commit();
    toast(`已粘贴 ${newIndices.length + newProps.length} 个对象`);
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

  function startMoveDrag(indices, propIndices, m) {
    const orig = indices.map((i) => JSON.parse(JSON.stringify(doc.solids[i])));
    const origProps = propIndices.map((i) => JSON.parse(JSON.stringify(doc.props[i])));
    const boxes = [...orig.map(shapeBounds), ...origProps.map(propBounds)];
    drag = {
      type: 'move',
      button: 0,
      indices: indices.slice(),
      propIndices: propIndices.slice(),
      orig,
      origProps,
      bounds: unionBoxes(boxes),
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
    const baseProps = additive ? selProps.filter((i) => doc.props[i]).slice() : [];
    if (!additive) {
      selected = [];
      selProps = [];
    }
    drag = {
      type: 'marquee',
      button: 0,
      startWX: m.wx,
      startWY: m.wy,
      curWX: m.wx,
      curWY: m.wy,
      base,
      baseProps,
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
      const hitProp = pickProp(m.wx, m.wy);
      const hit = hitProp >= 0 ? -1 : pick(m.wx, m.wy);
      const ctrl = e.ctrlKey || e.metaKey;
      if (ctrl) {
        // Ctrl + 左键：点中图形 / 模型加选 / 减选；点空白处则可拖出加选框
        if (hitProp >= 0) {
          if (isPropSelected(hitProp)) selProps = selProps.filter((i) => i !== hitProp);
          else selProps = [...selProps, hitProp].sort((a, b) => a - b);
          updateUI();
          scheduleDraw();
        } else if (hit >= 0) {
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
      if (hitProp >= 0) {
        // 点中模型：未选中则只选它，已选中则保留多选一起拖动
        if (!isPropSelected(hitProp)) {
          selProps = [hitProp];
          selected = [];
        }
        startMoveDrag(selected.slice(), selProps.slice(), m);
      } else if (hit >= 0) {
        // 点中已选中的图形：保留多选并整体拖动；点中未选中的图形：只选中它再拖动
        if (!isSelected(hit)) {
          selected = [hit];
          selProps = [];
        }
        startMoveDrag(selected.slice(), selProps.slice(), m);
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

    if (tool === 'prop') {
      const p = snapPoint(m.wx, m.wy);
      addProp(propType, p.x, p.y, e.shiftKey);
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
    const nextProps = new Set(d.baseProps || []);
    let changed = false;
    if (d.moved) {
      for (let i = 0; i < doc.solids.length; i++) {
        if (boundsInside(shapeBounds(doc.solids[i]), x0, y0, x1, y1)) next.add(i);
      }
      for (let i = 0; i < doc.props.length; i++) {
        if (boundsInside(propBounds(doc.props[i]), x0, y0, x1, y1)) nextProps.add(i);
      }
    }
    const arr = [...next].sort((a, b) => a - b);
    const arrP = [...nextProps].sort((a, b) => a - b);
    if (arr.length !== selected.length || arr.some((v, i) => v !== selected[i])) {
      selected = arr;
      changed = true;
    }
    if (arrP.length !== selProps.length || arrP.some((v, i) => v !== selProps[i])) {
      selProps = arrP;
      changed = true;
    }
    if (changed) updateUI();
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
          for (let k = 0; k < drag.propIndices.length; k++) {
            const op = drag.origProps[k];
            doc.props[drag.propIndices[k]] = {
              type: op.type,
              x: clamp(op.x + tx, 0, doc.w),
              y: clamp(op.y + ty, 0, doc.h),
              flip: !!op.flip,
            };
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

    // 未拖拽：悬停高亮与光标（Ctrl 悬停时提示可加选 / 减选；Shift 用于模型预览翻转）
    shiftDown = !!e.shiftKey;
    let h = -1;
    let hp = -1;
    if (tool === 'select' || tool === 'eraser') {
      hp = pickProp(m.wx, m.wy);
      if (hp < 0) h = pick(m.wx, m.wy);
    }
    if (h !== hover || hp !== hoverProp) {
      hover = h;
      hoverProp = hp;
      updateUI();
      scheduleDraw();
    }
    if (poly || tool === 'prop') scheduleDraw();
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
          for (let k = 0; k < d.propIndices.length; k++) doc.props[d.propIndices[k]] = d.origProps[k];
          selected = d.indices.slice();
          selProps = d.propIndices.slice();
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
        selProps = [];
        hover = -1;
        hoverProp = -1;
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
    if (totalSelected() === 0 || !b) return;
    e.preventDefault();
    const minMx = Math.min(0, -b.x);
    const maxMx = Math.max(minMx, doc.w - b.x - b.w);
    const minMy = Math.min(0, -b.y);
    const maxMy = Math.max(minMy, doc.h - b.y - b.h);
    const mx = clamp(dx, minMx, maxMx);
    const my = clamp(dy, minMy, maxMy);
    if (mx === 0 && my === 0) return;
    for (const i of selected) translateShape(doc.solids[i], mx, my);
    for (const i of selProps) {
      const p = doc.props[i];
      p.x = clamp(p.x + mx, 0, doc.w);
      p.y = clamp(p.y + my, 0, doc.h);
    }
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

    // F：水平翻转选中的模型
    if (e.code === 'KeyF') {
      if (selProps.length > 0) {
        e.preventDefault();
        for (const i of selProps) doc.props[i].flip = !doc.props[i].flip;
        commit();
      }
      return;
    }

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

    // 数字 1-6 切换工具：1 选择 / 2 矩形 / 3 椭圆 / 4 多边形 / 5 橡皮擦 / 6 模型
    const tk = TOOL_BY_KEY[e.code];
    if (tk) {
      e.preventDefault();
      // 数字切换工具时清掉停留在侧栏按钮上的焦点，避免旧选中项留下焦点框
      const ae = document.activeElement;
      if (ae && ae !== document.body && ae.blur && !/^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName)) ae.blur();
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
        } else if (totalSelected() > 0) {
          e.preventDefault();
          deleteSelected();
        }
        break;
      case 'Escape':
        if (drawer) {
          closeDrawer();
        } else if (poly) {
          cancelPoly();
        } else if (drag) {
          finishDrag(false);
        } else {
          selected = [];
          selProps = [];
          hover = -1;
          hoverProp = -1;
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
        bg: doc.bg,
        solids: doc.solids,
        props: doc.props,
      });
    } catch (err) {
      toast('保存失败：本地存储不可用或空间不足');
      return null;
    }
    doc.id = saved.id;
    doc.name = saved.name;
    doc.w = saved.w;
    doc.h = saved.h;
    doc.bg = saved.bg;
    doc.solids = saved.solids;
    doc.props = saved.props;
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
    const json = store.serializeMapFile({ name, w: doc.w, h: doc.h, bg: doc.bg, solids: doc.solids, props: doc.props });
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
    const { w, h } = readSize();
    const def = createBlankMap('新地图', w, h);
    loadDef(def, { asNew: true });
    tool = tool === 'select' ? 'rect' : tool;
    atFit = true;
    fitView();
    updateTip();
    updateUI();
    refreshList();
    scheduleDraw();
    toast(`已新建空白地图（${w}×${h}，自带一条地面）`);
  }

  // ---------- 事件绑定 ----------
  buildMats();
  buildBgs();
  buildProps();
  buildSizePicker();

  if (el.pickers) {
    el.pickers.addEventListener('click', (e) => {
      const b = e.target.closest('.ed-picker');
      if (!b) return;
      openDrawer(b.dataset.picker);
      if (b.blur) b.blur();
    });
  }
  if (el.drawerClose) {
    el.drawerClose.addEventListener('click', () => {
      closeDrawer();
      if (el.drawerClose.blur) el.drawerClose.blur();
    });
  }

  el.tools.addEventListener('click', (e) => {
    const b = e.target.closest('.ed-tool');
    if (!b) return;
    // 点完立即移除焦点，避免之后按数字切工具时旧按钮残留焦点框
    if (b.blur) b.blur();
    setTool(b.dataset.tool);
  });
  el.snap.addEventListener('change', () => {
    snapOn = el.snap.checked;
  });
  if (el.preset) {
    el.preset.addEventListener('change', () => {
      const p = MAP_PRESETS.find((x) => x.id === el.preset.value);
      if (p) {
        if (el.w) el.w.value = String(p.w);
        if (el.h) el.h.value = String(p.h);
      }
    });
  }
  if (el.applySize) el.applySize.addEventListener('click', applySize);
  if (el.w) {
    el.w.addEventListener('input', () => {
      if (el.preset) el.preset.value = 'custom';
    });
  }
  if (el.h) {
    el.h.addEventListener('input', () => {
      if (el.preset) el.preset.value = 'custom';
    });
  }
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
    syncDrawer();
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
    closeDrawer();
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
      propType,
      bg: doc ? doc.bg : null,
      selected: selected.slice(),
      selectedCount: selected.length,
      selectedProps: selProps.slice(),
      selectedPropCount: selProps.length,
      hover,
      hoverProp,
      snap: snapOn,
      solids: doc ? doc.solids.length : 0,
      props: doc ? doc.props.length : 0,
      size: doc ? { w: doc.w, h: doc.h } : null,
      id: doc ? doc.id : null,
      dirty: isDirty(),
      undo: hIndex,
      redo: history.length - 1 - hIndex,
      clipboard: clipboard ? clipboard.shapes.length + (clipboard.props ? clipboard.props.length : 0) : 0,
      polyPoints: poly ? poly.points.length : 0,
      panning: panAny(),
      drag: drag ? drag.type : null,
      drawer,
      propAlpha: PROP_EDITOR_ALPHA,
    }),
    setTool,
    setMat,
    setPropType,
    setBg,
    applySize,
    undo,
    redo,
    copy: copySelection,
    paste: pasteClipboard,
    exportFile: doExport,
  };
}
