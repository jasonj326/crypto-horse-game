// Host page /admin, in three parts:
//   Guest entry: open, replace or close it, and show the guest QR (in the page,
//   full screen for guests to scan, or as a PNG to print).
//   Raffle: every horse by number of red threads, a draw on a full-screen
//   wheel (1 to 3 winners, from the horses at or above a threshold), and the
//   list of those horses as a CSV file.
//   Wipe: delete every horse and thread before the event. The host must type
//   a word first, so a stray tap during the event cannot wipe the game.
// The admin key stays in sessionStorage, so it is gone when the tab closes.
import './style.css';
import './admin.css';
import QRCode from 'qrcode';
import { GOAL } from '../shared/proto.js';

const $ = (s) => document.querySelector(s);
const KEY = 'horse-admin-key';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const pad = (n) => String(n).padStart(2, '0');
const day = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const hms = (d) => `${hm(d)}:${pad(d.getSeconds())}`;

const ERRORS = {
  nope: '管理密碼不對。',
  'admin key not set': '伺服器還沒設定管理密碼。請在 Vercel 的環境變數加上 ADMIN_KEY，然後重新部署。',
};

let data = null; // the last list from the server: { goal, at, players }
let guestPng = ''; // the guest QR as a PNG data URL, made before the click

function flash(text, bad = false, where = '#msg') {
  $(where).textContent = text;
  $(where).classList.toggle('bad', bad);
}
const guestFlash = (text, bad = false) => flash(text, bad, '#guestMsg');

function showForm() {
  $('#guest').hidden = $('#list').hidden = true;
  $('#keyForm').hidden = false;
  $('#key').focus();
}

function logout(note = '') {
  sessionStorage.removeItem(KEY);
  data = null;
  $('#key').value = '';
  guestFlash('');
  flash(note, Boolean(note));
  showForm();
}

