'use strict';
/* ============================================================
   runlevels.js — генератор уровней Particle Run. Зависит от runsim.js (в браузере он уже загружен).
   Каждый уровень собирается из «заслонов», которые нельзя пройти без нужного инструмента:
     туман → ускоритель,  ворота между чёрными дырами → ускоритель,  ворота между белыми дырами → ускоритель,  серпантин из двух стен → два дефлектора.
   Вокруг — «налоги» (ритмичный лазер, ряд пил) и «ловушки» (пилы, блоки, туман, чёрные и белые дыры, лазеры в стороне от полосы).
   Инструменты выдаются под заслоны (всего 3), а порог прохождения — доля от того, сколько частиц доводит ПРОВЕРЕННОЕ решение:
   генератор сам разыгрывает выстрел по эталонной расстановке и отбраковывает уровни, которые не проходятся.
   Телепорт — большая редкость и никогда не ключ: он попадает в лоток примерно на каждом пятнадцатом уровне, выдерживает лишь долю нужного числа частиц
   (потом перегорает), и генератор проверяет, что «поставить в начале и в конце» уровень не проходит.
   Один и тот же (уровень, зерно) всегда даёт один и тот же уровень.
   ============================================================ */
(function (root) {

const S = root.RunSim || require('./runsim.js');
const { COLS, ROWS, CELL, LW, GY0, K_BLOCK, K_SAW, K_HOLE, K_FOG, K_NODE, K_WHITE } = S;

/* ================= Настройки (можно менять) ================= */
const N_BASE = 150, N_STEP = 3, N_MAX = 240;      // сколько частиц в потоке: растёт с уровнем
const FAC_BASE = .35, FAC_STEP = .015, FAC_MAX = .65;   // какая доля от результата эталона нужна для прохождения
const MIN_REF = .30;                              // эталон, который доводит меньше трети потока, — уровень не годится
const MAX_ATTEMPTS = 28;
const TELE_CHANCE = .06, TELE_MIN_LEVEL = 6;      // телепорт: шанс попасть в лоток на уровне и самый ранний уровень
const TELE_SHORTCUT_MAX = .85;                    // «телепорт в начале и в конце» не должен доводить больше этой доли порога
const WHITE_KAPPA = 1.4;                          // высота перевала белых ворот относительно энергии частицы (без ускорителя не пройти, с ускорителем — да)

/* ================= Мелочи ================= */
const clamp = S.clamp;
const pick = (rng, a) => a[Math.floor(rng() * a.length)];
function shuffle(rng, a) {
  a = a.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1)), t = a[i];
    a[i] = a[j]; a[j] = t;
  }
  return a;
}
const ix = (c, r) => r * COLS + c;
const colX = c => c * CELL + CELL / 2;
const rowY = r => GY0 + r * CELL + CELL / 2;
const colOf = x => clamp(Math.floor(x / CELL), 0, COLS - 1);
const hash = (a, b) => (Math.imul(a ^ 0x9E3779B9, 0x85EBCA6B) ^ Math.imul(b + 0x7F4A7C15, 0xC2B2AE35)) >>> 0;

const ALL_TOOLS = ['defl', 'tele', 'block', 'accel'];
const FILLERS = ['defl', 'block', 'accel'];        // что добавляется в лоток «для компании» (телепорт — только по жребию)
const BARRIERS = ['fog', 'hole', 'white'];         // заслоны, которые проходятся ускорителем
// какие сочетания заслонов реально проходятся (туман вместе с чёрными воротами съедает всю скорость — такой пары нет)
const PAIRS = [['fog', 'white'], ['hole', 'white']];
const COMBOS = [['fog', 'white'], ['fog', 'white'], ['hole', 'white'], ['hole', 'white'], ['fog'], ['hole'], ['hole'], ['white']];
const TITLES = { fog: 'Туманный пояс', hole: 'Чёрные ворота', white: 'Белые ворота', serp: 'Серпантин', warm: 'Разминка' };

/* ================= Параметры уровня ================= */
const countFor = level => Math.min(N_MAX, N_BASE + N_STEP * (level - 1));
const facFor = level => Math.min(FAC_MAX, FAC_BASE + FAC_STEP * (level - 1));
const halfFor = level => clamp(1.25 - .045 * level, .45, 1.25);       // половина периода ритмичного лазера, с
const decoysFor = level => Math.min(16, Math.round(3 + .6 * level));

