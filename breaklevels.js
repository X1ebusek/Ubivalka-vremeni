'use strict';
/* ============================================================
   breaklevels.js — генератор бесконечных уровней для Brick Break.
   Уровень — картинка из мелких кубиков: цветные ломаются, серые (255) — нет.
   Рисунки: сердечки, картинки (кот, ёлка, рыбка…), узоры, лабиринты, крепости.
   Файл ничего не знает про экран, поэтому его можно проверять отдельно (node).
   makeLevel(номер_уровня, зерно) -> { cells, palette, count, title, accent, ... }
   ============================================================ */
(function (root) {

const COLS = 48, ROWS = 36, GRAY = 255;

/* ---------- случайные числа (с зерном: один и тот же уровень можно собрать заново) ---------- */
function makeRng(seed) {
  let a = (seed >>> 0) || 1;
  const f = () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    f,
    int: (lo, hi) => lo + Math.floor(f() * (hi - lo + 1)),
    range: (lo, hi) => lo + f() * (hi - lo),
    pick: arr => arr[Math.floor(f() * arr.length)],
    chance: p => f() < p,
    shuffle(arr) {
      for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(f() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; }
      return arr;
    }
  };
}

/* ---------- цвета ---------- */
const clamp = (v, lo, hi) => v < lo ? lo : v > hi ? hi : v;
const hex2 = v => Math.round(clamp(v, 0, 1) * 255).toString(16).padStart(2, '0');

function hsl(h, s, l) {                      // h 0..360, s и l 0..1 -> '#rrggbb'
  h = ((h % 360) + 360) % 360;
  const a = s * Math.min(l, 1 - l);
  const f = n => { const k = (n + h / 30) % 12; return l - a * Math.max(-1, Math.min(k - 3, Math.min(9 - k, 1))); };
  return '#' + hex2(f(0)) + hex2(f(8)) + hex2(f(4));
}

function makePalette() {
  const list = [null], map = {};
  return {
    list,
    id(hex) {
      hex = hex.toLowerCase();
      let i = map[hex];
      if (!i) {
        if (list.length > 250) return list.length - 1;
        i = list.length;
        list.push(hex);
        map[hex] = i;
      }
      return i;
    }
  };
}

/* ---------- картинка из клеток ---------- */
class Pic {
  constructor(w = COLS, h = ROWS) { this.w = w; this.h = h; this.a = new Uint8Array(w * h); }
  get(x, y) { return x < 0 || y < 0 || x >= this.w || y >= this.h ? 0 : this.a[y * this.w + x]; }
  set(x, y, v) { if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.a[y * this.w + x] = v; }

  // закрашивает клетки, чей центр проходит проверку test(x, y); tones — цвет или набор тонов от светлого к тёмному
  shape(test, tones, hl) {
    const n = Array.isArray(tones) ? tones.length : 0;
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        const px = x + .5, py = y + .5;
        if (!test(px, py)) continue;
        let c = tones;
        if (n) {
          const d = Math.hypot(px - hl.x, py - hl.y) / hl.r;
          c = tones[Math.min(n - 1, Math.floor(d * n / 1.05))];
        }
        this.a[y * this.w + x] = c;
      }
    }
  }
  disk(cx, cy, r, tones, sh = .4) {
    this.shape((x, y) => (x - cx) ** 2 + (y - cy) ** 2 <= r * r, tones, { x: cx - r * sh, y: cy - r * sh, r: r * 1.5 });
  }
  ellipse(cx, cy, rx, ry, tones, sh = .4) {
    this.shape((x, y) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1, tones, { x: cx - rx * sh, y: cy - ry * sh, r: Math.max(rx, ry) * 1.5 });
  }
  rotEllipse(cx, cy, rx, ry, ang, tones, sh = .4) {
    const c = Math.cos(ang), s = Math.sin(ang);
    this.shape((x, y) => {
      const dx = x - cx, dy = y - cy, u = dx * c + dy * s, v = -dx * s + dy * c;
      return (u / rx) ** 2 + (v / ry) ** 2 <= 1;
    }, tones, { x: cx - rx * sh, y: cy - ry * sh, r: Math.max(rx, ry) * 1.5 });
  }
  rect(x0, y0, x1, y1, tones) {
    const h = y1 - y0;
    this.shape((x, y) => x >= x0 && x < x1 && y >= y0 && y < y1, tones, { x: (x0 + x1) / 2, y: y0 - h * .15, r: h * 1.25 });
  }
  poly(pts, tones) {
    let minY = 1e9, maxY = -1e9, sx = 0;
    for (const p of pts) { minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]); sx += p[0]; }
    const test = (x, y) => {
      let inside = false;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const [xi, yi] = pts[i], [xj, yj] = pts[j];
        if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
      }
      return inside;
    };
    this.shape(test, tones, { x: sx / pts.length, y: minY - (maxY - minY) * .15, r: (maxY - minY) * 1.25 });
  }
  line(x0, y0, x1, y1, thick, col) {
    const dx = x1 - x0, dy = y1 - y0, ll = dx * dx + dy * dy || 1, r = thick / 2;
    this.shape((x, y) => {
      const t = clamp(((x - x0) * dx + (y - y0) * dy) / ll, 0, 1);
      return (x - x0 - dx * t) ** 2 + (y - y0 - dy * t) ** 2 <= r * r;
    }, col);
  }
  // красит только то, что уже нарисовано (блики, узоры на фигуре)
  paint(test, col) {
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) {
      const i = y * this.w + x;
      if (this.a[i] && this.a[i] !== GRAY && test(x + .5, y + .5)) this.a[i] = col;
    }
  }
  erase(test) {
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) if (test(x + .5, y + .5)) this.a[y * this.w + x] = 0;
  }
  // обводка: пустые клетки рядом с рисунком становятся цветом col
  outline(col, diag) {
    const src = this.a.slice(), w = this.w, h = this.h;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (src[y * w + x]) continue;
        let near = (x > 0 && src[y * w + x - 1]) || (x < w - 1 && src[y * w + x + 1]) || (y > 0 && src[(y - 1) * w + x]) || (y < h - 1 && src[(y + 1) * w + x]);
        if (!near && diag) near = (x > 0 && y > 0 && src[(y - 1) * w + x - 1]) || (x < w - 1 && y > 0 && src[(y - 1) * w + x + 1]) || (x > 0 && y < h - 1 && src[(y + 1) * w + x - 1]) || (x < w - 1 && y < h - 1 && src[(y + 1) * w + x + 1]);
        if (near) this.a[y * w + x] = col;
      }
    }
  }
  flipX() {
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w >> 1; x++) {
      const i = y * this.w + x, j = y * this.w + this.w - 1 - x, t = this.a[i];
      this.a[i] = this.a[j]; this.a[j] = t;
    }
  }
  bbox(pred) {
    let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) {
      const v = this.a[y * this.w + x];
      if (pred ? pred(v) : v) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    return x1 < 0 ? null : { x0, y0, x1, y1 };
  }
  count(pred) { let n = 0; for (let i = 0; i < this.a.length; i++) if (pred(this.a[i])) n++; return n; }
}
const isColor = v => v !== 0 && v !== GRAY;

// 4-лучевая звёздочка / ромбик: размер 1 (5 клеток), 2 (13), 3 (25)
function sparkle(pic, cx, cy, size, col) {
  for (let dy = -size; dy <= size; dy++) for (let dx = -size; dx <= size; dx++) if (Math.abs(dx) + Math.abs(dy) <= size) pic.set(cx + dx, cy + dy, col);
}

// россыпь блёсток там, где пусто (чтобы картинка не висела в пустоте)
function sprinkle(pic, R, cols, n, size) {
  let tries = 0, placed = 0;
  while (placed < n && tries++ < 400) {
    const s = R.int(1, size || 2), x = R.int(s + 1, COLS - s - 2), y = R.int(s + 1, ROWS - s - 2);
    let free = true;
    for (let dy = -s - 2; dy <= s + 2 && free; dy++) for (let dx = -s - 2; dx <= s + 2; dx++) if (pic.get(x + dx, y + dy)) { free = false; break; }
    if (!free) continue;
    sparkle(pic, x, y, s, R.pick(cols));
    placed++;
  }
}

const ids = (pal, list) => list.map(h => pal.id(h));
const ramp = (pal, h, s, ls) => ls.map(l => pal.id(hsl(h, s, l)));

/* ============================================================
   Рисунки (каждый нарисован фигурами прямо на сетке 48×36)
   ============================================================ */
const DRAWINGS = {};

DRAWINGS.heart = {
  title: 'Сердце',
  make(R, pal) {
    const hue = R.pick([350, 340, 0, 322, 285, 210, 150]);
    const t = ramp(pal, hue, .9, [.8, .64, .5, .38]);
    const pic = new Pic();
    const s = 14.76, cx = 24, cy = 19.65;
    pic.shape((px, py) => {
      const x = (px - cx) / s, y = -(py - cy) / s, a = x * x + y * y - 1;
      return a * a * a - x * x * y * y * y <= 0;
    }, t, { x: cx - 8, y: cy - 9, r: 30 });
    const gl = pal.id(hsl(hue, .95, .92));
    const ca = Math.cos(-.6), sa = Math.sin(-.6);
    const rot = (px, py, ox, oy, rx, ry) => { const dx = px - ox, dy = py - oy; return (((dx * ca - dy * sa) / rx) ** 2 + ((dx * sa + dy * ca) / ry) ** 2) <= 1; };
    pic.paint((px, py) => rot(px, py, 14.2, 10.5, 5.2, 2.2), gl);
    pic.paint((px, py) => (px - 9) ** 2 + (py - 15.5) ** 2 <= 1.3, gl);
    pic.outline(pal.id(hsl(hue, .8, .24)));
    return { pic, accent: hsl(hue, .85, .56) };
  }
};

DRAWINGS.smiley = {
  title: 'Смайлик',
  make(R, pal) {
    const t = ids(pal, ['#fff1a0', '#ffd93a', '#f5ab1a', '#dc8608']);
    const dark = pal.id('#3a2200'), cheek = pal.id('#ff8a7a'), white = pal.id('#ffffff');
    const pic = new Pic();
    pic.disk(24, 18, 16.5, t);
    pic.ellipse(17.2, 13.6, 2.5, 3.8, dark);
    pic.ellipse(30.8, 13.6, 2.5, 3.8, dark);
    pic.disk(16.5, 12.2, .9, white);
    pic.disk(30.1, 12.2, .9, white);
    for (let a = .16; a <= .84; a += .01) pic.disk(24 + 10.5 * Math.cos(Math.PI * a), 19.2 + 8.6 * Math.sin(Math.PI * a), 1.15, dark);
    pic.ellipse(10.8, 21.6, 2.6, 1.8, cheek);
    pic.ellipse(37.2, 21.6, 2.6, 1.8, cheek);
    pic.outline(pal.id('#b05a00'));
    return { pic, accent: '#ffc531' };
  }
};

DRAWINGS.star = {
  title: 'Звезда',
  make(R, pal) {
    const hue = R.pick([46, 46, 330, 200, 280]);
    const t = ramp(pal, hue, .95, [.78, .62, .5, .4]);
    const pic = new Pic();
    const pts = [];
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 7.6 : 18;
      pts.push([24 + r * Math.cos(a), 19.6 + r * Math.sin(a)]);
    }
    pic.poly(pts, t);
    pic.outline(pal.id(hsl(hue, .85, .27)));
    return { pic, accent: hsl(hue, .9, .56) };
  }
};