// Every host action is a POST that carries the admin key.
async function call(body) {
  let r;
  try {
    r = await fetch('/api/game', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error('連不上伺服器。請檢查網路，再試一次。');
  }
  const out = await r.json().catch(() => ({}));
  if (!r.ok) {
    const err = new Error(ERRORS[out.error] || `沒有成功（${r.status}）。請稍後再試一次。`);
    err.status = r.status;
    throw err;
  }
  return out;
}

async function load(key) {
  flash('讀取中…');
  let list;
  let guest;
  try {
    [list, guest] = await Promise.all([call({ action: 'export', key }), call({ action: 'guest', key })]);
  } catch (err) {
    if (err.status === 403) {
      sessionStorage.removeItem(KEY);
      data = null;
    }
    flash(err.message, true);
    if (!data) showForm(); // keep an old list on screen if only a refresh failed
    return;
  }
  setData(list);
  sessionStorage.setItem(KEY, key);
  $('#keyForm').hidden = true;
  $('#guest').hidden = $('#list').hidden = false;
  render();
  flash('');
  await showGuest(guest.code);
}

// ---------- guest entry ----------

const guestUrl = (code) => `${location.origin}/?guest=${encodeURIComponent(code)}`;

async function showGuest(code) {
  const open = Boolean(code);
  $('#guestState').innerHTML = open
    ? '<b>開放中</b>：沒有御守的人掃這個 QR，就能用訪客身分入場。'
    : '<b>關閉中</b>：現在沒有人能用訪客身分入場。';
  $('#guestOpen').hidden = open;
  for (const id of ['#guestQR', '#guestShow', '#guestPng', '#guestMore']) $(id).hidden = !open;
  $('#guestQR').innerHTML = $('#bigQR .a-big-qr').innerHTML = '';
  guestPng = '';
  if (!open) return showBig(false);
  const url = guestUrl(code);
  const svg = await QRCode.toString(url, { type: 'svg', margin: 2, errorCorrectionLevel: 'M' });
  $('#guestQR').innerHTML = $('#bigQR .a-big-qr').innerHTML = svg;
  guestPng = await QRCode.toDataURL(url, { width: 1200, margin: 4, errorCorrectionLevel: 'M' });
}

// op is 'new' or 'close'. `ask` is the question to confirm first, if any.
async function guestAction(op, done, ask = '') {
  if (ask && !confirm(ask)) return;
  guestFlash('處理中…');
  try {
    const out = await call({ action: 'guest', key: sessionStorage.getItem(KEY) || '', op });
    await showGuest(out.code);
    guestFlash(done);
  } catch (err) {
    if (err.status === 403) return logout(err.message);
    guestFlash(err.message, true);
  }
}

// Full screen, for guests to scan from the host's phone or a screen at the door.
// The wake lock keeps that screen from going dark while it shows the QR.
let wake = null;
async function showBig(on) {
  $('#bigQR').hidden = !on;
  wake?.release().catch(() => {});
  wake = null;
  if (!on) return;
  try {
    wake = (await navigator.wakeLock?.request('screen')) || null;
  } catch {
    wake = null; // not supported, or the browser said no: the QR still shows
  }
}

// Save on the click itself (the PNG is made beforehand), so phone browsers allow the download.
function saveGuestPng() {
  if (!guestPng) return;
  const now = new Date();
  const name = `crypto-horse-guest-qr-${day(now).replace(/-/g, '')}-${hm(now).replace(':', '')}.png`;
  const a = Object.assign(document.createElement('a'), { href: guestPng, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  guestFlash(`已下載 ${name}。有這張圖就能入場，請只在活動現場展示。`);
}

// ---------- raffle list ----------

const minThreads = () => {
  const n = Number.parseInt($('#min').value, 10);
  return Number.isFinite(n) && n >= 0 ? n : GOAL;
};
const eligible = (min) => data.players.filter((p) => p.threads >= min);

// A key for one horse. Horse numbers are random and can come back after a
// wipe, so the join time is part of the key.
const keyOf = (p) => `${p.code}|${p.joined}`;

function render() {
  const min = minThreads();
  const ok = eligible(min);
  const rest = data.players.filter((p) => p.threads < min);
  const guests = ok.filter((p) => !p.holder).length;
  const won = new Set(winners.map((w) => w.key));
  const left = pool(min).length;
  $('#summary').innerHTML =
    `共 <b>${data.players.length}</b> 匹馬，<b>${ok.length}</b> 匹達標` +
    (ok.length ? `<span>（持有御守 ${ok.length - guests}、訪客 ${guests}）</span>` : '') +
    (ok.length > left ? `<span>其中 ${ok.length - left} 匹已經抽中過，這次不會再被抽到。</span>` : '');
  $('#updated').textContent = `名單時間 ${hms(new Date(data.at))}`;
  $('#dl').disabled = $('#copy').disabled = !ok.length;
  $('#draw').disabled = !left;
  $('#draw').textContent = left ? `開始抽獎（轉盤上 ${left} 人）` : '沒有可以抽的人';
  document.querySelectorAll('#minChips [data-min]').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.min) === min)));
  const row = (p) => `<li class="${p.threads >= min ? 'in' : 'out'}">
      <span class="a-code">#${esc(p.code)}</span>
      <span class="a-name">${esc(p.name)}</span>
      <span class="a-n"><b>${p.threads}</b> 條</span>
      <span class="a-sub">${won.has(keyOf(p)) ? '<em>已抽中</em> · ' : ''}${p.holder ? '御守' : '訪客'} · 跟持有者 ${p.holderThreads} 條 · ${hm(new Date(p.joined))} 加入</span>
    </li>`;
  $('#rows').innerHTML =
    ok.map(row).join('') +
    (rest.length ? `<li class="a-divider">未達 ${min} 條（${rest.length} 匹）</li>${rest.map(row).join('')}` : '');
  renderWinners();
}

// ---------- raffle draw ----------
// Every horse at or above the threshold gets one slice and the same chance.
// Winners stay in this browser (localStorage), so a later draw skips them, even
// after a reload. 清除抽獎紀錄 and the wipe clear that record.

