// 内置精选地图（除默认地图外的额外预设）：有小型竞技场、中型回廊、大型遗迹与超大要塞。
// 全部为纯数据，由 mapdef.normalizeMapDef 校验；spawns 给出自由击杀与组队（蓝队左侧 / 红队右侧）重生点。
// 坐标以地图左上角为原点，地面顶面 = gy；装饰模型只用新增 / 常用模型点缀，不参与碰撞。

const R = (mat, x, y, w, h) => ({ shape: 'rect', mat, x, y, w, h });
const P = (type, x, y, flip = false) => ({ type, x, y, flip });
// 斜坡：把「顶面线段 (x1,y1)→(x2,y2)」变成带厚度的旋转矩形（只用于有坡度的斜面，角度控制在 ≤33° 内便于步行）
const SL = (mat, x1, y1, x2, y2, t = 26) => {
  const len = Math.hypot(x2 - x1, y2 - y1);
  const rot = Math.round(Math.atan2(y2 - y1, x2 - x1) * 10000) / 10000;
  const nx = -Math.sin(rot);
  const ny = Math.cos(rot);
  const cx = (x1 + x2) / 2 + (nx * t) / 2;
  const cy = (y1 + y2) / 2 + (ny * t) / 2;
  return { shape: 'rect', mat, x: cx - len / 2, y: cy - t / 2, w: len, h: t, rot };
};
// 左右镜像（以地图中线为轴）：矩形 / 椭圆 / 多边形的水平镜像
function mirrorSolid(s, W) {
  if (s.shape === 'ellipse') {
    const out = { shape: 'ellipse', mat: s.mat, cx: W - s.cx, cy: s.cy, rx: s.rx, ry: s.ry };
    if (s.rot) out.rot = -s.rot;
    return out;
  }
  if (s.shape === 'poly') {
    return { shape: 'poly', mat: s.mat, points: s.points.map((p) => ({ x: W - p.x, y: p.y })) };
  }
  const cx = (s.x ?? 0) + (s.w ?? 0) / 2;
  const out = { shape: 'rect', mat: s.mat, x: W - cx - (s.w ?? 0) / 2, y: s.y, w: s.w, h: s.h };
  if (s.rot) out.rot = -s.rot;
  return out;
}
const mirrorPoint = (p, W) => ({ x: W - p.x, y: p.y });

// ---------- 1) 熔炉斗场：2200×1200 小型对称竞技场 ----------
function arenaMap() {
  const W = 2200;
  const H = 1200;
  const gy = 960;
  const solids = [
    R('lava', 0, gy, W, H - gy),
    // 左右锈铁 / 金属塔楼与踏台
    R('rust', 140, 700, 220, gy - 700),
    R('metal', 390, 860, 120, gy - 860),
    R('metal', 1690, 860, 120, gy - 860),
    R('rust', 1840, 700, 220, gy - 700),
    // 中央黑曜石高台
    R('obsidian', 840, 860, 520, gy - 860),
    // 悬空板
    R('plat', 600, 640, 160, 24),
    R('plat', 1440, 640, 160, 24),
    R('plat', 850, 520, 500, 28),
  ];
  return {
    id: 'builtin-arena',
    name: '熔炉斗场',
    w: W,
    h: H,
    bg: 'sunset',
    solids,
    props: [
      P('barrel', 540, gy),
      P('crate', 760, gy),
      P('barrel', 1660, gy),
      P('rock', 1200, 860),
      P('crystal', 300, 700),
      P('crystal', 1900, 700),
      P('flag', 1000, 520),
      P('flag', 1300, 520, true),
      P('deadTree', 56, gy, true),
      P('lamp', 1380, gy),
    ],
    spawns: {
      ffa: [
        { x: 600, y: gy },
        { x: 1600, y: gy },
        { x: 1100, y: 860 },
        { x: 250, y: 700 },
        { x: 1950, y: 700 },
        { x: 1100, y: 520 },
      ],
      blue: [
        { x: 70, y: gy },
        { x: 600, y: gy },
        { x: 250, y: 700 },
      ],
      red: [
        { x: 2130, y: gy },
        { x: 1600, y: gy },
        { x: 1950, y: 700 },
      ],
    },
  };
}

