// 程序化音效：全部由 Web Audio API 实时合成（振荡器 + 噪声 + 滤波器 + 包络），不加载任何音频素材。
// 对局事件由 main.js 翻译成 play()；喷气循环与跳跃 / 落地 / 翻滚等连续动作由 syncPlayers() 每帧检测。
// 浏览器自动播放策略：AudioContext 只在第一次用户交互（pointerdown / keydown / touchstart）后创建并恢复。
import { clamp } from './core/math.js';

const NOISE_SECONDS = 3;
const OUTPUT_GAIN = 1.6; // 总输出增益：让音效在 70% 默认音量下也足够饱满（后接限幅器防削波）

// 噪声缓冲按 AudioContext 缓存（主引擎与离线测试各自一份）
const noiseBuffers = new WeakMap();
function getNoiseBuffer(ctx) {
  let buf = noiseBuffers.get(ctx);
  if (buf) return buf;
  const len = Math.max(1, Math.floor(ctx.sampleRate * NOISE_SECONDS));
  buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  noiseBuffers.set(ctx, buf);
  return buf;
}

// ---------- 音色层定义 ----------
// T：振荡器层；N：噪声层。f / ff 为起始→结束频率（指数扫频），a 起音，d 衰减时长，v 峰值音量。
const T = (w, f0, f1, d, v, extra = {}) => ({ k: 't', w, f: [f0, f1], d, v, ...extra });
const N = (ft, f0, f1, d, v, extra = {}) => ({ k: 'n', ft, ff: [f0, f1], d, v, ...extra });