DRAWINGS.cat = {
  title: 'Котик',
  make(R, pal) {
    const hue = R.pick([28, 28, 38, 0]), sat = .95;     // 28 — рыжий, 38 — кремовый, 0 — тёмный (серебристых нет: их не отличить от серых блоков)
    const fur = hue === 38 ? ids(pal, ['#fff3d8', '#f4d6a2', '#dcae6c']) : hue === 0 ? ids(pal, ['#6b6f8a', '#4a4d66', '#33354a']) : ramp(pal, hue, sat, [.68, .56, .46]);
    const stripe = pal.id(hue === 28 ? '#c4601a' : hue === 0 ? '#2a2c3d' : '#a8723a');
    const pink = pal.id('#ff8fb0'), green = pal.id('#7be38f'), dark = pal.id('#241a2e'), white = pal.id('#fdf6ff');
    const pic = new Pic();
    pic.poly([[8, 16], [9, 1.5], [21.5, 9.5]], fur);
    pic.poly([[40, 16], [39, 1.5], [26.5, 9.5]], fur);
    pic.ellipse(24, 21, 16.5, 13, fur);
    pic.poly([[11.4, 12.5], [11.8, 5.6], [18, 9.8]], pink);
    pic.poly([[36.6, 12.5], [36.2, 5.6], [30, 9.8]], pink);
    for (const x of [20, 24, 28]) pic.line(x, 9.5, x, x === 24 ? 14.5 : 13, 1.3, stripe);
    pic.ellipse(17.4, 20, 3, 3.7, green);
    pic.ellipse(30.6, 20, 3, 3.7, green);
    pic.rect(16.8, 16.8, 18.1, 23.2, dark);
    pic.rect(29.9, 16.8, 31.2, 23.2, dark);
    pic.disk(16.2, 18.4, .8, white);
    pic.disk(29.3, 18.4, .8, white);
    pic.poly([[22, 24.8], [26, 24.8], [24, 27]], pink);
    pic.line(24, 27, 24, 28.6, 1, dark);
    pic.line(24, 28.6, 21, 30.4, 1.1, dark);
    pic.line(24, 28.6, 27, 30.4, 1.1, dark);
    for (const k of [0, 1]) {
      pic.line(13, 25 + k * 2.4, 2.5, 23 + k * 5, .9, white);
      pic.line(35, 25 + k * 2.4, 45.5, 23 + k * 5, .9, white);
    }
    pic.outline(pal.id(hue === 28 ? '#6a2e08' : hue === 38 ? '#6b4220' : '#14121d'));
    return { pic, accent: hue === 28 ? '#ff9d3c' : hue === 38 ? '#f2c27a' : '#7a7ea0' };
  }
};

DRAWINGS.skull = {
  title: 'Череп',
  make(R, pal) {
    const bone = ids(pal, ['#fffbe9', '#efe6c9', '#cbbf99']), dark = pal.id('#2a1d44');
    const pic = new Pic();
    pic.disk(24, 15.5, 14.3, bone);
    pic.rect(15.5, 22, 32.5, 33.5, bone);
    pic.disk(17.6, 17.2, 4.4, dark);
    pic.disk(30.4, 17.2, 4.4, dark);
    pic.poly([[24, 20.5], [21.2, 26.2], [26.8, 26.2]], dark);
    for (const x of [19.2, 22.4, 25.6, 28.8]) pic.line(x, 29.2, x, 33.4, 1.1, dark);
    pic.rect(15.5, 29, 32.5, 29.9, dark);
    pic.outline(pal.id('#4b2f78'));
    sprinkle(pic, R, ids(pal, ['#ff6b6b', '#ffd04f', '#8be9ff']), 5, 1);
    return { pic, accent: '#c9b98e' };
  }
};

DRAWINGS.mushroom = {
  title: 'Гриб',
  make(R, pal) {
    const hue = R.pick([355, 355, 270, 200]);
    const cap = ramp(pal, hue, .85, [.7, .56, .42]);
    const stem = ids(pal, ['#fff6de', '#f3e0b4', '#d9bd86']), white = ids(pal, ['#ffffff', '#f0f0ff']);
    const pic = new Pic();
    pic.rect(17, 19, 31, 33, stem);
    pic.ellipse(24, 33, 7, 2.6, stem);
    pic.shape((x, y) => y <= 20 && ((x - 24) / 19) ** 2 + ((y - 20) / 16.5) ** 2 <= 1, cap, { x: 14, y: 8, r: 34 });
    pic.rect(6, 19.2, 42, 21.6, ramp(pal, hue, .8, [.34]));
    for (const [x, y, r] of [[13, 13.2, 3.4], [24, 7.6, 4.2], [34.4, 13, 3.6], [8.8, 18.2, 1.7], [40, 18, 1.8], [24.2, 16.4, 1.9]]) pic.disk(x, y, r, white);
    pic.outline(pal.id(hsl(hue, .7, .2)));
    return { pic, accent: hsl(hue, .85, .55) };
  }
};

DRAWINGS.rocket = {
  title: 'Ракета',
  make(R, pal) {
    const hue = R.pick([355, 215, 130, 28]);
    const body = ids(pal, ['#ffffff', '#ffeadb', '#f5c8a8']), red = ramp(pal, hue, .85, [.64, .5, .38]);
    const win = ids(pal, ['#b5f3ff', '#52bdff', '#2a7ad8']);
    const pic = new Pic();
    const inBody = (x, y) => ((x - 24) / 8.6) ** 2 + ((y - 18) / 16.5) <= 1 + 0 && true;
    pic.shape((x, y) => ((x - 24) / 8.8) ** 2 + ((y - 17) / 15.6) ** 2 <= 1, body, { x: 20, y: 9, r: 26 });
    pic.paint((x, y) => y < 9.4, red[1]);
    pic.paint((x, y) => y < 6, red[0]);
    pic.poly([[16.4, 21], [7.6, 31.5], [7.6, 34.5], [16.4, 29.5]], red);
    pic.poly([[31.6, 21], [40.4, 31.5], [40.4, 34.5], [31.6, 29.5]], red);
    pic.rect(19.2, 30.6, 28.8, 33.2, ids(pal, ['#7a5cc0', '#52399a']));
    pic.poly([[20, 33.2], [28, 33.2], [24, 35.9]], ids(pal, ['#ffe27a', '#ff9d3c']));
    pic.disk(24, 16.5, 5.2, pal.id('#7a5cc0'));
    pic.disk(24, 16.5, 3.9, win);
    pic.outline(pal.id(hsl(hue, .5, .2)));
    sprinkle(pic, R, ids(pal, ['#ffe27a', '#8be9ff', '#ff9ad0', '#ffffff']), 9, 1);
    return { pic, accent: hsl(hue, .85, .55) };
  }
};

DRAWINGS.crown = {
  title: 'Корона',
  make(R, pal) {
    const gold = ids(pal, ['#fff0a0', '#ffd23a', '#e09b14', '#b8730a']);
    const pic = new Pic();
    pic.poly([[7, 25], [5, 8.5], [15, 17], [24, 4.5], [33, 17], [43, 8.5], [41, 25]], gold);
    pic.rect(7, 24.5, 41, 31.5, gold);
    pic.disk(24, 19.5, 2.9, pal.id('#ff4d6d'));
    pic.disk(14, 28, 2.1, pal.id('#4db8ff'));
    pic.disk(24, 28, 2.1, pal.id('#5ce39a'));
    pic.disk(34, 28, 2.1, pal.id('#4db8ff'));
    for (const [x, y] of [[5, 7.6], [24, 3.6], [43, 7.6]]) pic.disk(x, y, 2.3, pal.id('#ffffff'));
    pic.outline(pal.id('#6b3d05'));
    sprinkle(pic, R, ids(pal, ['#ffe27a', '#ff9ad0', '#8be9ff']), 6, 1);
    return { pic, accent: '#ffc531' };
  }
};

DRAWINGS.cherries = {
  title: 'Вишни',
  make(R, pal) {
    const red = ids(pal, ['#ff8a8a', '#ee2f4d', '#b0152f']), leaf = ids(pal, ['#9bef7a', '#4cc24a', '#2a8a3a']), brown = pal.id('#6b4220');
    const pic = new Pic();
    pic.line(14.5, 23, 25.5, 4.5, 1.7, brown);
    pic.line(33.5, 25, 25.5, 4.5, 1.7, brown);
    pic.poly([[26, 6], [40, 1.5], [41, 9], [33, 11.5], [27, 9.5]], leaf);
    pic.line(26.5, 7, 38, 4.4, .7, pal.id('#2a8a3a'));
    pic.disk(14, 27.5, 8.2, red);
    pic.disk(33.8, 29, 8.2, red);
    pic.disk(11.3, 24.4, 1.7, pal.id('#ffd0d6'));
    pic.disk(31, 26, 1.7, pal.id('#ffd0d6'));
    pic.outline(pal.id('#4a0b18'));
    return { pic, accent: '#ee2f4d' };
  }
};

DRAWINGS.fish = {
  title: 'Рыбка',
  make(R, pal) {
    const hue = R.pick([24, 200, 48, 330]);
    const body = ramp(pal, hue, .92, [.72, .58, .46]), fin = ramp(pal, hue, .85, [.5, .4]);
    const white = pal.id('#ffffff'), dark = pal.id('#1d1530');
    const pic = new Pic();
    pic.poly([[32, 18], [46, 6.5], [43, 18], [46, 29.5]], fin);
    pic.poly([[12, 9], [22, 1.5], [29, 10]], fin);
    pic.poly([[16, 26], [24, 33.5], [28, 25]], fin);
    pic.ellipse(20, 18, 15.6, 10.4, body);
    pic.paint((x, y) => y > 20.5 && ((x - 20) / 15.6) ** 2 + ((y - 18) / 10.4) ** 2 <= 1, pal.id(hsl(hue, .9, .84)));
    for (const x of [17, 23, 29]) pic.paint((px, py) => Math.abs(px - x) < 1.1, fin[0]);
    pic.line(11.4, 11, 11.4, 25, .9, fin[1]);
    pic.disk(10, 15, 2.8, white);
    pic.disk(9.3, 15, 1.5, dark);
    pic.line(4.8, 19.4, 8.4, 20.8, 1, dark);
    pic.outline(pal.id(hsl(hue, .7, .2)));
    for (const [x, y] of [[38, 33], [44, 24], [6, 4]]) pic.disk(x, y, 1.4, pal.id('#bfe9ff'));
    return { pic, accent: hsl(hue, .9, .56) };
  }
};

DRAWINGS.flower = {
  title: 'Цветок',
  make(R, pal) {
    const hue = R.pick([330, 285, 0, 200, 20]);
    const petal = ramp(pal, hue, .85, [.78, .64, .52]);
    const mid = ids(pal, ['#fff08a', '#ffc931', '#e19410']), green = ids(pal, ['#7be56e', '#38b04a', '#1f7d36']);
    const pic = new Pic();
    pic.line(24, 22, 24, 35.5, 2.6, green[1]);
    pic.poly([[24.5, 31], [13, 25], [12.5, 30.5], [19, 33.8]], green);
    pic.poly([[23.5, 29], [35, 24], [35.5, 29.5], [29, 32.2]], green);
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4 + .2;
      pic.disk(24 + 10.4 * Math.cos(a), 15.6 + 9.4 * Math.sin(a), 5.4, petal);
    }
    pic.disk(24, 15.6, 6, mid);
    pic.outline(pal.id(hsl(hue, .6, .2)));
    return { pic, accent: hsl(hue, .85, .6) };
  }
};

DRAWINGS.gem = {
  title: 'Алмаз',
  make(R, pal) {
    const hue = R.pick([190, 160, 320, 265, 355]);
    const L = l => pal.id(hsl(hue, .85, l));
    const pic = new Pic();
    pic.poly([[12, 5], [36, 5], [44, 15], [4, 15]], L(.7));
    pic.poly([[4, 15], [14, 15], [24, 34]], L(.46));
    pic.poly([[14, 15], [24, 15], [24, 34]], L(.58));
    pic.poly([[24, 15], [34, 15], [24, 34]], L(.4));
    pic.poly([[34, 15], [44, 15], [24, 34]], L(.3));
    pic.poly([[12, 5], [20, 5], [14, 15], [4, 15]], L(.8));
    pic.poly([[28, 5], [36, 5], [44, 15], [34, 15]], L(.62));
    pic.poly([[20, 5], [28, 5], [24, 15]], L(.9));
    pic.poly([[20, 5], [24, 15], [14, 15]], L(.76));
    pic.poly([[28, 5], [34, 15], [24, 15]], L(.68));
    pic.outline(pal.id(hsl(hue, .7, .18)));
    sprinkle(pic, R, [pal.id('#ffffff'), L(.85)], 6, 1);
    return { pic, accent: hsl(hue, .85, .6) };
  }
};

