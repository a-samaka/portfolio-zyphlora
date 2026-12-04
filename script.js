/* ==========================================================
   QUORVANE: the motion / interaction part of this project.
   (Plain browser APIs, no external library.)
   ========================================================== */
const root = document.documentElement;
const $ = (selector) => document.querySelector(selector);

/* Small helper: save/read settings safely (storage can be blocked) */
const save = (key, value) => { try { localStorage.setItem(key, value); } catch (e) {} };
const load = (key) => { try { return localStorage.getItem(key); } catch (e) { return null; } };

/* ---------- Scroll reveal + progress bar ---------- */
const revealObserver = new IntersectionObserver((entries) => {
  entries.forEach((entry) => { if (entry.isIntersecting) entry.target.classList.add('visible'); });
}, { threshold: 0.15 });
document.querySelectorAll('.reveal').forEach((el) => revealObserver.observe(el));

window.addEventListener('scroll', () => {
  const total = root.scrollHeight - window.innerHeight;
  $('#progress').style.width = (total > 0 ? (window.scrollY / total) * 100 : 0) + '%';
});

/* ---------- Switch sound (generated with Web Audio, no file needed) ---------- */
let audioCtx;
function playClick(goingDown) {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const now = audioCtx.currentTime;

    // 1) Sharp "click": a very short burst of filtered noise
    const length = Math.floor(audioCtx.sampleRate * 0.04);
    const buffer = audioCtx.createBuffer(1, length, audioCtx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length);
    const noise = audioCtx.createBufferSource();
    noise.buffer = buffer;
    const filter = audioCtx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = goingDown ? 1800 : 2600;   // slightly different tone up vs down
    const clickGain = audioCtx.createGain();
    clickGain.gain.value = 0.7;
    noise.connect(filter).connect(clickGain).connect(audioCtx.destination);
    noise.start(now);

    // 2) Low "thunk": a quick falling tone, like metal hitting the plate
    const osc = audioCtx.createOscillator();
    const thunkGain = audioCtx.createGain();
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(70, now + 0.08);
    thunkGain.gain.setValueAtTime(0.5, now);
    thunkGain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(thunkGain).connect(audioCtx.destination);
    osc.start(now); osc.stop(now + 0.1);
  } catch (e) { /* no audio support: ignore */ }
}

/* ---------- Dark / light brass switch ---------- */
const themeBtn = $('#theme-btn');
function setTheme(isDark) {
  document.body.classList.toggle('dark', isDark);
  themeBtn.setAttribute('aria-checked', String(isDark));   // CSS moves the lever from this
  save('theme', isDark ? 'dark' : 'light');
}
setTheme(load('theme') === 'dark');
themeBtn.addEventListener('click', () => {
  const goingDark = themeBtn.getAttribute('aria-checked') !== 'true';
  setTheme(goingDark);
  playClick(goingDark);
});

/* ---------- Menu + pop-ups ---------- */
const menu = $('#menu');
const menuBtn = $('#menu-btn');
function toggleMenu(open) {
  menu.hidden = !open;
  menuBtn.setAttribute('aria-expanded', String(open));
}
menuBtn.addEventListener('click', () => toggleMenu(menu.hidden));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') toggleMenu(false); });

// Buttons with data-open open the dialog with that id
document.querySelectorAll('[data-open]').forEach((btn) => {
  btn.addEventListener('click', () => {
    toggleMenu(false);
    document.getElementById(btn.dataset.open).showModal();
  });
});
// Links with data-close-menu (Projects) just close the menu
document.querySelectorAll('[data-close-menu]').forEach((link) => {
  link.addEventListener('click', () => toggleMenu(false));
});

/* ---------- Accent color picker ---------- */
$('#accent-input').addEventListener('input', (e) => root.style.setProperty('--accent', e.target.value));

/* ---------- Effect 1: spotlight that follows the mouse ---------- */
const hero = $('#hero');
hero.addEventListener('mousemove', (e) => {
  const box = hero.getBoundingClientRect();
  root.style.setProperty('--x', (e.clientX - box.left) + 'px');
  root.style.setProperty('--y', (e.clientY - box.top) + 'px');
});

/* ---------- Effect 2: 3D mesh that the mouse "presses" into ---------- */
const canvas = $('#mesh');
const ctx = canvas.getContext('2d');
const GAP = 44;        // distance between grid points (px)
const RADIUS = 170;    // how wide the "press" is
const DEPTH = 160;     // how deep the press goes
const FOCAL = 400;     // perspective strength
let cols, rows, depth, projX, projY;       // depth = current push of every point
const mouse = { x: -9999, y: -9999 };
let running = false;

function resizeMesh() {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = window.innerWidth * dpr;
  canvas.height = window.innerHeight * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  cols = Math.ceil(window.innerWidth / GAP) + 1;
  rows = Math.ceil(window.innerHeight / GAP) + 1;
  depth = new Float32Array(cols * rows);
  projX = new Float32Array(cols * rows);
  projY = new Float32Array(cols * rows);
}

function drawMesh() {
  if (!running) return;
  ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);

  // 1) Update every point: push it away from the viewer near the mouse, ease back elsewhere
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const k = j * cols + i;
      const bx = i * GAP, by = j * GAP;                       // resting position
      const dx = bx - mouse.x, dy = by - mouse.y;
      const target = DEPTH * Math.exp(-(dx * dx + dy * dy) / (RADIUS * RADIUS));
      depth[k] += (target - depth[k]) * 0.12;                 // smooth easing
      // Perspective: deeper points shrink toward the mouse (the vanishing point)
      const scale = FOCAL / (FOCAL + depth[k]);
      projX[k] = mouse.x + (bx - mouse.x) * scale;
      projY[k] = mouse.y + (by - mouse.y) * scale;
    }
  }

  // 2) Draw the lines. Deeper segments are brighter and thicker.
  const accent = getComputedStyle(root).getPropertyValue('--accent').trim() || '#2b4eff';
  ctx.strokeStyle = accent;
  const line = (a, b) => {
    const d = (depth[a] + depth[b]) / 2;
    ctx.globalAlpha = 0.15 + 0.7 * (d / DEPTH);
    ctx.lineWidth = 1 + d / 80;
    ctx.beginPath();
    ctx.moveTo(projX[a], projY[a]);
    ctx.lineTo(projX[b], projY[b]);
    ctx.stroke();
  };
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const k = j * cols + i;
      if (i < cols - 1) line(k, k + 1);       // horizontal line
      if (j < rows - 1) line(k, k + cols);    // vertical line
    }
  }
  requestAnimationFrame(drawMesh);
}

window.addEventListener('pointermove', (e) => { mouse.x = e.clientX; mouse.y = e.clientY; });
window.addEventListener('resize', () => { if (running) resizeMesh(); });

/* ---------- Switching between the two effects ---------- */
const fxSelect = $('#fx-select');
function setEffect(name) {
  document.body.dataset.fx = name;     // CSS shows/hides the right background
  fxSelect.value = name;
  save('fx', name);
  if (name === 'mesh' && !running) {
    running = true;
    resizeMesh();
    requestAnimationFrame(drawMesh);
  } else if (name !== 'mesh') {
    running = false;                   // stop drawing to save battery
  }
}
fxSelect.addEventListener('change', () => setEffect(fxSelect.value));
setEffect(load('fx') === 'mesh' ? 'mesh' : 'spotlight');