// 13 把武器的开火音色：口径、机械感、能量感各不相同
const SHOOT = {
  rifle: {
    layers: [
      T('triangle', 320, 95, 0.07, 0.34, { ft: 'lowpass', ff: [2400, 800], q: 0.7 }),
      N('bandpass', 1900, 650, 0.055, 0.3, { q: 0.8, a: 0.001 }),
      T('square', 1500, 340, 0.016, 0.06, { a: 0.001 }),
    ],
  },
  smg: {
    layers: [
      T('square', 480, 180, 0.042, 0.25, { ft: 'lowpass', ff: [2600, 1100], q: 0.8 }),
      N('bandpass', 3200, 1400, 0.04, 0.26, { q: 0.9, a: 0.001 }),
      T('triangle', 900, 300, 0.03, 0.1, { a: 0.001 }),
    ],
    trim: 1.2,
  },
  shotgun: {
    layers: [
      N('lowpass', 3400, 220, 0.2, 0.5, { q: 0.6 }),
      T('sine', 125, 38, 0.19, 0.46),
      N('bandpass', 800, 240, 0.11, 0.22, { q: 0.8 }),
      T('square', 900, 200, 0.014, 0.06, { a: 0.001 }),
    ],
    trim: 0.95,
  },
  lmg: {
    layers: [
      T('sawtooth', 215, 70, 0.08, 0.3, { ft: 'lowpass', ff: [2000, 650], q: 0.8 }),
      N('lowpass', 2600, 500, 0.07, 0.3, { q: 0.7 }),
      T('sine', 78, 42, 0.08, 0.28),
      T('square', 1100, 300, 0.016, 0.05, { a: 0.001 }),
    ],
    trim: 1.15,
  },
  sniper: {
    layers: [
      N('highpass', 4200, 1200, 0.05, 0.36, { q: 0.7, a: 0.001 }),
      T('sawtooth', 540, 75, 0.1, 0.3, { ft: 'lowpass', ff: [2600, 500], q: 0.8 }),
      T('sine', 115, 40, 0.26, 0.34),
      N('lowpass', 1800, 180, 0.26, 0.16, { at: 0.055 }),
    ],
    trim: 0.9,
  },
  railgun: {
    layers: [
      T('sawtooth', 2600, 180, 0.2, 0.24, { ft: 'lowpass', ff: [5200, 1000], q: 1.2 }),
      T('square', 1700, 220, 0.14, 0.14, { ft: 'bandpass', ff: [2400, 600], q: 2 }),
      T('sine', 95, 38, 0.25, 0.34),
      N('highpass', 3200, 700, 0.18, 0.2, { q: 0.8 }),
      T('triangle', 3200, 800, 0.08, 0.08),
    ],
    trim: 0.9,
  },
  rocket: {
    layers: [
      N('bandpass', 260, 1500, 0.26, 0.38, { q: 0.7, a: 0.02 }),
      T('sawtooth', 165, 48, 0.2, 0.3, { ft: 'lowpass', ff: [1200, 280], q: 0.8 }),
      T('sine', 95, 48, 0.24, 0.28),
      N('lowpass', 1600, 350, 0.34, 0.22, { at: 0.02, a: 0.04 }),
    ],
    trim: 1.1,
  },
  flamer: {
    layers: [
      N('bandpass', 1050, 480, 0.13, 0.15, { q: 0.6, a: 0.025 }),
      N('lowpass', 520, 260, 0.13, 0.13, { a: 0.03 }),
    ],
    trim: 2.2,
  },
  pistol: {
    layers: [
      T('triangle', 560, 170, 0.055, 0.34, { ft: 'lowpass', ff: [2800, 900], q: 0.7 }),
      N('highpass', 2600, 900, 0.05, 0.28, { a: 0.001 }),
      T('square', 1300, 300, 0.015, 0.06, { a: 0.001 }),
    ],
  },
  magnum: {
    layers: [
      T('sine', 160, 42, 0.22, 0.46),
      T('sawtooth', 420, 80, 0.1, 0.2, { ft: 'lowpass', ff: [2200, 450], q: 0.8 }),
      N('lowpass', 2800, 250, 0.2, 0.3, { q: 0.7 }),
      T('square', 950, 220, 0.016, 0.05, { a: 0.001 }),
    ],
  },
  pulse: {
    layers: [
      T('square', 1500, 600, 0.055, 0.16, { ft: 'lowpass', ff: [3200, 1600], q: 0.9 }),
      T('sine', 820, 1500, 0.05, 0.14),
      N('highpass', 3000, 1500, 0.035, 0.08, { a: 0.001 }),
    ],
    trim: 1.15,
  },
  leech: {
    layers: [
      T('sine', 300, 460, 0.1, 0.22, { a: 0.01 }),
      T('triangle', 640, 360, 0.1, 0.11, { a: 0.015 }),
      N('bandpass', 1800, 1200, 0.08, 0.07, { q: 4, a: 0.015 }),
    ],
    trim: 1.15,
  },
  cryo: {
    layers: [
      N('bandpass', 3600, 1400, 0.14, 0.26, { q: 1.2, a: 0.008 }),
      N('highpass', 5000, 2500, 0.09, 0.1, { a: 0.004 }),
      T('sine', 1800, 2400, 0.06, 0.07, { at: 0.015 }),
      T('sine', 2600, 3300, 0.05, 0.05, { at: 0.045 }),
    ],
    trim: 1.15,
  },
};

