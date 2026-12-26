// 服务器反作弊：累计异常行为（违规计分），达到阈值后封禁 10 分钟
// 服务器是唯一权威（客户端不发坐标 / 伤害，改前端也无法瞬移或加伤害），
// 这里重点拦截篡改客户端后能做的异常行为：加速发包、输入序号重放 / 跳号、非法数据、刷消息、越权与刷房间。
// 封禁记录保存在服务器内存中（进程重启后清空），以客户端标识（cid）为准，缺少标识时退回 IP。

export const BAN_MS = 10 * 60 * 1000; // 封禁时长：10 分钟
export const STRIKE_LIMIT = 5; // 8 秒内累计 5 次违规即封禁
export const STRIKE_WINDOW_MS = 8000;

// 规则编号 → 展示给玩家的原因（同时用于封禁提示与日志）
export const CHEAT_RULES = {
  badPacket: '发送了无法解析的数据包',
  badKeys: '输入按键数据非法',
  badAim: '瞄准数据非法',
  badSeq: '输入序号异常（疑似加速或重放）',
  inputFlood: '输入发送频率异常（疑似加速外挂）',
  inputOverflow: '输入帧堆积异常（疑似加速外挂）',
  msgFlood: '消息发送频率异常（疑似刷包脚本）',
  unknownType: '发送了未知类型的消息',
  badSelect: '非法武器选择请求',
  roomFlood: '房间操作过于频繁',
  unauthorized: '越权操作',
  hostBan: '被房主封禁',
};

// 去掉 IPv4 映射前缀，让同一地址在封禁表里保持一致
export function normalizeIp(raw) {
  let s = typeof raw === 'string' ? raw.trim() : '';
  if (s.startsWith('::ffff:')) s = s.slice(7);
  return s || 'unknown';
}

// 客户端标识：浏览器本地生成并持久化的 16 位十六进制串
export function normalizeCid(raw) {
  const s = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return /^[a-f0-9]{16,32}$/.test(s) ? s : '';
}

/**
 * @param {object} [opts]
 * @param {number} [opts.banMs] 封禁时长（毫秒）
 * @param {number} [opts.strikeLimit] 窗口内违规计分阈值
 * @param {number} [opts.strikeWindowMs] 违规计分窗口（毫秒）
 * @param {() => number} [opts.now] 取当前时间（测试可注入假时钟）
 */
export function createAntiCheat(opts = {}) {
  const banMs = Number.isFinite(opts.banMs) && opts.banMs > 0 ? opts.banMs : BAN_MS;
  const strikeLimit = Number.isFinite(opts.strikeLimit) && opts.strikeLimit > 0 ? opts.strikeLimit : STRIKE_LIMIT;
  const strikeWindowMs =
    Number.isFinite(opts.strikeWindowMs) && opts.strikeWindowMs > 0 ? opts.strikeWindowMs : STRIKE_WINDOW_MS;
  const clock = typeof opts.now === 'function' ? opts.now : Date.now;

  /** @type {Map<string, {until:number, reason:string, rule:string}>} */
  const bans = new Map();
  /** @type {Map<string, {score:number, first:number}>} */
  const strikes = new Map();

  function now() {
    return clock();
  }

  function banInfo(key, entry, t) {
    return {
      banned: true,
      until: entry.until,
      remaining: Math.max(0, entry.until - t),
      reason: entry.reason,
      rule: entry.rule,
    };
  }

  // 查询封禁状态：到期自动解封
  function checkBan(key) {
    const entry = bans.get(key);
    if (!entry) return null;
    const t = now();
    if (entry.until <= t) {
      bans.delete(key);
      return null;
    }
    return banInfo(key, entry, t);
  }

  function ban(key, rule, t = now(), ms = banMs) {
    const name = CHEAT_RULES[rule] || String(rule || '异常行为');
    const entry = { until: t + ms, reason: name, rule };
    bans.set(key, entry);
    strikes.delete(key);
    return banInfo(key, entry, t);
  }

  // 记一次违规：weight 可小于 1（例如队列堆积按半次计），累计达到阈值立即封禁并返回封禁信息
  function strike(key, rule, weight = 1) {
    const current = checkBan(key);
    if (current) return current;
    const t = now();
    let rec = strikes.get(key);
    if (!rec || t - rec.first > strikeWindowMs) {
      rec = { score: 0, first: t };
      strikes.set(key, rec);
    }
    rec.score += weight;
    if (rec.score >= strikeLimit - 1e-9) {
      return ban(key, rule, t);
    }
    return { banned: false, score: rec.score };
  }

  function unban(key) {
    bans.delete(key);
    strikes.delete(key);
  }

  return {
    banMs,
    strikeLimit,
    strikeWindowMs,
    now,
    checkBan,
    strike,
    ban,
    unban,
    bans,
    strikes,
  };
}
