import './board.css';
import QRCode from 'qrcode';
import { createSwarm } from './particles.js';

import { LANG, langButton, t, wireLang } from './i18n.js';

const $ = (s) => document.querySelector(s);
// Static board text lives in board.html (Chinese); swap it when the language is English.
if (LANG === 'en') {
  document.title = 'Red Thread Board · Crypto Horse';
  document.querySelectorAll('[data-t]').forEach((el) => (el.innerHTML = t(el.dataset.t)));
}
$('#langSlot').outerHTML = langButton('pill dark');
wireLang();
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const known = new Set(); // edges already drawn, so only new ones animate
let lastV = -1;
let first = true;

const R = 380; // radius of the ring of dots, in SVG units
// The SVG viewBox is -vbHalf..vbHalf both ways. place() makes it bigger on a
// narrow screen, which draws the clock smaller and leaves room for the names.
let vbHalf = 500;
let shown = { sorted: [], pos: {}, byId: {} }; // the last render, for place() and the name card

let seats = []; // [{x, y, color}] in SVG units
let seatEdges = []; // [[i, j]] into seats
const web = $('.web');
const names = $('#names');
const canvas = document.createElement('canvas');
canvas.className = 'swarm';
web.appendChild(canvas);
const svgEl = $('#web');
// 3B particle horse: on each new thread, everyone's dots swarm into a horse.
const swarm = createSwarm(canvas, {
  trails: true,
  homes() {
    // SVG units -> canvas px (the square viewBox is scaled to fit, centred).
    const c = canvas.getBoundingClientRect(), r = svgEl.getBoundingClientRect();
    const k = Math.min(r.width, r.height) / (2 * vbHalf);
    const ox = r.left - c.left + r.width / 2, oy = r.top - c.top + r.height / 2;
    return seats.map((p) => ({ x: ox + p.x * k, y: oy + p.y * k, color: p.color }));
  },
  edges: () => seatEdges,
  onPhase(phase) {
    if (phase === 'start') {
      web.classList.add('swarming');
      setTimeout(() => web.classList.remove('swarming'), 4200); // fade back in as the dots fly home
    }
  },
});

// A tap on a name or a dot opens that person's card. A tap anywhere else on
// the clock replays the swarm, which is handy for demos.
web.addEventListener('click', (e) => {
  const id = e.target.closest('[data-id]')?.dataset.id;
  if (id) openWho(id);
  else swarm.play();
});
$('#rank').addEventListener('click', (e) => {
  const id = e.target.closest('[data-id]')?.dataset.id;
  if (id) openWho(id);
});

QRCode.toString(location.origin + '/', { type: 'svg', margin: 1, color: { dark: '#231f1cff', light: '#00000000' } }).then(
  (svg) => ($('#joinQR').innerHTML = svg)
);

function render({ players, edges }) {
  $('#nThreads').textContent = edges.length;
  $('#nHorses').textContent = players.length;

  // Players sit around a clock face, like the 12:12 scene in the invitation.
  const sorted = [...players].sort((a, b) => a.joined - b.joined);
  const max = Math.max(1, ...players.map((p) => p.n));
  const pos = {};
  sorted.forEach((p, i) => {
    const a = (i / Math.max(sorted.length, 1)) * Math.PI * 2 - Math.PI / 2;
    pos[p.id] = { x: Math.cos(a) * R, y: Math.sin(a) * R, a, r: 7 + (p.n / max) * 10 };
  });
  const byId = Object.fromEntries(players.map((p) => [p.id, p]));
  seats = sorted.map((p) => ({ x: pos[p.id].x, y: pos[p.id].y, color: p.color }));
  const seatIndex = Object.fromEntries(sorted.map((p, i) => [p.id, i]));
  seatEdges = edges.filter(([x, y]) => x in seatIndex && y in seatIndex).map(([x, y]) => [seatIndex[x], seatIndex[y]]);

  const ticks = Array.from({ length: 12 }, (_, i) => {
    const a = (i / 12) * Math.PI * 2;
    return `<line x1="${Math.cos(a) * 440}" y1="${Math.sin(a) * 440}" x2="${Math.cos(a) * 460}" y2="${Math.sin(a) * 460}" class="tick"/>`;
  }).join('');

  const fresh = [];
  const threads = edges
    .filter(([x, y]) => pos[x] && pos[y])
    .map(([x, y]) => {
      const k = x + y;
      const isNew = !known.has(k) && !first;
      known.add(k);
      if (isNew) fresh.push([x, y]);
      const A = pos[x], B = pos[y];
      const d = `M${A.x.toFixed(1)},${A.y.toFixed(1)} Q${((A.x + B.x) * 0.18).toFixed(1)},${((A.y + B.y) * 0.18).toFixed(1)} ${B.x.toFixed(1)},${B.y.toFixed(1)}`;
      return `<path d="${d}" class="thread${isNew ? ' new' : ''}" pathLength="1"/>`;
    })
    .join('');

  const isHot = (id) => fresh.some(([u, v]) => u === id || v === id);
  const nodes = sorted
    .map((p) => {
      const { x, y, r } = pos[p.id];
      return `<g class="node${isHot(p.id) ? ' hot' : ''}" data-id="${esc(p.id)}"><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(1)}" fill="${p.color}"/></g>`;
    })
    .join('');

  $('#web').innerHTML = `
    <circle r="460" class="rim"/><circle r="430" class="rim2"/>${ticks}
    <text y="-6" class="clock">${edges.length}</text><text y="34" class="clock-sub">${t('clockSub')}</text>
    ${threads}${nodes}`;
  // Names are HTML, not SVG text, so they can wrap and stay on screen (see place()).
  names.innerHTML = sorted
    .map((p) => `<button type="button" class="b-name${isHot(p.id) ? ' hot' : ''}" data-id="${esc(p.id)}"><span>${esc(p.name)}</span><b>${p.n}</b></button>`)
    .join('');
  shown = { sorted, pos, byId };
  place();

  $('#rank').innerHTML = [...players]
    .sort((a, b) => b.n - a.n || a.joined - b.joined)
    .slice(0, 10)
    .map((p) => `<li style="--c:${p.color}"><button type="button" data-id="${esc(p.id)}"><span>${esc(p.name)}</span><b>${p.n}</b></button></li>`)
    .join('');

  if (whoId) openWho(whoId); // keep an open card, with the new numbers

  if (fresh.length) {
    const [x, y] = fresh[fresh.length - 1];
    const f = $('#feed');
    f.textContent = t('feedTied', { a: byId[x]?.name, b: byId[y]?.name });
    f.classList.remove('on');
    void f.offsetWidth;
    f.classList.add('on');
    // Let the new thread draw itself first, then the swarm.
    setTimeout(() => swarm.play(), 1500);
  }
  first = false;
}