// какие заслоны и налоги будут на уровне
function plan(level, rng) {
  let keys = [];
  if (level === 2) keys = ['fog'];
  else if (level === 3) keys = [pick(rng, BARRIERS)];
  else if (level >= 4) {
    if (rng() < (level < 8 ? .25 : .3)) keys = ['serp'];
    else if (level < 6) keys = rng() < .5 ? [pick(rng, BARRIERS)] : pick(rng, PAIRS).slice();
    else keys = pick(rng, COMBOS).slice();
    if (keys.length > 1 && rng() < .5) keys.reverse();
  }
  const taxes = [];
  if (level >= 3 && keys.indexOf('serp') < 0 && rng() < Math.min(.75, .15 + .05 * level)) taxes.push('pulse');
  if (level >= 5 && keys.indexOf('serp') < 0 && rng() < Math.min(.6, .05 * level)) taxes.push('saws');
  return { keys, taxes };
}

/* ================= Полоса (путь центральной частицы без препятствий) ================= */
let emptyWorld = null;
function freeWorld() {
  if (!emptyWorld) emptyWorld = S.createWorld({ cells: new Uint8Array(COLS * ROWS), beams: [], N: 1, need: 1, half: 1 });
  return emptyWorld;
}

// x пути на высоте y (путь идёт строго вверх)
function xAt(pv, y) {
  const s = pv.segs[0];
  for (let i = 2; i < s.length; i += 2) {
    if (s[i + 1] <= y) {
      const y0 = s[i - 1], y1 = s[i + 1], x0 = s[i - 2], x1 = s[i];
      return y0 === y1 ? x1 : x0 + (x1 - x0) * (y0 - y) / (y0 - y1);
    }
  }
  return s[s.length - 2];
}

// Ищем выстрел (x0, угол), у которого путь проходит через центры нужных клеток (anchors: [{row, tol}], первая — самая нижняя).
// Возвращает {cx, ang, x: row → x центра пути}. Наклон пробуем, если slant; не вышло — вертикальная полоса.
function solveLane(anchors, rng, slant) {
  const w0 = freeWorld();
  const cands = [];
  if (slant) for (const d of shuffle(rng, [3, 5, 7, 9, 11, 13])) cands.push(d * (rng() < .5 ? -1 : 1));
  const first = anchors.length ? anchors[0] : null;
  for (const deg of cands) {
    const ang = deg * Math.PI / 180;
    const col = 1 + Math.floor(rng() * (COLS - 2));
    const yA = first ? rowY(first.row) : rowY(5);
    let x0 = colX(col) - Math.tan(ang) * (S.CANNON_Y - yA) * .85;
    let pv = null;
    for (let it = 0; it < 4; it++) {
      x0 = clamp(x0, S.CANNON_MIN + 2, S.CANNON_MAX - 2);
      pv = S.preview(w0, x0, ang);
      x0 += colX(col) - xAt(pv, yA);
    }
    x0 = clamp(x0, S.CANNON_MIN + 2, S.CANNON_MAX - 2);
    pv = S.preview(w0, x0, ang);
    if (pv.why !== S.R_REACH) continue;
    let ok = true, minX = 1e9, maxX = -1e9;
    const sg = pv.segs[0];
    for (let i = 0; i < sg.length; i += 2) { minX = Math.min(minX, sg[i]); maxX = Math.max(maxX, sg[i]); }
    if (minX < 34 || maxX > LW - 34) continue;
    for (const a of anchors) {
      const x = xAt(pv, rowY(a.row));
      if (Math.abs(x - colX(colOf(x))) > a.tol) { ok = false; break; }
    }
    if (!ok) continue;
    return { cx: x0, ang, x: r => xAt(pv, rowY(r)) };
  }
  const col = 1 + Math.floor(rng() * (COLS - 2));
  return { cx: colX(col), ang: 0, x: () => colX(col) };
}

// энергия частицы (v²/2) на высоте центра каждого ряда, если лететь по выбранной полосе без препятствий
function laneKE(cx, ang) {
  const w = freeWorld(), m = S.muzzle(cx, ang), half = () => .5;
  const p = S.newParticle(m[0], m[1], Math.sin(ang) * S.V0, -Math.cos(ang) * S.V0, 1, 0);
  const ke = new Array(ROWS).fill(0);
  let r = ROWS - 1;
  for (let i = 0; i < 1500 && r >= 0; i++) {
    if (S.moveP(w, p, half, true)) break;
    while (r >= 0 && p.y <= rowY(r)) { ke[r] = (p.vx * p.vx + p.vy * p.vy) / 2; r--; }
  }
  for (let k = ROWS - 1; k >= 0; k--) if (!ke[k]) ke[k] = ke[k + 1] || 30000;     // на всякий случай
  return ke;
}