DRAWINGS.tree = {
  title: 'Ёлка',
  make(R, pal) {
    const g = ids(pal, ['#7be56e', '#38b04a', '#1f7d36']);
    const pic = new Pic();
    pic.rect(21, 31, 27, 35.5, ids(pal, ['#a46a30', '#7a4a1c']));
    pic.poly([[24, 12.5], [4.5, 31.5], [43.5, 31.5]], g);
    pic.poly([[24, 7], [8, 23], [40, 23]], g);
    pic.poly([[24, 2.5], [11, 15.5], [37, 15.5]], g);
    const pts = [];
    for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 1.7 : 3.9; pts.push([24 + r * Math.cos(a), 3.3 + r * Math.sin(a)]); }
    pic.poly(pts, pal.id('#ffd93a'));
    const balls = ids(pal, ['#ff4d6d', '#ffd93a', '#4db8ff', '#ff9ad0', '#ffffff']);
    for (let i = 0; i < 16; i++) {
      for (let tries = 0; tries < 20; tries++) {
        const y = R.range(9, 29.5), half = (y - 2.5) * 0.9 - 1.5, x = 24 + R.range(-half, half);
        if (half < 2 || pic.get(Math.floor(x), Math.floor(y)) === 0) continue;
        pic.disk(x, y, 1.15, R.pick(balls));
        break;
      }
    }
    pic.outline(pal.id('#0e3d1c'));
    sprinkle(pic, R, ids(pal, ['#ffffff', '#bfe9ff']), 8, 1);
    return { pic, accent: '#38b04a' };
  }
};

DRAWINGS.snowman = {
  title: 'Снеговик',
  make(R, pal) {
    const snow = ids(pal, ['#ffffff', '#e2f6ff', '#a6dcf8']), dark = pal.id('#242a45');
    const scarf = R.pick(['#ff4d6d', '#4db8ff', '#5ce39a']);
    const pic = new Pic();
    pic.disk(24, 28.6, 7.4, snow);
    pic.disk(24, 18.4, 6.2, snow);
    pic.disk(24, 9.2, 5, snow);
    pic.line(18.6, 17, 8, 11.5, 1.3, pal.id('#7a4a1c'));
    pic.line(29.4, 17, 40, 11.5, 1.3, pal.id('#7a4a1c'));
    pic.rect(18.6, 12.4, 29.4, 14.8, pal.id(scarf));
    pic.rect(27, 14.8, 29.6, 20, pal.id(scarf));
    pic.rect(19.4, 1.2, 28.6, 5.1, dark);
    pic.rect(17.2, 4.8, 30.8, 6, dark);
    pic.rect(19.4, 3.8, 28.6, 5, pal.id('#ff4d6d'));
    pic.poly([[24, 9.2], [30.4, 10.4], [24, 11.6]], pal.id('#ff9d3c'));
    for (const [x, y] of [[22, 7.6], [26.2, 7.6]]) pic.disk(x, y, .9, dark);
    for (const y of [17.6, 21.2, 25.6, 29.4]) pic.disk(24, y, .95, dark);
    pic.outline(pal.id('#2e4a86'));
    sprinkle(pic, R, ids(pal, ['#ffffff', '#bfe9ff', '#8bd0ff']), 14, 1);
    return { pic, accent: '#8bd0ff' };
  }
};

DRAWINGS.house = {
  title: 'Домик',
  make(R, pal) {
    const roof = ramp(pal, R.pick([5, 215, 130]), .75, [.58, .46, .36]);
    const wall = ids(pal, ['#ffe0ae', '#f5bd74', '#cf9040']), glass = ids(pal, ['#d8f3ff', '#8bd0ff']);
    const pic = new Pic();
    pic.rect(32, 5, 37, 13, ids(pal, ['#d0705c', '#9c4330']));
    pic.rect(9, 17, 39, 33.5, wall);
    pic.poly([[4.5, 18.4], [24, 2.6], [43.5, 18.4]], roof);
    pic.rect(21, 24.5, 28, 33.5, ids(pal, ['#a46a30', '#7a4a1c']));
    pic.disk(26.4, 29.4, .8, pal.id('#ffd93a'));
    for (const x of [12.6, 30.4]) {
      pic.rect(x, 21, x + 5.4, 27.4, glass);
      pic.rect(x + 2.4, 21, x + 3, 27.4, pal.id('#7a4a1c'));
      pic.rect(x, 23.8, x + 5.4, 24.4, pal.id('#7a4a1c'));
    }
    pic.outline(pal.id('#3d230c'));
    sprinkle(pic, R, ids(pal, ['#ffffff', '#8be9ff', '#ffe27a']), 6, 1);
    return { pic, accent: '#f5bd74' };
  }
};

DRAWINGS.icecream = {
  title: 'Мороженое',
  make(R, pal) {
    const cone = ids(pal, ['#f6cf8b', '#e0a455', '#bd7e33']);
    const hues = R.shuffle([335, 165, 200, 285, 350]).slice(0, 3);
    const sc = hues.map((h, i) => ramp(pal, h, i === 2 ? .55 : .8, i === 2 ? [.9, .8, .7] : [.82, .7, .6]));
    const pic = new Pic();
    pic.poly([[13.4, 19.5], [34.6, 19.5], [24, 35.8]], cone);
    pic.paint((x, y) => y > 20.5 && (Math.floor(x) + Math.floor(y)) % 4 === 0, cone[2]);
    pic.paint((x, y) => y > 20.5 && (Math.floor(x) - Math.floor(y) + 100) % 4 === 0, cone[2]);
    pic.ellipse(24, 17.2, 13.2, 4.8, sc[0]);
    for (const x of [13.6, 18.8, 24.2, 29.4, 34.4]) pic.disk(x, 19.8, 1.9, sc[0]);
    pic.disk(24, 11.8, 8.6, sc[1]);
    pic.disk(24, 6.6, 5.6, sc[2]);
    pic.disk(24, 2.2, 2.2, pal.id('#ff3355'));
    pic.line(24.6, 0.4, 27.4, -0.4, .8, pal.id('#3d8a3a'));
    const dot = ids(pal, ['#ffffff', '#ffd93a', '#ff4d6d', '#4db8ff', '#5ce39a']);
    for (let k = 0; k < 9; k++) {
      const x = R.range(12, 36), y = R.range(7, 18);
      if (pic.get(Math.floor(x), Math.floor(y)) && pic.get(Math.floor(x), Math.floor(y)) !== cone[0]) pic.set(Math.floor(x), Math.floor(y), R.pick(dot));
    }
    pic.outline(pal.id('#4a2150'));
    return { pic, accent: hsl(hues[0], .75, .66) };
  }
};

DRAWINGS.apple = {
  title: 'Яблоко',
  make(R, pal) {
    const hue = R.pick([355, 355, 100, 48]);
    const t = ramp(pal, hue, .85, [.7, .55, .43, .33]);
    const pic = new Pic();
    pic.shape((x, y) => (x - 18.6) ** 2 + (y - 20.5) ** 2 <= 11.4 ** 2 || (x - 29.4) ** 2 + (y - 20.5) ** 2 <= 11.4 ** 2 || ((x - 24) / 14.6) ** 2 + ((y - 24.5) / 11.3) ** 2 <= 1, t, { x: 16, y: 14, r: 34 });
    pic.erase((x, y) => (x - 24) ** 2 + (y - 10) ** 2 <= 3.6 ** 2);
    pic.line(24, 10.5, 26.5, 3.6, 1.6, pal.id('#6b4220'));
    pic.poly([[27, 6], [35, 2.6], [34.4, 9.4], [28.6, 9.6]], ids(pal, ['#9bef7a', '#4cc24a', '#2a8a3a']));
    pic.paint((x, y) => ((x - 14.2) / 2.2) ** 2 + ((y - 17) / 3.8) ** 2 <= 1, pal.id(hsl(hue, .9, .88)));
    pic.outline(pal.id(hsl(hue, .7, .18)));
    return { pic, accent: hsl(hue, .85, .55) };
  }
};

DRAWINGS.moon = {
  title: 'Луна',
  make(R, pal) {
    const t = ids(pal, ['#fff7b8', '#ffe266', '#f0bd33', '#c9921a']);
    const pic = new Pic();
    pic.shape((x, y) => (x - 21) ** 2 + (y - 18.5) ** 2 <= 16.4 ** 2 && (x - 29.6) ** 2 + (y - 13.5) ** 2 > 13.4 ** 2, t, { x: 10, y: 10, r: 30 });
    pic.paint((x, y) => (x - 12.4) ** 2 + (y - 21) ** 2 <= 2.4 ** 2, t[2]);
    pic.paint((x, y) => (x - 15.8) ** 2 + (y - 27.2) ** 2 <= 1.6 ** 2, t[2]);
    pic.outline(pal.id('#6f4d08'));
    const cols = ids(pal, ['#ffffff', '#bfe9ff', '#ffd93a', '#ff9ad0']);
    for (const [x, y, s] of [[39, 6, 2], [43, 20, 1], [33, 29, 2], [5, 5, 1], [29, 21, 1], [41, 32, 1]]) sparkle(pic, x, y, s, R.pick(cols));
    return { pic, accent: '#ffe266' };
  }
};

DRAWINGS.butterfly = {
  title: 'Бабочка',
  make(R, pal) {
    const h1 = R.int(0, 359), h2 = (h1 + R.pick([50, 150, 200])) % 360;
    const w1 = ramp(pal, h1, .88, [.74, .6, .48]), w2 = ramp(pal, h2, .88, [.74, .6, .48]);
    const white = pal.id('#ffffff'), body = ids(pal, ['#8a74c4', '#5b4a8a']), edge = pal.id(hsl(h1, .55, .2));
    const pic = new Pic();
    for (const s of [-1, 1]) {
      const X = x => 24 + s * x;
      const up = s > 0 ? -.42 : Math.PI + .42, lo = s > 0 ? .62 : Math.PI - .62;
      pic.rotEllipse(X(12.4), 11.2, 13, 8.2, up, w1);
      pic.rotEllipse(X(9.6), 26.2, 9, 5.6, lo, w2);
      pic.paint((x, y) => Math.hypot(x - X(16.4), y - 9.2) <= 3.1, white);
      pic.paint((x, y) => Math.hypot(x - X(16.4), y - 9.2) <= 1.5, w1[2]);
      pic.paint((x, y) => Math.hypot(x - X(10.8), y - 27.4) <= 2.2, white);
      pic.line(24, 7, X(5.4), 1.2, .9, body[1]);
      pic.disk(X(5.4), 1.4, 1.1, body[0]);
    }
    pic.ellipse(24, 19, 2, 11.4, body, .2);
    pic.disk(24, 7.4, 2.2, body);
    pic.outline(edge);
    return { pic, accent: hsl(h1, .85, .58) };
  }
};