// ---------- 2) 雪岭哨站：2400×1300 小型雪地哨站 ----------
function snowMap() {
  const W = 2400;
  const H = 1300;
  const gy = 1060;
  const solids = [
    R('ice', 0, gy, W, H - gy),
    // 左侧木屋 + 金属雪顶
    R('wood', 160, 820, 340, gy - 820),
    R('metal', 130, 800, 400, 24),
    R('metal', 480, 620, 140, gy - 620), // 瞭望塔
    // 中央冰丘（椭圆）
    { shape: 'ellipse', mat: 'ice', cx: 1200, cy: gy, rx: 300, ry: 180 },
    // 右侧木屋 + 雪顶 + 细塔
    R('wood', 1900, 840, 320, gy - 840),
    R('metal', 1870, 820, 380, 24),
    R('metal', 1700, 660, 120, gy - 660),
    // 悬空板
    R('plat', 820, 740, 220, 24),
    R('plat', 1380, 720, 220, 24),
    R('plat', 1060, 520, 300, 26),
    R('plat', 760, 420, 200, 24),
    R('plat', 1440, 420, 200, 24),
  ];
  return {
    id: 'builtin-snow',
    name: '雪岭哨站',
    w: W,
    h: H,
    bg: 'frost',
    solids,
    props: [
      P('pine', 50, gy),
      P('pine', 2300, gy, true),
      P('lamp', 960, gy),
      P('lamp', 1440, gy),
      P('crate', 760, gy),
      P('barrel', 1500, gy),
      P('tent', 880, gy),
      P('crystal', 1200, 880),
      P('crystal', 520, 800),
      P('flag', 1200, 520),
      P('sign', 1400, gy),
      P('pine', 1640, gy),
    ],
    spawns: {
      ffa: [
        { x: 800, y: gy },
        { x: 1560, y: gy },
        { x: 1200, y: 880 },
        { x: 330, y: 800 },
        { x: 2060, y: 820 },
        { x: 1210, y: 520 },
      ],
      blue: [
        { x: 80, y: gy },
        { x: 700, y: gy },
        { x: 560, y: 620 },
        { x: 330, y: 800 },
      ],
      red: [
        { x: 2320, y: gy },
        { x: 1650, y: gy },
        { x: 1760, y: 660 },
        { x: 2060, y: 820 },
      ],
    },
  };
}

// ---------- 3) 霓虹回廊：4200×1900 中型多层回廊 ----------
function neonMap() {
  const W = 4200;
  const H = 1900;
  const gy = 1560;
  const solids = [
    R('neon', 0, gy, W, H - gy),
    // 中央电路塔 + 顶部平台
    R('circuit', 1960, 1160, 280, gy - 1160),
    R('neon', 1900, 1140, 400, 24),
    // 左右电路翼塔
    R('circuit', 460, 1120, 240, gy - 1120),
    R('circuit', 3500, 1120, 240, gy - 1120),
    // 低层平台
    R('neon', 800, 1280, 340, 26),
    R('neon', 3060, 1280, 340, 26),
    // 中层
    R('plat', 1180, 1000, 300, 24),
    R('plat', 2720, 1000, 300, 24),
    // 高层
    R('plat', 760, 800, 260, 24),
    R('plat', 3180, 800, 260, 24),
    // 顶部长桥与两侧跳台
    R('neon', 1420, 620, 1360, 28),
    R('plat', 1100, 500, 180, 24),
    R('plat', 2920, 500, 180, 24),
    // 地面小基座
    R('obsidian', 1000, 1500, 120, 60),
    R('obsidian', 3080, 1500, 120, 60),
  ];
  return {
    id: 'builtin-neon',
    name: '霓虹回廊',
    w: W,
    h: H,
    bg: 'neon',
    solids,
    props: [
      P('lamp', 300, gy),
      P('lamp', 1500, gy),
      P('lamp', 2700, gy),
      P('lamp', 3900, gy),
      P('sign', 760, gy),
      P('crate', 1400, gy),
      P('barrel', 2800, gy),
      P('balloon', 1250, gy),
      P('balloon', 2950, gy, true),
      P('crystal', 2100, 1140),
      P('crystal', 580, 1120),
      P('crystal', 3620, 1120),
      P('flag', 1800, 620),
      P('flag', 2400, 620, true),
      P('statue', 900, 1280),
      P('statue', 3300, 1280, true),
    ],
    spawns: {
      ffa: [
        { x: 1700, y: gy },
        { x: 2500, y: gy },
        { x: 2100, y: 1140 },
        { x: 580, y: 1120 },
        { x: 3620, y: 1120 },
        { x: 960, y: 1280 },
        { x: 3240, y: 1280 },
        { x: 2100, y: 620 },
      ],
      blue: [
        { x: 200, y: gy },
        { x: 850, y: gy },
        { x: 960, y: 1280 },
        { x: 580, y: 1120 },
      ],
      red: [
        { x: 4000, y: gy },
        { x: 3350, y: gy },
        { x: 3240, y: 1280 },
        { x: 3620, y: 1120 },
      ],
    },
  };
}