// сила белых дыр так, чтобы перевал между двумя дырами (по 40 единиц от середины ворот) был в WHITE_KAPPA раз выше энергии частицы
function whiteStrength(ke) {
  const R = S.WHITE_R;
  return WHITE_KAPPA * ke / (2 * (R / 3) * Math.pow(1 - 40 / R, 3));
}

/* ================= Сборка уровня ================= */
function newGrid() {
  return { cells: new Uint8Array(COLS * ROWS), occ: new Uint8Array(COLS * ROWS), beams: [], place: [] };
}

function fillRow(g, r, kind) {
  for (let c = 0; c < COLS; c++) { g.cells[ix(c, r)] = kind; g.occ[ix(c, r)] = 1; }
}

// луч во всю ширину в ряду r (узлы по краям, у стен)
function addWallLaser(g, r, mode, phase) {
  fillRow(g, r, 0);
  g.cells[ix(0, r)] = K_NODE;
  g.cells[ix(COLS - 1, r)] = K_NODE;
  g.beams.push({ a: ix(0, r), b: ix(COLS - 1, r), mode, phase });
}

// высота заслона в рядах и допустимые верхние ряды начала
const SHAPE = {
  fog: { h: 4, lo: 0, hi: 8 },
  hole: { h: 3, lo: 4, hi: 9 },                    // чёрные ворота выше четвёртого ряда съедают слишком много скорости
  white: { h: 4, lo: 0, hi: 8 },
  pulse: { h: 1, lo: 1, hi: 10 },
  saws: { h: 1, lo: 1, hi: 10 }
};

function allocate(items, rng) {
  const used = new Uint8Array(ROWS), rows = {};
  for (const it of shuffle(rng, items)) {
    const sh = it.h ? it : SHAPE[it.id];
    const cands = [];
    for (let r0 = sh.lo; r0 <= sh.hi; r0++) {
      let ok = true;
      for (let k = 0; k < sh.h; k++) if (used[r0 + k]) { ok = false; break; }
      if (ok) cands.push(r0);
    }
    if (!cands.length) return null;
    const r0 = pick(rng, cands);
    for (let k = 0; k < sh.h; k++) used[r0 + k] = 1;
    rows[it.id] = r0;
  }
  return rows;
}

// якоря полосы по заслонам: ряды, где центр пути должен совпасть с центром клетки
function anchorsFor(rows, keys, taxes) {
  const a = [];
  if (rows.fog !== undefined) a.push({ row: rows.fog + 3, tol: 13 });
  if (rows.hole !== undefined) a.push({ row: rows.hole, tol: 6 }, { row: rows.hole + 2, tol: 13 });
  if (rows.white !== undefined) a.push({ row: rows.white, tol: 6 }, { row: rows.white + 3, tol: 13 });
  if (rows.saws !== undefined) a.push({ row: rows.saws, tol: 6 });
  a.sort((p, q) => q.row - p.row);
  return a;
}

function buildBarriers(g, rows, lane, rng, half) {
  const col = r => colOf(lane.x(r));
  if (rows.fog !== undefined) {
    for (let r = rows.fog; r < rows.fog + 3; r++) fillRow(g, r, K_FOG);
    const A = ix(col(rows.fog + 3), rows.fog + 3);
    g.occ[A] = 1;
    g.place.push({ tool: 'accel', cells: [A] });
  }
  if (rows.hole !== undefined) {
    const r = rows.hole, gc = clamp(col(r), 1, COLS - 2);
    fillRow(g, r, K_BLOCK);
    g.cells[ix(gc - 1, r)] = K_HOLE; g.cells[ix(gc + 1, r)] = K_HOLE; g.cells[ix(gc, r)] = 0;
    const A = ix(col(r + 2), r + 2);
    g.occ[ix(gc, r)] = 1; g.occ[A] = 1;
    g.place.push({ tool: 'accel', cells: [A] });
    g.gate = ix(gc, r);
  }
  if (rows.white !== undefined) {                                      // ворота между двумя белыми дырами: перевал, который берёт только разогнанная частица
    const r = rows.white, gc = clamp(col(r), 1, COLS - 2);
    fillRow(g, r, K_BLOCK);
    g.cells[ix(gc - 1, r)] = K_WHITE; g.cells[ix(gc + 1, r)] = K_WHITE; g.cells[ix(gc, r)] = 0;
    const A = ix(col(r + 3), r + 3);                                   // ускоритель — за пределами поля дыр
    g.occ[ix(gc, r)] = 1; g.occ[A] = 1;
    g.place.push({ tool: 'accel', cells: [A] });
    g.whiteRow = r;
  }
  if (rows.pulse !== undefined) addWallLaser(g, rows.pulse, 1, rng() * 2 * half);
  if (rows.saws !== undefined) {
    const r = rows.saws, gc = col(r);
    fillRow(g, r, 0);
    for (let c = 0; c < COLS; c++) if (Math.abs(c - gc) % 2 === 1) g.cells[ix(c, r)] = K_SAW;
  }
}