DRAWINGS.robot = {
  title: 'Робот',
  make(R, pal) {
    const hue = R.pick([215, 160, 280, 20]);
    const steel = ramp(pal, hue, .62, [.74, .58, .44]), glow = ids(pal, ['#e1ffff', '#4fe3ff']), dark = pal.id('#1a2038');
    const pic = new Pic();
    pic.line(24, 8, 24, 2.6, 1.4, steel[2]);
    pic.disk(24, 2.4, 2, pal.id('#ff4d6d'));
    pic.rect(5.6, 16, 10.4, 25, steel);
    pic.rect(37.6, 16, 42.4, 25, steel);
    pic.rect(10, 7.6, 38, 33.6, steel);
    pic.erase((x, y) => (x < 11.4 || x > 36.6) && (y < 9 || y > 32.2) && ((x < 11.4 && (11.4 - x) + Math.abs(y - (y < 9 ? 9 : 32.2)) > 0 && (x - 10) < (y < 9 ? 9 - y : y - 32.2)) || (x > 36.6 && (x - 36.6) < (y < 9 ? 9 - y : y - 32.2))));
    pic.rect(14, 13, 22.4, 21, dark);
    pic.rect(25.6, 13, 34, 21, dark);
    pic.rect(15.2, 14.2, 21.2, 19.8, glow);
    pic.rect(26.8, 14.2, 32.8, 19.8, glow);
    pic.rect(18, 15.4, 20, 18.4, dark);
    pic.rect(29.6, 15.4, 31.6, 18.4, dark);
    pic.rect(15, 25, 33, 30, dark);
    for (let x = 17; x < 33; x += 3) pic.rect(x, 25.8, x + 1.4, 29.2, steel[1]);
    for (const [x, y] of [[12, 9.6], [36, 9.6], [12, 31.4], [36, 31.4]]) pic.disk(x, y, .9, steel[2]);
    pic.outline(pal.id(hsl(hue, .5, .14)));
    sprinkle(pic, R, ids(pal, ['#4fe3ff', '#ffd93a', '#ff9ad0']), 5, 1);
    return { pic, accent: hsl(hue, .55, .6) };
  }
};

DRAWINGS.alien = {
  title: 'Пришелец',
  make(R, pal) {
    const hue = R.pick([110, 150, 280, 55]);
    const skin = ramp(pal, hue, .8, [.7, .56, .44]), dark = pal.id('#10141f'), white = pal.id('#ffffff');
    const pic = new Pic();
    pic.line(15, 9, 9, 3, 1.5, skin[2]);
    pic.line(33, 9, 39, 3, 1.5, skin[2]);
    pic.disk(8.6, 2.8, 2.2, skin);
    pic.disk(39.4, 2.8, 2.2, skin);
    pic.ellipse(24, 19, 16.4, 12.6, skin);
    pic.ellipse(16.6, 17.6, 4.8, 6.4, dark);
    pic.ellipse(31.4, 17.6, 4.8, 6.4, dark);
    pic.disk(15, 15, 1.4, white);
    pic.disk(29.8, 15, 1.4, white);
    pic.line(19.6, 27.4, 28.4, 27.4, 1.3, dark);
    pic.line(19.6, 27.4, 18, 25.8, 1.2, dark);
    pic.line(28.4, 27.4, 30, 25.8, 1.2, dark);
    pic.rect(15, 30.6, 19, 35.6, skin);
    pic.rect(29, 30.6, 33, 35.6, skin);
    pic.outline(pal.id(hsl(hue, .7, .16)));
    sprinkle(pic, R, ids(pal, ['#ffd93a', '#8be9ff', '#ff9ad0', '#ffffff']), 8, 1);
    return { pic, accent: hsl(hue, .8, .56) };
  }
};

DRAWINGS.sun = {
  title: 'Солнышко',
  make(R, pal) {
    const t = ids(pal, ['#fff3a0', '#ffd93a', '#f5a91a']), ray = ids(pal, ['#ffb52e', '#ff8a1d']), dark = pal.id('#6f3b04');
    const pic = new Pic();
    for (let i = 0; i < 12; i++) {
      const a = i * Math.PI / 6 + .13, c = Math.cos(a), s = Math.sin(a), px = -s, py = c;
      const r0 = 13.6, r1 = i % 2 ? 17 : 20.4, w = 2.4;
      pic.poly([[24 + r0 * c - px * w, 18 + r0 * s - py * w], [24 + r1 * c, 18 + r1 * s], [24 + r0 * c + px * w, 18 + r0 * s + py * w]], ray);
    }
    pic.disk(24, 18, 11.6, t);
    pic.disk(19.6, 15.6, 1.5, dark);
    pic.disk(28.4, 15.6, 1.5, dark);
    for (let a = .2; a <= .8; a += .02) pic.disk(24 + 5.6 * Math.cos(Math.PI * a), 19.2 + 4.2 * Math.sin(Math.PI * a), .65, dark);
    pic.outline(pal.id('#8a4b06'));
    return { pic, accent: '#ffc531' };
  }
};

/* ============================================================
   Узоры (считаются формулами)
   ============================================================ */
const PATTERNS = {};

PATTERNS.hearts = {
  title: 'Сердечки',
  make(R, pal) {
    const bm = ['.XX.XX.', 'XXXXXXX', 'XXXXXXX', '.XXXXX.', '..XXX..', '...X...'];
    const pic = new Pic();
    const rows = 4, hue0 = R.int(0, 359), step = R.pick([0, 18, 40, 90]);
    let accent = null;
    for (let r = 0; r < rows; r++) {
      const odd = r % 2, n = odd ? 4 : 5, hue = hue0 + r * step;
      const t = ramp(pal, hue, .9, [.76, .62, .48]);
      if (!accent) accent = hsl(hue, .85, .58);
      for (let c = 0; c < n; c++) {
        const x0 = (odd ? 6 : 2) + c * 9, y0 = 2 + r * 8;
        bm.forEach((row, j) => [...row].forEach((ch, i) => { if (ch === 'X') pic.set(x0 + i, y0 + j, t[j < 2 ? 0 : j < 4 ? 1 : 2]); }));
      }
    }
    return { pic, accent };
  }
};

PATTERNS.rainbow = {
  title: 'Радуга',
  make(R, pal) {
    const pic = new Pic();
    const amp = R.range(2, 4.2), freq = R.range(.18, .3), ph = R.range(0, 6.28);
    const bands = R.int(6, 7), bandH = 4, hue0 = R.int(0, 359), hueStep = R.pick([34, 44, 360 / bands]);
    const y0 = (ROWS - bands * bandH) / 2;
    const cols = [];
    for (let b = 0; b < bands; b++) cols.push(pal.id(hsl(hue0 + b * hueStep, .85, .58)));
    const hole = R.chance(.35) ? R.int(0, bands - 1) : -1;
    for (let y = 0; y < ROWS; y++) for (let x = 2; x < COLS - 2; x++) {
      const b = Math.floor((y - y0 - amp * Math.sin(x * freq + ph)) / bandH);
      if (b < 0 || b >= bands || b === hole) continue;
      pic.set(x, y, cols[b]);
    }
    return { pic, accent: hsl(hue0 + (bands >> 1) * hueStep, .85, .58) };
  }
};

PATTERNS.target = {
  title: 'Мишень',
  make(R, pal, level) {
    const pic = new Pic();
    const cx = 24, cy = 18, w = R.pick([2.4, 3]), hue = R.int(0, 359), step = R.pick([55, 80, 140]);
    const grayOn = level >= 3 && R.chance(.75), grayEvery = R.pick([3, 4]);
    const gaps = {};
    for (let k = 0; k < 8; k++) gaps[k] = { a: R.range(-Math.PI, Math.PI) };
    for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
      const dx = x + .5 - cx, dy = y + .5 - cy, d = Math.hypot(dx, dy);
      if (d > 17.6) continue;
      const k = Math.floor(d / w);
      if (grayOn && k > 0 && k % grayEvery === grayEvery - 1) {
        const rm = (k + .5) * w, half = clamp(4.4 / rm, .26, 1.3);
        let da = Math.abs(Math.atan2(dy, dx) - gaps[k].a); da = Math.min(da, 2 * Math.PI - da);
        if (da > half) { pic.set(x, y, GRAY); continue; }
      }
      pic.set(x, y, k === 0 ? pal.id('#fff3a0') : pal.id(hsl(hue + k * step, .85, .58)));
    }
    return { pic, accent: hsl(hue + step, .85, .58) };
  }
};

PATTERNS.diamonds = {
  title: 'Ромбы',
  make(R, pal) {
    const pic = new Pic();
    const hue = R.int(0, 359), step = R.pick([45, 70, 110]), w = R.pick([3, 3.6]);
    for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
      const d = Math.abs(x + .5 - 24) * .78 + Math.abs(y + .5 - 18) * 1.1;
      if (d > 19) continue;
      const k = Math.floor(d / w);
      pic.set(x, y, k === 0 ? pal.id('#fff3a0') : pal.id(hsl(hue + k * step, .85, .58)));
    }
    return { pic, accent: hsl(hue + step * 2, .85, .58) };
  }
};

PATTERNS.checker = {
  title: 'Шахматы',
  make(R, pal) {
    const pic = new Pic();
    const s = R.pick([3, 4]), hue = R.int(0, 359), step = R.pick([20, 35, 50]);
    const nx = Math.floor(44 / s), ny = Math.floor(32 / s), ox = Math.floor((COLS - nx * s) / 2), oy = Math.floor((ROWS - ny * s) / 2);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      if ((i + j) % 2) continue;
      const c = pal.id(hsl(hue + j * step, .85, .55 + .03 * (i % 3)));
      for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) pic.set(ox + i * s + x, oy + j * s + y, c);
    }
    return { pic, accent: hsl(hue + step * 3, .85, .58) };
  }
};

PATTERNS.bricks = {
  title: 'Кирпичи',
  make(R, pal, level) {
    const pic = new Pic();
    const hue = R.pick([8, 18, 28, 200, 270]), grayP = level >= 3 ? .07 : 0;
    for (let r = 0; r < 8; r++) {
      const off = r % 2 ? 4 : 0;
      for (let c = -1; c < 7; c++) {
        const x0 = off + c * 8, y0 = 2 + r * 4;
        const col = R.chance(grayP) ? GRAY : pal.id(hsl(hue + R.range(-10, 14), .72, R.range(.42, .6)));
        for (let y = 0; y < 3; y++) for (let x = 0; x < 7; x++) if (x0 + x >= 1 && x0 + x < COLS - 1) pic.set(x0 + x, y0 + y, col);
      }
    }
    return { pic, accent: hsl(hue, .75, .52) };
  }
};

PATTERNS.fractal = {
  title: 'Фрактал',
  make(R, pal) {
    const pic = new Pic();
    const hue = R.int(0, 359), step = R.pick([6, 10, 14]);
    const n = 32, mod = R.pick([2, 2, 3]);
    // треугольник Паскаля по модулю: классика с «дырками»
    const row = [1];
    let cur = [1];
    const rows = [cur];
    for (let i = 1; i < n; i++) { const nx = [1]; for (let k = 1; k < i; k++) nx.push((cur[k - 1] + cur[k]) % mod); nx.push(1); rows.push(nx); cur = nx; }
    for (let i = 0; i < n; i++) for (let k = 0; k <= i; k++) {
      if (rows[i][k] % mod === 0) continue;
      const x = 24 - Math.floor(i / 2) + k - (i % 2 ? 0 : 0), y = 2 + i;
      pic.set(x - (i % 2 ? 0 : 0), y, pal.id(hsl(hue + i * step, .85, .58)));
    }
    return { pic, accent: hsl(hue + 100, .85, .58) };
  }
};

PATTERNS.spiral = {
  title: 'Спираль',
  make(R, pal) {
    const pic = new Pic();
    const arms = R.pick([1, 2, 3]), width = R.pick([2.6, 3.2]), hue = R.int(0, 359), step = R.pick([60, 120, 180]);
    const dir = R.pick([-1, 1]);
    for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
      const dx = x + .5 - 24, dy = y + .5 - 18, d = Math.hypot(dx, dy);
      if (d > 17.6) continue;
      const v = d / width + dir * Math.atan2(dy, dx) / (2 * Math.PI) * arms * 2;
      const b = ((Math.floor(v) % 2) + 2) % 2;
      pic.set(x, y, pal.id(hsl(hue + b * step, .85, .58)));
    }
    return { pic, accent: hsl(hue, .85, .58) };
  }
};

PATTERNS.sunburst = {
  title: 'Лучи',
  make(R, pal, level) {
    const pic = new Pic();
    const n = R.pick([12, 16, 20]), hue = R.int(0, 359), step = R.pick([40, 90]);
    const hub = level >= 2 && R.chance(.7);
    for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
      const dx = x + .5 - 24, dy = y + .5 - 18, d = Math.hypot(dx, dy);
      if (d > 17.6) continue;
      if (hub && d < 4.4) { pic.set(x, y, GRAY); continue; }
      const sector = Math.floor((Math.atan2(dy, dx) + Math.PI) / (2 * Math.PI) * n);
      pic.set(x, y, pal.id(hsl(hue + (sector % 3) * step, .88, .56)));
    }
    return { pic, accent: hsl(hue, .88, .56) };
  }
};

