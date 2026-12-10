// Host page /admin: the raffle list. It shows every horse by number of red
// threads and saves the horses that reach the threshold as a CSV file.
// The page only reads data. It cannot wipe anything.
// The admin key stays in sessionStorage, so it is gone when the tab closes.
import './style.css';
import './admin.css';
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

function flash(text, bad = false) {
  $('#msg').textContent = text;
  $('#msg').classList.toggle('bad', bad);
}

function showForm() {
  $('#list').hidden = true;
  $('#keyForm').hidden = false;
  $('#key').focus();
}

async function fetchList(key) {
  let r;
  try {
    r = await fetch('/api/game', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'export', key }),
    });
  } catch {
    throw new Error('連不上伺服器。請檢查網路，再試一次。');
  }
  const out = await r.json().catch(() => ({}));
  if (!r.ok) {
    const err = new Error(ERRORS[out.error] || `讀取失敗（${r.status}）。請稍後再試一次。`);
    err.status = r.status;
    throw err;
  }
  return out;
}

async function load(key) {
  flash('讀取中…');
  try {
    data = await fetchList(key);
  } catch (err) {
    if (err.status === 403) {
      sessionStorage.removeItem(KEY);
      data = null;
    }
    flash(err.message, true);
    if (!data) showForm(); // keep an old list on screen if only a refresh failed
    return;
  }
  sessionStorage.setItem(KEY, key);
  $('#keyForm').hidden = true;
  $('#list').hidden = false;
  render();
  flash('');
}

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
$('#logout').addEventListener('click', () => {
  sessionStorage.removeItem(KEY);
  data = null;
  $('#key').value = '';
  flash('');
  showForm();
});

const saved = sessionStorage.getItem(KEY);
if (saved) load(saved);
else showForm();