// серпантин: две стены с проёмами по разные стороны, в проёмах поворачивают дефлекторы
function buildSerpentine(g, level, rng) {
  const R1 = 6 + Math.floor(rng() * 4);                     // нижняя стена: ряды 6…9
  const R2 = R1 - (rng() < .5 ? 3 : 4);                      // верхняя
  const gw = level < 9 ? 2 : 1;                              // ширина проёма
  const right = rng() < .5;                                  // нижний проём справа, верхний слева (или наоборот)
  const g1 = right ? COLS - gw : 0, g2 = right ? 0 : COLS - gw;
  for (const [r, g0] of [[R1, g1], [R2, g2]]) {
    fillRow(g, r, K_BLOCK);
    for (let c = g0; c < g0 + gw; c++) g.cells[ix(c, r)] = 0;
  }
  for (let r = R2 + 1; r < R1; r++) for (let c = 0; c < COLS; c++) g.occ[ix(c, r)] = 1;   // коридор свободен
  const c1 = g1 + Math.floor(rng() * gw), c2 = g2 + Math.floor(rng() * gw);
  const D1 = ix(c1, R1 - 1), D2 = ix(c2, R1 - 1);
  g.place.push({ tool: 'defl', cells: [D1], rot: right ? 1 : 0 }, { tool: 'defl', cells: [D2], rot: right ? 3 : 2 });
  return { c1, c2, R1, R2 };
}

/* ---- ловушки: стоят в стороне от полосы ---- */
function addDecoys(g, count, laneX, level, rng, serp) {
  const clearOf = (c, r, d) => {
    if (serp) {
      const lc = r > serp.R1 ? serp.c1 : serp.c2;               // под первой стеной едем по одному столбцу, над второй — по другому
      return Math.abs(colX(c) - colX(lc)) >= d;
    }
    return Math.abs(colX(c) - laneX(r)) >= d;
  };
  const free = (c, r) => c >= 0 && c < COLS && r >= 0 && r < ROWS && !g.occ[ix(c, r)] && !g.cells[ix(c, r)];
  const kinds = ['saw', 'saw', 'saw', 'block', 'block', 'block'];
  if (level >= 2) kinds.push('fog', 'fog');
  if (level >= 3) kinds.push('hole', 'pulse');
  if (level >= 4) kinds.push('laser', 'hole', 'white');
  let placed = 0;
  for (let tries = 0; placed < count && tries < 500; tries++) {
    const kind = pick(rng, kinds), c = Math.floor(rng() * COLS), r = Math.floor(rng() * ROWS);
    if (kind === 'saw') {
      if (!free(c, r) || !clearOf(c, r, 62)) continue;
      g.cells[ix(c, r)] = K_SAW; g.occ[ix(c, r)] = 1; placed++;
    } else if (kind === 'block' || kind === 'fog') {
      const len = 1 + Math.floor(rng() * 3), cells = [];
      for (let k = 0; k < len; k++) if (free(c + k, r) && clearOf(c + k, r, 70)) cells.push(c + k); else break;
      if (!cells.length) continue;
      for (const cc of cells) { g.cells[ix(cc, r)] = kind === 'block' ? K_BLOCK : K_FOG; g.occ[ix(cc, r)] = 1; }
      placed++;
    } else if (kind === 'hole' || kind === 'white') {
      if (!free(c, r) || !clearOf(c, r, 125)) continue;               // и чёрная, и белая дыра действуют на ~100 единиц: в стороне от полосы
      g.cells[ix(c, r)] = kind === 'hole' ? K_HOLE : K_WHITE; g.occ[ix(c, r)] = 1; placed++;
    } else {                                                     // лазерная перегородка в несколько клеток: постоянная или ритмичная
      const len = 2 + Math.floor(rng() * 2), c2 = c + len;
      let ok = c2 < COLS;
      for (let k = 0; ok && k <= len; k++) if (!free(c + k, r) || !clearOf(c + k, r, 70)) ok = false;
      if (!ok) continue;
      const mode = kind === 'pulse' ? 1 : 0;
      g.cells[ix(c, r)] = K_NODE; g.cells[ix(c2, r)] = K_NODE;
      for (let k = 0; k <= len; k++) g.occ[ix(c + k, r)] = 1;
      g.beams.push({ a: ix(c, r), b: ix(c2, r), mode, phase: mode ? rng() * 2 * halfFor(level) : 0 });
      placed++;
    }
  }
  return placed;
}