PATTERNS.plasma = {
  title: 'Плазма',
  make(R, pal) {
    const pic = new Pic();
    const hue = R.int(0, 359), p1 = R.range(0, 6), p2 = R.range(0, 6), f1 = R.range(.26, .38), f2 = R.range(.3, .42), bands = 6;
    const hole = R.chance(.5) ? R.int(0, bands - 1) : -1;
    for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
      if (((x + .5 - 24) / 22.4) ** 4 + ((y + .5 - 18) / 17) ** 4 > 1) continue;
      const v = Math.sin(x * f1 + p1) + Math.sin(y * f2 + p2) + Math.sin((x + y) * .19) + Math.sin(Math.hypot(x - 24, y - 18) * .3);
      const b = clamp(Math.floor((v + 4) / 8 * bands), 0, bands - 1);
      if (b === hole) continue;
      pic.set(x, y, pal.id(hsl(hue + b * 52, .85, .42 + (b % 2) * .12)));
    }
    return { pic, accent: hsl(hue + 100, .85, .58) };
  }
};

PATTERNS.islands = {
  title: 'Острова',
  make(R, pal, level) {
    const pic = new Pic();
    const seedX = R.range(0, 100), seedY = R.range(0, 100), hue = R.pick([120, 150, 190, 30]);
    const hash = (i, j) => { let h = Math.imul(i * 374761393 + j * 668265263 + Math.floor(seedX * 1000), 1274126177); h = Math.imul(h ^ (h >>> 13), 1103515245); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
    const smooth = t => t * t * (3 - 2 * t);
    const noise = (x, y) => {
      const i = Math.floor(x), j = Math.floor(y), fx = smooth(x - i), fy = smooth(y - j);
      const a = hash(i, j), b = hash(i + 1, j), c = hash(i, j + 1), d = hash(i + 1, j + 1);
      return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
    };
    const t = [pal.id(hsl(hue, .7, .62)), pal.id(hsl(hue + 12, .72, .5)), pal.id(hsl(hue + 24, .75, .4)), pal.id(hsl(hue + 36, .5, .3))];
    for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
      const v = noise(x * .11 + seedX, y * .14 + seedY) * .65 + noise(x * .25 + seedX, y * .3 + seedY) * .35;
      if (v < .5) continue;
      const k = v < .58 ? 0 : v < .66 ? 1 : v < .74 ? 2 : 3;
      pic.set(x, y, level >= 3 && k === 3 && R.chance(.5) ? GRAY : t[k]);
    }
    return { pic, accent: hsl(hue + 12, .72, .52) };
  }
};

PATTERNS.equalizer = {
  title: 'Эквалайзер',
  make(R, pal, level) {
    const pic = new Pic();
    const n = 12, ph = R.range(0, 6), f = R.range(.5, .9);
    const hueLow = R.pick([140, 190, 270]), hueHigh = R.pick([0, 330, 50]);
    for (let i = 0; i < n; i++) {
      const h = Math.round(clamp(14 + 12 * Math.sin(i * f + ph) + 6 * Math.sin(i * 1.7 + ph * 2) + R.range(-3, 3), 6, 31));
      const x0 = 1 + i * 4;
      for (let k = 0; k < h; k++) {
        const y = ROWS - 1 - k, tt = k / 31;
        const c = pal.id(hsl(hueLow + (hueHigh - hueLow) * tt, .85, .56));
        for (let x = 0; x < 3; x++) pic.set(x0 + x, y, c);
      }
      if (level >= 2) for (let x = 0; x < 3; x++) pic.set(x0 + x, ROWS - 1 - h - R.int(2, 4), GRAY);
    }
    return { pic, accent: hsl(hueLow, .85, .56) };
  }
};

PATTERNS.invaders = {
  title: 'Вторжение',
  make(R, pal, level) {
    const pic = new Pic();
    const A = [
      ['..X.X..', '...X...', '.XXXXX.', 'XX.X.XX', 'XXXXXXX', 'X.X.X.X'],
      ['.XXXXX.', 'XXXXXXX', 'X.XXX.X', 'XXXXXXX', '.X...X.', 'X.....X'],
      ['...X...', '..XXX..', '.XXXXX.', 'XX.X.XX', 'XXXXXXX', '.X.X.X.']
    ];
    const hue0 = R.int(0, 359), step = R.pick([30, 55, 80]);
    const kinds = [R.int(0, 2), R.int(0, 2), R.int(0, 2), R.int(0, 2)];
    for (let r = 0; r < 4; r++) {
      const col = pal.id(hsl(hue0 + r * step, .85, .58)), bm = A[kinds[r]];
      for (let c = 0; c < 5; c++) {
        const x0 = 1 + c * 10, y0 = 1 + r * 8;
        bm.forEach((row, j) => [...row].forEach((ch, i) => { if (ch === 'X') pic.set(x0 + i, y0 + j, col); }));
      }
    }
    if (level >= 2) {
      const b = ['.XXXXXX.', 'XXXXXXXX', 'XXXXXXXX', 'XXX..XXX'];
      for (let k = 0; k < 4; k++) b.forEach((row, j) => [...row].forEach((ch, i) => { if (ch === 'X') pic.set(3 + k * 12 + i, 32 + j, GRAY); }));
    }
    return { pic, accent: hsl(hue0, .85, .58) };
  }
};

PATTERNS.maze = {
  title: 'Лабиринт',
  make(R, pal, level) {
    const pic = new Pic();
    const pitch = level >= 8 && R.chance(.5) ? 3 : 4, cw = pitch - 1;
    const nx = Math.floor(COLS / pitch), ny = Math.floor((ROWS - 2) / pitch);
    const W = nx * pitch + 1, H = ny * pitch + 1, ox = Math.floor((COLS - W) / 2), oy = Math.floor((ROWS - H) / 2);
    // стены между комнатами: true — закрыто
    const right = Array.from({ length: ny }, () => Array(nx).fill(true));
    const down = Array.from({ length: ny }, () => Array(nx).fill(true));
    const seen = Array.from({ length: ny }, () => Array(nx).fill(false));
    const stack = [[R.int(0, nx - 1), R.int(0, ny - 1)]];
    seen[stack[0][1]][stack[0][0]] = true;
    while (stack.length) {
      const [x, y] = stack[stack.length - 1];
      const opts = [];
      if (x > 0 && !seen[y][x - 1]) opts.push([x - 1, y, 'l']);
      if (x < nx - 1 && !seen[y][x + 1]) opts.push([x + 1, y, 'r']);
      if (y > 0 && !seen[y - 1][x]) opts.push([x, y - 1, 'u']);
      if (y < ny - 1 && !seen[y + 1][x]) opts.push([x, y + 1, 'd']);
      if (!opts.length) { stack.pop(); continue; }
      const [mx, my, dir] = R.pick(opts);
      if (dir === 'l') right[y][x - 1] = false;
      else if (dir === 'r') right[y][x] = false;
      else if (dir === 'u') down[y - 1][x] = false;
      else down[y][x] = false;
      seen[my][mx] = true;
      stack.push([mx, my]);
    }
    // лишние проходы, чтобы лабиринт не был одной длинной кишкой
    for (let k = 0; k < Math.floor(nx * ny * .18); k++) {
      const x = R.int(0, nx - 2), y = R.int(0, ny - 2);
      if (R.chance(.5)) right[y][x] = false; else down[y][x] = false;
    }
    const hue0 = R.int(0, 359), step = R.pick([6, 10, 16]);
    // сначала всё стены, потом вырезаем комнаты и проходы и заливаем цветом
    const fillRect = (x0, y0, x1, y1, v) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) pic.set(ox + x, oy + y, v); };
    fillRect(0, 0, W, H, GRAY);
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
      const c = pal.id(hsl(hue0 + (x + y) * step, .85, .58));
      fillRect(x * pitch + 1, y * pitch + 1, x * pitch + 1 + cw, y * pitch + 1 + cw, c);
      if (x < nx - 1 && !right[y][x]) fillRect(x * pitch + 1 + cw, y * pitch + 1, (x + 1) * pitch + 1, y * pitch + 1 + cw, c);
      if (y < ny - 1 && !down[y][x]) fillRect(x * pitch + 1, y * pitch + 1 + cw, x * pitch + 1 + cw, (y + 1) * pitch + 1, c);
    }
    // входы снизу (и один сверху)
    const doors = R.shuffle([...Array(nx).keys()]).slice(0, 3);
    for (const x of doors) fillRect(x * pitch + 1, H - 1, x * pitch + 1 + cw, H, pal.id(hsl(hue0 + x * step, .85, .58)));
    fillRect(R.int(0, nx - 1) * pitch + 1, 0, 0 + 1, 1, GRAY);
    return { pic, accent: hsl(hue0, .85, .58), noOverlay: true };
  }
};

PATTERNS.fortress = {
  title: 'Крепость',
  make(R, pal, level) {
    const pic = new Pic();
    const x0 = 2, y0 = 1, x1 = 45, y1 = 34, hue = R.int(0, 359), step = R.pick([30, 60, 100]);
    const rings = R.int(3, 4);
    // кольцо i: серая рамка толщиной 1, за ней цветной слой толщиной 2
    const gapSide = [R.pick(['b', 'b', 't']), R.pick(['l', 'r']), R.pick(['t', 'b']), R.pick(['l', 'r'])];
    for (let k = 0; k < rings; k++) {
      const ins = k * 4;
      const ax = x0 + ins, ay = y0 + ins, bx = x1 - ins, by = y1 - ins;
      if (bx - ax < 8 || by - ay < 8) break;
      const col = pal.id(hsl(hue + k * step, .85, .58));
      for (let y = ay; y <= by; y++) for (let x = ax; x <= bx; x++) {
        const edge = Math.min(x - ax, bx - x, y - ay, by - y);
        if (edge === 0) pic.set(x, y, GRAY);
        else if (edge <= 2) pic.set(x, y, col);
        else if (k === rings - 1) pic.set(x, y, pal.id(hsl(hue + (k + 1) * step, .85, .62)));
      }
      const w = Math.max(4, R.int(6, 8) - (level >= 6 ? 1 : 0) - (level >= 10 ? 1 : 0)), side = gapSide[k];
      if (side === 'b' || side === 't') {
        const gx = R.int(ax + 3, bx - w - 3), gy = side === 'b' ? by : ay;
        for (let x = gx; x < gx + w; x++) pic.set(x, gy, col);
      } else {
        const gy = R.int(ay + 3, by - w - 3), gx = side === 'r' ? bx : ax;
        for (let y = gy; y < gy + w; y++) pic.set(gx, y, col);
      }
    }
    return { pic, accent: hsl(hue + step, .85, .58), noOverlay: true };
  }
};

PATTERNS.stars = {
  title: 'Звёзды',
  make(R, pal, level) {
    const pic = new Pic();
    const cols = [];
    const h0 = R.int(0, 359);
    for (let i = 0; i < 5; i++) cols.push(pal.id(hsl(h0 + i * 72, .85, .6)));
    cols.push(pal.id('#ffffff'));
    let placed = 0;
    for (let tries = 0; tries < 900 && placed < 26; tries++) {
      const s = R.pick([1, 2, 2, 3]), x = R.int(s + 1, COLS - s - 2), y = R.int(s + 1, ROWS - s - 2);
      let free = true;
      for (let dy = -s - 1; dy <= s + 1 && free; dy++) for (let dx = -s - 1; dx <= s + 1; dx++) if (pic.get(x + dx, y + dy)) { free = false; break; }
      if (!free) continue;
      sparkle(pic, x, y, s, R.pick(cols));
      placed++;
    }
    if (level >= 3) for (let k = 0; k < 5; k++) {
      const x = R.int(2, COLS - 4), y = R.int(2, ROWS - 4);
      let free = true;
      for (let dy = -1; dy <= 2 && free; dy++) for (let dx = -1; dx <= 2; dx++) if (pic.get(x + dx, y + dy)) { free = false; break; }
      if (free) for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) pic.set(x + dx, y + dy, GRAY);
    }
    return { pic, accent: hsl(h0, .85, .6), noOverlay: true };
  }
};

