'use strict';
/* ============================================================
   core.js — общее для меню и всех игр:
   сохранение, настройки, звуки, вибрация, переходы между страницами.
   Подключается в каждой странице после sounds.js:  <script src="core.js"></script>
   ============================================================ */

/* ================= Сохранение ================= */
// в APK пишем в настройки приложения, в браузере — в localStorage
const store = {
  get(key) {
    try { return window.AndroidStore ? AndroidStore.load(key) : localStorage.getItem(key); }
    catch (e) { return null; }
  },
  set(key, value) {
    try { window.AndroidStore ? AndroidStore.save(key, value) : localStorage.setItem(key, value); }
    catch (e) {}
  }
};

// число в заданных границах, а если это не число — значение по умолчанию
const num = (v, def, lo, hi) => (typeof v === 'number' && isFinite(v) ? Math.min(hi, Math.max(lo, v)) : def);

/* ================= Мелочи ================= */
const $ = id => document.getElementById(id);
const fmt = n => Number(n).toLocaleString('ru-RU');
const setText = (id, value) => {
  const el = $(id);
  if (el && el.textContent !== String(value)) el.textContent = value;
};
const jitter = (lo, hi) => lo + Math.random() * (hi - lo);

let toastTimer = 0;
function toast(text, ms) {
  let el = $('toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    el.className = 'toast hidden';
    document.body.append(el);
  }
  el.textContent = text;
  el.classList.remove('hidden');
  el.style.animation = 'none';
  void el.offsetWidth;
  el.style.animation = '';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), ms || 3200);
}

// переход на другую страницу (меню ↔ игры). replace — чтобы кнопка «назад» не ходила по истории
function go(page) {
  try { if (audio.ctx) { const p = audio.ctx.close(); if (p && p.catch) p.catch(() => {}); } } catch (e) {}
  try { location.replace(page); } catch (e) { location.href = page; }
}

// номер сборки (только в APK)
function appVersion() {
  try { return window.AndroidStore && AndroidStore.version ? String(AndroidStore.version() || '') : ''; }
  catch (e) { return ''; }
}

/* ================= Настройки ================= */
function loadSettings() {
  try {
    const d = JSON.parse(store.get('settings'));
    if (d && typeof d === 'object') return { sound: d.sound !== false, vibe: d.vibe !== false };
  } catch (e) {}
  return { sound: true, vibe: true };
}
const settings = loadSettings();         // оба включены, пока игрок не выключит
const saveSettings = () => store.set('settings', JSON.stringify(settings));

/* ================= Звуки ================= */
// Звуки — маленькие готовые аудиофайлы из sounds.js. Всё тихое и короткое.
// Шаг по звукам: каждый следующий разбитый кубик в серии звучит чуть выше (то же «пиу», только быстрее)
const LADDER = [0, 2, 4, 5, 7];
const ladder = i => Math.pow(2, LADDER[Math.max(0, Math.min(i, LADDER.length - 1))] / 12);

const audio = {
  ctx: null, out: null, buf: {}, voices: 0, last: {}, names: null, pending: {},
  // какие звуки нужны странице (по умолчанию все); остальные не распаковываются
  use(list) { this.names = list; },
  // Телефон разрешает звук только после касания, поэтому запускаем при любом первом нажатии
  unlock(done) {
    if (!settings.sound) return;
    try {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        const a = this.ctx = new AC();
        const comp = a.createDynamicsCompressor();      // чтобы взрывы не оглушали
        this.out = a.createGain();
        this.out.gain.value = .45;
        this.out.connect(comp);
        comp.connect(a.destination);
      }
      this.load();
      if (this.ctx.state === 'running') { if (done) done(); return; }
      const p = this.ctx.resume();
      if (p && p.then) p.then(() => { if (done) done(); }, () => {});
    } catch (e) {}
  },
  // файлы распаковываются один раз
  load() {
    if (!window.SOUNDS || !this.ctx) return;
    const want = this.names || Object.keys(window.SOUNDS);
    for (const name of want) {
      if (this.buf[name] || this.pending[name] || !window.SOUNDS[name]) continue;
      this.pending[name] = true;
      try {
        const bin = atob(window.SOUNDS[name]), bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const ok = b => { this.buf[name] = b; };
        const p = this.ctx.decodeAudioData(bytes.buffer, ok, () => {});
        if (p && p.catch) p.catch(() => {});
      } catch (e) {}
    }
  },
  // можно ли сейчас играть звук: включён, контекст запущен, не чаще чем раз в gap секунд, голосов не слишком много
  can(key, gap) {
    const a = this.ctx;
    if (!settings.sound || !a || a.state !== 'running' || this.voices > 28) return false;
    if (a.currentTime - (this.last[key] === undefined ? -9 : this.last[key]) < gap) return false;
    this.last[key] = a.currentTime;
    return true;
  },
  // name — файл, vol — громкость, rate — скорость (выше — тоньше), delay — через сколько секунд
  play(name, vol, rate, delay) {
    const a = this.ctx, b = this.buf[name];
    if (!a || !b) return;
    try {
      const src = a.createBufferSource(), g = a.createGain();
      src.buffer = b;
      src.playbackRate.value = rate || 1;
      g.gain.value = vol;
      src.connect(g);
      g.connect(this.out);
      src.start(a.currentTime + (delay || 0) + .005);
      this.voices++;
      src.onended = () => { this.voices--; };
    } catch (e) {}
  }
};

