import './style.css';
import QRCode from 'qrcode';
import { COLORS, COLOR_NAMES, GOAL, b64u, fixColor, idFromPub, msg, newKeys, sign, verify } from '../shared/proto.js';
import { shortAddr } from '../shared/pif12.js';
import { horseSVG, setupUnravel, stageOf } from './horse.js';
import { holdButton, holdToTie } from './hold.js';
import { questionFor } from './questions.js';
import { langButton, questionLines, stageNext, stageTitle, t, timeLocale, wireLang } from './i18n.js';

// ---------- tiny helpers ----------
const $ = (s, r = document) => r.querySelector(s);
const app = $('#app');
const layer = $('#layer');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const LS = {
  get(k, d) {
    try { return JSON.parse(localStorage.getItem('horse.' + k)) ?? d; } catch { return d; }
  },
  set(k, v) {
    try { localStorage.setItem('horse.' + k, JSON.stringify(v)); } catch { /* private mode */ }
  },
};
const api = {
  async get(params) {
    const r = await fetch('/api/game?' + new URLSearchParams(params));
    const j = await r.json();
    if (!r.ok) throw Object.assign(new Error(j.error || r.status), { status: r.status });
    return j;
  },
  async post(body) {
    const r = await fetch('/api/game', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json();
    if (!r.ok) throw Object.assign(new Error(j.error || r.status), { status: r.status });
    return j;
  },
};
let toastTimer;
function toast(text) {
  const t = $('#toast');
  t.textContent = text;
  t.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('on'), 2600);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hhmm = (ts) => new Date(ts).toLocaleTimeString(timeLocale, { hour: '2-digit', minute: '2-digit', hour12: false });
const meetUrl = (id) => `${location.origin}/?m=${encodeURIComponent(id)}`;
const parseScan = (text) => {
  try {
    const u = new URL(text);
    return u.searchParams.get('m');
  } catch {
    return /^[\w-]{12}$/.test(text.trim()) ? text.trim() : null;
  }
};

// ---------- state ----------
let me = LS.get('me', null); // { id, pub, jwk, name, ask, color } — private key never leaves the phone
if (me && !COLORS.includes(me.color)) me.color = fixColor(me.color); // palette changed since sign-up
let state = null; // latest server view of me
let seen = new Set(LS.get('seen', []));
let lastVer = -1;
let waitingFor = null; // id we sent a request to and are waiting on
let sheet = null; // which sheet is open
let busy = false; // celebration on screen
const queue = [];
const dismissed = new Set();
let pollTimer;
let signingIn = false; // a sign-in screen is up: polling must not redraw the home screen

// Opened from someone's QR with the phone camera: ?m=<their id>
const params = new URLSearchParams(location.search);
const deepMeet = params.get('m');
if (deepMeet) LS.set('pendingMeet', deepMeet);
// The host's guest link: ?guest=<code>. Lets this phone play without a wallet.
if (params.get('guest')) LS.set('guest', params.get('guest'));
// Language picked on the claim page: keep it after we clean the address bar.
if (/^(zh|en)$/.test(params.get('lang') || '')) {
  try { localStorage.setItem('horse.lang', params.get('lang')); } catch { /* private mode */ }
}
// From the claim page: #pass=<base64url JSON {a, m, s}>, signed by the wallet that just claimed.
let pass = null;
const passHash = location.hash.match(/^#pass=([\w-]+)$/);
if (passHash) {
  try { pass = JSON.parse(new TextDecoder().decode(b64u.dec(passHash[1]))); } catch { pass = null; }
}
// Back from LINE or Google sign-in: Privy reads its code from the address bar,
// so leave the address alone and finish the sign-in at boot.
const oauthReturn = [...params.keys()].some((k) => k.startsWith('privy_oauth_'));
// Keep codes and passes out of the address bar and the browser history.
if (!oauthReturn && (location.search || location.hash)) history.replaceState(null, '', location.pathname);

// ---------- screens ----------
function renderIntro(note = '') {
  signingIn = false;
  const guest = LS.get('guest', null);
  app.innerHTML = `
  <section class="intro">
    <article class="invite enter">
      <i class="dot tl"></i><i class="dot tr"></i><i class="dot bl"></i><i class="dot br"></i>
      <p class="eyebrow">${t('eyebrowIntro')}</p>
      <h1>紅線馬</h1>
      <p class="latin">Crypto Horse · a red-thread icebreaker</p>
      <svg class="rule" viewBox="0 0 300 12" preserveAspectRatio="none"><path d="M0,6 C60,6 90,6 150,6 S260,6 300,6" pathLength="1"/></svg>
      <div class="intro-horse">${horseSVG([], { uid: 'intro' })}</div>
      <p class="quote">${t('quote')}</p>
      <p class="sub">${t('introSub')}</p>
      ${t('introSubEn')}
    </article>
    ${note ? `<p class="note warn">${esc(note)}</p>` : ''}
    <button class="btn primary big" id="start">${t('signIn')}</button>
    <p class="fine gate-note">${t('signInNote')}</p>
    ${guest ? `<button class="btn" id="guest">${t('guestEnter')}</button>` : ''}
    ${LS.get('pendingMeet') ? `<p class="note">${t('invited')}</p>` : ''}
  </section>`;
  $('#start').onclick = () => signInWithWallet();
  $('#guest')?.addEventListener('click', enterAsGuest);
}

// ---------- sign-in ----------
// Who may play: a wallet that holds the PIF12 Year of the Horse SBT (the
// omamori), or a phone that opened the host's guest link. The wallet signs
// once; after that this phone's own game key signs every thread, as before.
const ERRORS = {
  'no-sbt': 'noSbtTitle', 'pass used': 'passUsed', 'pass expired': 'passExpired', 'chain busy': 'chainBusy',
  'sign-in did not load': 'privyDown', 'no wallet': 'noWallet', 'wallet required': 'walletRequired',
  'sign in first': 'signInAgain', 'wallet already has a horse': 'walletHasHorse',
  'guest closed': 'guestClosed', 'guest code old': 'guestOld',
};
const errText = (err) => (ERRORS[err.message] ? t(ERRORS[err.message]) : err.message);

function renderBusy(html) {
  app.innerHTML = `<p class="loading">${html}</p>`;
}

async function login(cred, key) {
  const ts = Date.now();
  const sig = await sign(key.jwk, msg('login', key.id, ts));
  return api.post({ action: 'login', pub: key.pub, ts, sig, ...cred });
}

// The server said yes: open my horse, or ask for a name tag first.
async function enter(r, key) {
  signingIn = false;
  if (!r.me) return renderOnboard(key, r.holder);
  const moved = !me || me.id !== r.me.id; // a horse that came over from another phone
  me = { id: r.me.id, pub: key.pub, jwk: key.jwk, name: r.me.name, ask: r.me.ask, color: fixColor(r.me.color), holder: r.me.holder };
  LS.set('me', me);
  await loadState(true, moved);
  schedule();
  toast(moved ? t('welcomeBack') : t('sbtOk'));
  meetPending();
}

// Leave a sign-in screen: back to my horse if I have one, else to the start.
function backOut(note = '') {
  signingIn = false;
  if (!me) return renderIntro(note);
  if (note) toast(note);
  if (state) return renderHome();
  loadState().then(() => schedule(), () => renderBusy(t('offline')));
}

// `key` is passed when a guest keeps their horse; otherwise a fresh key.
async function signInWithWallet(key) {
  signingIn = true;
  key ||= await newKeys();
  renderBusy(t('opening'));
  let proof;
  try {
    proof = await (await import('./privy.js')).walletProof(key.id);
  } catch (err) {
    return backOut(err.cancelled ? '' : t('loginFail') + errText(err));
  }
  renderBusy(t('checkingSbt'));
  try {
    await enter(await login({ wallet: proof }, key), key);
  } catch (err) {
    if (err.message === 'no-sbt') return renderNoSbt(proof.address, key);
    backOut(t('loginFail') + errText(err));
  }
}

// From the claim page. The mint may still be on its way to the chain, so keep
// trying for a few minutes (the pass is only used up once it works).
async function signInWithPass(p, key) {
  signingIn = true;
  key ||= await newKeys();
  renderBusy(t('checkingSbt'));
  const until = Date.now() + 3 * 60 * 1000;
  for (;;) {
    try {
      return await enter(await login({ pass: p }, key), key);
    } catch (err) {
      const waiting = err.message === 'no-sbt' || err.message === 'chain busy';
      if (waiting && Date.now() < until) {
        renderBusy(t('passMinting'));
        await sleep(6000);
        continue;
      }
      if (err.message === 'no-sbt') return renderNoSbt(p.a, key);
      return backOut(errText(err));
    }
  }
}

async function enterAsGuest() {
  signingIn = true;
  const key = await newKeys();
  renderBusy(t('loading'));
  try {
    await enter(await login({ guest: LS.get('guest', '') }, key), key);
  } catch (err) {
    // The host replaced or closed the guest QR: forget the old code, so the
    // guest button goes away, and say what to do next.
    if (err.message === 'guest code old' || err.message === 'guest closed') {
      LS.set('guest', null);
      return backOut(errText(err));
    }
    backOut(t('loginFail') + errText(err));
  }
}

function renderNoSbt(address, key) {
  signingIn = true;
  app.innerHTML = `
  <section class="onboard enter">
    <article class="paper gate">
      <p class="eyebrow">PIF12 · ${t('omamori')}</p>
      <h2 class="serif">${t('noSbtTitle')}</h2>
      <p class="lead">${t('noSbtBody', { addr: `<code>${esc(shortAddr(address))}</code>` })}</p>
      <button class="btn primary big" id="again">${t('checkAgain')}</button>
      <button class="btn" id="other">${t('otherAccount')}</button>
      ${me ? `<button class="btn ghost" id="back">${t('backToHorse')}</button>` : ''}
      <p class="fine">${t('noSbtHelp')}</p>
    </article>
  </section>`;
  $('#again').onclick = () => signInWithWallet(key);
  $('#other').onclick = async () => {
    renderBusy(t('opening'));
    try {
      await (await import('./privy.js')).walletLogout();
    } catch { /* sign in again anyway */ }
    signInWithWallet(key);
  };
  $('#back')?.addEventListener('click', () => backOut());
}

// This phone no longer holds the horse: the host reset the game, or the same
// wallet signed in on another phone.
function signedOut(note = '') {
  me = null;
  state = null;
  LS.set('me', null);
  clearTimeout(pollTimer);
  closeSheet();
  renderIntro(note);
}

function switchAccount() {
  if (!confirm(t('switchConfirm'))) return;
  signedOut();
  import('./privy.js').then((m) => m.walletLogout()).catch(() => {});
}

// A guest who got an omamori: sign in with the same game key, so the horse stays.
async function upgradeGuest() {
  signInWithWallet({ id: await idFromPub(me.pub), pub: me.pub, jwk: me.jwk });
}

function meetPending() {
  if (!me) return; // keep it for after sign-in
  const pending = LS.get('pendingMeet');
  if (pending) {
    LS.set('pendingMeet', null);
    sendRequest(pending);
  }
}

function renderOnboard(key, holder) {
  signingIn = false;
  let color = COLORS[Math.floor(Math.random() * COLORS.length)];
  app.innerHTML = `
  <section class="onboard enter">
    <article class="paper">
      <p class="eyebrow">${holder ? t('sbtOk') : t('guestTag')}</p>
      <h2 class="serif">${t('nameTag')}</h2>
      <form id="f">
        <label>${t('name')}
          <input name="name" maxlength="20" required autocomplete="nickname" placeholder="${t('namePh')}" />
        </label>
        <label>${t('ask')}
          <input name="ask" maxlength="40" placeholder="${t('askPh')}" />
        </label>
        <fieldset>
          <legend>${t('colour')}</legend>
          <div class="swatches">
            ${COLORS.map((c, i) => `<button type="button" class="sw${c === color ? ' on' : ''}" data-c="${c}" style="--c:${c}" aria-label="${COLOR_NAMES[i]}"></button>`).join('')}
          </div>
        </fieldset>
        <button class="btn primary big" type="submit">${t('makeKey')}</button>
        <p class="fine">${holder ? t('keyFine') : t('keyFineGuest')}</p>
      </form>
    </article>
  </section>`;
  app.querySelectorAll('.sw').forEach((b) => {
    b.onclick = () => {
      color = b.dataset.c;
      app.querySelectorAll('.sw').forEach((x) => x.classList.toggle('on', x === b));
    };
  });
  $('#f').onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const btn = e.target.querySelector('[type=submit]');
    btn.disabled = true;
    btn.textContent = t('makingKey');
    try {
      me = { id: key.id, pub: key.pub, jwk: key.jwk, name: String(fd.get('name')).trim(), ask: String(fd.get('ask')).trim(), color, holder };
      await register();
      LS.set('me', me);
      await loadState();
      schedule();
      meetPending();
    } catch (err) {
      me = null;
      if (err.message === 'sign in first') return renderIntro(t('signInAgain'));
      toast(t('oops') + errText(err));
      btn.disabled = false;
      btn.textContent = t('makeKey');
    }
  };
}

async function register() {
  const ts = Date.now();
  const sig = await sign(me.jwk, msg('register', me.id, me.name, me.ask, me.color, ts));
  await api.post({ action: 'register', id: me.id, pub: me.pub, name: me.name, ask: me.ask, color: me.color, ts, sig });
}

function renderHome(animate = -1) {
  if (!state) return;
  const friends = state.friends;
  const n = friends.length;
  const stage = stageOf(n);
  const left = stage.next ? stage.next - n : 0;
  const hint =
    n === 0 ? t('hintFirst')
    : !stage.next ? t('hintDone')
    : t('hintLeft', { n: left, stage: stageNext(stageOf(stage.next).key) });
  const knots = Array.from({ length: GOAL }, (_, i) => {
    const f = friends[i];
    return `<i class="knot${f ? ' on' : ''}${i === animate ? ' pop' : ''}" style="${f ? `--c:${f.color}` : ''}"></i>`;
  }).join('');

  app.innerHTML = `
  <section class="home">
    <article class="paper stage">
      <div class="stage-top">
        <div><p class="eyebrow">${t('horseOf', { name: esc(state.me.name) })}</p><h2 class="serif">${stageTitle(stage.key)}</h2></div>
        <p class="count"><b>${n}</b><span>/ ${GOAL}</span></p>
      </div>
      <div class="horse-wrap${n ? ' tappable' : ''}">${horseSVG(friends.map((f) => f.color), { animate, uid: 'me' })}</div>
      <div class="knots">${knots}</div>
      <p class="hint">${hint}</p>
      ${n ? `<p class="tap-hint">${t('tapHint')}</p>` : ''}
    </article>
    <div class="actions">
      <button class="btn primary" id="qr">${t('myQR')}</button>
      <button class="btn" id="scan">${t('scan')}</button>
    </div>
    ${state.outgoing.length ? `<p class="note">${t('sent', { n: state.outgoing.length })}</p>` : ''}
    <h3 class="sec">${t('threads')}</h3>
    <ul class="friends">
      ${n === 0 ? `<li class="empty">${t('noThreads')}</li>` : ''}
      ${[...friends].reverse().map((f) => `
        <li class="friend" style="--c:${f.color}" data-id="${esc(f.id)}">
          <div class="who"><b class="serif">${esc(f.name)}</b><time>${hhmm(f.at)}</time></div>
          ${f.ask ? `<p>${t('askMe')}${esc(f.ask)}</p>` : ''}
          <p class="proof" data-proof="${esc(f.id)}">${t('checking')}</p>
        </li>`).join('')}
    </ul>
    <footer class="foot">
      <p>${t('myNumber', { code: esc(state.me.code || '—') })}</p>
      <p><a href="/board">${t('toBoard')}</a></p>
      <p class="acct">${
        me.holder
          ? `${t('holderFoot')} · <a href="#" id="switch">${t('switchAccount')}</a>`
          : `${t('guestFoot')} · <a href="#" id="upgrade">${t('upgrade')}</a>`
      }</p>
    </footer>
  </section>`;
  $('#qr').onclick = openQR;
  $('#scan').onclick = openScan;
  $('#switch')?.addEventListener('click', (e) => {
    e.preventDefault();
    switchAccount();
  });
  $('#upgrade')?.addEventListener('click', (e) => {
    e.preventDefault();
    upgradeGuest();
  });
  if (n) {
    // 1A exploded view: tap the horse to see each friend's band with their name.
    const svg = app.querySelector('.horse-wrap svg');
    const toggle = setupUnravel(svg, {
      names: friends.map((f) => f.name),
      colors: friends.map((f) => f.color),
      viewBox: '-24 -24 368 280',
    });
    svg.addEventListener('click', toggle);
  }
  checkProofs();
}

// Re-check both signatures of every thread on this phone.
async function checkProofs() {
  for (const f of state.friends) {
    const el = app.querySelector(`[data-proof="${CSS.escape(f.id)}"]`);
    if (!el) continue;
    const e = f.proof;
    // Prefer the keys stored with the thread: a horse that moved to a new phone has a new key.
    const key = (id) => e?.keys?.[id] || (id === state.me.id ? state.me.key : f.key);
    let ok = false;
    if (e?.kind === 'request-accept') {
      ok = (await verify(key(e.from), msg('request', e.from, e.to, e.reqTs), e.reqSig)) &&
        (await verify(key(e.to), msg('accept', e.from, e.to, e.reqTs, e.accTs), e.accSig));
    } else if (e?.kind === 'mutual-request') {
      ok = (await verify(key(e.from), msg('request', e.from, e.to, e.reqTs), e.reqSig)) &&
        (await verify(key(e.to), msg('request', e.to, e.from, e.accTs), e.accSig));
    }
    el.textContent = ok ? `${t('signedOk')} · ${e.accSig.slice(0, 10)}` : t('signedBad');
    el.classList.toggle('bad', !ok);
  }
}

// ---------- sheets ----------
function openSheet(name, html, onClose) {
  closeSheet();
  sheet = name;
  layer.innerHTML = `<div class="scrim"></div><div class="sheet ${name}" role="dialog" aria-modal="true">${html}</div>`;
  requestAnimationFrame(() => layer.classList.add('open'));
  const close = () => {
    onClose?.();
    closeSheet();
  };
  layer.querySelector('.scrim').onclick = close;
  layer.querySelectorAll('[data-close]').forEach((b) => (b.onclick = close));
  schedule(400);
  return layer.querySelector('.sheet');
}
function closeSheet() {
  stopCamera();
  layer.classList.remove('open');
  layer.innerHTML = '';
  sheet = null;
}

async function openQR() {
  const el = openSheet('qr', `
    <p class="eyebrow">${t('letScan')}</p>
    <div class="qr-card" style="--c:${me.color}"><div id="qrbox"></div></div>
    <h3 class="serif">${esc(me.name)}</h3>
    ${me.ask ? `<p class="ask">${t('askMe')}${esc(me.ask)}</p>` : ''}
    <p class="code-big"><span>${t('myNumberLabel')}</span><b>${esc(state?.me.code || '—')}</b></p>
    <p class="fine">${t('qrFine')}</p>
    <button class="btn" data-close>${t('close')}</button>`);
  el.querySelector('#qrbox').innerHTML = await QRCode.toString(meetUrl(me.id), {
    type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#231f1cff', light: '#00000000' },
  });
}

let stream = null;
let scanRAF = 0;
function stopCamera() {
  cancelAnimationFrame(scanRAF);
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
}
async function openScan() {
  const el = openSheet('scan', `
    <p class="eyebrow">${t('pointAt')}</p>
    <div class="viewfinder"><video playsinline muted></video><i class="c tl"></i><i class="c tr"></i><i class="c bl"></i><i class="c br"></i><p class="cam-msg">${t('camOpening')}</p></div>
    <form class="manual"><input name="code" inputmode="numeric" pattern="[0-9]*" maxlength="12" placeholder="${t('typeNumber')}" autocomplete="off" /><button class="btn">${t('send')}</button></form>
    <button class="btn ghost" data-close>${t('cancel')}</button>`);
  el.querySelector('.manual').onsubmit = async (e) => {
    e.preventDefault();
    const raw = String(new FormData(e.target).get('code') || '').trim();
    // Plan B: a short number someone read out loud. Old long codes still work.
    if (/^\d{3,4}$/.test(raw)) {
      try {
        const { player } = await api.get({ a: 'code', c: raw });
        return sendRequest(player.id);
      } catch {
        return toast(t('noNumber', { n: raw }));
      }
    }
    const id = parseScan(raw);
    if (id) sendRequest(id);
    else toast(t('numberFormat'));
  };
  const video = el.querySelector('video');
  const camMsg = el.querySelector('.cam-msg');
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    if (sheet !== 'scan') return stopCamera();
    video.srcObject = stream;
    await video.play();
    camMsg.remove();
  } catch {
    camMsg.textContent = t('noCam');
    return;
  }
  let detect;
  if ('BarcodeDetector' in window && (await BarcodeDetector.getSupportedFormats?.())?.includes('qr_code')) {
    const bd = new BarcodeDetector({ formats: ['qr_code'] });
    detect = async () => (await bd.detect(video))[0]?.rawValue;
  } else {
    const { default: jsQR } = await import('jsqr');
    const c = document.createElement('canvas');
    const ctx = c.getContext('2d', { willReadFrequently: true });
    detect = async () => {
      const w = video.videoWidth, h = video.videoHeight;
      if (!w) return null;
      const s = Math.min(1, 640 / w);
      c.width = w * s; c.height = h * s;
      ctx.drawImage(video, 0, 0, c.width, c.height);
      return jsQR(ctx.getImageData(0, 0, c.width, c.height).data, c.width, c.height)?.data;
    };
  }
  let last = 0;
  const loop = async (t) => {
    if (!stream) return;
    if (t - last > 180) {
      last = t;
      const text = await detect().catch(() => null);
      const id = text && parseScan(text);
      if (id) {
        navigator.vibrate?.(30);
        return sendRequest(id);
      }
    }
    scanRAF = requestAnimationFrame(loop);
  };
  scanRAF = requestAnimationFrame(loop);
}