// ---------- 4) 翡翠遗迹：6200×2600 大型遗迹群 ----------
function ruinsMap() {
  const W = 6200;
  const H = 2600;
  const gy = 2150;
  const solids = [
    R('moss', 0, gy, W, H - gy),
    // 左神庙 + 台阶 + 竹顶
    R('marble', 520, 1830, 460, gy - 1830),
    R('bamboo', 480, 1800, 540, 30),
    R('marble', 980, 2000, 160, gy - 2000),
    R('marble', 1140, 2075, 140, gy - 2075),
    // 右神庙（镜像）
    R('marble', 5220, 1830, 460, gy - 1830),
    R('bamboo', 5180, 1800, 540, 30),
    R('marble', 5060, 2000, 160, gy - 2000),
    R('marble', 4920, 2075, 140, gy - 2075),
    // 中央神殿大门
    R('marble', 2770, 1500, 70, gy - 1500),
    R('marble', 3360, 1500, 70, gy - 1500),
    R('bamboo', 2740, 1470, 720, 36),
    R('marble', 2740, 1960, 720, 30),
    // 两侧浮空遗迹
    R('marble', 1600, 1760, 320, 28),
    R('marble', 4280, 1760, 320, 28),
    R('plat', 1400, 1560, 180, 24),
    R('plat', 4620, 1560, 180, 24),
    R('bamboo', 2050, 1400, 280, 26),
    R('bamboo', 3870, 1400, 280, 26),
    R('plat', 1150, 1650, 200, 24),
    R('plat', 4850, 1650, 200, 24),
    // 高处空中花园
    R('moss', 2600, 1120, 1000, 30),
    R('plat', 3120, 900, 180, 24),
  ];
  return {
    id: 'builtin-ruins',
    name: '翡翠遗迹',
    w: W,
    h: H,
    bg: 'day',
    solids,
    props: [
      P('tree', 170, gy),
      P('sakura', 1500, gy),
      P('fountain', 2300, gy),
      P('arch', 3100, gy),
      P('statue', 3100, 1470),
      P('statue', 2200, 1400, true),
      P('deadTree', 1900, 1760, true),
      P('deadTree', 4300, 1760),
      P('sunflower', 1320, gy),
      P('sunflower', 4880, gy),
      P('mushroom', 2720, gy),
      P('mushroom', 3440, gy),
      P('bush', 2050, gy),
      P('bush', 4160, gy),
      P('rock', 700, 1800),
      P('rock', 5500, 1800, true),
      P('flag', 1760, 1760),
      P('flag', 4440, 1760, true),
      P('tree', 5900, gy, true),
      P('sakura', 4580, gy, true),
      P('lamp', 2640, 1960),
      P('lamp', 3560, 1960, true),
      P('crystal', 3100, 1120),
    ],
    spawns: {
      ffa: [
        { x: 300, y: gy },
        { x: 1900, y: gy },
        { x: 4300, y: gy },
        { x: 6000, y: gy },
        { x: 750, y: 1800 },
        { x: 5450, y: 1800 },
        { x: 3100, y: 1470 },
        { x: 1760, y: 1760 },
        { x: 4440, y: 1760 },
        { x: 3100, y: 1120 },
      ],
      blue: [
        { x: 160, y: gy },
        { x: 1060, y: 2000 },
        { x: 750, y: 1800 },
        { x: 1760, y: 1760 },
      ],
      red: [
        { x: 6040, y: gy },
        { x: 5140, y: 2000 },
        { x: 5450, y: 1800 },
        { x: 4440, y: 1760 },
      ],
    },
  };
}