const WINNERS = 'horse-admin-winners';
let winners = (() => {
  try {
    return JSON.parse(localStorage.getItem(WINNERS)) || [];
  } catch {
    return [];
  }
})(); // [{ key, code, name, threads, min, at }]
function keepWinners() {
  try {
    localStorage.setItem(WINNERS, JSON.stringify(winners));
  } catch { /* private mode: the record lasts until the page closes */ }
}
let drawCount = 1;
const drawFlash = (text, bad = false) => flash(text, bad, '#drawMsg');

// Set a new list from the server. The winners record drops horses that are no
// longer in the game (after a wipe from another device, for example).
function setData(list) {
  data = list;
  const here = new Set(data.players.map(keyOf));
  const kept = winners.filter((w) => here.has(w.key));
  if (kept.length !== winners.length) {
    winners = kept;
    keepWinners();
  }
}

// Who can still win: at or above the threshold, not drawn before, not skipped in this draw.
function pool(min, skip = new Set()) {
  const won = new Set(winners.map((w) => w.key));
  return eligible(min).filter((p) => !won.has(keyOf(p)) && !skip.has(keyOf(p)));
}

// A fair whole number from 0 to n - 1, from the browser's crypto random source.
function randomInt(n) {
  const limit = Math.floor(2 ** 32 / n) * n; // drop the top values that would favour small numbers
  const r = new Uint32Array(1);
  do crypto.getRandomValues(r);
  while (r[0] >= limit);
  return r[0] % n;
}
function shuffle(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function renderWinners() {
  $('#winners').hidden = !winners.length;
  $('#winnerList').innerHTML = winners
    .map((w) => `<li><b>#${esc(w.code)} ${esc(w.name)}</b><span>${hm(new Date(w.at))} 抽中 · 門檻 ${w.min} 條 · 當時 ${w.threads} 條</span></li>`)
    .join('');
}

function clearWinners() {
  if (!confirm('清除抽獎紀錄？\n清掉之後，抽中過的人可以再被抽到。')) return;
  winners = [];
  keepWinners();
  if (data) render();
  drawFlash('已清除抽獎紀錄。');
}

let draw = null; // the draw on screen: { min, count, order, skip, picked, last, spinning, at }
let turn = 0; // how far the wheel has turned in total, in degrees
const rot = $('#wheelRot');

let fetching = false; // a second tap while the list loads does nothing
async function startDraw() {
  if (fetching) return;
  const key = sessionStorage.getItem(KEY) || '';
  drawFlash('更新名單中…');
  fetching = true;
  try {
    setData(await call({ action: 'export', key })); // draw from the newest thread counts
  } catch (err) {
    if (err.status === 403) return logout(err.message);
    return drawFlash(err.message, true);
  } finally {
    fetching = false;
  }
  render();
  const min = minThreads();
  const order = shuffle(pool(min)); // only the order of the slices; the odds stay equal
  if (!order.length) return drawFlash(`沒有可以抽的人：沒有人達到 ${min} 條，或是達標的人都抽過了。`, true);
  drawFlash('');
  draw = { min, count: drawCount, order, skip: new Set(), picked: [], last: null, spinning: false, at: data.at };
  $('#wheel').hidden = false;
  $('main').inert = true; // keep Tab and screen readers inside the wheel
  stayAwake(true);
  drawWheel();
  showWheel();
  $('#wheelGo').focus();
}

// The names still on the wheel, in wheel order.
function onWheel() {
  const left = new Set(pool(draw.min, draw.skip).map(keyOf));
  return draw.order.filter((p) => left.has(keyOf(p)));
}

const SLICE = ['#c8312a', '#2f4a7a', '#3f7a5c', '#7a3f6b', '#2a7a7a', '#9f2219', '#231f1c'];
// Width of a name in em: a CJK character counts as 1, other characters as about half.
const wide = (ch) => (/[\u2e80-\u9fff\uac00-\ud7af\uff00-\uffef]/.test(ch) ? 1 : 0.56);
const emWidth = (name) => [...name].reduce((w, ch) => w + wide(ch), 0);
function cut(name, room) {
  let w = 0;
  let out = '';
  for (const ch of name) {
    w += wide(ch);
    if (w > room - 0.6) return `${out}…`;
    out += ch;
  }
  return out;
}
// Slices start at the pointer (12 o'clock) and go clockwise.
function drawWheel() {
  const names = onWheel();
  const n = names.length;
  const R = 500;
  const step = 360 / Math.max(n, 1);
  const font = n <= 4 ? 66 : n <= 8 ? 52 : n <= 14 ? 40 : n <= 24 ? 30 : n <= 40 ? 21 : 16; // the slice width sets this
  const ROOM = R * 0.9 - 110; // room for a name between the hub and the rim
  const xy = (deg) => {
    const a = (deg * Math.PI) / 180;
    return `${(Math.sin(a) * R).toFixed(1)},${(-Math.cos(a) * R).toFixed(1)}`;
  };
  // The last slice must not repeat the first slice's colour.
  const color = (i) => SLICE[(n > 1 && i === n - 1 && i % SLICE.length === 0 ? 1 : i) % SLICE.length];
  const slices = names.map((p, i) =>
    n === 1
      ? `<circle r="${R}" fill="${color(i)}"/>`
      : `<path d="M0,0 L${xy(i * step)} A${R},${R} 0 ${step > 180 ? 1 : 0} 1 ${xy((i + 1) * step)} Z" fill="${color(i)}"/>`,
  );
  const labels = names.map((p, i) => {
    const w = emWidth(p.name);
    const size = Math.max(16, font * 0.5, Math.min(font, ROOM / w)); // smaller letters first, cut only when that is not enough
    const text = w * size > ROOM ? cut(p.name, ROOM / size) : p.name;
    return `<g transform="rotate(${((i + 0.5) * step).toFixed(2)})"><text x="${R * 0.9}" dy="0.35em" transform="rotate(-90)" text-anchor="end" font-size="${size.toFixed(1)}">${esc(text)}</text></g>`;
  });
  rot.innerHTML = `<svg viewBox="-520 -520 1040 1040" aria-hidden="true"><g class="a-wheel-slices">${slices.join('')}</g><g class="a-wheel-names">${labels.join('')}</g><circle r="${R}" class="a-wheel-rim"/></svg>`;
  return names;
}

function spin() {
  if (!draw || draw.spinning) return;
  const names = drawWheel();
  draw.last = null;
  if (!names.length) return showWheel();
  const n = names.length;
  const step = 360 / n;
  const win = randomInt(n); // the winner is chosen here; the spin only shows the result
  const stop = win * step + step * (0.2 + 0.6 * Math.random()); // where in the slice the pointer stops
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ms = calm ? 1200 : 5600;
  turn += 360 * (calm ? 1 : 6 + randomInt(3)) + ((((-stop - turn) % 360) + 360) % 360);
  draw.spinning = true;
  showWheel();
  rot.style.transition = `transform ${ms}ms cubic-bezier(0.12, 0.8, 0.1, 1)`;
  rot.style.transform = `rotate(${turn}deg)`;
  let landed = false;
  const onEnd = (e) => {
    if (e.target === rot && e.propertyName === 'transform') land();
  };
  const land = () => {
    if (landed) return;
    landed = true;
    rot.removeEventListener('transitionend', onEnd);
    const p = names[win];
    const rec = { key: keyOf(p), code: p.code, name: p.name, threads: p.threads, min: draw.min, at: Date.now() };
    winners.push(rec);
    keepWinners();
    draw.picked.push(rec);
    draw.last = rec;
    draw.spinning = false;
    const slice = rot.querySelector('.a-wheel-slices').children[win];
    slice.classList.add('win');
    slice.parentNode.append(slice); // on top, so its outline shows in full
    rot.querySelector('.a-wheel-names').children[win].classList.add('win');
    rot.querySelector('svg').classList.add('landed'); // dims the other slices
    render();
    showWheel();
    $('#wheelGo').focus();
  };
  rot.addEventListener('transitionend', onEnd);
  setTimeout(land, ms + 400); // in case transitionend never comes (for example, a hidden tab)
}

function showWheel() {
  const d = draw;
  const left = onWheel().length;
  const done = d.picked.length >= d.count || !left;
  $('#wheelTitle').textContent = d.count > 1 ? `紅線馬抽獎 · 抽 ${d.count} 位` : '紅線馬抽獎';
  let html;
  if (d.spinning) html = `<p>第 ${d.picked.length + 1} 位，轉動中…</p>`;
  else if (d.last) html = `<p>恭喜！第 ${d.picked.length} 位得獎者</p><b>#${esc(d.last.code)} ${esc(d.last.name)}</b>`;
  else html = `<p>轉盤上有 <strong>${left}</strong> 位達標的人</p>`;
  if (!d.spinning && d.picked.length > 1) {
    html += `<p class="a-wheel-picked">${d.picked.map((w, i) => `<span>第 ${i + 1} 位 #${esc(w.code)} ${esc(w.name)}</span>`).join('')}</p>`;
  }
  if (!d.spinning && d.picked.length < d.count && !left) html += '<p class="a-wheel-picked">達標的人都抽過了。</p>';
  $('#wheelResult').innerHTML = html;
  const go = $('#wheelGo');
  go.disabled = d.spinning;
  go.dataset.done = done ? '1' : '';
  go.textContent = done ? '完成' : d.picked.length ? `抽第 ${d.picked.length + 1} 位` : '轉！';
  $('#wheelDone').disabled = d.spinning;
  $('#wheelSkip').hidden = d.spinning || !d.last;
  $('#wheelMeta').textContent = `門檻 ${d.min} 條紅線以上 · 每人機會相同 · 名單時間 ${hms(new Date(d.at))}`;
}

// The winner is not here: take them off the record and the wheel, and draw this place again.
function skipLast() {
  const d = draw;
  if (!d?.last || d.spinning) return;
  winners = winners.filter((w) => w !== d.last);
  keepWinners();
  d.picked = d.picked.filter((w) => w !== d.last);
  d.skip.add(d.last.key);
  d.last = null;
  render();
  spin();
}

function closeWheel() {
  if (!draw || draw.spinning) return;
  $('#wheel').hidden = true;
  $('main').inert = false;
  stayAwake(false);
  draw = null;
  if (data) render();
  $('#draw').focus();
}

// Keep the screen on while the wheel shows, as for the full-screen QR.
let wheelWake = null;
async function stayAwake(on) {
  wheelWake?.release().catch(() => {});
  wheelWake = null;
  if (!on) return;
  try {
    wheelWake = (await navigator.wakeLock?.request('screen')) || null;
  } catch {
    wheelWake = null;
  }
}

const markCount = () =>
  document.querySelectorAll('#countChips [data-count]').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.count) === drawCount)));