async function sendRequest(to) {
  if (!me) return;
  if (to === me.id) return toast(t('yourself'));
  if (state?.friends.some((f) => f.id === to)) {
    closeSheet();
    return toast(t('already'));
  }
  try {
    const ts = Date.now();
    const sig = await sign(me.jwk, msg('request', me.id, to, ts));
    const r = await api.post({ action: 'request', from: me.id, to, ts, sig });
    if (r.status === 'friends') {
      closeSheet();
      await loadState();
      return;
    }
    waitingFor = to;
    openSheet('wait', `
      <div class="wait-art" style="--c:${me.color}">
        <svg viewBox="0 0 200 120"><path class="dangle" d="M20,60 C60,20 80,100 100,60 S150,20 180,60" pathLength="1"/></svg>
      </div>
      <p class="eyebrow">${t('threadSent')}</p>
      <h3 class="serif">${t('askToTie', { name: esc(r.to.name) })}</h3>
      ${r.to.ask ? `<p class="ask">${t('askNow')}${esc(r.to.ask)}</p>` : ''}
      <button class="btn ghost" data-close>${t('closeWait')}</button>`, () => (waitingFor = null));
    await loadState(false);
  } catch (err) {
    toast(err.status === 404 ? t('notFound') : t('sendFail') + err.message);
  }
}