/* ================= Проверка ================= */
// выстрел по эталонной расстановке
function applyPlace(w, place) {
  for (const p of place) {
    if (p.tool === 'tele') {
      S.placeTool(w, p.cells[0], 'tele', 0); S.placeTool(w, p.cells[1], 'tele', 0);
      S.linkPortals(w, p.cells[0], p.cells[1]);
    } else S.placeTool(w, p.cells[0], p.tool, p.rot || 0);
  }
}

function measure(def, place, cx, ang, seeds) {
  let sum = 0;
  for (const sd of seeds) {
    const w = S.createWorld(def);
    applyPlace(w, place);
    const st = S.runShot(w, cx, ang, sd);
    sum += st.reached / def.N;
  }
  return sum / seeds.length;
}

// самые «ленивые» расстановки телепорта: вход у пушки, выход у финиша — несколько вариантов по свободным клеткам
function shortcuts(g, lane) {
  const freeIn = (r, c0) => {
    for (let d = 0; d < COLS; d++) for (const c of d ? [c0 - d, c0 + d] : [c0]) if (c >= 0 && c < COLS && !g.cells[ix(c, r)] && !g.occ[ix(c, r)]) return ix(c, r);
    return -1;
  };
  const out = [], seen = {};
  const add = (a, b) => {
    if (a < 0 || b < 0 || seen[a + ',' + b]) return;
    seen[a + ',' + b] = 1;
    out.push([{ tool: 'tele', cells: [a, b] }]);
  };
  add(freeIn(ROWS - 1, colOf(lane.x(ROWS - 1))), freeIn(0, colOf(lane.x(0))));
  add(freeIn(ROWS - 1, colOf(lane.cx)), freeIn(0, 4));
  add(freeIn(ROWS - 2, colOf(lane.x(ROWS - 2))), freeIn(1, colOf(lane.x(1))));
  return out;
}

