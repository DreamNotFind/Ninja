// 通用数学工具（无 DOM 依赖，之后服务端物理也可直接复用）
export const TAU = Math.PI * 2;

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const lerp = (a, b, t) => a + (b - a) * t;

// 恒正当模：mod(-3, 10) === 7
export const mod = (n, m) => ((n % m) + m) % m;

// 以最大步长把 v 推向 target（加减速用）
export const moveToward = (v, target, maxDelta) => {
  const d = target - v;
  if (Math.abs(d) <= maxDelta) return target;
  return v + Math.sign(d) * maxDelta;
};

// 把角度规整到 (-PI, PI]
export const wrapAngle = (a) => {
  a = (a + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
};

// 从 from 转到 to 的最短角度差
export const angleDiff = (to, from) => wrapAngle(to - from);

// 帧率无关的指数平滑系数：rate 越大越跟手
export const damp = (rate, dt) => 1 - Math.exp(-rate * dt);

export function lerp2(a, b, t) {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

// 可复现的伪随机数生成器（场景装饰用，保证每次打开画面一致）
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