function showRequest(p) {
  openSheet('req', `
    <p class="eyebrow">${t('incoming')}</p>
    <div class="mini" style="--c:${p.color}"><b class="serif">${esc(p.name)}</b>${p.ask ? `<p>${t('askMe')}${esc(p.ask)}</p>` : ''}</div>
    <p class="lead">${t('wantsTie')}</p>
    <div class="row">
      <button class="btn ghost" id="later">${t('notNow')}</button>
      ${holdButton(t('holdTie'))}
    </div>
    <p class="fine">${t('holdFine')}</p>`, () => dismissed.add(p.id));
  const tie = layer.querySelector('.hold-btn');
  tie.id = 'tie';
  holdToTie(tie, async () => {
    tie.disabled = true;
    try {
      const ts = Date.now();
      const sig = await sign(me.jwk, msg('accept', p.id, me.id, p.ts, ts));
      await Promise.all([
        api.post({ action: 'respond', from: p.id, to: me.id, accept: true, ts, sig }),
        new Promise((r) => setTimeout(r, 380)), // let the "tied" pop show before the sheet closes
      ]);
      closeSheet();
      await loadState();
    } catch (err) {
      tie.disabled = false;
      tie.classList.remove('done');
      toast(t('failed') + err.message);
    }
  });
  $('#later').onclick = async () => {
    dismissed.add(p.id);
    closeSheet();
    api.post({ action: 'respond', from: p.id, to: me.id, accept: false }).catch(() => {});
    setTimeout(maybeShowRequest, 400);
  };
}

