// Host page /admin, in three parts:
//   Guest entry: open, replace or close it, and show the guest QR (in the page,
//   full screen for guests to scan, or as a PNG to print).
//   Raffle list: every horse by number of red threads. It saves the horses
//   that reach the threshold as a CSV file.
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
  data = list;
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

function render() {
  const min = minThreads();
  const ok = eligible(min);
  const rest = data.players.filter((p) => p.threads < min);
  const guests = ok.filter((p) => !p.holder).length;
  $('#summary').innerHTML =
    `共 <b>${data.players.length}</b> 匹馬，<b>${ok.length}</b> 匹達標` +
    (ok.length ? `<span>（持有御守 ${ok.length - guests}、訪客 ${guests}）</span>` : '');
  $('#updated').textContent = `名單時間 ${hms(new Date(data.at))}`;
  $('#dl').disabled = $('#copy').disabled = !ok.length;
  const row = (p) => `<li class="${p.threads >= min ? 'in' : 'out'}">
      <span class="a-code">#${esc(p.code)}</span>
      <span class="a-name">${esc(p.name)}</span>
      <span class="a-n"><b>${p.threads}</b> 條</span>
      <span class="a-sub">${p.holder ? '御守' : '訪客'} · 跟持有者 ${p.holderThreads} 條 · ${hm(new Date(p.joined))} 加入</span>
    </li>`;
  $('#rows').innerHTML =
    ok.map(row).join('') +
    (rest.length ? `<li class="a-divider">未達 ${min} 條（${rest.length} 匹）</li>${rest.map(row).join('')}` : '');
}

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
  const typed = prompt(`清空遊戲資料？\n會刪掉全部 ${n} 匹馬和所有紅線，不能復原。訪客 QR 會保留。\n確定的話，請輸入「${WIPE_WORD}」兩個字：`);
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
  await load(key);
  flash(`已清空：刪掉 ${n} 匹馬和所有紅線。訪客 QR 照常可以用。`);
}

// ---------- wiring ----------

$('#min').value = GOAL;
$('#keyForm').addEventListener('submit', (e) => {
  e.preventDefault();
  load($('#key').value.trim());
});
$('#min').addEventListener('input', () => data && render());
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
  if (e.key === 'Escape' && !$('#bigQR').hidden) showBig(false);
});
// The browser drops the wake lock when the page is hidden. Ask again on return.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && !$('#bigQR').hidden) showBig(true);
});

const saved = sessionStorage.getItem(KEY);
if (saved) load(saved);
else showForm();