const DEFS = {
  // 命中确认（准星反馈）：短促清脆的咔哒
  hit: {
    layers: [
      T('triangle', 1150, 900, 0.032, 0.22, { ft: 'lowpass', ff: [4200, 3000], q: 0.8 }),
      N('highpass', 3000, 3000, 0.022, 0.09, { a: 0.001 }),
    ],
  },
  // 爆头确认：更高更亮的双音
  headshot: {
    layers: [
      T('sine', 1320, 1320, 0.075, 0.24),
      T('sine', 1760, 1760, 0.095, 0.17, { at: 0.045 }),
      T('triangle', 2300, 1500, 0.022, 0.09, { a: 0.001 }),
    ],
  },
  // 击杀确认：低频重击 + 上行铃音
  kill: {
    layers: [
      T('sine', 190, 70, 0.16, 0.4),
      T('triangle', 660, 880, 0.11, 0.18, { at: 0.02 }),
      T('sine', 990, 990, 0.12, 0.12, { at: 0.06 }),
      N('highpass', 1800, 1200, 0.07, 0.12, { a: 0.001 }),
    ],
    trim: 0.95,
  },
  // 自己受伤：闷响 + 低沉短促的痛感
  hurt: {
    layers: [
      T('sine', 170, 55, 0.13, 0.44),
      N('lowpass', 650, 220, 0.1, 0.24, { q: 0.7 }),
      T('square', 110, 60, 0.08, 0.12, { ft: 'lowpass', ff: [600, 300], q: 0.7 }),
    ],
    trim: 0.95,
  },
  // 阵亡：下坠失真 + 低频
  death: {
    layers: [
      T('sawtooth', 330, 55, 0.45, 0.2, { ft: 'lowpass', ff: [1600, 250], q: 0.8 }),
      N('lowpass', 1400, 140, 0.42, 0.22),
      T('sine', 95, 32, 0.46, 0.34),
    ],
    trim: 0.95,
  },
  // 火箭爆炸：低频冲击 + 噪声爆风 + 延时余波
  explosion: {
    layers: [
      N('lowpass', 2300, 110, 0.55, 0.4, { q: 0.6 }),
      T('sine', 95, 28, 0.5, 0.38),
      N('bandpass', 500, 180, 0.32, 0.16, { at: 0.03, q: 0.7 }),
      N('highpass', 1800, 600, 0.05, 0.1, { a: 0.001 }),
    ],
    trim: 0.95,
  },
  // 换弹：卸下弹匣 / 推入上膛
  reloadStart: {
    layers: [
      T('square', 620, 260, 0.026, 0.11, { ft: 'lowpass', ff: [2000, 1000], q: 0.8 }),
      N('bandpass', 2400, 2400, 0.02, 0.08, { q: 2, a: 0.001 }),
      T('square', 900, 380, 0.026, 0.085, { at: 0.08, ft: 'lowpass', ff: [2400, 1200] }),
      N('bandpass', 2700, 2700, 0.02, 0.06, { at: 0.08, q: 2, a: 0.001 }),
    ],
    trim: 1.35,
  },
  reloadEnd: {
    layers: [
      T('square', 1500, 600, 0.02, 0.1, { ft: 'lowpass', ff: [3000, 1800] }),
      N('bandpass', 3000, 3000, 0.018, 0.075, { q: 2, a: 0.001 }),
      T('square', 320, 180, 0.035, 0.11, { at: 0.055, ft: 'lowpass', ff: [1400, 600] }),
      N('lowpass', 1400, 800, 0.035, 0.06, { at: 0.055 }),
    ],
    trim: 1.35,
  },
  // 吸血 / 回血：柔和上行音
  heal: {
    layers: [
      T('sine', 520, 760, 0.15, 0.14, { a: 0.015 }),
      T('sine', 780, 1100, 0.13, 0.08, { at: 0.045, a: 0.012 }),
    ],
  },
  // 重生：轻快的上行三音
  respawn: {
    layers: [
      T('sine', 440, 660, 0.18, 0.14, { a: 0.015 }),
      T('sine', 660, 990, 0.2, 0.1, { at: 0.06, a: 0.015 }),
      N('highpass', 2400, 3600, 0.18, 0.045, { at: 0.02, a: 0.03 }),
    ],
  },
  // 翻滚：空气呼的一声
  roll: {
    layers: [
      N('bandpass', 380, 1500, 0.2, 0.18, { q: 0.8, a: 0.035 }),
      N('lowpass', 300, 900, 0.18, 0.14, { a: 0.045 }),
    ],
    trim: 1.9,
  },
  jump: {
    layers: [
      N('bandpass', 520, 1100, 0.07, 0.08, { q: 1, a: 0.01 }),
      T('sine', 230, 340, 0.06, 0.06, { a: 0.008 }),
    ],
    trim: 1.7,
  },
  land: {
    layers: [
      T('sine', 115, 52, 0.085, 0.26),
      N('lowpass', 420, 140, 0.065, 0.1),
    ],
  },
  uiClick: {
    layers: [
      T('triangle', 720, 520, 0.026, 0.11, { a: 0.001 }),
      N('highpass', 2500, 2500, 0.016, 0.035, { a: 0.001 }),
    ],
  },
  uiOpen: {
    layers: [
      T('sine', 520, 780, 0.085, 0.09, { a: 0.006 }),
      T('triangle', 780, 1040, 0.065, 0.045, { at: 0.035, a: 0.004 }),
    ],
  },
  uiBack: {
    layers: [
      T('sine', 620, 420, 0.075, 0.08, { a: 0.005 }),
    ],
  },
  chat: {
    layers: [
      T('sine', 880, 1100, 0.055, 0.1, { a: 0.004 }),
      T('sine', 1320, 1320, 0.045, 0.06, { at: 0.045, a: 0.004 }),
    ],
    trim: 1.3,
  },
  // 开局：短促的上行三连音
  start: {
    layers: [
      T('triangle', 330, 494, 0.15, 0.15, { at: 0.02, a: 0.008 }),
      T('triangle', 494, 740, 0.18, 0.15, { at: 0.13, a: 0.008 }),
      T('sine', 988, 988, 0.22, 0.085, { at: 0.24, a: 0.01 }),
      N('bandpass', 600, 2400, 0.28, 0.06, { at: 0.02, a: 0.08, q: 0.8 }),
    ],
    trim: 1.4,
  },
};