PATTERNS.chevrons = {
  title: 'Шевроны',
  make(R, pal) {
    const pic = new Pic();
    const hue = R.int(0, 359), step = R.pick([24, 40, 60]), w = R.pick([3, 4]), slope = R.pick([.7, 1]);
    for (let y = 2; y < ROWS - 2; y++) for (let x = 1; x < COLS - 1; x++) {
      const v = Math.floor((y + Math.abs(x - 23.5) * slope) / w);
      if (v % 4 === 3) continue;
      pic.set(x, y, pal.id(hsl(hue + v * step, .85, .58)));
    }
    return { pic, accent: hsl(hue + 100, .85, .58) };
  }
};

PATTERNS.bubbles = {
  title: 'Пузыри',
  make(R, pal, level) {
    const pic = new Pic();
    const hue0 = R.int(0, 359), step = R.pick([25, 50, 110]);
    for (let r = 0; r < 5; r++) {
      const n = r % 2 ? 6 : 7;
      for (let c = 0; c < n; c++) {
        const cx = (r % 2 ? 9.6 : 6.4) + c * 6.5, cy = 4 + r * 6.4, rad = R.range(2.5, 3.1);
        const hue = hue0 + (r + c) * step;
        if (level >= 4 && R.chance(.12)) pic.disk(cx, cy, 3, GRAY);
        else pic.disk(cx, cy, rad, ramp(pal, hue, .85, [.78, .62, .5]));
      }
    }
    return { pic, accent: hsl(hue0 + step * 2, .85, .6) };
  }
};

/* ============================================================
   Каталог: что и с какого уровня выпадает
   ============================================================ */
const CATALOG = [];
const add = (id, min, w, def, kind) => CATALOG.push({ id, min, w, def, kind });
// рисунки — самое красивое, их больше всего; простые идут с первого уровня
for (const k of ['heart', 'smiley', 'star', 'cat', 'mushroom', 'cherries', 'fish', 'flower', 'tree', 'apple', 'sun', 'icecream']) add(k, 1, 3, DRAWINGS[k], 'draw');
for (const k of ['skull', 'rocket', 'crown', 'gem', 'snowman', 'house', 'moon', 'butterfly', 'robot', 'alien']) add(k, 2, 3, DRAWINGS[k], 'draw');
add('hearts', 1, 3, PATTERNS.hearts, 'pattern');
add('rainbow', 1, 3, PATTERNS.rainbow, 'pattern');
add('chevrons', 1, 2, PATTERNS.chevrons, 'pattern');
add('bubbles', 1, 2, PATTERNS.bubbles, 'pattern');
add('target', 2, 3, PATTERNS.target, 'pattern');
add('diamonds', 2, 2, PATTERNS.diamonds, 'pattern');
add('checker', 2, 2, PATTERNS.checker, 'pattern');
add('bricks', 2, 2, PATTERNS.bricks, 'pattern');
add('sunburst', 2, 2, PATTERNS.sunburst, 'pattern');
add('plasma', 3, 2, PATTERNS.plasma, 'pattern');
add('spiral', 3, 2, PATTERNS.spiral, 'pattern');
add('equalizer', 3, 2, PATTERNS.equalizer, 'pattern');
add('invaders', 3, 3, PATTERNS.invaders, 'pattern');
add('stars', 3, 2, PATTERNS.stars, 'pattern');
add('fractal', 4, 2, PATTERNS.fractal, 'pattern');
add('islands', 4, 2, PATTERNS.islands, 'pattern');
add('fortress', 4, 3, PATTERNS.fortress, 'pattern');
add('maze', 5, 3, PATTERNS.maze, 'pattern');

/* ============================================================
   Замкнутые уровни
   ============================================================ */
// Серая рамка во всю ширину, снизу один вход. Внутри всё залито кубиками, а от входа вглубь ведёт пустой проход (как в примерах из игры):
//   snake — змейка с серыми стенками; на выходе из неё «пробка» из нескольких кубиков другого цвета;
//   tee   — ход буквой Т (иногда уголок или гребёнка), вырезанный прямо в кубиках; у входа бывают серые стенки;
//   tower — длинный ход к «цитадели»: кольцевой коридор вокруг острова из кубиков, выход из кольца — наверху.
// Настройки для проверок (в игре не трогаются): plan — принудительный набор наложений ('frame' — замкнутый уровень),
// closed — вид замкнутого уровня, gateW — ширина прохода, fill — чем залито поле, rows — высота рамки [от, до]
const TUNE = { plan: null, closed: null, gateW: 0, fill: null, rows: null, lanes: 0, hall: undefined, hallW: 0 };

const CLOSED_KINDS = [['tee', 1, 3], ['snake', 3, 3], ['tower', 4, 2]];   // вид, с какого уровня, вес
const CLOSED_ROWS = { tee: [20, 27], snake: [25, 31], tower: [32, 36] };    // высота рамки вместе с серыми стенками
const FRAME_SHARE = .64;                                                    // доля замкнутых уровней начиная со 2-го
const FILLS = [['rainbow', 3], ['plain', 3], ['diag', 2], ['rings', 1]];    // сплошные узоры и их вес
const RAINBOW = [0, 28, 52, 125, 185, 220, 275];                            // красный, оранжевый, жёлтый, зелёный, голубой, синий, фиолетовый

// Ширина прохода. У хода буквой Т: на первых уровнях широкий, дальше уже (минимум 3 клетки).
// У змейки и цитадели ход всегда широкий (5–6 клеток): по узкому длинному коридору шарик почти не проходит
function passWidth(R, level, fam) {
  if (TUNE.gateW) return TUNE.gateW;
  if (fam === 'tower') return 3;
  if (fam === 'snake') return level <= 4 ? 6 : R.pick([5, 5, 6]);
  if (level <= 1) return 6;
  if (level <= 2) return 5;
  if (level <= 3) return 4;
  if (level <= 7) return R.pick([3, 4]);
  return 3;
}

function pickFamily(R, level, avoid, force) {
  const f = force || TUNE.closed;
  if (f) return f;
  const pool = CLOSED_KINDS.filter(k => k[1] <= level);
  let id = pool[0][0];
  for (let tries = 0; tries < 4; tries++) {                              // тот же вид, что в последних уровнях, не берём (по возможности)
    let sum = 0;
    for (const k of pool) sum += k[2];
    let r = R.f() * sum;
    for (const k of pool) { r -= k[2]; if (r <= 0) { id = k[0]; break; } }
    if (!(avoid && avoid.some(a => a.indexOf('box-' + id + '-') === 0))) break;
  }
  return id;
}

function pickFill(R, avoid) {
  if (TUNE.fill) return TUNE.fill;
  let sum = 0;
  for (const f of FILLS) sum += f[1];
  let id = FILLS[0][0];
  for (let tries = 0; tries < 4; tries++) {                              // тот же узор, что в последних уровнях, не берём (по возможности)
    let r = R.f() * sum;
    for (const f of FILLS) { r -= f[1]; if (r <= 0) { id = f[0]; break; } }
    if (!(avoid && avoid.some(a => a.slice(-id.length - 1) === '-' + id))) break;
  }
  return id;
}

function hueOfHex(hex) {
  const r = parseInt(hex.slice(1, 3), 16) / 255, g = parseInt(hex.slice(3, 5), 16) / 255, b = parseInt(hex.slice(5, 7), 16) / 255;
  const mx = Math.max(r, g, b), d = mx - Math.min(r, g, b);
  if (d < 1e-6) return 0;
  const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

// сплошной узор на весь прямоугольник x0..x1 × y0..y1. Возвращает цвет платформы
function paintFill(pic, R, pal, style, x0, y0, x1, y1) {
  const W = x1 - x0 + 1, H = y1 - y0 + 1;
  let color, accent;
  if (style === 'rainbow') {                                           // полосы спектра сверху вниз, иногда волной
    const hues = R.chance(.5) ? RAINBOW : RAINBOW.slice().reverse();
    const cols = hues.map(h => pal.id(hsl(h, .85, .56)));
    const amp = R.chance(.5) ? 0 : R.range(1.5, 3.5), freq = R.range(.15, .3), ph = R.range(0, 6.28), bandH = H / cols.length;
    color = (x, y) => cols[clamp(Math.floor((y - y0 + amp * Math.sin(x * freq + ph)) / bandH), 0, cols.length - 1)];
    accent = hsl(hues[3], .85, .58);
  } else if (style === 'diag') {                                       // наклонные полосы, цвет плавно меняется от полосы к полосе
    const hue0 = R.int(0, 359), step = R.pick([16, 24, 34]), bw = R.pick([4, 5, 6]), flip = R.chance(.5);
    color = (x, y) => pal.id(hsl(hue0 + Math.floor(((flip ? x1 - x : x - x0) + 1.2 * (y - y0)) / bw) * step, .85, .56));
    accent = hsl(hue0 + step * 3, .85, .58);
  } else if (style === 'rings') {                                      // кольца от середины к краям
    const hue0 = R.int(0, 359), step = R.pick([14, 22, 34]), n = Math.max(4, Math.round(Math.min(W, H) / R.pick([4, 5, 6])));
    const cx = (x0 + x1 + 1) / 2, cy = (y0 + y1 + 1) / 2;
    color = (x, y) => pal.id(hsl(hue0 + Math.floor(Math.hypot((x + .5 - cx) / (W / 2), (y + .5 - cy) / (H / 2)) * n) * step, .85, .56));
    accent = hsl(hue0 + step * 2, .85, .58);
  } else {                                                             // одноцветное плотное поле
    const hue = R.int(0, 359), c = pal.id(hsl(hue, .8, .5));
    color = () => c;
    accent = hsl(hue, .85, .56);
  }
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) pic.set(x, y, color(x, y));
  return { accent, color };
}

// цвет, который хорошо виден на фоне поля в клетке (x, y): оттенок напротив
function contrast(pal, R, pic, x, y, s, l) {
  const v = pic.get(x, y);
  return pal.id(hsl((isColor(v) ? hueOfHex(pal.list[v]) : R.int(0, 359)) + R.int(150, 210), s, l));
}

function fillRect(arr, x0, y0, x1, y1, v) {
  for (let y = Math.max(0, y0); y <= Math.min(ROWS - 1, y1); y++) for (let x = Math.max(0, x0); x <= Math.min(COLS - 1, x1); x++) arr[y * COLS + x] = v;
}

/* Каждый вид задаёт маски на сетке: cor — клетки прохода (будут пустыми), ws — проход с серыми стенками по обе стороны
   (стенки строятся вокруг этих клеток), nw — клетки, где стенок быть не должно (выход из прохода в поле), after — раскраска деталей */