// ---------- 5) 星港要塞：8400×3000 超大对称要塞 ----------
function citadelMap() {
  const W = 8400;
  const H = 3000;
  const gy = 2520;
  const solids = [
    R('cosmic', 0, gy, W, H - gy),
    // 外堡垒（左右）
    R('metal', 420, 2120, 520, gy - 2120),
    R('metal', 7460, 2120, 520, gy - 2120),
    // 内塔（锈铁）
    R('rust', 1500, 1860, 360, gy - 1860),
    R('rust', 6540, 1860, 360, gy - 1860),
    // 中央核心要塞 + 甲板 + 指挥塔
    R('cosmic', 3700, 1800, 1000, gy - 1800),
    R('metal', 3600, 1760, 1200, 40),
    R('gold', 4060, 1400, 280, 360),
    R('plat', 3980, 1370, 440, 30),
    // 连接桥
    R('plat', 980, 2120, 480, 28),
    R('plat', 6940, 2120, 480, 28),
    R('circuit', 2080, 1960, 460, 28),
    R('circuit', 5860, 1960, 460, 28),
    R('circuit', 2760, 2060, 420, 28),
    R('circuit', 5220, 2060, 420, 28),
    R('plat', 3380, 1960, 280, 28),
    R('plat', 4740, 1960, 280, 28),
    // 高层平台
    R('plat', 1200, 1500, 280, 26),
    R('plat', 6920, 1500, 280, 26),
    R('plat', 2700, 1300, 340, 26),
    R('plat', 5360, 1300, 340, 26),
    R('plat', 3300, 1000, 1800, 30),
  ];
  return {
    id: 'builtin-citadel',
    name: '星港要塞',
    w: W,
    h: H,
    bg: 'aurora',
    solids,
    props: [
      P('lamp', 200, gy),
      P('lamp', 3200, gy),
      P('lamp', 5000, gy),
      P('lamp', 8200, gy),
      P('balloon', 1400, gy),
      P('balloon', 6120, gy, true),
      P('crate', 1000, gy),
      P('crate', 7300, gy),
      P('barrel', 3400, gy),
      P('barrel', 4900, gy),
      P('crystal', 680, 2120),
      P('crystal', 7720, 2120),
      P('crystal', 1680, 1860),
      P('crystal', 6720, 1860),
      P('flag', 3800, 1760),
      P('flag', 4600, 1760, true),
      P('statue', 3600, 1760),
      P('statue', 4800, 1760, true),
      P('sign', 2300, gy),
      P('tent', 2600, gy),
      P('balloon', 4000, 1000, true),
      P('crystal', 3450, 1000),
      P('crystal', 4950, 1000),
      P('flag', 4200, 1000),
    ],
    spawns: {
      ffa: [
        { x: 200, y: gy },
        { x: 1200, y: gy },
        { x: 2600, y: gy },
        { x: 3880, y: 1760 },
        { x: 6000, y: gy },
        { x: 7000, y: gy },
        { x: 8200, y: gy },
        { x: 680, y: 2120 },
        { x: 4200, y: 1370 },
        { x: 1680, y: 1860 },
      ],
      blue: [
        { x: 160, y: gy },
        { x: 1200, y: gy },
        { x: 680, y: 2120 },
        { x: 1680, y: 1860 },
      ],
      red: [
        { x: 8240, y: gy },
        { x: 7000, y: gy },
        { x: 7720, y: 2120 },
        { x: 6720, y: 1860 },
      ],
    },
  };
}

