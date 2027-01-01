// 内置精选地图（除默认地图外的额外预设）：有小型竞技场、中型回廊、大型遗迹与超大要塞。
// 全部为纯数据，由 mapdef.normalizeMapDef 校验；spawns 给出自由击杀与组队（蓝队左侧 / 红队右侧）重生点。
// 坐标以地图左上角为原点，地面顶面 = gy；装饰模型只用新增 / 常用模型点缀，不参与碰撞。

const R = (mat, x, y, w, h) => ({ shape: 'rect', mat, x, y, w, h });
const P = (type, x, y, flip = false) => ({ type, x, y, flip });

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

export const EXTRA_BUILTIN_MAPS = [arenaMap(), snowMap(), neonMap(), ruinsMap(), citadelMap()];
