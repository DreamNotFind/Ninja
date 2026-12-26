// 场景背景主题表（纯数据，无 DOM 依赖）：编辑器背景选择、对局背景渲染、地图文件存取共用。
// 每个主题包含：天空渐变、星点、日月、极光、云、多层远山、雾、飘浮粒子，以及色调（dark 暗色系 / light 亮色系）。
export const BACKGROUNDS = [
  {
    id: 'night',
    name: '星夜',
    tone: 'dark',
    sky: ['#050818', '#0f1535', '#241d4a', '#3a2b5c'],
    stars: { count: 150, color: '#dfe6ff', alpha: 0.8 },
    orb: { type: 'moon', u: 0.76, v: 0.24, r: 46, color: '#ffeccb', glow: '255, 214, 170', glowA: 0.3, spot: 'rgba(212, 160, 124, 0.34)' },
    ridges: [
      { base: 0.54, amp: 0.1, parX: 0.1, parY: 0.05, color: '#1a2250', f: [0.0042, 0.011, 0.024], ph: [0.3, 1.1, 2.2] },
      { base: 0.63, amp: 0.12, parX: 0.2, parY: 0.08, color: '#0f1537', f: [0.0031, 0.0085, 0.019], ph: [2.0, 0.4, 1.3] },
    ],
    fog: ['rgba(40, 32, 86, 0)', 'rgba(46, 34, 92, 0.32)', 'rgba(24, 20, 58, 0.6)'],
    particles: { type: 'petal', count: 26, colors: ['#ffb9cb', '#ffd6e2', '#ffa8c0'], fall: [14, 44], drift: [16, 52], sway: 16, size: [2.0, 4.6], rot: 2.4 },
  },
  {
    id: 'sunset',
    name: '黄昏',
    tone: 'dark',
    sky: ['#1b0f33', '#5a1f52', '#c0455a', '#f59a5c'],
    stars: { count: 46, color: '#ffe6d6', alpha: 0.5 },
    orb: { type: 'sun', u: 0.68, v: 0.6, r: 62, color: '#ffe0ae', glow: '255, 150, 90', glowA: 0.34 },
    ridges: [
      { base: 0.58, amp: 0.1, parX: 0.08, parY: 0.04, color: '#4a1d52', f: [0.0036, 0.009, 0.021], ph: [1.2, 0.3, 2.6] },
      { base: 0.68, amp: 0.12, parX: 0.18, parY: 0.07, color: '#220f36', f: [0.0028, 0.0075, 0.017], ph: [0.2, 1.9, 0.8] },
    ],
    fog: ['rgba(120, 50, 80, 0)', 'rgba(130, 55, 74, 0.3)', 'rgba(52, 22, 48, 0.62)'],
    particles: { type: 'ember', count: 26, colors: ['#ffb347', '#ff7a59', '#ffd166'], fall: [-64, -26], drift: [10, 30], sway: 14, size: [1.4, 3.2], rot: 0.8, pulse: true },
  },
  {
    id: 'aurora',
    name: '极光',
    tone: 'dark',
    sky: ['#03101f', '#062a3a', '#0b3d4d', '#123a5a'],
    stars: { count: 120, color: '#d8f4ff', alpha: 0.75 },
    orb: { type: 'moon', u: 0.2, v: 0.2, r: 30, color: '#e6fbff', glow: '150, 230, 255', glowA: 0.28 },
    aurora: ['rgba(94, 234, 180, 0.30)', 'rgba(110, 170, 255, 0.22)', 'rgba(180, 120, 255, 0.18)'],
    ridges: [
      { base: 0.58, amp: 0.12, parX: 0.08, parY: 0.04, color: '#0f3048', f: [0.004, 0.0105, 0.023], ph: [0.6, 1.7, 0.2] },
      { base: 0.68, amp: 0.12, parX: 0.18, parY: 0.07, color: '#071a2e', f: [0.003, 0.008, 0.018], ph: [2.2, 0.8, 1.5] },
    ],
    fog: ['rgba(20, 70, 90, 0)', 'rgba(24, 78, 100, 0.3)', 'rgba(10, 36, 56, 0.62)'],
    particles: { type: 'snow', count: 40, colors: ['#eaffff', '#c8f2ff'], fall: [24, 64], drift: [-16, 14], sway: 12, size: [1.2, 3.0], rot: 0 },
  },
  {
    id: 'neon',
    name: '霓虹',
    tone: 'dark',
    sky: ['#0a0420', '#1c0a3e', '#3a0f5c', '#621a66'],
    stars: { count: 70, color: '#ffd6ff', alpha: 0.6 },
    orb: { type: 'sun', u: 0.72, v: 0.42, r: 78, color: '#ff8ad8', glow: '255, 90, 220', glowA: 0.32, stripes: true, stripesColor: '#3a0f5c' },
    ridges: [
      { base: 0.56, amp: 0.08, parX: 0.08, parY: 0.04, color: '#2c0f55', f: [0.0045, 0.012, 0.026], ph: [0.9, 2.4, 0.5], line: 'rgba(255, 123, 240, 0.42)' },
      { base: 0.65, amp: 0.11, parX: 0.18, parY: 0.07, color: '#150630', f: [0.0032, 0.009, 0.02], ph: [1.8, 0.2, 1.1], line: 'rgba(94, 234, 212, 0.36)' },
    ],
    fog: ['rgba(90, 20, 110, 0)', 'rgba(96, 24, 116, 0.3)', 'rgba(28, 8, 54, 0.62)'],
    particles: { type: 'dust', count: 30, colors: ['#ff7bf0', '#5eead4', '#ffd166'], fall: [-26, -6], drift: [6, 22], sway: 10, size: [1.2, 2.8], rot: 0, pulse: true },
  },
  {
    id: 'dawn',
    name: '晨曦',
    tone: 'light',
    sky: ['#5b7fd6', '#9aa9ee', '#f3b7c8', '#ffd9b0'],
    stars: { count: 36, color: '#ffffff', alpha: 0.4 },
    orb: { type: 'sun', u: 0.28, v: 0.64, r: 50, color: '#fff1c9', glow: '255, 220, 170', glowA: 0.32 },
    clouds: { count: 6, color: 'rgba(255, 246, 242, 0.85)', color2: 'rgba(255, 208, 222, 0.45)', speed: 5 },
    ridges: [
      { base: 0.56, amp: 0.075, parX: 0.06, parY: 0.03, color: '#8a90d2', f: [0.0036, 0.009, 0.022], ph: [0.4, 1.5, 2.4] },
      { base: 0.67, amp: 0.09, parX: 0.16, parY: 0.06, color: '#555c9e', f: [0.0028, 0.008, 0.018], ph: [2.0, 0.3, 1.2] },
    ],
    fog: ['rgba(255, 200, 190, 0)', 'rgba(255, 190, 180, 0.26)', 'rgba(180, 140, 190, 0.42)'],
    particles: { type: 'petal', count: 22, colors: ['#ffd0dc', '#ffe7c7', '#ffe3ee'], fall: [14, 38], drift: [18, 46], sway: 14, size: [2.0, 4.2], rot: 2.2 },
  },
  {
    id: 'day',
    name: '晴空',
    tone: 'light',
    sky: ['#3f8fe0', '#6fb8f2', '#a9dcfb', '#e2f6ff'],
    stars: null,
    orb: { type: 'sun', u: 0.82, v: 0.16, r: 40, color: '#fffbe8', glow: '255, 244, 200', glowA: 0.36 },
    clouds: { count: 8, color: 'rgba(255, 255, 255, 0.92)', color2: 'rgba(208, 230, 255, 0.55)', speed: 7 },
    ridges: [
      { base: 0.55, amp: 0.07, parX: 0.05, parY: 0.03, color: '#8cb8d8', f: [0.0034, 0.0085, 0.02], ph: [0.2, 1.3, 2.6] },
      { base: 0.66, amp: 0.09, parX: 0.14, parY: 0.05, color: '#5a9c96', f: [0.0028, 0.0075, 0.018], ph: [1.7, 0.6, 1.1] },
      { base: 0.76, amp: 0.08, parX: 0.24, parY: 0.08, color: '#357568', f: [0.0032, 0.008, 0.019], ph: [0.9, 2.1, 0.4] },
    ],
    fog: ['rgba(200, 230, 250, 0)', 'rgba(200, 230, 250, 0.22)', 'rgba(150, 190, 220, 0.4)'],
    particles: { type: 'leaf', count: 16, colors: ['#8fd694', '#c9f2a8', '#ffe08a'], fall: [22, 56], drift: [30, 70], sway: 18, size: [2.4, 4.6], rot: 3.2 },
  },
  {
    id: 'desert',
    name: '大漠',
    tone: 'light',
    sky: ['#3d7fc4', '#7fb6dd', '#f0d9a4', '#ffe9bd'],
    stars: null,
    orb: { type: 'sun', u: 0.74, v: 0.26, r: 44, color: '#fff6d8', glow: '255, 236, 180', glowA: 0.36 },
    clouds: { count: 2, color: 'rgba(255, 250, 235, 0.7)', color2: 'rgba(255, 220, 170, 0.35)', speed: 4 },
    ridges: [
      { base: 0.56, amp: 0.1, parX: 0.05, parY: 0.03, color: '#e3b678', f: [0.0026, 0.0062, 0.015], ph: [0.5, 1.8, 0.3] },
      { base: 0.66, amp: 0.12, parX: 0.14, parY: 0.05, color: '#cb8d52', f: [0.0022, 0.0056, 0.013], ph: [2.1, 0.4, 1.6] },
      { base: 0.79, amp: 0.1, parX: 0.24, parY: 0.07, color: '#9e653b', f: [0.0026, 0.0064, 0.015], ph: [1.1, 2.6, 0.8] },
    ],
    fog: ['rgba(255, 224, 170, 0)', 'rgba(255, 214, 150, 0.24)', 'rgba(190, 140, 90, 0.36)'],
    particles: { type: 'dust', count: 26, colors: ['#ffe2a8', '#e9c48a', '#fff0cc'], fall: [4, 18], drift: [46, 110], sway: 10, size: [1.2, 2.8], rot: 0, pulse: false },
  },
  {
    id: 'frost',
    name: '雪原',
    tone: 'light',
    sky: ['#6f8fb8', '#9bb8d8', '#cfe2f2', '#f2f8ff'],
    stars: null,
    orb: { type: 'sun', u: 0.24, v: 0.22, r: 34, color: '#ffffff', glow: '220, 240, 255', glowA: 0.32 },
    clouds: { count: 4, color: 'rgba(255, 255, 255, 0.84)', color2: 'rgba(200, 220, 240, 0.5)', speed: 4 },
    ridges: [
      { base: 0.55, amp: 0.1, parX: 0.06, parY: 0.03, color: '#b2c9e0', f: [0.0038, 0.0095, 0.021], ph: [0.3, 1.6, 2.2] },
      { base: 0.66, amp: 0.12, parX: 0.15, parY: 0.06, color: '#7d99bd', f: [0.003, 0.008, 0.018], ph: [1.9, 0.2, 1.0] },
      { base: 0.77, amp: 0.1, parX: 0.25, parY: 0.08, color: '#4f698f', f: [0.0034, 0.0085, 0.02], ph: [1.2, 2.5, 0.3] },
    ],
    fog: ['rgba(235, 245, 255, 0)', 'rgba(235, 245, 255, 0.24)', 'rgba(190, 208, 230, 0.42)'],
    particles: { type: 'snow', count: 48, colors: ['#ffffff', '#dff1ff', '#f4fbff'], fall: [26, 74], drift: [-18, 18], sway: 14, size: [1.4, 3.6], rot: 0 },
  },
];

export const DEFAULT_BACKGROUND = 'night';
const BY_ID = new Map(BACKGROUNDS.map((b) => [b.id, b]));
export const BACKGROUND_IDS = BACKGROUNDS.map((b) => b.id);

export function getBackground(id) {
  return BY_ID.get(id) || BY_ID.get(DEFAULT_BACKGROUND);
}

export function normalizeBackground(id) {
  return BY_ID.has(id) ? id : DEFAULT_BACKGROUND;
}