// ---------- 6) 云梯天城：9200×3800 四层阶梯对称大图（地面 → 一层 2400 → 二层 1800 → 三层 1200 → 中央天桥 + 跳台） ----------
// 左右两侧各有一条 30° 长坡依次上行（地面→一层→二层→三层），三层由中央天桥连通；台阶/挡墙/掩体构成层次攻防。
function spireMap() {
  const W = 9200;
  const H = 3800;
  const gy = 3000;
  const solids = [R('stone', 0, gy, W, H - gy)];
  // 左半区（蓝方）逐层升高的阶梯、斜坡与掩体
  const left = [
    SL('stone', 480, gy, 1520, 2400), // 地面 → 一层 斜坡（30°）
    R('brick', 1520, 2400, 1500, 70), // 一层平台 x1520..3020，顶 2400
    SL('stone', 1720, 2400, 2760, 1800), // 一层 → 二层 斜坡（30°）
    R('brick', 2760, 1800, 1440, 70), // 二层平台 x2760..4200，顶 1800
    SL('marble', 2900, 1800, 3900, 1200), // 二层 → 三层 斜坡（31°）
    R('marble', 3900, 1200, 500, 70), // 三层平台 x3900..4400，顶 1200
    R('brick', 1620, 2800, 340, 200), // 地面掩体（顶 2800，200 高可跳上）
    R('brick', 2860, 2260, 150, 140), // 一层挡墙（顶 2260）
    R('metal', 3980, 1660, 150, 140), // 二层挡墙（顶 1660）
    R('marble', 4250, 1080, 150, 120), // 三层女儿墙（顶 1080）
  ];
  for (const s of left) solids.push(s);
  for (const s of left) solids.push(mirrorSolid(s, W));
  // 中央：地面纪念碑、三层天桥（4400..4800 连接左右三层）、天桥上方的跳台（200 高，可跳上）
  solids.push(R('gold', 4460, 2700, 280, 300));
  solids.push(R('gold', 4400, 1200, 400, 50));
  solids.push(R('gold', 4460, 1000, 280, 28));
  const blue = [
    { x: 150, y: gy },
    { x: 1420, y: gy },
    { x: 2650, y: 2400 },
    { x: 3600, y: 1800 },
    { x: 4150, y: 1200 },
  ];
  return {
    id: 'builtin-spire',
    name: '云梯天城',
    w: W,
    h: H,
    bg: 'dawn',
    solids,
    props: [
      P('tree', 340, gy),
      P('sakura', 8860, gy),
      P('lamp', 2900, gy),
      P('lamp', 6300, gy),
      P('crate', 1350, gy),
      P('barrel', 7850, gy),
      P('fountain', 4180, gy),
      P('fountain', 7020, gy),
      P('tent', 6060, gy),
      P('sign', 2340, gy),
      P('sign', 6860, gy),
      P('crate', 2150, 2400),
      P('crate', 2700, 2400),
      P('barrel', 7050, 2400),
      P('crate', 6500, 2400),
      P('lamp', 3820, 1800),
      P('lamp', 5380, 1800),
      P('bush', 4100, 1200),
      P('bush', 7100, 1200),
      P('flag', 4320, 1080),
      P('flag', 6880, 1080, true),
    ],
    spawns: {
      ffa: [
        { x: 150, y: gy },
        { x: 2400, y: gy },
        { x: 3300, y: gy },
        { x: 5900, y: gy },
        { x: 6800, y: gy },
        { x: 9050, y: gy },
        { x: 2100, y: 2400 },
        { x: 7100, y: 2400 },
        { x: 3600, y: 1800 },
        { x: 5600, y: 1800 },
        { x: 4050, y: 1200 },
        { x: 5150, y: 1200 },
        { x: 4600, y: 1200 },
        { x: 4600, y: 1000 },
      ],
      blue,
      red: blue.map((p) => mirrorPoint(p, W)),
    },
  };
}