// Put each name just outside its dot, on the side that faces away from the centre.
// Names never leave the board: the clock shrinks to make room beside it (down to
// 45% of its normal size), and names wider than 30% of the board (24% when the
// board is crowded) wrap. On a crowded board, names in the top and bottom zones
// alternate between two rows. If names still cover each other, all names get
// smaller (down to MIN_FONT). People can pinch to zoom, or tap a name for its card.
const MIN_FONT = 9;
function place() {
  const { sorted } = shown;
  const els = [...names.children];
  const box = web.getBoundingClientRect(), r = svgEl.getBoundingClientRect();
  if (!r.width || !r.height || !els.length || els.length !== sorted.length) return;
  names.style.fontSize = '';
  let font = parseFloat(getComputedStyle(names).fontSize); // 16, 20 or 24px, from board.css
  for (;;) {
    names.style.fontSize = `${font}px`;
    const clashes = layout(els, box, r);
    const next = Math.max(MIN_FONT, Math.round(font * 0.88));
    if (!clashes || next === font) break;
    font = next;
  }
}

// One try at the current font size. Returns how many names cover a neighbour.
function layout(els, box, r) {
  const { sorted, pos } = shown;
  const W = box.width, H = r.height;
  const cx = r.left - box.left + r.width / 2, cy = r.top - box.top + r.height / 2;
  const side = Math.min(r.width, r.height);
  const k0 = side / 1000; // px per SVG unit at the normal size
  const GAP = 3, EDGE = 4; // px between dot and name; px kept free at the board's edge
  const crowded = sorted.length >= 10;
  const cap = W * (crowded ? 0.24 : 0.3); // a crowded clock needs the room more than long names do

  // 1. Each name's width on one line, and the height of one line.
  els.forEach((el) => el.classList.add('measure'));
  const wide = els.map((el) => el.getBoundingClientRect().width);
  const lineH = els[0].getBoundingClientRect().height;
  els.forEach((el) => el.classList.remove('measure'));
  // Every other name in the top and bottom zones moves out by a bit more than one line.
  const lift = sorted.map((p, i) => (crowded && i % 2 && Math.abs(Math.sin(pos[p.id].a)) > 0.6 ? lineH * 1.4 : 0));

  // 2. Clock size. A name sticks out past its anchor point by (0.5 + 0.5|cos a|) of its
  //    width sideways, and by (0.5 + 0.5|sin a|) of its height up or down.
  let k = k0;
  sorted.forEach((p, i) => {
    const { a, r: dot } = pos[p.id];
    const c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a));
    const reach = R + dot; // SVG units from the centre to the outer edge of the dot
    const out = GAP + lift[i];
    if (c > 0.01) k = Math.min(k, (W / 2 - EDGE - c * out - (0.5 + 0.5 * c) * Math.min(wide[i], cap)) / (c * reach));
    if (s > 0.01) k = Math.min(k, (H / 2 - EDGE - s * out - (0.5 + 0.5 * s) * lineH) / (s * reach));
  });
  k = Math.max(k, k0 * 0.45);
  vbHalf = side / (2 * k);
  svgEl.setAttribute('viewBox', `${-vbHalf} ${-vbHalf} ${2 * vbHalf} ${2 * vbHalf}`);

  // 3. Place the names. tx and ty shift each box so that its edge (or its middle, at
  //    the top, bottom and sides) touches the anchor point.
  sorted.forEach((p, i) => {
    const el = els[i];
    const { a, r: dot } = pos[p.id];
    const cos = Math.cos(a), sin = Math.sin(a);
    const d = (R + dot) * k + GAP + lift[i];
    const x = cx + cos * d, y = cy + sin * d;
    const tx = -0.5 * (1 - cos), ty = -0.5 * (1 - sin);
    // The widest box that still stays inside the board.
    const roomL = tx < 0 ? (x - EDGE) / -tx : Infinity;
    const roomR = tx > -1 ? (W - EDGE - x) / (1 + tx) : Infinity;
    el.style.maxWidth = `${Math.max(48, Math.min(roomL, roomR, cap))}px`;
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    el.style.transform = `translate(${tx * 100}%, ${ty * 100}%)`;
    el.style.textAlign = cos > 0.35 ? 'left' : cos < -0.35 ? 'right' : 'center';
  });

  // 4. Count clashes with the next three names around the ring (padding may touch).
  const rects = els.map((el) => el.getBoundingClientRect());
  const n = rects.length;
  let clashes = 0;
  for (let i = 0; i < n; i++) {
    for (let j = 1; j <= Math.min(3, n - 1); j++) {
      const A = rects[i], B = rects[(i + j) % n];
      const ox = Math.min(A.right, B.right) - Math.max(A.left, B.left);
      const oy = Math.min(A.bottom, B.bottom) - Math.max(A.top, B.top);
      if (ox > 4 && oy > 4) clashes++;
    }
  }
  return clashes;
}
addEventListener('resize', place);
document.fonts?.ready.then(place);

