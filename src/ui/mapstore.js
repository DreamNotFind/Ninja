// 地图本地存储：用户保存的地图列表 + 当前使用的地图 id（localStorage，读写失败时退回内存）
// localStorage 不可用（隐私模式/Node 测试）时用内存 Map 兜底，接口行为一致。
import { normalizeMapDef, cloneMapDef, BUILTIN_ID, NAME_MAX } from '../game/mapdef.js';
import { getBuiltinMapDef, listBuiltinMapDefs, isBuiltinMapId } from '../game/world.js';

export const MAPS_KEY = 'ninja.maps.v1';
export const CURRENT_KEY = 'ninja.currentMap.v1';
export const MAX_USER_MAPS = 60;

const mem = new Map();

function readRaw(key) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return mem.has(key) ? mem.get(key) : null;
  }
}

function writeRaw(key, value) {
  try {
    window.localStorage.setItem(key, value);
    mem.delete(key);
  } catch {
    mem.set(key, value);
  }
}

function removeRaw(key) {
  try {
    window.localStorage.removeItem(key);
  } catch {
    /* 忽略 */
  }
  mem.delete(key);
}

let seq = 0;
function newId(existing) {
  for (let tries = 0; tries < 50; tries++) {
    seq = (seq + 1) % 1296;
    const id = 'm' + Date.now().toString(36) + seq.toString(36).padStart(2, '0');
    if (!isBuiltinMapId(id) && !existing.has(id)) return id;
  }
  return 'm' + Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36);
}

// 读取用户地图（按更新时间倒序，过滤非法项与重复 id）
function loadUser() {
  let arr;
  try {
    arr = JSON.parse(readRaw(MAPS_KEY) || '[]');
  } catch {
    arr = [];
  }
  if (!Array.isArray(arr)) arr = [];
  const seen = new Set();
  const out = [];
  for (const item of arr) {
    if (!item || typeof item !== 'object') continue;
    if (typeof item.id !== 'string' || !item.id || isBuiltinMapId(item.id) || seen.has(item.id)) continue;
    const def = normalizeMapDef(item);
    def.id = item.id;
    if (!Number.isFinite(def.updatedAt)) def.updatedAt = 0;
    seen.add(item.id);
    out.push(def);
    if (out.length >= MAX_USER_MAPS) break;
  }
  out.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  return out;
}

function saveUser(list) {
  writeRaw(MAPS_KEY, JSON.stringify(list));
}

function sanitizeName(name) {
  const s = typeof name === 'string' ? name.replace(/\s+/g, ' ').trim() : '';
  return (s || '未命名地图').slice(0, NAME_MAX);
}

// 内置默认地图（只读，不可删改）
export function getBuiltin() {
  return getBuiltinMapDef();
}

// 用户保存的全部地图（副本）
export function listUserMaps() {
  return loadUser().map((d) => cloneMapDef(d));
}

// 编辑器右侧列表：内置地图（默认 + 精选预设）在前，其余按更新时间倒序
export function listMaps() {
  const builtins = listBuiltinMapDefs();
  for (const b of builtins) b.updatedAt = 0;
  return [...builtins, ...listUserMaps()];
}

export function getMap(id) {
  if (isBuiltinMapId(id)) return getBuiltinMapDef(id);
  if (typeof id !== 'string') return null;
  const found = loadUser().find((d) => d.id === id);
  return found ? cloneMapDef(found) : null;
}

// 内置地图不可覆盖修改：保存时一律另存为新地图
export function isBuiltinId(id) {
  return isBuiltinMapId(id);
}

// 保存地图：已有 id 则更新，否则（或内置）分配新 id 新增。返回带 id/updatedAt 的副本
export function saveMap(def) {
  const list = loadUser();
  const existing = new Set(list.map((d) => d.id));
  let id = def && typeof def.id === 'string' ? def.id : '';
  let index = id && !isBuiltinMapId(id) ? list.findIndex((d) => d.id === id) : -1;
  if (!id || isBuiltinMapId(id)) {
    id = newId(existing);
    index = -1;
  }
  const now = Date.now();
  const out = normalizeMapDef({
    ...def,
    id,
    builtin: false,
    name: sanitizeName(def && def.name),
    updatedAt: now,
  });
  out.id = id;
  out.updatedAt = now;
  delete out.builtin;
  if (index >= 0) list[index] = out;
  else {
    list.unshift(out);
    while (list.length > MAX_USER_MAPS) list.pop();
  }
  list.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  saveUser(list);
  return cloneMapDef(out);
}

export function canDelete(id) {
  return !isBuiltinMapId(id) && loadUser().some((d) => d.id === id);
}

export function deleteMap(id) {
  if (isBuiltinMapId(id)) return false;
  const list = loadUser();
  const next = list.filter((d) => d.id !== id);
  if (next.length === list.length) return false;
  saveUser(next);
  // 删掉的正好是当前使用的地图：退回默认地图
  if (getCurrentId() === id) setCurrent(BUILTIN_ID);
  return true;
}

export function getCurrentId() {
  const id = readRaw(CURRENT_KEY);
  if (isBuiltinMapId(id)) return id;
  if (typeof id === 'string' && loadUser().some((d) => d.id === id)) return id;
  return BUILTIN_ID;
}

export function setCurrent(id) {
  if (!isBuiltinMapId(id) && !loadUser().some((d) => d.id === id)) return false;
  writeRaw(CURRENT_KEY, id);
  return true;
}

export function getCurrentDef() {
  return getMap(getCurrentId()) || getBuiltin();
}

export function getCurrentName() {
  return getCurrentDef().name;
}

export const FILE_FORMAT = 'ninja-map';
export const FILE_VERSION = 1;

// 导出为可下载的地图文件内容（.json）：带格式标记，方便以后扩展；字段是纯数据
export function serializeMapFile(def) {
  const d = normalizeMapDef(def);
  return JSON.stringify(
    {
      format: FILE_FORMAT,
      version: FILE_VERSION,
      name: d.name,
      w: d.w,
      h: d.h,
      bg: d.bg,
      solids: d.solids,
      props: d.props,
      spawns: d.spawns,
    },
    null,
    2
  );
}

// 解析导入的地图文件：接受本编辑器导出的包装格式，也兼容直接写 { name, w, h, solids } 的 JSON
// 返回 { ok: true, def } 或 { ok: false, error }
export function parseMapFile(text) {
  if (typeof text !== 'string' || !text.trim()) return { ok: false, error: '文件是空的' };
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: '不是有效的 JSON 文件' };
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: '不是地图文件' };
  if (!Array.isArray(raw.solids)) return { ok: false, error: '不是地图文件：缺少图形列表' };
  const def = normalizeMapDef({ name: raw.name, w: raw.w, h: raw.h, bg: raw.bg, solids: raw.solids, props: raw.props, spawns: raw.spawns });
  if (def.solids.length === 0) return { ok: false, error: '文件里没有可用的图形' };
  def.id = null;
  return { ok: true, def };
}

export function clearAll() {
  removeRaw(MAPS_KEY);
  removeRaw(CURRENT_KEY);
}

export const mapstore = {
  BUILTIN_ID,
  MAPS_KEY,
  CURRENT_KEY,
  FILE_FORMAT,
  FILE_VERSION,
  getBuiltin,
  isBuiltinId,
  listMaps,
  listUserMaps,
  getMap,
  saveMap,
  deleteMap,
  canDelete,
  getCurrentId,
  setCurrent,
  getCurrentDef,
  getCurrentName,
  serializeMapFile,
  parseMapFile,
  clearAll,
};
