// 程序化音效：全部由 Web Audio API 实时合成（振荡器 + 噪声 + 滤波器 + 包络），不加载任何音频素材。
// 对局事件由 main.js 翻译成 play()；喷气 / 喷火器的循环声、脚步与跳跃 / 落地 / 翻滚等连续动作由 syncPlayers() 每帧驱动。
// 音量分为三路：总音量（master）、游戏音效（对局内）与提示音效（界面 / 通知），三路各自 0..1 可调。
// 浏览器自动播放策略：AudioContext 只在第一次用户交互（pointerdown / keydown / touchstart）后创建并恢复。
import { clamp } from './core/math.js';
import { WEAPONS } from './game/weapons.js';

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

// 14 把武器的开火音色：口径、机械感、能量感各不相同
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
  // 喷火器的开火声不是单发采样，而是由 syncPlayers 驱动的持续循环声（buildFlameVoice），
  // 所以这里不再为 flamer 定义一次性开火音色。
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
  // 刀片刺网发射器：气动闷响 + 钢丝甩出的金属颤音
  razornet: {
    layers: [
      T('sine', 190, 58, 0.17, 0.42),
      N('bandpass', 850, 2600, 0.16, 0.28, { q: 1.1, a: 0.006 }),
      T('sawtooth', 420, 150, 0.12, 0.15, { ft: 'lowpass', ff: [1900, 520], q: 0.9 }),
      T('triangle', 1650, 980, 0.2, 0.09, { at: 0.03, ft: 'bandpass', ff: [2200, 1200], q: 2.4 }),
      N('highpass', 4200, 6200, 0.22, 0.08, { q: 1.8, a: 0.03 }),
    ],
    trim: 1.1,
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
  // 击杀确认：更沉的低频重击（下潜更低、余音更长）+ 短促上行确认音
  kill: {
    layers: [
      T('sine', 150, 42, 0.3, 0.54),
      T('triangle', 96, 40, 0.24, 0.28),
      N('lowpass', 1000, 150, 0.2, 0.24, { q: 0.7 }),
      T('triangle', 640, 800, 0.12, 0.16, { at: 0.02 }),
      T('sine', 960, 960, 0.14, 0.1, { at: 0.07 }),
    ],
    trim: 1.22,
  },
  // 爆头击杀：金属脆裂 + 高八度双铃音 + 更深的重击，与普通击杀明显区分
  killHead: {
    layers: [
      N('highpass', 5600, 2000, 0.065, 0.32, { a: 0.001 }),
      T('triangle', 2500, 720, 0.095, 0.16, { a: 0.001 }),
      T('sine', 1568, 1568, 0.24, 0.15, { at: 0.02 }),
      T('sine', 2349, 2349, 0.2, 0.1, { at: 0.06 }),
      T('sine', 170, 40, 0.34, 0.5),
      T('triangle', 84, 34, 0.28, 0.28),
      N('lowpass', 1200, 170, 0.26, 0.24, { q: 0.7 }),
      T('square', 1046, 1568, 0.075, 0.06, { at: 0.1, ft: 'lowpass', ff: [3200, 5200], q: 0.9 }),
    ],
    trim: 1.15,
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
  // 脚步：极轻的鞋底触地声（只在地面移动时按步频触发）
  step: {
    layers: [
      N('lowpass', 420, 150, 0.045, 0.07, { q: 0.7, a: 0.001 }),
      N('bandpass', 1150, 720, 0.028, 0.03, { q: 1.1, a: 0.001 }),
      T('sine', 100, 58, 0.05, 0.06, { a: 0.002 }),
    ],
    trim: 1.5,
  },
  uiClick: {
    layers: [
      T('triangle', 720, 520, 0.026, 0.11, { a: 0.001 }),
      N('highpass', 2500, 2500, 0.016, 0.035, { a: 0.001 }),
    ],
  },
  // 滑块调节提示音：短促柔和的滴答（拖动百分比滑块时按步进触发）
  tick: {
    layers: [
      T('sine', 1040, 880, 0.03, 0.12, { a: 0.001 }),
      T('triangle', 1560, 1320, 0.02, 0.05, { a: 0.001 }),
      N('highpass', 3200, 3200, 0.012, 0.025, { a: 0.001 }),
    ],
    trim: 1.15,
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

/**
 * 构建一路喷气循环声（等离子气流 + 高频嘶声 + 电驱嗡鸣 + 轻微颤音），返回可实时调频调音量的控制句柄。
 * 不使用低频锯齿 / 宽带噪声，避免“拖拉机”一样的低频轰鸣；导出便于用 OfflineAudioContext 离线验证频谱。
 * @param {BaseAudioContext} ctx
 * @param {AudioNode} dest 输出目标（引擎里是总线）
 * @param {number} [seed] 实例种子：让不同玩家的音高与噪声起点略有差别
 */
export function buildJetVoice(ctx, dest, seed = 0) {
  try {
    const s = Math.abs(seed | 0) || 0;
    // 1) 等离子气流：高通 + 带通噪声（高频段，随功率上扬）
    const noise = ctx.createBufferSource();
    noise.buffer = getNoiseBuffer(ctx);
    noise.loop = true;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 700;
    hp.Q.value = 0.7;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1500 + (s % 5) * 60;
    bp.Q.value = 1.1;
    const ng = ctx.createGain();
    ng.gain.value = 0.38;
    noise.connect(hp);
    hp.connect(bp);
    bp.connect(ng);

    // 2) 细碎高频空气嘶声
    const air = ctx.createBufferSource();
    air.buffer = getNoiseBuffer(ctx);
    air.loop = true;
    const airF = ctx.createBiquadFilter();
    airF.type = 'highpass';
    airF.frequency.value = 5200;
    const ag = ctx.createGain();
    ag.gain.value = 0.04;
    air.connect(airF);
    airF.connect(ag);

    // 3) 电驱动嗡鸣：三角波经高共振带通 + 非整数倍泛音，带轻微颤音
    const base = 190 + (s % 4) * 9;
    const whine = ctx.createOscillator();
    whine.type = 'triangle';
    whine.frequency.value = base;
    const wf = ctx.createBiquadFilter();
    wf.type = 'bandpass';
    wf.frequency.value = 520;
    wf.Q.value = 4.5;
    const wg = ctx.createGain();
    wg.gain.value = 0.26;
    whine.connect(wf);
    wf.connect(wg);

    const over = ctx.createOscillator();
    over.type = 'sine';
    over.frequency.value = base * 2.51;
    const og = ctx.createGain();
    og.gain.value = 0.055;
    over.connect(og);

    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 5.2 + (s % 3) * 0.4;
    const lfoG = ctx.createGain();
    lfoG.gain.value = 7;
    lfo.connect(lfoG);
    lfoG.connect(whine.detune);
    lfoG.connect(over.detune);

    const out = ctx.createGain();
    out.gain.value = 0;
    ng.connect(out);
    ag.connect(out);
    wg.connect(out);
    og.connect(out);
    out.connect(dest);

    const t0 = ctx.currentTime;
    const offset = ((s % 7) * 0.23) % 1;
    noise.start(t0, offset * (NOISE_SECONDS - 0.15));
    air.start(t0, ((offset + 0.37) % 1) * (NOISE_SECONDS - 0.15));
    whine.start(t0);
    over.start(t0);
    lfo.start(t0);

    return {
      nodes: { noise, hp, bp, ng, air, airF, ag, whine, wf, wg, over, og, lfo, lfoG, out },
      /** 随喷射功率（0..1）实时调整音色：功率越大，气流越亮、嗡鸣越高 */
      update(power, when) {
        const pw = clamp(power, 0, 1);
        const t = when ?? ctx.currentTime;
        bp.frequency.setTargetAtTime(1500 + 1100 * pw, t, 0.08);
        wf.frequency.setTargetAtTime(480 + 520 * pw, t, 0.1);
        const f = base * (0.94 + 0.32 * pw);
        whine.frequency.setTargetAtTime(f, t, 0.06);
        over.frequency.setTargetAtTime(f * 2.51, t, 0.06);
        lfoG.gain.setTargetAtTime(5 + 6 * pw, t, 0.1);
      },
      setGain(v, when, tau = 0.045) {
        out.gain.setTargetAtTime(Math.max(0, v), when ?? ctx.currentTime, tau);
      },
      fadeOut(when) {
        out.gain.setTargetAtTime(0, when ?? ctx.currentTime, 0.05);
      },
      dispose() {
        for (const n of [noise, air, whine, over, lfo]) {
          try { n.stop(); } catch { /* 已停止 */ }
        }
        for (const n of [noise, hp, bp, ng, air, airF, ag, whine, wf, wg, over, og, lfo, lfoG, out]) {
          try { n.disconnect(); } catch { /* 已断开 */ }
        }
      },
    };
  } catch {
    return null;
  }
}

/**
 * 构建一路喷火器持续喷射声（低沉火风 + 中频喷薄 + 火星嘶声 + 轻微抖动），开火期间一直响、松手后快速淡出。
 * 与单发「噗噗」不同：没有逐发包络，所以听起来连续；导出便于用 OfflineAudioContext 离线验证。
 * @param {BaseAudioContext} ctx
 * @param {AudioNode} dest 输出目标（引擎里是总线）
 * @param {number} [seed] 实例种子：让不同玩家的火焰声略有差别
 */
export function buildFlameVoice(ctx, dest, seed = 0) {
  try {
    const s = Math.abs(seed | 0) || 0;

    // 1) 火风主体：宽带噪声压低通，形成低沉浑厚的呼呼声
    const noise = ctx.createBufferSource();
    noise.buffer = getNoiseBuffer(ctx);
    noise.loop = true;
    noise.playbackRate.value = 0.92 + (s % 4) * 0.04;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 420 + (s % 3) * 45;
    lp.Q.value = 0.6;
    const ng = ctx.createGain();
    ng.gain.value = 0.44;
    noise.connect(lp);
    lp.connect(ng);

    // 2) 中频喷薄：带通噪声，被慢速 LFO 抖动带出「火舌忽强忽弱」的感觉
    const body = ctx.createBufferSource();
    body.buffer = getNoiseBuffer(ctx);
    body.loop = true;
    body.playbackRate.value = 0.8 + (s % 5) * 0.05;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 720 + (s % 4) * 55;
    bp.Q.value = 0.75;
    const bg = ctx.createGain();
    bg.gain.value = 0.34;
    body.connect(bp);
    bp.connect(bg);

    // 3) 高频火星嘶声：很轻的一层，让火焰有「烧灼」的锐度
    const hiss = ctx.createBufferSource();
    hiss.buffer = getNoiseBuffer(ctx);
    hiss.loop = true;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 3200;
    hp.Q.value = 0.7;
    const hg = ctx.createGain();
    hg.gain.value = 0.028;
    hiss.connect(hp);
    hp.connect(hg);

    // 4) 火舌抖动：低频 LFO 轻推带通频率与增益，避免死板的稳态白噪
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 6.4 + (s % 3) * 0.7;
    const lfoF = ctx.createGain();
    lfoF.gain.value = 90;
    lfo.connect(lfoF);
    lfoF.connect(bp.frequency);
    const lfoA = ctx.createGain();
    lfoA.gain.value = 0.05;
    lfo.connect(lfoA);
    lfoA.connect(bg.gain);

    const out = ctx.createGain();
    out.gain.value = 0;
    ng.connect(out);
    bg.connect(out);
    hg.connect(out);
    out.connect(dest);

    const t0 = ctx.currentTime;
    const offset = ((s % 5) * 0.19) % 1;
    noise.start(t0, offset * (NOISE_SECONDS - 0.15));
    body.start(t0, ((offset + 0.41) % 1) * (NOISE_SECONDS - 0.15));
    hiss.start(t0, ((offset + 0.73) % 1) * (NOISE_SECONDS - 0.15));
    lfo.start(t0);

    return {
      nodes: { noise, lp, ng, body, bp, bg, hiss, hp, hg, lfo, lfoF, lfoA, out },
      setGain(v, when, tau = 0.03) {
        out.gain.setTargetAtTime(Math.max(0, v), when ?? ctx.currentTime, tau);
      },
      fadeOut(when) {
        out.gain.setTargetAtTime(0, when ?? ctx.currentTime, 0.05);
      },
      dispose() {
        for (const n of [noise, body, hiss, lfo]) {
          try { n.stop(); } catch { /* 已停止 */ }
        }
        for (const n of [noise, lp, ng, body, bp, bg, hiss, hp, hg, lfo, lfoF, lfoA, out]) {
          try { n.disconnect(); } catch { /* 已断开 */ }
        }
      },
    };
  } catch {
    return null;
  }
}

const THROTTLE = {
  hit: 35,
  headshot: 40,
  kill: 70,
  killHead: 90,
  hurt: 55,
  heal: 180,
  respawn: 400,
  roll: 120,
  jump: 70,
  land: 70,
  step: 75,
  uiClick: 28,
  tick: 45,
  uiOpen: 60,
  uiBack: 60,
  chat: 100,
  explosion: 45,
  death: 50,
  start: 300,
  reloadStart: 60,
  reloadEnd: 60,
};

// 喷火器循环声基础音量与同时最多存在的实例数
export const FLAME_LEVEL = 0.26;
const MAX_FLAME_VOICES = 8;

// 提示音效（界面 / 通知类）：走「提示音效」通道；未列出的都算游戏音效，走「游戏音效」通道
const UI_SOUNDS = {
  uiClick: true,
  tick: true,
  uiOpen: true,
  uiBack: true,
  chat: true,
  start: true,
};

// 喷气循环声的基础音量（旧版 0.55 太吵，且低频锯齿像拖拉机；现改为高频等离子 + 电驱嗡鸣）
export const JET_LEVEL = 0.2;
// 喷气循环声最多同时存在的实例数
const MAX_JET_VOICES = 12;

// ---------- 游戏内音频引擎 ----------

/**
 * 创建游戏音频引擎。必须至少在第一次用户手势之后才能发声（浏览器自动播放限制），
 * 引擎会自动监听首次 pointerdown / keydown / touchstart 并解锁。
 * 音量分三路：总音量（master）乘以各自通道的音量——游戏音效（对局内）与提示音效（按钮 / 菜单 / 聊天 / 开局）。
 */
export function createAudio() {
  const state = {
    ctx: null,
    synth: null,
    bus: null,
    master: null,
    unlocked: false,
    gameVolume: 1, // 游戏音效通道音量（0..1）
    uiVolume: 1, // 提示音效通道音量（0..1）
    volume: 0.7, // 总音量（0..1）
    listener: null,
    prev: new Map(),
    jets: new Map(),
    flames: new Map(),
    last: new Map(),
  };
  const stats = { plays: 0, dropped: 0, byName: {} };
  // 只要有任意一路通道不是静音，就保持上下文运行；总音量为 0 时也挂起
  const active = () => state.volume > 0.001 && (state.gameVolume > 0.002 || state.uiVolume > 0.002);

  function wake() {
    const ctx = state.ctx;
    if (ctx && active() && ctx.state === 'suspended') ctx.resume().catch(() => {});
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
      master.gain.value = state.volume * OUTPUT_GAIN;
      master.connect(limiter);
      limiter.connect(ctx.destination);
      state.ctx = ctx;
      state.bus = master;
      state.master = master;
      state.synth = createSynth(ctx, master);
      state.unlocked = true;
      if (!active()) ctx.suspend().catch(() => {});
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
    if (!state.unlocked || !state.ctx || !state.synth) return false;
    if (!active()) return false; // 总音量为 0 或两路通道都静音时不播放（也不唤醒上下文）
    // 喷火器的开火声由持续循环声承担（syncPlayers 驱动），不播单发开火音
    if (name === 'shoot' && opts.weapon === 'flamer') return false;
    // 提示音效走「提示音效」通道，其余走「游戏音效」通道；通道音量为 0 视为静音
    // opts.channel 可显式指定路由（百分比滑块试听时用：调节哪一路音量就把刻度音送到哪一路）
    const which = opts.channel === 'game' || opts.channel === 'ui' ? opts.channel : UI_SOUNDS[name] ? 'ui' : 'game';
    const channel = which === 'ui' ? state.uiVolume : state.gameVolume;
    if (channel <= 0.002) return false;
    const statKey = name === 'shoot' ? `shoot:${opts.weapon || 'rifle'}` : name;
    // 普通命中与爆头共用命中确认的节流（一次多弹丸射击只响一下）
    const throttleKey = name === 'shoot' ? statKey : name === 'headshot' ? 'hit' : name;
    const limit = THROTTLE[throttleKey] || 0;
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
      const ok = state.synth.play(name, { ...opts, pan, trim: level * channel }, state.ctx.currentTime + 0.001, state.bus);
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
    if (!ctx || state.jets.size >= MAX_JET_VOICES) return null;
    const voice = buildJetVoice(ctx, state.bus, p.id || 0);
    if (!voice) return null;
    state.jets.set(p.id, voice);
    return voice;
  }

  function disposeJetVoice(v) {
    if (v && typeof v.dispose === 'function') v.dispose();
  }

  function fadeOutJetVoice(v, delayMs) {
    const ctx = state.ctx;
    if (!ctx) {
      disposeJetVoice(v);
      return;
    }
    try { v.fadeOut(ctx.currentTime); } catch { /* 忽略 */ }
    setTimeout(() => disposeJetVoice(v), delayMs);
  }

  // ---------- 喷火器持续喷射声 ----------
  function createFlameVoice(p) {
    const ctx = state.ctx;
    if (!ctx || state.flames.size >= MAX_FLAME_VOICES) return null;
    const voice = buildFlameVoice(ctx, state.bus, p.id || 0);
    if (!voice) return null;
    state.flames.set(p.id, voice);
    return voice;
  }

  function disposeFlameVoice(v) {
    if (v && typeof v.dispose === 'function') v.dispose();
  }

  function fadeOutFlameVoice(v, delayMs) {
    const ctx = state.ctx;
    if (!ctx) {
      disposeFlameVoice(v);
      return;
    }
    try { v.fadeOut(ctx.currentTime); } catch { /* 忽略 */ }
    setTimeout(() => disposeFlameVoice(v), delayMs);
  }

  // ---------- 连续动作声：每渲染帧由 main.js 调用 ----------
  /**
   * 同步玩家列表：更新听者位置、喷气尾焰与喷火器循环声、脚步、跳跃 / 落地 / 翻滚边沿。
   * 传空数组（暂停、主页、编辑器）会淡出所有循环声。
   */
  function syncPlayers(players, localId = null) {
    const list = Array.isArray(players) ? players : [];
    const local = localId != null ? list.find((p) => p.id === localId) : null;
    if (local) state.listener = { x: local.x, y: local.y - 34 };

    const ids = new Set();
    for (const p of list) {
      ids.add(p.id);
      const prev = state.prev.get(p.id);
      const stepIdx = Math.floor((p.runPhase || 0) / Math.PI);
      state.prev.set(p.id, {
        onGround: !!p.onGround,
        vy: p.vy || 0,
        rollT: p.rollT || 0,
        stepIdx,
      });
      if (prev && state.unlocked && state.gameVolume > 0.002 && p.alive) {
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
          // 脚步：地面移动时跑步相位每跨过 π 落一步（与腿脚摆动同频），蹲走更轻，趴姿 / 静止不响
          if (
            prev.stepIdx !== stepIdx &&
            p.onGround &&
            (p.proneT || 0) < 0.5 &&
            Math.abs(p.vx || 0) > 40
          ) {
            const speedN = clamp(Math.abs(p.vx) / 420, 0, 1);
            const low = 1 - 0.5 * clamp(p.crouchT || 0, 0, 1);
            play('step', {
              local: isLocal,
              x: p.x,
              y: p.y,
              level: (0.22 + 0.26 * speedN) * low * (0.85 + Math.random() * 0.15),
            });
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
      for (const [id, v] of [...state.flames]) {
        if (!ids.has(id)) {
          state.flames.delete(id);
          fadeOutFlameVoice(v, 200);
        }
      }
    }

    if (!state.ctx) return;
    const now = state.ctx.currentTime;
    if (!list.length) {
      for (const v of state.jets.values()) {
        try { v.fadeOut(now); } catch { /* 忽略 */ }
      }
      for (const v of state.flames.values()) {
        try { v.fadeOut(now); } catch { /* 忽略 */ }
      }
      return;
    }
    const gameOn = state.gameVolume > 0.002 && state.unlocked;
    for (const p of list) {
      const isLocal = p.id === localId;
      const jetting = p.alive && p.jetting && (p.jetPower || 0) > 0.06;
      let target = 0;
      if (jetting && gameOn) {
        let att = 1;
        if (!isLocal && state.listener) {
          const d = Math.hypot(p.x - state.listener.x, p.y - state.listener.y);
          att = 1 / (1 + Math.pow(d / 760, 1.8));
        }
        target = JET_LEVEL * state.gameVolume * clamp(p.jetPower || 0, 0, 1) * att;
      }
      if (target > 0.004) {
        const voice = state.jets.get(p.id) || createJetVoice(p);
        if (voice) {
          voice.setGain(target, now, 0.045);
          voice.update(p.jetPower || 0, now);
        }
      } else {
        const voice = state.jets.get(p.id);
        if (voice) voice.setGain(0, now, 0.05);
      }

      // 喷火器：开火期间 muzzleFlash 一直被刷新（间隔 0.05s / 闪光 0.055s），据此驱动持续喷射声；
      // 松手、打空或换弹后闪光衰减，循环声随之淡出，不会再出现一下一下的脉冲感
      const holdingFlame = p.alive && (WEAPONS[p.weapon] ? WEAPONS[p.weapon].id : '') === 'flamer';
      const flaming = holdingFlame && ((p.flameT || 0) > 0 || (p.muzzleFlash || 0) > 0.02);
      let ftarget = 0;
      if (flaming && gameOn) {
        let att = 1;
        if (!isLocal && state.listener) {
          const d = Math.hypot(p.x - state.listener.x, p.y - state.listener.y);
          att = 1 / (1 + Math.pow(d / 760, 1.8));
        }
        ftarget = FLAME_LEVEL * state.gameVolume * att;
      }
      if (ftarget > 0.004) {
        const voice = state.flames.get(p.id) || createFlameVoice(p);
        if (voice) voice.setGain(ftarget, now, 0.025);
      } else {
        const voice = state.flames.get(p.id);
        if (voice) voice.setGain(0, now, 0.06);
      }
    }
  }

  function reset() {
    state.prev.clear();
    state.listener = null;
    if (state.ctx) {
      const now = state.ctx.currentTime;
      for (const v of state.jets.values()) {
        try { v.fadeOut(now); } catch { /* 忽略 */ }
      }
      for (const v of state.flames.values()) {
        try { v.fadeOut(now); } catch { /* 忽略 */ }
      }
    }
  }

  // 三路音量共用：总音量决定 master 增益；游戏 / 提示通道都为 0（或总音量为 0）时挂起上下文省电
  function applyMaster() {
    const ctx = state.ctx;
    if (!ctx || !state.master) return;
    const on = active();
    state.master.gain.setTargetAtTime(on ? state.volume * OUTPUT_GAIN : 0, ctx.currentTime, 0.02);
    if (!on) ctx.suspend().catch(() => {});
    else ctx.resume().catch(() => {});
  }

  function setVolume(v) {
    const n = Number(v);
    if (!Number.isFinite(n)) return;
    state.volume = clamp(n, 0, 1);
    applyMaster();
  }

  function setGameVolume(v) {
    const n = Number(v);
    if (!Number.isFinite(n)) return;
    state.gameVolume = clamp(n, 0, 1);
    applyMaster();
  }

  function setUiVolume(v) {
    const n = Number(v);
    if (!Number.isFinite(n)) return;
    state.uiVolume = clamp(n, 0, 1);
    applyMaster();
  }

  // 百分比滑块调节时的刻度试听音：
  // which = 'game' | 'ui' 时把刻度音送到对应通道（调节哪一路就听哪一路的音量）；
  // which = 'master' 时送到当前未静音的通道，由总音量控制最终响度。
  function previewSlider(which = 'ui') {
    if (which === 'game') return play('tick', { channel: 'game', local: true });
    if (which === 'ui') return play('tick', { channel: 'ui', local: true });
    if (state.uiVolume > 0.002) return play('tick', { channel: 'ui', local: true });
    if (state.gameVolume > 0.002) return play('tick', { channel: 'game', local: true });
    return false;
  }

  function setListener(x, y) {
    if (Number.isFinite(x) && Number.isFinite(y)) state.listener = { x, y };
  }

  function getStats() {
    return {
      unlocked: state.unlocked,
      ctxState: state.ctx ? state.ctx.state : 'none',
      volume: state.volume,
      gameVolume: state.gameVolume,
      uiVolume: state.uiVolume,
      listener: state.listener ? { ...state.listener } : null,
      jets: state.jets.size,
      flames: state.flames.size,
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
      // 延后到这次点击的 change 处理之后再播放：
      // 打开「提示音效」开关的同一击能立刻听到确认声，关闭时则不再响
      setTimeout(() => play('uiClick'), 0);
    }, true);
  }

  return {
    unlock,
    play,
    syncPlayers,
    reset,
    setVolume,
    setGameVolume,
    setUiVolume,
    previewSlider,
    setListener,
    getStats,
  };
}