/* ================= Один уровень ================= */
function tryBuild(level, seed, attempt) {
  const rng = S.makeRng(hash(seed, level * 131 + attempt));
  const N = countFor(level), half = halfFor(level);
  const pl = plan(level, S.makeRng(hash(seed, level * 131 + 5000 + (attempt >> 3))));   // набор заслонов держится 8 попыток подряд, меняются ряды, полоса и ловушки
  const g = newGrid();
  let lane, serp = null, rows = {};

  if (pl.keys[0] === 'serp') {
    const taxRows = [];
    serp = buildSerpentine(g, level, rng);
    const used = new Uint8Array(ROWS);
    for (let r = serp.R2; r <= serp.R1; r++) used[r] = 1;
    lane = { cx: colX(serp.c1), ang: 0, x: r => colX(r > serp.R1 ? serp.c1 : serp.c2) };
    if (pl.taxes.indexOf('pulse') >= 0) {                                        // ритмичный лазер — в ряду вне серпантина
      const free = [];
      for (let r = 1; r <= 10; r++) if (!used[r]) free.push(r);
      if (free.length) { const r = pick(rng, free); addWallLaser(g, r, 1, rng() * 2 * half); }
    }
    pl.keys = ['serp'];
  } else {
    const items = [];
    for (const k of pl.keys) items.push({ id: k });
    for (const k of pl.taxes) items.push({ id: k });
    if (items.length) {
      for (let k = 0; k < 40; k++) {                                              // порядок снизу вверх: белые ворота → чёрные → туман (чёрные ворота и туман съедают скорость, их надо брать последними)
        rows = allocate(items, rng);
        if (!rows) continue;
        if ((rows.fog === undefined || rows.hole === undefined || rows.fog < rows.hole) && (rows.fog === undefined || rows.white === undefined || rows.fog < rows.white) &&
            (rows.hole === undefined || rows.white === undefined || rows.hole < rows.white)) break;
        rows = null;
      }
      if (!rows) return null;
    }
    const anchors = anchorsFor(rows, pl.keys, pl.taxes);
    lane = solveLane(anchors, rng, rng() < (level === 1 ? .8 : .55));
    buildBarriers(g, rows, lane, rng, half);
  }

  addDecoys(g, decoysFor(level), lane.x, level, rng, serp);

  /* инструменты: ключи от заслонов, телепорт (только по редкому жребию и только если есть место), остальное — обычные, всего три */
  const tools = [];
  for (const p of g.place) tools.push(p.tool);
  if (tools.length > 3) return null;
  const tele = level >= TELE_MIN_LEVEL && tools.length <= 2 && S.makeRng(hash(seed, level * 977 + 13))() < TELE_CHANCE;
  if (tele) tools.push('tele');
  const pool = shuffle(rng, FILLERS.filter(t => tools.indexOf(t) < 0));
  while (tools.length < 3) {
    if (pool.length) tools.push(pool.pop());
    else tools.push(pick(rng, FILLERS));
  }

  const def = { level, seed, cells: g.cells, beams: g.beams, N, half, need: 1, title: TITLES[pl.keys[0]] || TITLES.warm, keys: pl.keys.slice(), taxes: pl.taxes.slice(), tools: shuffle(rng, tools) };
  if (g.whiteRow !== undefined) def.whiteA = whiteStrength(laneKE(lane.cx, lane.ang)[g.whiteRow]);
  const ref = { cx: lane.cx, ang: lane.ang, place: g.place };

  /* прогон эталона и «голого» выстрела */
  const pRef = measure(def, g.place, lane.cx, lane.ang, [hash(seed, 7001 + attempt), hash(seed, 7002 + attempt)]);
  if (pRef < MIN_REF) return { fail: 'ref', pRef };
  const need = clamp(Math.round(facFor(level) * pRef * N), 5, Math.round(.7 * N));
  const pNaive = measure(def, [], lane.cx, lane.ang, [hash(seed, 7003 + attempt)]);
  if (level > 2 && pNaive * N >= need * .6) return { fail: 'naive', pRef, pNaive };
  def.need = need;
  ref.pass = pRef; ref.naive = pNaive;
  def.ref = ref;

  /* телепорт — не лазейка: «поставить в начале и в конце» (и без ключевых инструментов) уровень пройти не должно */
  if (tele) {
    def.teleCap = S.teleCapFor(need);
    for (const cut of shortcuts(g, lane)) {
      const got = measure(def, cut, lane.cx, lane.ang, [hash(seed, 7004 + attempt)]) * N;
      if (got >= TELE_SHORTCUT_MAX * need) return { fail: 'shortcut', pRef, got };
    }
  }
  return { def };
}

// запасной уровень без заслонов: всегда проходится
function fallback(level, seed) {
  const rng = S.makeRng(hash(seed, 99));
  const N = countFor(level), g = newGrid(), lane = { cx: colX(4), ang: 0, x: () => colX(4) };
  addDecoys(g, Math.min(6, decoysFor(level)), lane.x, 1, rng, null);
  const def = { level, seed, cells: g.cells, beams: g.beams, N, half: halfFor(level), need: 1, title: TITLES.warm, keys: [], taxes: [], tools: shuffle(rng, FILLERS) };
  const pRef = measure(def, [], lane.cx, 0, [hash(seed, 5)]);
  def.need = clamp(Math.round(.5 * pRef * N), 5, Math.round(.7 * N));
  def.ref = { cx: lane.cx, ang: 0, place: [], pass: pRef, naive: pRef, fallback: true };
  return def;
}

function makeLevel(level, seed) {
  for (let a = 0; a < MAX_ATTEMPTS; a++) {
    const r = tryBuild(level, seed >>> 0, a);
    if (r && r.def) { r.def.attempts = a + 1; return r.def; }
  }
  const f = fallback(level, seed >>> 0);
  f.attempts = MAX_ATTEMPTS + 1;
  return f;
}

const api = { makeLevel, tryBuild, plan, countFor, facFor, halfFor, decoysFor, applyPlace, measure, laneKE, whiteStrength, shortcuts, TITLES, ALL_TOOLS, FILLERS, MIN_REF, MAX_ATTEMPTS, TELE_CHANCE, TELE_MIN_LEVEL };
root.RunLevels = api;
if (typeof module !== 'undefined' && module.exports) module.exports = api;

})(typeof window !== 'undefined' ? window : globalThis);