// ---------- name card: who this is and what they like to talk about ----------
// The card has no button to tie a thread. Threads still need the two people to
// meet and scan each other's QR on their phones.

const who = $('#who');
let whoId = null;
let whoFrom = null; // what had focus before the card opened, to give it back on close

function openWho(id) {
  const p = shown.byId[id];
  if (!p) return closeWho();
  if (!whoId) whoFrom = document.activeElement;
  whoId = id;
  const name = esc(p.name);
  who.innerHTML = `<div class="b-who-card" role="dialog" aria-modal="true" aria-labelledby="whoName" style="--c:${p.color}">
      <h2 id="whoName">${name}</h2>
      <p class="b-who-n">${t('whoThreads', { n: p.n })}</p>
      <p class="b-who-ask">${p.ask ? `${t('askThem', { name })}<b>${esc(p.ask)}</b>` : t('whoNoAsk', { name })}</p>
      <p class="b-who-hint">${t('whoHint', { name })}</p>
      <button type="button" class="btn b-who-close">${t('close')}</button>
    </div>`;
  const wasOpen = !who.hidden;
  who.hidden = false;
  fitWho();
  who.querySelector('.b-who-close').onclick = closeWho;
  if (!wasOpen) who.querySelector('.b-who-close').focus({ preventScroll: true });
}
// After a pinch-zoom, a card fixed to the screen can sit outside the part people
// see. Then the card layer covers just the visible part, scaled back to normal size.
function fitWho() {
  const v = window.visualViewport;
  if (who.hidden || !v) return;
  if (v.scale <= 1.01) return who.removeAttribute('style');
  Object.assign(who.style, {
    position: 'absolute',
    inset: 'auto',
    left: `${v.pageLeft}px`,
    top: `${v.pageTop}px`,
    width: `${v.width * v.scale}px`,
    height: `${v.height * v.scale}px`,
    transform: `scale(${1 / v.scale})`,
    transformOrigin: '0 0',
  });
}
window.visualViewport?.addEventListener('resize', fitWho);
window.visualViewport?.addEventListener('scroll', fitWho);
function closeWho() {
  if (!whoId) return;
  whoId = null;
  who.hidden = true;
  who.innerHTML = '';
  whoFrom?.focus?.({ preventScroll: true });
}
who.addEventListener('click', (e) => {
  if (e.target === who) closeWho(); // a tap outside the card
});
addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeWho();
});

async function tick() {
  try {
    const { b } = await (await fetch('/api/game?a=ver&id=board')).json();
    if (b !== lastV) {
      const data = await (await fetch('/api/game?a=board')).json();
      lastV = data.v;
      render(data);
    }
  } catch { /* keep trying */ }
  setTimeout(tick, 3000);
}
tick();