// ---------- 7) 熔渊矿坑：10400×4200 露天矿坑式多层大图（矿坑地面 3400 → 矿道 2900 → 栈台 2400 → 高台 1900 → 中央天桥） ----------
// 地面中央是熔岩湖与踏石；两翼木栈道逐层爬升，中间由断桥栈道与三层天桥跨过矿坑。
function abyssMap() {
  const W = 10400;
  const H = 4200;
  const gy = 3400;
  const solids = [
    R('obsidian', 0, gy, 4400, H - gy),
    R('lava', 4400, gy, 1600, H - gy), // 中央熔岩湖
    R('obsidian', 6000, gy, 4400, H - gy),
  ];
  // 左半区（蓝方）逐层升高的矿道栈台与斜坡
  const left = [
    SL('wood', 1150, gy, 1950, 2900), // 地面 → L1（32°）
    R('wood', 1950, 2900, 1900, 40), // L1 栈台 x1950..3850，顶 2900
    SL('wood', 2250, 2900, 3050, 2400), // L1 → L2
    R('rust', 3050, 2400, 1600, 44), // L2 栈台 x3050..4650，顶 2400
    SL('metal', 3350, 2400, 4150, 1900), // L2 → L3
    R('metal', 4150, 1900, 850, 46), // L3 高台 x4150..5000，顶 1900
    R('rust', 3300, 2760, 140, 140), // L1 掩体（顶 2760）
    R('metal', 4350, 2260, 140, 140), // L2 掩体（顶 2260）
  ];
  for (const s of left) solids.push(s);
  for (const s of left) solids.push(mirrorSolid(s, W));
  // 中央：L1 断桥栈道（两端各留 380 缺口）、L2 左右断桥（中间 300 缺口）、L3 天桥、熔岩踏石
  solids.push(R('wood', 4230, 2900, 1940, 40));
  solids.push(R('metal', 4650, 2400, 400, 30));
  solids.push(R('metal', 5350, 2400, 400, 30));
  solids.push(R('gold', 5000, 1900, 400, 40));
  solids.push(R('stone', 4820, 3200, 300, 40));
  solids.push(R('stone', 5280, 3200, 300, 40));
  const blue = [
    { x: 260, y: gy },
    { x: 700, y: gy },
    { x: 3000, y: gy },
    { x: 3900, y: gy },
    { x: 2080, y: 2900 },
    { x: 3600, y: 2900 },
    { x: 3180, y: 2400 },
    { x: 4000, y: 2400 },
    { x: 4300, y: 1900 },
    { x: 4800, y: 1900 },
    { x: 4700, y: 2900 },
  ];
  return {
    id: 'builtin-abyss',
    name: '熔渊矿坑',
    w: W,
    h: H,
    bg: 'night',
    solids,
    props: [
      P('deadTree', 120, gy),
      P('crate', 980, gy),
      P('sign', 1500, gy),
      P('lamp', 900, gy),
      P('lamp', 9500, gy),
      P('barrel', 2100, gy),
      P('rock', 3000, gy),
      P('rock', 7600, gy),
      P('crystal', 4200, gy),
      P('crystal', 6320, gy),
      P('crystal', 4650, gy),
      P('crystal', 5760, gy),
      P('crate', 3650, 2900),
      P('flag', 4350, 2900),
      P('flag', 6050, 2900, true),
      P('barrel', 5000, 2900),
      P('flag', 5060, 1900),
      P('flag', 5340, 1900, true),
      P('crystal', 4900, 2400),
      P('crystal', 5500, 2400),
    ],
    spawns: {
      ffa: [
        { x: 260, y: gy },
        { x: 700, y: gy },
        { x: 3000, y: gy },
        { x: 3900, y: gy },
        { x: 7400, y: gy },
        { x: 9700, y: gy },
        { x: 10140, y: gy },
        { x: 2080, y: 2900 },
        { x: 3600, y: 2900 },
        { x: 6800, y: 2900 },
        { x: 8320, y: 2900 },
        { x: 5200, y: 2900 },
        { x: 3180, y: 2400 },
        { x: 7220, y: 2400 },
        { x: 4300, y: 1900 },
        { x: 6100, y: 1900 },
        { x: 5200, y: 1900 },
        { x: 4900, y: 3200 },
        { x: 5500, y: 3200 },
      ],
      blue,
      red: blue.map((p) => mirrorPoint(p, W)),
    },
  };
}