// ---------- celebration ----------
function celebrate(friend, n) {
  busy = true;
  const [q, qen] = questionLines(questionFor(me.id, friend.id));
  const wrap = document.createElement('div');
  wrap.className = 'celebrate';
  wrap.innerHTML = `
    <div class="pair">
      <div class="tag left" style="--c:${me.color}"><b class="serif">${esc(me.name)}</b></div>
      <svg class="tie" viewBox="0 0 200 80" aria-hidden="true">
        <path class="t1" d="M0,40 C40,10 70,70 100,40" pathLength="1"/>
        <path class="t2" d="M200,40 C160,70 130,10 100,40" pathLength="1"/>
        <g transform="translate(100 40) scale(1.5)"><g class="bow">
          <path d="M0,0 C-10,-14 -26,-10 -22,0 C-26,10 -10,14 0,0 Z"/>
          <path d="M0,0 C10,-14 26,-10 22,0 C26,10 10,14 0,0 Z"/>
          <path d="M0,0 L-8,20 M0,0 L9,19" class="tails"/>
          <circle r="4"/>
        </g></g>
      </svg>
      <div class="tag right" style="--c:${friend.color}"><b class="serif">${esc(friend.name)}</b></div>
    </div>
    <p class="eyebrow">${t('threadNo', { n })}</p>
    <h2 class="serif">${t('tiedWith', { name: esc(friend.name) })}</h2>
    ${friend.ask ? `<p class="ask">${t('askThem', { name: esc(friend.name) })}${esc(friend.ask)}</p>` : ''}
    <div class="q-card">
      <p class="eyebrow">${t('talk')}</p>
      <p class="q serif">${esc(q)}</p>
      ${qen ? `<p class="q en">${esc(qen)}</p>` : ''}
    </div>
    <button class="btn primary big">${t('seeHorse')}</button>`;
  document.body.appendChild(wrap);
  navigator.vibrate?.([20, 60, 30]);
  requestAnimationFrame(() => wrap.classList.add('in'));
  wrap.querySelector('button').onclick = () => {
    wrap.classList.remove('in');
    wrap.classList.add('out');
    setTimeout(() => wrap.remove(), 450);
    busy = false;
    renderHome(n - 1);
    nextCelebration();
    // Let the horse finish sewing before the next request slides up.
    setTimeout(maybeShowRequest, 1600);
  };
}
function nextCelebration() {
  if (busy || !queue.length) return;
  const { friend, n } = queue.shift();
  celebrate(friend, n);
}

