'use strict';
/* ============================================================
   runsim.js — физика Particle Run. Про экран и браузер ничего не знает, поэтому её же гоняют в Node для проверок.
   Поле — сетка 9×12 клеток по 40 единиц; пушка внизу, зона финиша сверху.
   Физика идёт строго фиксированным шагом 1/240 с. За шаг частица проходит не больше 2,6 единицы — это меньше её радиуса (3),
   поэтому сквозь тонкую стенку, лазер, пилу или портал она проскочить не может, какой бы ни была частота кадров.
   ============================================================ */
(function (root) {

/* ================= Поле ================= */
const COLS = 9, ROWS = 12, CELL = 40;
const LW = COLS * CELL;                  // ширина поля (360)
const GY0 = 34;                          // верх сетки: выше — полоса финиша
const GY1 = GY0 + ROWS * CELL;           // низ сетки (514)
const LH = 600;                          // высота поля целиком
const CANNON_Y = 566;                    // линия, по которой ездит пушка
const BARREL = 30;                       // длина ствола
const CANNON_MIN = 28, CANNON_MAX = LW - 28;
const AIM_MAX = 72 * Math.PI / 180;      // самый косой выстрел от вертикали
const FINISH_Y = 26;                     // частица выше этой линии — дошла
const FLOOR_Y = 594;                     // ниже — упала

/* ================= Физика (всё можно менять) ================= */
const STEP = 1 / 240;                    // шаг физики, с
const PR = 3;                            // радиус частицы
const G = 38;                            // тяжесть
const DRAG_AIR = .22, DRAG_FOG = 2.0;    // сопротивление воздуха и добавка в тумане (на единицу скорости в секунду)
const V0 = 400, V_VAR = .07, VMAX = 620; // скорость выстрела (± разброс) и потолок скорости
const SPREAD = 5.2 * Math.PI / 180;      // раствор струи (треугольное распределение: в середине гуще)
const EMIT_TIME = 1.6;                   // за сколько секунд пушка выпускает весь поток
const LIFE = 6.5;                         // сколько секунд частица может жить
const FOG_LIFE = 1.7;                    // сколько секунд частица может пробыть в тумане суммарно: потом растворяется
const STALL_V = 12, STALL_T = .5;        // почти стоящая (медленнее 12) дольше полусекунды — «осела» и исчезла
const E_WALL = .85;                      // упругость боковых стенок

const SAW_R = 15;                        // пила
const NODE_R = 9;                        // столбик лазерного узла
const BEAM_HALF = 4;                     // половина толщины луча
const HOLE_R = 95, HOLE_K = 10, HOLE_A = 1100, HOLE_SWIRL = .12, HOLE_DRAG = 5;   // чёрная дыра: радиус притяжения, радиус поглощения, сила, закрутка, торможение
const WHITE_R = 100, WHITE_A = 5500;     // белая дыра: радиус отталкивания и сила в центре (генератор подбирает силу под высоту ворот)
const TELE_R = 17, TELE_TURN = 5 * Math.PI / 180, TELE_JIT = 3;                   // портал
const TELE_CAP_FRAC = .35;               // пара порталов пропускает столько частиц, сколько составляет эта доля от нужного числа, потом перегорает
const ACCEL_K = 1.5;                     // ускоритель: скорость ×1,5 при каждом заходе в клетку
const BLOCK_E = .45, BLOCK_S = 30 * Math.PI / 180, BLOCK_ABSORB = .35;           // опасный блок: упругость, разлёт, шанс «остановить» частицу
const PBLOCK_E = .8, PBLOCK_S = 5 * Math.PI / 180;                               // блок игрока
const NODE_E = .5;
const DEFL_HYP = .96, DEFL_LEG = .7, DEFL_S = 1.5 * Math.PI / 180;               // дефлектор: упругость гипотенузы и катетов, разброс

/* ================= Что лежит в клетке ================= */
const K_EMPTY = 0, K_BLOCK = 1, K_SAW = 2, K_HOLE = 3, K_FOG = 4, K_NODE = 5;      // препятствия
const K_DEFL = 6, K_TELE = 7, K_PBLOCK = 8, K_ACCEL = 9;                           // инструменты игрока
const K_WHITE = 10;                                                                // ещё одно препятствие: белая дыра
const TOOL_KIND = { defl: K_DEFL, tele: K_TELE, block: K_PBLOCK, accel: K_ACCEL };

/* почему частица пропала */
const R_REACH = 1, R_SAW = 2, R_HOLE = 3, R_LASER = 4, R_ABSORB = 5, R_FOG = 6, R_STALL = 7, R_FLOOR = 8, R_AGE = 9;
/* события для картинки и звуков: ev(тип, x, y, a, b) */
const EV_HIT = 1, EV_KILL = 2, EV_REACH = 3, EV_TELE = 4, EV_ACCEL = 5, EV_DEFL = 7, EV_BURN = 8;

const VMAX2 = VMAX * VMAX, STALL_V2 = STALL_V * STALL_V, PR2 = PR * PR;
const HOLE_R2 = HOLE_R * HOLE_R, WHITE_R2 = WHITE_R * WHITE_R;

/* ================= Мелочи ================= */
const clamp = (v, lo, hi) => v < lo ? lo : v > hi ? hi : v;
const cellX = i => (i % COLS) * CELL + CELL / 2;                  // центр клетки
const cellY = i => GY0 + Math.floor(i / COLS) * CELL + CELL / 2;
const idxOf = (c, r) => r * COLS + c;
const teleCapFor = need => Math.max(3, Math.round(TELE_CAP_FRAC * need));   // сколько частиц выдержит пара порталов на уровне с таким порогом

// случайные числа с зерном: один и тот же уровень собирается одинаково
function makeRng(seed) {
  let s = seed >>> 0;
  return function () {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const HALF = () => .5;                   // «случайность» для предпросмотра: всегда середина, значит ни разлёта, ни поглощения

/* ================= Дефлектор: прямоугольный треугольник в клетке ================= */
// rot — в каком углу клетки прямой угол: 0 слева-сверху, 1 справа-сверху, 2 справа-снизу, 3 слева-снизу (поворот по часовой)
const DI = 2;
const CORN = [[DI, DI], [CELL - DI, DI], [CELL - DI, CELL - DI], [DI, CELL - DI]];
const TRI = [];
for (let r = 0; r < 4; r++) {
  const V = [CORN[r], CORN[(r + 1) & 3], CORN[(r + 3) & 3]];      // прямой угол → соседний по часовой → соседний против часовой
  const T = { x: [], y: [], nx: [], ny: [], e: [] };
  for (let i = 0; i < 3; i++) {
    const a = V[i], b = V[(i + 1) % 3];
    const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
    T.x.push(a[0]); T.y.push(a[1]);
    T.nx.push(dy / len); T.ny.push(-dx / len);                    // наружу (обход по часовой при оси y вниз)
    T.e.push(i === 1 ? DEFL_HYP : DEFL_LEG);                      // ребро 1 — гипотенуза
  }
  TRI.push(T);
}

/* ================= Мир ================= */
// def: {cells:Uint8Array(108) препятствия, beams:[{a,b,mode:0|1,phase}] (a,b — клетки-узлы), N, need, half}
function createWorld(def) {
  const n = COLS * ROWS;
  const w = {
    base: def.cells,
    kind: new Uint8Array(n),
    rot: new Uint8Array(n),
    port: new Int16Array(n).fill(-1),    // у связанного портала — клетка второго
    noBuild: new Uint8Array(n),          // сюда ничего ставить нельзя (под лучом)
    beams: [], holes: [], whites: [],
    whiteA: def.whiteA > 0 ? def.whiteA : WHITE_A,
    teleCap: def.teleCap > 0 ? def.teleCap : teleCapFor(def.need), teleUsed: 0,   // сколько частиц портал уже перенёс (на уровне с телепортом ёмкость задана заранее)
    N: def.N, need: def.need, half: def.half,
    parts: [], t: 0, steps: 0, emitted: 0, eacc: 0, emitRate: def.N / EMIT_TIME,
    cnt: new Int32Array(10),
    cx: LW / 2, ang: 0, rng: Math.random, ev: null
  };
  w.kind.set(def.cells);
  for (let i = 0; i < n; i++) {
    if (def.cells[i] === K_HOLE) w.holes.push({ x: cellX(i), y: cellY(i), i });
    else if (def.cells[i] === K_WHITE) w.whites.push({ x: cellX(i), y: cellY(i), i });
  }
  for (const d of def.beams || []) {
    const a = Math.min(d.a, d.b), b = Math.max(d.a, d.b);
    const ca = a % COLS, ra = Math.floor(a / COLS), cb = b % COLS, rb = Math.floor(b / COLS);
    const B = { a, b, mode: d.mode, half: def.half, phase: d.phase || 0, h: ra === rb };
    if (B.h) {                           // горизонтальный: если узел стоит у стены, луч идёт до самой стены
      B.y = cellY(a);
      B.x1 = ca === 0 ? 0 : cellX(a);
      B.x2 = cb === COLS - 1 ? LW : cellX(b);
      for (let c = ca; c <= cb; c++) w.noBuild[idxOf(c, ra)] = 1;
    } else {                             // вертикальный
      B.x = cellX(a);
      B.y1 = ra === 0 ? 0 : cellY(a);
      B.y2 = rb === ROWS - 1 ? LH : cellY(b);
      for (let r = ra; r <= rb; r++) w.noBuild[idxOf(ca, r)] = 1;
    }
    w.beams.push(B);
  }
  return w;
}

// включён ли луч в момент t (постоянный — всегда; ритмичный — включён половину периода, потом выключен)
function beamOn(b, t) {
  if (b.mode === 0) return true;
  const per = b.half * 2;
  return (t + b.phase) % per < b.half;
}
// сколько секунд до смены состояния луча (для подсказки «сейчас включится»)
function beamSwitchIn(b, t) {
  const per = b.half * 2, tt = (t + b.phase) % per;
  return tt < b.half ? b.half - tt : per - tt;
}

/* ---- инструменты игрока ---- */
const canPlace = (w, i) => i >= 0 && i < COLS * ROWS && w.base[i] === K_EMPTY && w.kind[i] === K_EMPTY && !w.noBuild[i];
function placeTool(w, i, type, rot) {
  w.kind[i] = TOOL_KIND[type];
  w.rot[i] = rot || 0;
  w.port[i] = -1;
}
function removeTool(w, i) {
  if (w.kind[i] === K_TELE && w.port[i] >= 0) w.port[w.port[i]] = -1;
  w.kind[i] = w.base[i];
  w.rot[i] = 0;
  w.port[i] = -1;
}
function linkPortals(w, a, b) { w.port[a] = b; w.port[b] = a; }
function clearTools(w) {
  for (let i = 0; i < COLS * ROWS; i++) if (w.kind[i] !== w.base[i]) removeTool(w, i);
}

/* ================= Касания ================= */
// найденное касание: нормаль (CX, CY) — от препятствия к частице, глубина CP, упругость CE
let CX = 0, CY = 0, CP = 0, CE = 0;

const isSolid = (w, c, r) => {
  if (c < 0 || c >= COLS || r < 0 || r >= ROWS) return false;
  const k = w.kind[r * COLS + c];
  return k === K_BLOCK || k === K_PBLOCK;
};

// круг частицы против квадрата клетки
function boxHit(w, px, py, c, r, x0, y0, x1, y1) {
  const qx = px < x0 ? x0 : px > x1 ? x1 : px;
  const qy = py < y0 ? y0 : py > y1 ? y1 : py;
  const dx = px - qx, dy = py - qy, d2 = dx * dx + dy * dy;
  if (d2 >= PR2) return false;
  if (d2 > 1e-9) {
    // угол клетки «призрак», если с той стороны, откуда подлетела частица, стоит такая же сплошная клетка: настоящая грань там плоская
    if (dx !== 0 && dy !== 0 && (isSolid(w, c + (dx < 0 ? -1 : 1), r) || isSolid(w, c, r + (dy < 0 ? -1 : 1)))) return false;
    const d = Math.sqrt(d2);
    CX = dx / d; CY = dy / d; CP = PR - d;
    return true;
  }
  // центр внутри клетки — выталкиваем через ближайшую грань
  const l = px - x0, rr = x1 - px, t = py - y0, b = y1 - py, m = Math.min(l, rr, t, b);
  if (m === l) { CX = -1; CY = 0; } else if (m === rr) { CX = 1; CY = 0; } else if (m === t) { CX = 0; CY = -1; } else { CX = 0; CY = 1; }
  CP = PR + m;
  return true;
}

// круг частицы против треугольника дефлектора (px, py — внутри клетки)
function triHit(rot, px, py) {
  const T = TRI[rot];
  let bi = 0, bd = -1e9;
  for (let i = 0; i < 3; i++) {
    const d = T.nx[i] * (px - T.x[i]) + T.ny[i] * (py - T.y[i]);
    if (d > bd) { bd = d; bi = i; }
  }
  if (bd >= PR) return false;
  if (bd >= 0) {
    const j = bi === 2 ? 0 : bi + 1;
    const ex = T.x[j] - T.x[bi], ey = T.y[j] - T.y[bi];
    const t = ((px - T.x[bi]) * ex + (py - T.y[bi]) * ey) / (ex * ex + ey * ey);
    if (t < 0 || t > 1) {                // ближе всего вершина
      const vx = t < 0 ? T.x[bi] : T.x[j], vy = t < 0 ? T.y[bi] : T.y[j];
      const dx = px - vx, dy = py - vy, d2 = dx * dx + dy * dy;
      if (d2 >= PR2) return false;
      const d = Math.sqrt(d2) || 1e-6;
      CX = dx / d; CY = dy / d; CP = PR - d; CE = T.e[bi];
      return true;
    }
  }
  CX = T.nx[bi]; CY = T.ny[bi]; CP = PR - bd; CE = T.e[bi];
  return true;
}

// отскок: вытолкнуть наружу, отразить скорость, добавить разлёт
function resolve(p, nx, ny, pen, e, scat, rng) {
  p.x += nx * pen;
  p.y += ny * pen;
  const vn = p.vx * nx + p.vy * ny;
  if (vn < 0) {
    p.vx -= (1 + e) * vn * nx;
    p.vy -= (1 + e) * vn * ny;
  }
  if (scat > 0) {
    const a = (rng() - .5) * 2 * scat, ca = Math.cos(a), sa = Math.sin(a);
    const vx = p.vx * ca - p.vy * sa, vy = p.vx * sa + p.vy * ca;
    p.vx = vx; p.vy = vy;
    const v2 = p.vx * nx + p.vy * ny;
    if (v2 < 0) { p.vx -= 2 * v2 * nx; p.vy -= 2 * v2 * ny; }   // разлёт не должен загнать частицу обратно в препятствие
  }
  return -vn;
}

/* ================= Одна частица, один шаг ================= */
// возвращает 0, если частица жива, или причину, по которой она пропала. pre — предпросмотр: ритмичные лучи считаются выключенными
function moveP(w, p, rng, pre) {
  const kind = w.kind, ev = w.ev;
  p.age += STEP;
  if (p.age > LIFE) return R_AGE;

  /* --- силы --- */
  let drag = DRAG_AIR * p.k, ax = 0, ay = G;
  let gy = p.y - GY0, ci = -1;
  if (gy >= 0 && gy < ROWS * CELL && p.x >= 0 && p.x < LW) ci = ((gy / CELL) | 0) * COLS + ((p.x / CELL) | 0);
  if (ci >= 0 && kind[ci] === K_FOG) {
    drag += DRAG_FOG * p.k;
    p.fg += STEP;
    if (p.fg > FOG_LIFE) return R_FOG;
  }
  const hs = w.holes;
  for (let i = 0; i < hs.length; i++) {
    const dx = hs[i].x - p.x, dy = hs[i].y - p.y, d2 = dx * dx + dy * dy;
    if (d2 >= HOLE_R2) continue;
    const d = Math.sqrt(d2) + 1e-6, s = 1 - d / HOLE_R, a = HOLE_A * s * s;
    ax += (dx / d - HOLE_SWIRL * dy / d) * a;
    ay += (dy / d + HOLE_SWIRL * dx / d) * a;
    drag += HOLE_DRAG * s * s;
  }
  const wh = w.whites;                   // белые дыры: чистое отталкивание от центра, ничего не убивают
  for (let i = 0; i < wh.length; i++) {
    const dx = p.x - wh[i].x, dy = p.y - wh[i].y, d2 = dx * dx + dy * dy;
    if (d2 >= WHITE_R2) continue;
    const d = Math.sqrt(d2) + 1e-6, s = 1 - d / WHITE_R, a = w.whiteA * s * s / d;
    ax += dx * a;
    ay += dy * a;
  }
  p.vx = (p.vx + ax * STEP) * (1 - drag * STEP);
  p.vy = (p.vy + ay * STEP) * (1 - drag * STEP);
  let s2 = p.vx * p.vx + p.vy * p.vy;
  if (s2 > VMAX2) { const k = VMAX / Math.sqrt(s2); p.vx *= k; p.vy *= k; }
  p.x += p.vx * STEP;
  p.y += p.vy * STEP;

  /* --- боковые стенки --- */
  if (p.x < PR) { p.x = PR; if (p.vx < 0) { if (ev && p.vx < -150) ev(EV_HIT, p.x, p.y, -p.vx, 0); p.vx = -p.vx * E_WALL; } }
  else if (p.x > LW - PR) { p.x = LW - PR; if (p.vx > 0) { if (ev && p.vx > 150) ev(EV_HIT, p.x, p.y, p.vx, 0); p.vx = -p.vx * E_WALL; } }

  /* --- твёрдое: блоки, дефлекторы, столбики лазерных узлов --- */
  if (p.y + PR > GY0 && p.y - PR < GY1) {
    for (let it = 0; it < 2; it++) {
      const c0 = Math.max(0, ((p.x - PR) / CELL) | 0), c1 = Math.min(COLS - 1, ((p.x + PR) / CELL) | 0);
      const r0 = Math.max(0, Math.floor((p.y - PR - GY0) / CELL)), r1 = Math.min(ROWS - 1, Math.floor((p.y + PR - GY0) / CELL));
      let pen = 0, nx = 0, ny = 0, e = 0, sc = 0, ab = 0, kd = 0, hyp = false;
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          const i = r * COLS + c, k = kind[i];
          if (k === K_EMPTY) continue;
          const x0 = c * CELL, y0 = GY0 + r * CELL;
          if (k === K_BLOCK || k === K_PBLOCK) {
            if (boxHit(w, p.x, p.y, c, r, x0, y0, x0 + CELL, y0 + CELL) && CP > pen) {
              pen = CP; nx = CX; ny = CY; kd = k;
              if (k === K_BLOCK) { e = BLOCK_E; sc = BLOCK_S; ab = BLOCK_ABSORB; } else { e = PBLOCK_E; sc = PBLOCK_S; ab = 0; }
            }
          } else if (k === K_DEFL) {
            if (triHit(w.rot[i], p.x - x0, p.y - y0) && CP > pen) { pen = CP; nx = CX; ny = CY; e = CE; sc = DEFL_S; ab = 0; kd = k; hyp = CE === DEFL_HYP; }
          } else if (k === K_NODE) {
            const dx = p.x - (x0 + CELL / 2), dy = p.y - (y0 + CELL / 2), d2 = dx * dx + dy * dy, R = NODE_R + PR;
            if (d2 < R * R) {
              const d = Math.sqrt(d2);
              const q = R - d;
              if (q > pen) { pen = q; nx = d > 1e-6 ? dx / d : 0; ny = d > 1e-6 ? dy / d : -1; e = NODE_E; sc = 0; ab = 0; kd = k; }
            }
          }
        }
      }
      if (pen <= 0) break;
      if (ab > 0 && rng() < ab) { if (ev) ev(EV_KILL, p.x, p.y, R_ABSORB, Math.sqrt(p.vx * p.vx + p.vy * p.vy)); return R_ABSORB; }
      const hit = resolve(p, nx, ny, pen, e, sc, rng);
      if (ev && hit > 25) ev(kd === K_DEFL && hyp ? EV_DEFL : EV_HIT, p.x - nx * PR, p.y - ny * PR, hit, kd);
    }
  }

  /* --- то, что срабатывает от клетки под частицей --- */
  gy = p.y - GY0;
  ci = -1;
  if (gy >= 0 && gy < ROWS * CELL) ci = ((gy / CELL) | 0) * COLS + ((p.x / CELL) | 0);
  if (p.lock >= 0) {                     // вышла из портала — он снова работает
    const lx = p.x - cellX(p.lock), ly = p.y - cellY(p.lock);
    if (lx * lx + ly * ly > (TELE_R + 4) * (TELE_R + 4)) p.lock = -1;
  }
  if (ci >= 0) {
    const k = kind[ci];
    if (k === K_SAW) {
      const dx = p.x - cellX(ci), dy = p.y - cellY(ci), R = SAW_R + PR;
      if (dx * dx + dy * dy < R * R) { if (ev) ev(EV_KILL, p.x, p.y, R_SAW, Math.sqrt(p.vx * p.vx + p.vy * p.vy)); return R_SAW; }
    } else if (k === K_HOLE) {
      const dx = p.x - cellX(ci), dy = p.y - cellY(ci);
      if (dx * dx + dy * dy < HOLE_K * HOLE_K) { if (ev) ev(EV_KILL, p.x, p.y, R_HOLE, Math.sqrt(p.vx * p.vx + p.vy * p.vy)); return R_HOLE; }
    } else if (k === K_TELE) {
      const j = w.port[ci];
      if (j >= 0 && p.lock !== ci && (pre || w.teleUsed < w.teleCap)) {     // перегоревшие порталы частицы не замечают
        const cx = cellX(ci), cy = cellY(ci), dx = p.x - cx, dy = p.y - cy;
        if (dx * dx + dy * dy < TELE_R * TELE_R) {
          const a = (rng() - .5) * 2 * TELE_TURN, ca = Math.cos(a), sa = Math.sin(a);
          const vx = p.vx * ca - p.vy * sa, vy = p.vx * sa + p.vy * ca;
          p.vx = vx; p.vy = vy;                                  // скорость сохраняется, направление чуть «плывёт»
          const tx = cellX(j), ty = cellY(j);
          p.x = tx + (rng() - .5) * 2 * TELE_JIT;
          p.y = ty + (rng() - .5) * 2 * TELE_JIT;
          p.lock = j;
          p.tj = .6;
          if (ev) ev(EV_TELE, cx, cy, tx, ty);
          if (!pre && ++w.teleUsed >= w.teleCap && ev) ev(EV_BURN, cx, cy, tx, ty);   // последняя частица: пара перегорает
          p.jump = true;
        }
      }
    }
    if (k === K_ACCEL) {
      if (p.tr !== ci) {
        p.tr = ci;
        p.vx *= ACCEL_K; p.vy *= ACCEL_K;
        const q = p.vx * p.vx + p.vy * p.vy;
        if (q > VMAX2) { const m = VMAX / Math.sqrt(q); p.vx *= m; p.vy *= m; }
        p.bs = .7;
        if (ev) ev(EV_ACCEL, p.x, p.y, 0, 0);
      }
    } else p.tr = -1;
  } else p.tr = -1;

  /* --- лучи --- */
  const bs = w.beams;
  for (let i = 0; i < bs.length; i++) {
    const b = bs[i];
    if (b.mode === 1 && (pre || !beamOn(b, w.t))) continue;
    let hit;
    if (b.h) hit = Math.abs(p.y - b.y) < BEAM_HALF + PR && p.x >= b.x1 && p.x <= b.x2;
    else hit = Math.abs(p.x - b.x) < BEAM_HALF + PR && p.y >= b.y1 && p.y <= b.y2;
    if (hit) { if (ev) ev(EV_KILL, p.x, p.y, R_LASER, Math.sqrt(p.vx * p.vx + p.vy * p.vy)); return R_LASER; }
  }

  /* --- финиш, пол, «осела» --- */
  if (p.y < FINISH_Y) { if (ev) ev(EV_REACH, p.x, p.y, p.vx, p.vy); return R_REACH; }
  if (p.y > FLOOR_Y) return R_FLOOR;
  s2 = p.vx * p.vx + p.vy * p.vy;
  if (s2 < STALL_V2) { p.sl += STEP; if (p.sl > STALL_T) return R_STALL; } else p.sl = 0;
  if (p.bs > 0) p.bs -= STEP;
  if (p.tj > 0) p.tj -= STEP;
  return 0;
}

function newParticle(x, y, vx, vy, k, hue) {
  return { x, y, vx, vy, k, hue, age: 0, fg: 0, sl: 0, lock: -1, tr: -1, bs: 0, tj: 0, jump: false };
}

/* ================= Выстрел ================= */
function muzzle(cx, ang) {
  return [clamp(cx + Math.sin(ang) * BARREL, PR + 1, LW - PR - 1), CANNON_Y - Math.cos(ang) * BARREL];
}

function spawn(w) {
  const rng = w.rng;
  const a = w.ang + SPREAD * (rng() + rng() - 1);                 // треугольное распределение: струя гуще в середине
  const sp = V0 * (1 + V_VAR * (rng() + rng() - 1));
  const m = muzzle(w.cx, w.ang);
  const p = newParticle(m[0], m[1], Math.sin(a) * sp, -Math.cos(a) * sp, .82 + .36 * rng(), Math.floor(rng() * 3));
  const f = rng() * STEP;                                         // сдвиг на долю шага: у потока нет «лесенки»
  p.x += p.vx * f; p.y += p.vy * f;
  w.parts.push(p);
  w.emitted++;
}

function fire(w, cx, ang) {
  w.parts.length = 0;
  w.t = 0; w.steps = 0; w.emitted = 0; w.eacc = 0; w.teleUsed = 0;
  w.cnt.fill(0);
  w.cx = clamp(cx, CANNON_MIN, CANNON_MAX);
  w.ang = clamp(ang, -AIM_MAX, AIM_MAX);
}

function step(w) {
  if (w.emitted < w.N) {
    w.eacc += w.emitRate * STEP;
    while (w.eacc >= 1 && w.emitted < w.N) { w.eacc -= 1; spawn(w); }
  }
  const ps = w.parts, rng = w.rng;
  for (let i = ps.length - 1; i >= 0; i--) {
    const r = moveP(w, ps[i], rng, false);
    if (r) {
      w.cnt[r]++;
      ps[i] = ps[ps.length - 1];
      ps.pop();
    }
  }
  w.t += STEP;
  w.steps++;
}

const isShotDone = w => w.emitted >= w.N && w.parts.length === 0;
const stats = w => {
  let d = 0;
  for (let r = 2; r < 10; r++) d += w.cnt[r];
  return { released: w.emitted, reached: w.cnt[R_REACH], destroyed: d, teleported: w.teleUsed };
};

// выстрел целиком, без картинки (для проверок и генератора уровней)
function runShot(w, cx, ang, seed, maxSeconds) {
  w.rng = makeRng(seed);
  fire(w, cx, ang);
  const limit = Math.ceil((maxSeconds || (EMIT_TIME + LIFE + 1)) / STEP);
  while (!isShotDone(w) && w.steps < limit) step(w);
  return stats(w);
}

/* ================= Предпросмотр траектории ================= */
// одна частица «в середине струи»: без разлёта, без поглощения; ритмичные лучи не мешают, постоянные жгут.
// Возвращает {segs:[[x,y,x,y,…],…] — линия рвётся в местах телепортации, why — чем кончилось (0 — не кончилось), x, y — где}
function preview(w, cx, ang, maxSeconds) {
  const m = muzzle(clamp(cx, CANNON_MIN, CANNON_MAX), clamp(ang, -AIM_MAX, AIM_MAX));
  const a = clamp(ang, -AIM_MAX, AIM_MAX);
  const p = newParticle(m[0], m[1], Math.sin(a) * V0, -Math.cos(a) * V0, 1, 0);
  const segs = [[p.x, p.y]];
  const n = Math.floor((maxSeconds || 3.0) / STEP);
  const ev = w.ev, t0 = w.t;
  w.ev = null;
  let why = 0;
  for (let s = 1; s <= n; s++) {
    p.jump = false;
    why = moveP(w, p, HALF, true);
    if (p.jump) segs.push([p.x, p.y]);
    else if (why || s % 3 === 0) segs[segs.length - 1].push(p.x, p.y);
    if (why) break;
  }
  w.ev = ev;
  w.t = t0;
  return { segs, why, x: p.x, y: p.y };
}

/* ================= Выдача ================= */
const api = {
  COLS, ROWS, CELL, LW, LH, GY0, GY1, CANNON_Y, BARREL, CANNON_MIN, CANNON_MAX, AIM_MAX, FINISH_Y, FLOOR_Y,
  STEP, PR, G, V0, VMAX, SPREAD, EMIT_TIME, LIFE, SAW_R, NODE_R, BEAM_HALF, HOLE_R, HOLE_K, WHITE_R, WHITE_A, TELE_R, TELE_CAP_FRAC, ACCEL_K,
  K_EMPTY, K_BLOCK, K_SAW, K_HOLE, K_FOG, K_NODE, K_DEFL, K_TELE, K_PBLOCK, K_ACCEL, K_WHITE, TOOL_KIND,
  R_REACH, R_SAW, R_HOLE, R_LASER, R_ABSORB, R_FOG, R_STALL, R_FLOOR, R_AGE,
  EV_HIT, EV_KILL, EV_REACH, EV_TELE, EV_ACCEL, EV_DEFL, EV_BURN,
  TRI, cellX, cellY, idxOf, clamp, makeRng, teleCapFor, createWorld, beamOn, beamSwitchIn,
  canPlace, placeTool, removeTool, linkPortals, clearTools,
  fire, step, isShotDone, stats, runShot, preview, muzzle, newParticle, moveP
};
root.RunSim = api;
if (typeof module !== 'undefined' && module.exports) module.exports = api;

})(typeof window !== 'undefined' ? window : globalThis);