// ---------- CSV ----------

const HEAD = ['馬號', '名字', '紅線數', '跟御守持有者的紅線數', '身分', '加入時間'];

// Spreadsheet apps run a cell that starts with = + - @ as a formula. Names
// come from players, so such a cell gets a leading ' to stay plain text.
function cell(v) {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function toCsv(players) {
  const lines = players.map((p) => {
    const joined = new Date(p.joined);
    return [p.code, p.name, p.threads, p.holderThreads, p.holder ? '御守' : '訪客', `${day(joined)} ${hm(joined)}`];
  });
  // The BOM tells Excel that the file is UTF-8, so Chinese names show correctly.
  return '﻿' + [HEAD, ...lines].map((l) => l.map(cell).join(',')).join('\r\n') + '\r\n';
}

// Save on the click itself (no fetch first), so phone browsers allow the download.
function save(players, label) {
  const at = new Date(data.at);
  const name = `crypto-horse-${label}-${day(at).replace(/-/g, '')}-${hm(at).replace(':', '')}.csv`;
  const url = URL.createObjectURL(new Blob([toCsv(players)], { type: 'text/csv;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  flash(`已下載 ${name}（${players.length} 匹馬，名單時間 ${hms(at)}）`);
}

async function copyList() {
  const list = eligible(minThreads());
  try {
    await navigator.clipboard.writeText(list.map((p) => `#${p.code} ${p.name}`).join('\n'));
    flash(`已複製 ${list.length} 匹馬，一行一匹（馬號和名字）。`);
  } catch {
    flash('這個瀏覽器不讓網頁複製，請改用下載。', true);
  }
}

// ---------- wipe (once, before the event) ----------

const WIPE_WORD = '清空';

// The server keeps the guest code through a wipe, so a guest QR on show still works.
async function wipe() {
  const n = data ? data.players.length : 0;
  const typed = prompt(`清空遊戲資料？\n會刪掉全部 ${n} 匹馬和所有紅線，不能復原。抽獎紀錄也會清掉。訪客 QR 會保留。\n確定的話，請輸入「${WIPE_WORD}」兩個字：`);
  if (typed === null) return; // the host tapped Cancel
  if (typed.trim() !== WIPE_WORD) return flash(`沒有清空：要輸入「${WIPE_WORD}」兩個字才會執行。`, true);
  const key = sessionStorage.getItem(KEY) || '';
  flash('清空中…');
  try {
    await call({ action: 'reset', key });
  } catch (err) {
    if (err.status === 403) return logout(err.message);
    return flash(err.message, true);
  }
  winners = []; // the record names horses that no longer exist
  keepWinners();
  await load(key);
  flash(`已清空：刪掉 ${n} 匹馬和所有紅線，抽獎紀錄也清掉了。訪客 QR 照常可以用。`);
}

// ---------- wiring ----------

$('#min').value = GOAL;
$('#keyForm').addEventListener('submit', (e) => {
  e.preventDefault();
  load($('#key').value.trim());
});
$('#min').addEventListener('input', () => data && render());
$('#minChips').addEventListener('click', (e) => {
  const b = e.target.closest('[data-min]');
  if (!b) return;
  $('#min').value = b.dataset.min;
  if (data) render();
});
$('#countChips').addEventListener('click', (e) => {
  const b = e.target.closest('[data-count]');
  if (!b) return;
  drawCount = Number(b.dataset.count);
  markCount();
});
$('#draw').addEventListener('click', startDraw);
$('#winnersClear').addEventListener('click', clearWinners);
$('#wheelGo').addEventListener('click', () => ($('#wheelGo').dataset.done ? closeWheel() : spin()));
$('#wheelDone').addEventListener('click', closeWheel);
$('#wheelSkip').addEventListener('click', skipLast);
$('#refresh').addEventListener('click', () => load(sessionStorage.getItem(KEY) || ''));
$('#dl').addEventListener('click', () => {
  const min = minThreads();
  save(eligible(min), `${min}plus`);
});
$('#dlAll').addEventListener('click', () => save(data.players, 'all'));
$('#copy').addEventListener('click', copyList);
$('#logout').addEventListener('click', () => logout());
$('#wipe').addEventListener('click', wipe);

$('#guestOpen').addEventListener('click', () => guestAction('new', '已開放訪客入場。'));
$('#guestNew').addEventListener('click', () =>
  guestAction('new', '已換成新的 QR，舊的 QR 不能再用了。', '換一組新的 QR？\n舊的 QR（包括已經印出來的）會立刻失效。已經入場的訪客不受影響。'),
);
$('#guestClose').addEventListener('click', () =>
  guestAction('close', '已關閉訪客入場。', '關閉訪客入場？\n訪客 QR 會立刻失效。已經入場的訪客不受影響。'),
);
$('#guestPng').addEventListener('click', saveGuestPng);
$('#guestShow').addEventListener('click', () => showBig(true));
$('#bigQR').addEventListener('click', () => showBig(false));
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (!$('#bigQR').hidden) showBig(false);
  if (!$('#wheel').hidden) closeWheel(); // does nothing while the wheel turns
});
// The browser drops the wake lock when the page is hidden. Ask again on return.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  if (!$('#bigQR').hidden) showBig(true);
  if (!$('#wheel').hidden) stayAwake(true);
});

const saved = sessionStorage.getItem(KEY);
if (saved) load(saved);
else showForm();