// 把一层音色接到 out：振荡器 / 噪声 → 可选滤波 → 包络增益 → 可选声像 → 输出
function renderLayer(ctx, out, L, when, trim, pan) {
  const t0 = when + (L.at || 0);
  const a = L.a ?? (L.k === 'n' ? 0.002 : 0.004);
  const d = L.d ?? 0.1;
  const end = t0 + a + d;
  const peak = Math.max(0.0002, L.v * trim);
  const nodes = [];

  const src = L.k === 't' ? ctx.createOscillator() : ctx.createBufferSource();
  if (L.k === 't') {
    src.type = L.w || 'sine';
    const f0 = Math.max(1, L.f[0]);
    const f1 = Math.max(1, L.f[1]);
    src.frequency.setValueAtTime(f0, t0);
    if (f1 !== f0) src.frequency.exponentialRampToValueAtTime(f1, end);
  } else {
    src.buffer = getNoiseBuffer(ctx);
    src.loop = true;
    src.playbackRate.value = L.rate || 1;
  }
  nodes.push(src);

  let cur = src;
  if (L.ft) {
    const flt = ctx.createBiquadFilter();
    flt.type = L.ft;
    if (L.q != null) flt.Q.value = L.q;
    const ff = L.ff || [1000, 1000];
    const f0 = Math.max(20, ff[0]);
    const f1 = Math.max(20, ff[1]);
    flt.frequency.setValueAtTime(f0, t0);
    if (f1 !== f0) flt.frequency.exponentialRampToValueAtTime(f1, end);
    cur.connect(flt);
    cur = flt;
    nodes.push(flt);
  }

  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(peak, t0 + a);
  g.gain.exponentialRampToValueAtTime(0.0001, end);
  g.gain.setValueAtTime(0, end + 0.012);
  cur.connect(g);
  nodes.push(g);

  let tail = g;
  if (pan && typeof ctx.createStereoPanner === 'function') {
    const p = ctx.createStereoPanner();
    p.pan.value = clamp(pan, -1, 1);
    g.connect(p);
    tail = p;
    nodes.push(p);
  }
  tail.connect(out);

  src.onended = () => {
    for (const n of nodes) {
      try { n.disconnect(); } catch { /* 节点已断开 */ }
    }
  };
  if (L.k === 't') src.start(t0);
  else src.start(t0, Math.random() * (NOISE_SECONDS - 0.12));
  src.stop(end + 0.03);
}

/**
 * 在指定 AudioContext 上创建一次性音效播放器。
 * 单独导出便于用 OfflineAudioContext 渲染验证；游戏内请通过 createAudio() 使用。
 * @param {BaseAudioContext} ctx
 * @param {AudioNode} dest 合成输出的目标节点
 */
export function createSynth(ctx, dest) {
  return {
    /** @param {string} name 音效名（shoot 需在 opts.weapon 传武器 id） */
    play(name, opts = {}, when = ctx.currentTime, out = dest) {
      const def = name === 'shoot' ? SHOOT[opts.weapon] || SHOOT.rifle : DEFS[name];
      if (!def) return false;
      const trim = (def.trim ?? 1) * (opts.trim ?? 1);
      const pan = clamp(opts.pan || 0, -1, 1);
      for (const L of def.layers) renderLayer(ctx, out, L, when, trim, pan);
      return true;
    },
  };
}