// ---------- sync ----------
// `quiet`: the horse just came over from another phone, so mark its threads as
// seen instead of replaying a celebration for each one.
async function loadState(render = true, quiet = false) {
  try {
    state = await api.get({ a: 'me', id: me.id });
  } catch (err) {
    // The server no longer knows this horse (e.g. the host reset the game).
    if (err.status === 404) return signedOut(t('lostHorse'));
    throw err;
  }
  // The same wallet signed in on another phone and took the horse there.
  if (state.me.key !== me.pub) return signedOut(t('movedAway'));
  if (state.me.holder !== me.holder) {
    me.holder = state.me.holder;
    LS.set('me', me);
  }
  lastVer = state.v;
  let fresh = false;
  state.friends.forEach((f, i) => {
    if (!seen.has(f.id)) {
      seen.add(f.id);
      if (quiet) return;
      fresh = true;
      queue.push({ friend: f, n: i + 1 });
      if (f.id === waitingFor) {
        waitingFor = null;
        if (sheet === 'wait') closeSheet();
      }
    }
  });
  LS.set('seen', [...seen]);
  if (fresh && (sheet === 'qr' || sheet === 'scan')) closeSheet();
  if (render && !busy && !fresh) renderHome();
  if (fresh) {
    if (!busy) renderHome();
    nextCelebration();
  }
  const incoming = state.inbox.find((p) => !dismissed.has(p.id));
  maybeShowRequest();
}