// щелчок кнопки — один на всех
function uiClick() { if (audio.can('ui', .05)) audio.play('click', .4); }

/* ================= Вибрация ================= */
// сила вибрации: [миллисекунды, сила 1…255]. Слабая и короткая, как «тик»
const VIBE = { tick: [14, 55], pulse: [24, 105], big: [30, 165], over: [90, 120] };

const haptics = {
  last: {},
  buzz(ms, amp) {
    if (!settings.vibe) return;
    try {
      if (window.AndroidStore && AndroidStore.vibrate) AndroidStore.vibrate(ms, amp);   // в APK — с регулировкой силы
      else if (navigator.vibrate) navigator.vibrate(ms);
    } catch (e) {}
  },
  // delay — секунды: вибрация совпадает со взрывом на экране
  fire(key, gap, delay, fn) {
    if (!settings.vibe) return;
    const run = () => {
      const t = performance.now();
      if (t - (this.last[key] || -1e9) < gap) return;
      this.last[key] = t;
      fn();
    };
    if (delay > .01) setTimeout(run, delay * 1000); else run();
  },
  tick(delay) { this.fire('tick', 110, delay, () => this.buzz(...VIBE.tick)); },
  pulse(delay) { this.fire('pulse', 160, delay, () => this.buzz(...VIBE.pulse)); },
  big(delay) { this.fire('big', 200, delay, () => { this.buzz(...VIBE.big); setTimeout(() => this.buzz(...VIBE.big), 75); }); },
  cheer() { this.fire('cheer', 300, 0, () => [VIBE.pulse, VIBE.pulse, VIBE.big].forEach((v, i) => setTimeout(() => this.buzz(...v), i * 85))); },
  over() { this.fire('over', 500, 0, () => this.buzz(...VIBE.over)); },
  test() { this.buzz(...VIBE.pulse); }
};

// звук разрешается первым же касанием; когда приложение свёрнуто — тишина
['pointerup', 'touchend', 'click', 'keydown'].forEach(name => document.addEventListener(name, () => audio.unlock(), { capture: true, passive: true }));
document.addEventListener('visibilitychange', () => {
  try {
    const a = audio.ctx;
    if (a) { if (document.hidden) a.suspend(); else if (settings.sound) a.resume(); }
  } catch (e) {}
});
document.addEventListener('contextmenu', e => e.preventDefault());

/* ================= Окно настроек (одинаковое во всех играх) ================= */
// hooks: onOpen — окно открылось (игре пора встать на паузу), onClose — закрылось, onRender — переключатели перерисованы
const settingsHooks = {};

const settingsOpen = () => { const el = $('settings'); return !!el && !el.classList.contains('hidden'); };

function renderSettings() {
  if (!$('optSound')) return;
  $('optSound').setAttribute('aria-checked', String(settings.sound));
  $('optVibe').setAttribute('aria-checked', String(settings.vibe));
  if (settingsHooks.onRender) settingsHooks.onRender();
}

function openSettings() {
  if (settingsHooks.onOpen) settingsHooks.onOpen();
  renderSettings();
  const err = store.get('lastError');
  setText('errNote', err ? 'Последний сбой: ' + String(err).slice(0, 160) : '');
  $('errNote').classList.toggle('hidden', !err);
  $('settings').classList.remove('hidden');
}

function closeSettings() {
  $('settings').classList.add('hidden');
  store.set('lastError', '');
  if (settingsHooks.onClose) settingsHooks.onClose();
}

function mountSettings(hooks) {
  Object.assign(settingsHooks, hooks || {});
  if (!$('settings')) {
    const d = document.createElement('div');
    d.id = 'settings';
    d.className = 'overlay hidden';
    d.innerHTML =
      '<div class="dialog">' +
        '<h2>Настройки</h2>' +
        '<button class="opt" id="optSound" role="switch" aria-checked="true">' +
          '<span><b>Звуки</b><small>лёгкие звуки ударов и бонусов</small></span><i class="toggle"></i>' +
        '</button>' +
        '<button class="opt" id="optVibe" role="switch" aria-checked="true">' +
          '<span><b>Вибрация</b><small>слабая отдача при хороших попаданиях</small></span><i class="toggle"></i>' +
        '</button>' +
        '<p class="note hidden" id="errNote"></p>' +
        '<button class="primary" id="settingsDone">Готово</button>' +
      '</div>';
    document.body.append(d);
  }
  $('settingsDone').onclick = () => { uiClick(); closeSettings(); };
  $('settings').onclick = e => { if (e.target === e.currentTarget) closeSettings(); };
  $('optSound').onclick = () => {
    settings.sound = !settings.sound;
    saveSettings();
    renderSettings();
    if (settings.sound) audio.unlock(() => uiClick());
    else if (audio.ctx) { try { audio.ctx.suspend(); } catch (e) {} }
  };
  $('optVibe').onclick = () => {
    settings.vibe = !settings.vibe;
    saveSettings();
    renderSettings();
    if (settings.vibe) haptics.test();              // сразу даём почувствовать, какая она
  };
  renderSettings();
}

/* ================= Ошибки ================= */
// последняя ошибка сохраняется и показывается в настройках — по ней проще понять, что сломалось
window.addEventListener('error', e => {
  const m = String((e && e.message) || '');
  if (m.indexOf('ResizeObserver') === 0) return;
  try { store.set('lastError', (m + ' @' + (e.lineno || '?')).slice(0, 300)); } catch (x) {}
});