// ---------- 游戏内音频引擎 ----------

const THROTTLE = {
  hit: 35,
  headshot: 40,
  kill: 70,
  hurt: 55,
  heal: 180,
  respawn: 400,
  roll: 120,
  jump: 70,
  land: 70,
  uiClick: 28,
  uiOpen: 60,
  uiBack: 60,
  chat: 100,
  explosion: 45,
  death: 50,
  start: 300,
  reloadStart: 60,
  reloadEnd: 60,
};

const SHOOT_THROTTLE = { flamer: 42 };

/**
 * 创建游戏音频引擎。必须至少在第一次用户手势之后才能发声（浏览器自动播放限制），
 * 引擎会自动监听首次 pointerdown / keydown / touchstart 并解锁。
 */
export function createAudio() {
  const state = {
    ctx: null,
    synth: null,
    bus: null,
    master: null,
    unlocked: false,
    enabled: true,
    volume: 0.7,
    listener: null,
    prev: new Map(),
    jets: new Map(),
    last: new Map(),
  };
  const stats = { plays: 0, dropped: 0, byName: {} };

  function wake() {
    const ctx = state.ctx;
    if (ctx && state.enabled && ctx.state === 'suspended') ctx.resume().catch(() => {});
  }

  function unlock() {
    if (state.unlocked) {
      wake();
      return;
    }
    if (typeof window === 'undefined') return;
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return;
    try {
      const ctx = new Ctor({ latencyHint: 'interactive' });
      // 限幅器仅兜底多声叠加的峰值，避免削波；正常音量不改变单发音色
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -2;
      limiter.knee.value = 4;
      limiter.ratio.value = 16;
      limiter.attack.value = 0.001;
      limiter.release.value = 0.12;
      const master = ctx.createGain();
      master.gain.value = state.enabled ? state.volume * OUTPUT_GAIN : 0;
      master.connect(limiter);
      limiter.connect(ctx.destination);
      state.ctx = ctx;
      state.bus = master;
      state.master = master;
      state.synth = createSynth(ctx, master);
      state.unlocked = true;
      if (!state.enabled) ctx.suspend().catch(() => {});
      else if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    } catch {
      state.ctx = null;
      state.synth = null;
      state.bus = null;
      state.master = null;
      state.unlocked = false;
    }
  }

  function spatial(opts) {
    let level = opts.level ?? 1;
    let pan = 0;
    if (!opts.local && state.listener && Number.isFinite(opts.x) && Number.isFinite(opts.y)) {
      const dx = opts.x - state.listener.x;
      const dy = opts.y - state.listener.y;
      const d = Math.hypot(dx, dy);
      level *= 1 / (1 + Math.pow(d / 760, 1.8));
      pan = clamp(dx / 900, -0.65, 0.65);
    }
    return { level, pan };
  }

  function play(name, opts = {}) {
    if (!state.enabled || !state.unlocked || !state.ctx || !state.synth) return false;
    const statKey = name === 'shoot' ? `shoot:${opts.weapon || 'rifle'}` : name;
    // 普通命中与爆头共用命中确认的节流（一次多弹丸射击只响一下）
    const throttleKey = name === 'shoot' ? statKey : name === 'headshot' ? 'hit' : name;
    const limit = name === 'shoot' ? SHOOT_THROTTLE[opts.weapon] || 0 : THROTTLE[throttleKey] || 0;
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (limit > 0) {
      const last = state.last.get(throttleKey) || 0;
      if (nowMs - last < limit) {
        stats.dropped++;
        return false;
      }
      state.last.set(throttleKey, nowMs);
    }
    const { level, pan } = spatial(opts);
    if (level <= 0.02) {
      stats.dropped++;
      return false;
    }
    wake();
    try {
      const ok = state.synth.play(name, { ...opts, pan, trim: level }, state.ctx.currentTime + 0.001, state.bus);
      if (ok) {
        stats.plays++;
        stats.byName[statKey] = (stats.byName[statKey] || 0) + 1;
      }
      return ok;
    } catch {
      return false;
    }
  }

  // ---------- 喷气循环声 ----------
  function createJetVoice(p) {
    const ctx = state.ctx;
    if (!ctx || state.jets.size >= 12) return null;
    try {
      const noise = ctx.createBufferSource();
      noise.buffer = getNoiseBuffer(ctx);
      noise.loop = true;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 540 + ((p.id || 0) % 5) * 24;
      bp.Q.value = 0.62;
      const ng = ctx.createGain();
      ng.gain.value = 0.62;
      noise.connect(bp);
      bp.connect(ng);

      const hum = ctx.createOscillator();
      hum.type = 'sawtooth';
      hum.frequency.value = 62 + ((p.id || 0) % 4) * 3;
      const humF = ctx.createBiquadFilter();
      humF.type = 'lowpass';
      humF.frequency.value = 230;
      const hg = ctx.createGain();
      hg.gain.value = 0.2;
      hum.connect(humF);
      humF.connect(hg);

      const out = ctx.createGain();
      out.gain.value = 0;
      ng.connect(out);
      hg.connect(out);
      out.connect(state.bus);

      const t = ctx.currentTime;
      noise.start(t, ((p.id || 0) % 7) * 0.23);
      hum.start(t);
      const voice = { noise, bp, ng, hum, humF, hg, out };
      state.jets.set(p.id, voice);
      return voice;
    } catch {
      return null;
    }
  }

  function disposeJetVoice(v) {
    try { v.noise.stop(); } catch { /* 已停止 */ }
    try { v.hum.stop(); } catch { /* 已停止 */ }
    for (const n of [v.noise, v.bp, v.ng, v.hum, v.humF, v.hg, v.out]) {
      try { n.disconnect(); } catch { /* 已断开 */ }
    }
  }

  function fadeOutJetVoice(v, delayMs) {
    const ctx = state.ctx;
    if (!ctx) {
      disposeJetVoice(v);
      return;
    }
    try { v.out.gain.setTargetAtTime(0, ctx.currentTime, 0.04); } catch { /* 忽略 */ }
    setTimeout(() => disposeJetVoice(v), delayMs);
  }

  // ---------- 连续动作声：每渲染帧由 main.js 调用 ----------
  /**
   * 同步玩家列表：更新听者位置、喷气尾焰循环、跳跃 / 落地 / 翻滚边沿。
   * 传空数组（暂停、主页、编辑器）会淡出所有喷气声。
   */
  function syncPlayers(players, localId = null) {
    const list = Array.isArray(players) ? players : [];
    const local = localId != null ? list.find((p) => p.id === localId) : null;
    if (local) state.listener = { x: local.x, y: local.y - 34 };

    const ids = new Set();
    for (const p of list) {
      ids.add(p.id);
      const prev = state.prev.get(p.id);
      state.prev.set(p.id, { onGround: !!p.onGround, vy: p.vy || 0, rollT: p.rollT || 0 });
      if (prev && state.unlocked && state.enabled && p.alive) {
        const isLocal = p.id === localId;
        const heard = isLocal || !state.listener || Math.hypot(p.x - state.listener.x, p.y - state.listener.y) < 1900;
        if (heard) {
          if (p.rollT > 0 && prev.rollT <= 0) {
            play('roll', { local: isLocal, x: p.x, y: p.y - 30, level: 0.85 });
          }
          // 起跳：向上速度突变（排除翻滚起手，翻滚已有自己的音效）
          if (p.rollT <= 0 && (p.vy - prev.vy) < -650) {
            play('jump', { local: isLocal, x: p.x, y: p.y - 30, level: 0.8 });
          }
          // 落地：上一帧还在空中且下落够快，这一帧着地
          if (!prev.onGround && p.onGround && prev.vy > 240) {
            const k = clamp((prev.vy - 240) / 800, 0.15, 1);
            play('land', { local: isLocal, x: p.x, y: p.y, level: 0.4 + 0.6 * k });
          }
        }
      }
    }
    if (list.length) {
      for (const id of [...state.prev.keys()]) if (!ids.has(id)) state.prev.delete(id);
      for (const [id, v] of [...state.jets]) {
        if (!ids.has(id)) {
          state.jets.delete(id);
          fadeOutJetVoice(v, 200);
        }
      }
    }

    if (!state.ctx) return;
    const now = state.ctx.currentTime;
    if (!list.length) {
      for (const v of state.jets.values()) {
        try { v.out.gain.setTargetAtTime(0, now, 0.04); } catch { /* 忽略 */ }
      }
      return;
    }
    for (const p of list) {
      const isLocal = p.id === localId;
      const jetting = p.alive && p.jetting && (p.jetPower || 0) > 0.06;
      let target = 0;
      if (jetting && state.enabled && state.unlocked) {
        let att = 1;
        if (!isLocal && state.listener) {
          const d = Math.hypot(p.x - state.listener.x, p.y - state.listener.y);
          att = 1 / (1 + Math.pow(d / 760, 1.8));
        }
        target = 0.55 * clamp(p.jetPower || 0, 0, 1) * att;
      }
      if (target > 0.01) {
        const voice = state.jets.get(p.id) || createJetVoice(p);
        if (voice) {
          voice.out.gain.setTargetAtTime(target, now, 0.045);
          voice.bp.frequency.setTargetAtTime(540 + 700 * (p.jetPower || 0), now, 0.08);
          voice.hum.frequency.setTargetAtTime(58 + 24 * (p.jetPower || 0), now, 0.1);
        }
      } else {
        const voice = state.jets.get(p.id);
        if (voice) voice.out.gain.setTargetAtTime(0, now, 0.05);
      }
    }
  }

  function reset() {
    state.prev.clear();
    state.listener = null;
    if (state.ctx) {
      const now = state.ctx.currentTime;
      for (const v of state.jets.values()) {
        try { v.out.gain.setTargetAtTime(0, now, 0.04); } catch { /* 忽略 */ }
      }
    }
  }

  function setEnabled(v) {
    state.enabled = !!v;
    const ctx = state.ctx;
    if (!ctx) return;
    if (state.master) {
      state.master.gain.setTargetAtTime(state.enabled ? state.volume * OUTPUT_GAIN : 0, ctx.currentTime, 0.02);
    }
    if (!state.enabled) ctx.suspend().catch(() => {});
    else ctx.resume().catch(() => {});
  }

  function setVolume(v) {
    const n = Number(v);
    if (!Number.isFinite(n)) return;
    state.volume = clamp(n, 0, 1);
    const ctx = state.ctx;
    if (ctx && state.master) {
      state.master.gain.setTargetAtTime(state.enabled ? state.volume * OUTPUT_GAIN : 0, ctx.currentTime, 0.02);
    }
  }

  function setListener(x, y) {
    if (Number.isFinite(x) && Number.isFinite(y)) state.listener = { x, y };
  }

  function getStats() {
    return {
      unlocked: state.unlocked,
      ctxState: state.ctx ? state.ctx.state : 'none',
      enabled: state.enabled,
      volume: state.volume,
      listener: state.listener ? { ...state.listener } : null,
      jets: state.jets.size,
      plays: stats.plays,
      dropped: stats.dropped,
      byName: { ...stats.byName },
    };
  }

  // 首次用户手势自动解锁
  if (typeof window !== 'undefined') {
    const gesture = () => unlock();
    window.addEventListener('pointerdown', gesture, { capture: true, passive: true });
    window.addEventListener('keydown', gesture, { capture: true });
    window.addEventListener('touchstart', gesture, { capture: true, passive: true });
  }
  // 全局 UI 按钮点击音（只响应按钮类元素，点画布开火不会触发）
  if (typeof document !== 'undefined') {
    document.addEventListener('click', (e) => {
      const t = e.target && e.target.closest
        ? e.target.closest('button, .switch, input[type="checkbox"], input[type="radio"], .armory-tile')
        : null;
      if (!t) return;
      if (t.disabled) return;
      play('uiClick');
    }, true);
  }

  return {
    unlock,
    play,
    syncPlayers,
    reset,
    setEnabled,
    setVolume,
    setListener,
    getStats,
  };
}