// змейка: ветки лежат одна над другой, между ними серые стенки и полоска кубиков; вход под правым концом нижней ветки.
// В конце последней ветки — «зал»: пустая комната, стенки которой из кубиков, а на дальней стенке «пробка» другого цвета
function closedSnake(C) {
  const R = C.R, cw = C.cw, ix0 = C.ix0, ix1 = C.ix1, iy0 = C.iy0, iy1 = C.iy1, pic = C.pic;
  const sep = 4;                                                         // между ветками: серая стенка, два ряда кубиков, серая стенка
  const top = k => iy1 - (k + 1) * cw - k * sep + 1;                     // верхний ряд ветки k (0 — нижняя, лежит прямо на дне рамки)
  const HALL = TUNE.hall === undefined ? 3 : TUNE.hall, HW = TUNE.hallW || 9;   // зал: на сколько рядов выше ветки и какой длины
  let lanes = TUNE.lanes || (C.level >= 5 && R.chance(.4) ? 3 : 2);
  if (lanes === 3 && top(2) - 1 - iy0 < 4 + HALL) lanes = 2;
  if (top(lanes - 1) - 1 - iy0 < 4 + HALL) return false;                 // над змейкой должно остаться поле кубиков
  const room = ix1 - ix0 + 1 - 12, sw = R.int(Math.min(14, room), Math.min(20, room));
  const lx0 = ix0 + 6 + R.int(0, room - sw), lx1 = lx0 + sw - 1;
  const carve = (x0, y0, x1, y1, walls) => { fillRect(C.cor, x0, y0, x1, y1, 1); if (walls) fillRect(C.ws, x0, y0, x1, y1, 1); };
  for (let k = 0; k < lanes; k++) carve(lx0, top(k), lx1, top(k) + cw - 1, true);
  for (let k = 0; k < lanes - 1; k++) {                                   // переход наверх: на левом конце после нижней ветки, на правом — после следующей
    const a = k % 2 === 0 ? lx0 : lx1 - cw + 1;
    carve(a, top(k + 1) + cw, a + cw - 1, top(k) - 1, true);
  }
  C.gx = lx1 - cw + 1;                                                   // вход под правым концом нижней ветки
  carve(C.gx, iy1 + 1, lx1, C.y1, true);
  // Над входом верхний правый угол ветки срезан под 45°: шарик, влетевший почти отвесно, не отскакивает назад, а уходит вдоль ветки
  for (let v = 0; v < cw; v++) for (let u = v + 1; u < cw; u++) { C.cor[(top(0) + v) * COLS + C.gx + u] = 0; C.ws[(top(0) + v) * COLS + C.gx + u] = 0; }
  const last = lanes - 1, ty = top(last), right = last % 2 === 1;
  const hx0 = right ? lx1 - HW + 1 : lx0, hx1 = right ? lx1 : lx0 + HW - 1;
  if (HALL > 0) {
    carve(hx0, ty - HALL, hx1, ty - 1, false);                           // зал над последними клетками ветки
    fillRect(C.nw, hx0, ty - HALL - 1, hx1, ty - 1, 1);
  }
  const ex0 = right ? lx1 + 1 : lx0 - 2, ex1 = ex0 + 1;                  // дальняя стенка зала — пробка
  fillRect(C.nw, ex0, ty - HALL - 1, ex1, ty + cw, 1);                   // там стенок нет: ветка упирается в кубики
  C.after = () => {
    const col = contrast(C.pal, R, pic, ex0, ty - 1, .95, .58);
    for (let y = ty; y < ty + cw; y++) for (let x = ex0; x <= ex1; x++) pic.set(x, y, col);
  };
  C.title = 'Змейка';
  C.shape = lanes + 'x';
  C.plug = { x0: ex0, x1: ex1, y0: ty, y1: ty + cw - 1 };
  C.goal = C.plug;                                                       // куда должен добраться шарик (для проверок)
  return true;
}

// ход буквой Т, уголок или гребёнка: пустые полосы вырезаны прямо в кубиках, вход — ход вниз сквозь рамку
function closedTee(C) {
  const R = C.R, cw = C.cw, ix0 = C.ix0, ix1 = C.ix1, iy0 = C.iy0, iy1 = C.iy1;
  const shape = C.level <= 2 ? 'T' : R.pick(['T', 'T', 'L', 'E', 'E']);
  const bh = C.level <= 1 ? 4 : R.pick([3, 3, 4]);                       // высота полосы
  const nb = shape === 'E' ? R.int(2, 3) : 1;
  const gaps = [];
  for (let i = 1; i < nb; i++) gaps.push(R.int(3, 5));                   // сколько рядов кубиков между полосами гребёнки
  let total = nb * bh;
  for (const g of gaps) total += g;
  const minTop = iy0 + 3, maxTop = iy1 - 6 - total + 1;                  // сверху остаётся поле кубиков, снизу — ход не короче 6 рядов
  if (maxTop < minTop) return false;
  const bm = R.int(2, 5), bx0 = ix0 + bm, bx1 = ix1 - bm;
  let sx;
  if (shape === 'L') sx = ix1 - cw + 1;                                  // уголок: ход вплотную к боковой стенке рамки, узкой полоски кубиков сбоку не остаётся
  else sx = clamp(((ix0 + ix1) >> 1) - (cw >> 1) + R.int(-6, 6), bx0 + 2, bx1 - cw - 1);
  let by = R.int(minTop, maxTop);
  const bars = [];
  for (let i = 0; i < nb; i++) {
    let a = bx0, b = bx1;
    if (shape === 'L') b = sx + cw - 1;
    else if (shape === 'E') { const k = R.int(0, 2); if (k === 1) b = sx + cw - 1; else if (k === 2) a = sx; }
    bars.push({ y0: by, y1: by + bh - 1, a, b });
    by += bh + (gaps[i] || 0);
  }
  for (const r of bars) fillRect(C.cor, r.a, r.y0, r.b, r.y1, 1);
  fillRect(C.cor, sx, bars[0].y0, sx + cw - 1, C.y1, 1);                 // ход от верхней полосы вниз, сквозь рамку — это и есть вход
  C.gx = sx;
  if (R.chance(.45)) fillRect(C.ws, sx, bars[nb - 1].y1 + 1, sx + cw - 1, C.y1, 1);   // у входа серые стенки: ход как труба до самой нижней полосы
  C.title = shape === 'T' ? 'Ход буквой Т' : shape === 'L' ? 'Уголок' : 'Гребёнка';
  C.shape = shape;
  C.goal = { x0: bars[0].a, y0: bars[0].y0, x1: bars[0].b, y1: bars[0].y1 };
  return true;
}

// цитадель: остров из кубиков (треугольник, прямоугольник, овал, ромб), вокруг него кольцо-коридор между серыми стенками.
// Длинный ход от входа упирается в нижнюю часть кольца; наверху в обеих стенках по «двери» из кубиков: во внутреннюю — к острову, во внешнюю — в поле
function closedTower(C) {
  const R = C.R, cw = C.cw, ix0 = C.ix0, ix1 = C.ix1, iy0 = C.iy0, iy1 = C.iy1, pic = C.pic;
  const ring = 2 + cw, hi = iy1 - iy0 + 1;
  const ih = Math.min(R.int(9, 13), hi - 2 - 2 * ring - 4);
  if (ih < 8) return false;
  const iw = R.int(14, 22), shape = R.pick(['tri', 'tri', 'rect', 'ellipse', 'diamond']);
  const slack = hi - 2 - 2 * ring - 4 - ih;                              // запас по высоте: чем он больше, тем длиннее ход от входа
  const yIt = iy0 + 2 + ring + R.int(0, slack);
  const cx = ((ix0 + ix1) >> 1) + R.int(-3, 3);
  const isl = new Pic();
  if (shape === 'tri') isl.poly([[cx, yIt - .5], [cx + iw / 2, yIt + ih], [cx - iw / 2, yIt + ih]], 1);
  else if (shape === 'rect') isl.rect(cx - iw / 2, yIt, cx + iw / 2, yIt + ih, 1);
  else if (shape === 'ellipse') isl.ellipse(cx, yIt + ih / 2, iw / 2, ih / 2, 1);
  else isl.poly([[cx, yIt], [cx + iw / 2, yIt + ih / 2], [cx, yIt + ih], [cx - iw / 2, yIt + ih / 2]], 1);
  const bb = isl.bbox();
  if (!bb || bb.y1 + ring + 3 > iy1) return false;
  // слои вокруг острова: 1 — внутренняя стенка, 2…1+cw — коридор, 2+cw — внешняя стенка (расстояние считаем «квадратом»: стенки на диагоналях без щелей)
  const D = new Int8Array(COLS * ROWS).fill(99);
  let fr = [];
  for (let i = 0; i < isl.a.length; i++) if (isl.a[i]) { D[i] = 0; fr.push(i); }
  for (let d = 1; d <= ring; d++) {
    const nx = [];
    for (const i of fr) {
      const x = i % COLS, y = (i / COLS) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= COLS || yy >= ROWS) continue;
        const j = yy * COLS + xx;
        if (D[j] === 99) { D[j] = d; nx.push(j); }
      }
    }
    fr = nx;
  }
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    const d = D[y * COLS + x];
    if (d <= ring && (x < ix0 + 2 || x > ix1 - 2 || y < iy0 + 2)) return false;   // кольцо должно целиком лежать в поле, с запасом от рамки
    if (d >= 2 && d <= 1 + cw) C.cor[y * COLS + x] = 1;
  }
  C.ws = C.cor;
  const sx = Math.round((bb.x0 + bb.x1) / 2) - (cw >> 1);                // ход вниз от нижней части кольца, сквозь рамку — это вход
  fillRect(C.cor, sx, bb.y1 + ring - 2, sx + cw - 1, C.y1, 1);
  C.gx = sx;
  let ax = 0, n = 0;
  for (let x = 0; x < COLS; x++) if (isl.a[bb.y0 * COLS + x]) { ax += x; n++; }
  ax = Math.round(ax / n);                                               // середина верхнего ряда острова
  fillRect(C.nw, ax - 1, bb.y0 - 1, ax, bb.y0 - 1, 1);                   // дверь к острову: два кубика над вершиной
  const ox = ax - ((cw - 1) >> 1);
  fillRect(C.nw, ox, bb.y0 - ring, ox + cw - 1, bb.y0 - ring, 1);        // дверь наружу: cw кубиков во внешней стенке над вершиной
  C.after = () => {
    const col = contrast(C.pal, R, pic, ax, (bb.y0 + bb.y1) >> 1, .8, .46);
    for (let i = 0; i < isl.a.length; i++) if (isl.a[i]) pic.a[i] = col;
  };
  C.title = 'Цитадель';
  C.shape = shape;
  C.goal = { x0: ax - 1, y0: bb.y0 - 1, x1: ax, y1: bb.y0 - 1 };
  return true;
}

function closedContext(R, pal, level, fam) {
  const rows = TUNE.rows || CLOSED_ROWS[fam];
  const t = R.chance(.3) ? 2 : 1, cw = passWidth(R, level, fam);
  const H = Math.min(R.int(rows[0], rows[1]), ROWS), y0 = R.int(0, Math.min(2, ROWS - H)), y1 = y0 + H - 1;
  return {
    R, pal, level, fam, t, cw, x0: 0, y0, x1: COLS - 1, y1, ix0: t, iy0: y0 + t, ix1: COLS - 1 - t, iy1: y1 - t,
    pic: new Pic(), cor: new Uint8Array(COLS * ROWS), ws: new Uint8Array(COLS * ROWS), nw: new Uint8Array(COLS * ROWS),
    gx: 0, title: '', shape: '', plug: null, goal: null, after: null
  };
}