// ---------- 8) 沙海神殿：11200×4600 超大型阶梯金字塔 + 城墙断桥（地面 3900 → 城台 3600 → 上层走道 3300 → 塔身 3000 → 神殿 2800） ----------
// 中央大金字塔可沿左右两坡逐层登顶（S1→S2→S3→神殿台阶）；两翼城墙顶有断桥与上层走道通向金字塔中层。
function templeMap() {
  const W = 11200;
  const H = 4600;
  const gy = 3900;
  const solids = [R('sand', 0, gy, W, H - gy)];
  // 中央阶梯金字塔（三层台阶 + 顶部神殿 + 两侧踏步）
  solids.push(R('sand', 3900, 3600, 3400, 300)); // S1 顶 3600
  solids.push(R('sand', 4480, 3300, 2240, 300)); // S2 顶 3300
  solids.push(R('sand', 5060, 3000, 1080, 300)); // S3 顶 3000
  solids.push(R('gold', 5300, 2800, 600, 200)); // 神殿 顶 2800
  solids.push(R('sand', 5180, 2900, 120, 100)); // 神殿左踏步（顶 2900）
  solids.push(R('sand', 5900, 2900, 120, 100)); // 神殿右踏步
  // 左半区（蓝方）：城墙、城台断桥、塔楼与上层走道
  const left = [
    SL('sand', 3420, gy, 3900, 3600), // 地面 → S1 左坡
    SL('sand', 4000, 3600, 4480, 3300), // S1 → S2 左坡
    SL('sand', 4580, 3300, 5060, 3000), // S2 → S3 左坡
    R('terracotta', 560, 3600, 1500, 300), // 城墙 x560..2060，顶 3600
    SL('terracotta', 80, gy, 560, 3600), // 地面 → 城墙坡
    R('terracotta', 1100, 3480, 140, 120), // 城墙女儿墙（顶 3480）
    R('sand', 2240, 3600, 620, 44), // 城台断桥 A x2240..2860（顶 3600）
    R('terracotta', 2300, 3300, 300, 300), // 塔楼（坐落 A 上，顶 3300）
    R('sand', 2980, 3600, 680, 44), // 城台断桥 B x2980..3660（顶 3600）
    R('terracotta', 2860, 3300, 600, 30), // 上层走道 C x2860..3460（顶 3300）
    R('sand', 3660, 3300, 600, 30), // 上层走道 D x3660..4260（顶 3300）
  ];
  for (const s of left) solids.push(s);
  for (const s of left) solids.push(mirrorSolid(s, W));
  const blue = [
    { x: 2380, y: gy },
    { x: 3200, y: gy },
    { x: 800, y: 3600 },
    { x: 1700, y: 3600 },
    { x: 2750, y: 3600 },
    { x: 2450, y: 3300 },
    { x: 3150, y: 3300 },
    { x: 3900, y: 3300 },
    { x: 5120, y: 3000 },
  ];
  return {
    id: 'builtin-temple',
    name: '沙海神殿',
    w: W,
    h: H,
    bg: 'desert',
    solids,
    props: [
      P('cactus', 2150, gy),
      P('cactus', 9050, gy),
      P('barrel', 3350, gy),
      P('barrel', 7850, gy),
      P('crate', 2950, gy),
      P('crate', 8250, gy),
      P('sign', 2520, gy),
      P('sign', 8680, gy),
      P('tent', 1400, 3600),
      P('tent', 9800, 3600),
      P('flag', 1000, 3600),
      P('flag', 10200, 3600, true),
      P('lamp', 1850, 3600),
      P('lamp', 9350, 3600),
      P('lamp', 2920, 3300),
      P('lamp', 8280, 3300),
      P('statue', 3720, 3300),
      P('statue', 7480, 3300, true),
      P('arch', 5600, 2800),
      P('flag', 5380, 2800),
      P('flag', 5820, 2800, true),
    ],
    spawns: {
      ffa: [
        { x: 2380, y: gy },
        { x: 3200, y: gy },
        { x: 8000, y: gy },
        { x: 8820, y: gy },
        { x: 800, y: 3600 },
        { x: 10400, y: 3600 },
        { x: 1700, y: 3600 },
        { x: 9500, y: 3600 },
        { x: 2750, y: 3600 },
        { x: 8450, y: 3600 },
        { x: 2450, y: 3300 },
        { x: 8750, y: 3300 },
        { x: 3150, y: 3300 },
        { x: 8050, y: 3300 },
        { x: 3900, y: 3300 },
        { x: 7300, y: 3300 },
        { x: 5120, y: 3000 },
        { x: 6080, y: 3000 },
        { x: 5450, y: 2800 },
        { x: 5750, y: 2800 },
      ],
      blue,
      red: blue.map((p) => mirrorPoint(p, W)),
    },
  };
}

export const EXTRA_BUILTIN_MAPS = [
  arenaMap(),
  snowMap(),
  neonMap(),
  ruinsMap(),
  citadelMap(),
  spireMap(),
  abyssMap(),
  templeMap(),
];