// Show the next waiting request. Someone who just scanned my QR replaces the QR sheet.
function maybeShowRequest() {
  const incoming = state?.inbox.find((p) => !dismissed.has(p.id) && !seen.has(p.id));
  if (incoming && (!sheet || sheet === 'qr') && !busy && !queue.length) showRequest(incoming);
}

function schedule(ms) {
  clearTimeout(pollTimer);
  const fast = waitingFor || sheet === 'qr' || state?.outgoing.length;
  pollTimer = setTimeout(tick, ms ?? (fast ? 1500 : 4000));
}
async function tick() {
  if (me && !document.hidden && !signingIn) {
    try {
      const { v } = await api.get({ a: 'ver', id: me.id });
      if (v !== lastVer) await loadState(sheet !== 'req');
    } catch { /* offline for a moment; try again */ }
  }
  schedule();
}
document.addEventListener('visibilitychange', () => !document.hidden && schedule(100));

// ---------- boot ----------
// Header: board link + language switch.
$('.top nav').innerHTML = `<a class="pill" href="/board">${t('board')}</a>${langButton()}`;
wireLang($('.top'));
(async function boot() {
  // From the claim page with a pass. A guest keeps their horse; a holder who
  // already plays on this phone just carries on.
  if (pass && !me?.holder) {
    const key = me ? { id: await idFromPub(me.pub), pub: me.pub, jwk: me.jwk } : null;
    return signInWithPass(pass, key);
  }
  if (oauthReturn && !me?.holder) {
    const key = me ? { id: await idFromPub(me.pub), pub: me.pub, jwk: me.jwk } : null;
    return signInWithWallet(key);
  }
  if (!me) return renderIntro();
  app.innerHTML = `<p class="loading">${t('loading')}</p>`;
  try {
    await loadState();
  } catch {
    app.innerHTML = `<p class="loading">${t('offline')}</p>`;
  }
  meetPending();
  schedule();
})();