function buildClosed(R, pal, level, meta, force) {
  const style = pickFill(R, meta.avoid);
  let fam = pickFamily(R, level, meta.avoid, force), C = null;
  for (let tries = 0; tries < 6 && !C; tries++) {
    const cand = closedContext(R, pal, level, fam);
    if ((fam === 'snake' ? closedSnake(cand) : fam === 'tower' ? closedTower(cand) : closedTee(cand))) C = cand;
    else fam = tries < 3 ? pickFamily(R, level, meta.avoid, force) : 'tee';
  }
  if (!C) { fam = 'tee'; C = closedContext(R, pal, level, fam); closedTee(C); }
  const pic = C.pic, fill = paintFill(pic, R, pal, style, C.ix0, C.iy0, C.ix1, C.iy1);
  for (let y = C.y0; y <= C.y1; y++) for (let x = C.x0; x <= C.x1; x++) if (Math.min(x - C.x0, C.x1 - x, y - C.y0, C.y1 - y) < C.t) pic.set(x, y, GRAY);
  for (let i = 0; i < pic.a.length; i++) if (C.cor[i]) pic.a[i] = 0;     // проход (и вход в рамке) пустые
  const walls = [];                                                      // стенки: клетки рядом (и по диагонали) с проходом, который идёт в стенках
  for (let y = C.y0; y <= C.y1; y++) for (let x = C.x0; x <= C.x1; x++) {
    const i = y * COLS + x;
    if (C.cor[i] || C.nw[i] || pic.a[i] === GRAY) continue;
    let near = false;
    for (let dy = -1; dy <= 1 && !near; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx >= 0 && yy >= 0 && xx < COLS && yy < ROWS && C.ws[yy * COLS + xx]) { near = true; break; }
    }
    if (near) walls.push(i);
  }
  for (const i of walls) pic.a[i] = GRAY;
  if (C.after) C.after();
  const mask = reachableMask(pic);                                       // кубики, до которых шарику не добраться, делаем серыми: пустых карманов не остаётся
  let sealed = 0;
  for (let i = 0; i < pic.a.length; i++) if (isColor(pic.a[i]) && !mask[i]) { pic.a[i] = GRAY; sealed++; }
  let gx = C.gx, plug = C.plug, goal = C.goal;
  if (R.chance(.5)) {
    pic.flipX();
    gx = COLS - gx - C.cw;
    const mir = r => r && { x0: COLS - 1 - r.x1, x1: COLS - 1 - r.x0, y0: r.y0, y1: r.y1 };
    plug = mir(plug);
    goal = mir(goal);
  }
  meta.gates = [{ x0: gx, x1: gx + C.cw - 1, y: C.y1, t: C.t }];
  meta.box = { x0: C.x0, y0: C.y0, x1: C.x1, y1: C.y1, t: C.t, fill: style, family: fam, shape: C.shape, cw: C.cw, gx, sealed, plug, goal };
  meta.title = C.title;
  meta.accent = fill.accent;
  meta.kind = 'box-' + fam + '-' + style;
  return { pic, accent: fill.accent, noOverlay: true };
}

/* ============================================================
   Серые кубики поверх рисунка
   ============================================================ */

function overlayShelves(pic, R) {
  const bb = pic.bbox(isColor);
  if (!bb || bb.y1 - bb.y0 < 14) return;
  const n = R.int(1, 3), ys = [];
  for (let i = 0; i < n; i++) {
    const y = R.int(bb.y0 + 4, bb.y1 - 5);
    if (ys.every(v => Math.abs(v - y) >= 7)) ys.push(y);
  }
  for (const y of ys) {
    const t = R.pick([1, 2]), gaps = [];
    for (let k = R.int(1, 2); k > 0; k--) gaps.push(R.int(bb.x0 + 2, Math.max(bb.x0 + 2, bb.x1 - 9)));
    const w = R.int(6, 9);
    for (let x = bb.x0; x <= bb.x1; x++) {
      if (gaps.some(g => x >= g && x < g + w)) continue;
      for (let k = 0; k < t; k++) if (pic.get(x, y + k)) pic.set(x, y + k, GRAY);
    }
  }
}

function overlayPillars(pic, R) {
  const bb = pic.bbox(isColor);
  if (!bb || bb.x1 - bb.x0 < 18) return;
  const n = R.int(1, 3), xs = [];
  for (let i = 0; i < n; i++) {
    const x = R.int(bb.x0 + 5, bb.x1 - 6);
    if (xs.every(v => Math.abs(v - x) >= 9)) xs.push(x);
  }
  for (const x of xs) {
    const t = R.pick([1, 2]), gy = R.int(bb.y0 + 2, Math.max(bb.y0 + 2, bb.y1 - 9)), w = R.int(6, 9);
    for (let y = bb.y0; y <= bb.y1; y++) {
      if (y >= gy && y < gy + w) continue;
      for (let k = 0; k < t; k++) if (pic.get(x + k, y)) pic.set(x + k, y, GRAY);
    }
  }
}

function overlayStuds(pic, R, level) {
  const p = Math.min(.07, .015 + level * .006);
  const src = pic.a.slice();
  for (let y = 1; y < ROWS - 1; y++) for (let x = 1; x < COLS - 1; x++) {
    if (!isColor(src[y * COLS + x]) || !R.chance(p)) continue;
    if (src[y * COLS + x - 1] === GRAY || src[(y - 1) * COLS + x] === GRAY) continue;
    pic.set(x, y, GRAY);
  }
  const bb = pic.bbox(isColor);
  if (!bb) return;
  for (let k = R.int(2, 6); k > 0; k--) {
    const x = R.int(bb.x0, bb.x1 - 1), y = R.int(bb.y0, bb.y1 - 1);
    for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) if (pic.get(x + dx, y + dy)) pic.set(x + dx, y + dy, GRAY);
  }
}

function overlayDiagonals(pic, R) {
  const bb = pic.bbox(isColor);
  if (!bb) return;
  const dir = R.pick([-1, 1]), n = R.int(1, 2), w = R.int(6, 8);
  for (let i = 0; i < n; i++) {
    const off = R.int(-8, 8), gapAt = R.int(0, Math.max(0, bb.x1 - bb.x0 - w));
    for (let x = bb.x0; x <= bb.x1; x++) {
      if (x - bb.x0 >= gapAt && x - bb.x0 < gapAt + w) continue;
      const y = Math.round((bb.y0 + bb.y1) / 2 + off + dir * (x - (bb.x0 + bb.x1) / 2) * .55);
      for (let k = 0; k < 2; k++) if (pic.get(x, y + k)) pic.set(x, y + k, GRAY);
    }
  }
}

function overlayBumpers(pic, R) {
  const bb = pic.bbox(v => v !== 0);
  if (!bb || bb.y1 > ROWS - 9) return;
  for (let k = R.int(2, 4); k > 0; k--) {
    const w = R.int(5, 9), x = R.int(2, COLS - w - 2), y = R.int(Math.min(ROWS - 3, bb.y1 + 4), ROWS - 2);
    let free = true;
    for (let dy = -2; dy <= 3 && free; dy++) for (let dx = -2; dx <= w + 1; dx++) if (pic.get(x + dx, y + dy)) { free = false; break; }
    if (free) for (let dx = 0; dx < w; dx++) { pic.set(x + dx, y, GRAY); pic.set(x + dx, y + 1, GRAY); }
  }
}

const OVERLAYS = {
  shelves: overlayShelves, pillars: overlayPillars, studs: overlayStuds, diagonals: overlayDiagonals, bumpers: overlayBumpers
};

// Что наложить поверх рисунка обычного (не замкнутого) уровня: полки, колонны, шипы…
function planOverlays(R, level) {
  if (TUNE.plan) return TUNE.plan.filter(n => n !== 'frame');
  if (level <= 1) return [];
  const p = Math.min(.9, .16 + .08 * level);
  if (!R.chance(p)) return [];
  const pool = ['shelves', 'pillars', 'studs', 'studs', 'diagonals'];
  if (level >= 4) pool.push('bumpers');
  const list = [R.pick(pool)];
  if (level >= 4 && R.chance(Math.min(.5, .1 * level - .2))) {
    const second = R.pick(pool);
    if (second !== list[0]) list.push(second);
  }
  return list;
}

/* ============================================================
   Проверка проходимости: шарик (≈ 1,1 клетки) должен добраться до каждого цветного кубика
   ============================================================ */
// ищем, куда можно протиснуться квадратом 2×2 клетки, не задевая серые; цветные считаем проходимыми (их разобьют). Идём от нижнего края: оттуда прилетает шарик
function reachableMask(pic) {
  const W = COLS, H = ROWS + 5, off = 2;
  const pass = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const py = y - off;
    pass[y * W + x] = py < 0 || py >= ROWS ? 1 : (pic.a[py * W + x] === GRAY ? 0 : 1);
  }
  const ok = (i, j) => i >= 0 && j >= 0 && i < W - 1 && j < H - 1 && pass[j * W + i] && pass[j * W + i + 1] && pass[(j + 1) * W + i] && pass[(j + 1) * W + i + 1];
  const seen = new Uint8Array(W * H), queue = [];
  const push = (i, j) => { if (ok(i, j) && !seen[j * W + i]) { seen[j * W + i] = 1; queue.push(i, j); } };
  for (let i = 0; i < W - 1; i++) push(i, H - 2);                      // шарик прилетает только снизу: сверху в закрытые места не попасть
  for (let q = 0; q < queue.length; q += 2) {
    const i = queue[q], j = queue[q + 1];
    push(i + 1, j); push(i - 1, j); push(i, j + 1); push(i, j - 1);
  }
  const mask = new Uint8Array(COLS * ROWS);
  const mark = (x, y) => { const py = y - off; if (x >= 0 && x < W && py >= 0 && py < ROWS) mask[py * W + x] = 1; };
  for (let j = 0; j < H - 1; j++) for (let i = 0; i < W - 1; i++) {
    if (!seen[j * W + i]) continue;
    for (let dy = -1; dy <= 2; dy++) for (let dx = -1; dx <= 2; dx++) {
      if ((dx === -1 || dx === 2) && (dy === -1 || dy === 2)) continue;     // углы по диагонали не считаем
      mark(i + dx, j + dy);
    }
  }
  return mask;
}

// цветные кубики, до которых не добраться, убираем. Возвращает, сколько убрали
function repair(pic) {
  const mask = reachableMask(pic);
  let removed = 0;
  for (let i = 0; i < pic.a.length; i++) if (isColor(pic.a[i]) && !mask[i]) { pic.a[i] = 0; removed++; }
  return removed;
}

/* ============================================================
   Сборка уровня
   ============================================================ */
const MIN_COUNT = 150, MAX_COUNT = 1500;

function pickEntry(R, level, avoid) {
  const pool = CATALOG.filter(e => e.min <= level && !(avoid && avoid.includes(e.id)));
  let sum = 0;
  for (const e of pool) sum += e.w;
  let r = R.f() * sum;
  for (const e of pool) { r -= e.w; if (r <= 0) return e; }
  return pool[pool.length - 1];
}

function makeLevel(level, seed, avoid, forceId) {
  const R = makeRng(seed);
  let closed;                                                          // замкнутый уровень (рамка с проходом внутри) или обычный
  if (forceId) closed = CLOSED_KINDS.some(k => k[0] === forceId);
  else if (TUNE.plan) closed = TUNE.plan.indexOf('frame') >= 0;
  else closed = R.chance(level <= 1 ? .5 : FRAME_SHARE);
  let last = null;
  for (let attempt = 0; attempt < 10; attempt++) {
    const pal = makePalette();
    const meta = { gates: [], avoid: avoid || [], box: null, title: null, accent: null, kind: null };   // замкнутый уровень сам задаёт название, цвет платформы и вид
    let entry, out;
    if (closed) {
      out = buildClosed(R, pal, level, meta, forceId);
      entry = { id: meta.box.family, def: { title: meta.title }, kind: 'box' };
    } else {
      entry = forceId ? CATALOG.find(e => e.id === forceId) : pickEntry(R, level, avoid);
      out = entry.def.make(R, pal, level, meta);
    }
    const pic = out.pic;
    const used = [];
    if (closed) used.push('frame');
    else {
      if (!entry.noFlip && !out.noOverlay && R.chance(.5)) pic.flipX();
      if (!out.noOverlay) {
        for (const name of planOverlays(R, level)) { OVERLAYS[name](pic, R, level, pal, meta); used.push(name); }
      } else if (level >= 2 && entry.id !== 'maze' && R.chance(.4)) { overlayStuds(pic, R, level); used.push('studs'); }
    }
    const orphans = repair(pic);
    const count = pic.count(isColor);
    last = {
      cells: pic.a, palette: pal.list, count, gray: pic.count(v => v === GRAY), title: meta.title || out.title || entry.def.title, accent: meta.accent || out.accent,
      kind: meta.kind || entry.id, group: meta.kind ? 'box' : entry.kind, overlays: used, seed, level, orphans, attempts: attempt + 1,
      gates: meta.gates, box: meta.box
    };
    if (count >= MIN_COUNT && count <= MAX_COUNT) return last;
    if (forceId) return last;
  }
  return last;
}

const api = { COLS, ROWS, GRAY, makeLevel, CATALOG, reachableMask, hsl, makeRng, Pic, TUNE };
root.BreakLevels = api;
if (typeof module !== 'undefined' && module.exports) module.exports = api;

})(typeof window !== 'undefined' ? window : globalThis);
