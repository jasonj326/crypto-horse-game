// One small API for the whole game.
//   GET  ?a=ver&id=X     -> cheap change counter (phones poll this)
//   GET  ?a=me&id=X      -> my profile, friends, incoming/outgoing requests
//   GET  ?a=board        -> everyone (name, topic, thread count) + every red thread (big screen)
//   GET  ?a=code&c=123   -> find a horse by its short number
//   POST {action: login | register | request | respond | export | guest | reset}
//
// Who may play: a wallet that holds the PIF12 Year of the Horse SBT (the
// omamori), or someone with the guest code that the host opened on /admin.
// `login` checks that once and clears this phone's game key. After that, every
// action is signed with the phone's own P-256 key, as before.
import { store } from './_lib/store.js';
import { chain, signedBy, walletKey } from './_lib/wallet.js';
import { COLORS, GOAL, b64u, fixColor, idFromPub, msg, verify } from '../shared/proto.js';
import { LOGIN_TTL, PASS_TTL, readMessage } from '../shared/pif12.js';

const SKEW = 10 * 60 * 1000; // signed timestamps must be within 10 minutes
const SESSION_TTL = 60 * 60; // seconds a signed-in phone has to fill in its name tag
const PASS_KEEP = 24 * 60 * 60; // seconds we remember a used pass
const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
const fail = (error, status = 400) => json({ error }, status);
const parse = (s) => (s ? (typeof s === 'string' ? JSON.parse(s) : s) : null);
const pair = (x, y) => (x < y ? [x, y] : [y, x]);
const fresh = (ts) => Number.isFinite(ts) && Math.abs(Date.now() - ts) < SKEW;
const bump = (...ids) => Promise.all([...ids.map((id) => store.incr(`ver:${id}`)), store.incr('ver:board')]);

// Host-only actions need ADMIN_KEY. Answers with the refusal, or null when the key is right.
const adminDenied = (key) => {
  if (!process.env.ADMIN_KEY) return fail('admin key not set', 503);
  return key === process.env.ADMIN_KEY ? null : fail('nope', 403);
};
// The guest code lives in the store, not in an environment variable. So the
// host opens, replaces or closes guest entry on /admin, with no redeploy.
const GUEST = 'guest';
const newGuestCode = () => b64u.enc(crypto.getRandomValues(new Uint8Array(9))); // 12 URL-safe characters

const getPlayer = async (id) => parse(await store.get(`p:${id}`));
const getPlayers = async (ids) => (await store.mget(ids.map((id) => `p:${id}`))).map(parse).filter(Boolean);
const savePlayer = (p) => store.set(`p:${p.id}`, JSON.stringify(p));
// What other phones may see. The wallet hash (wk) never leaves the server.
const pub = (p) =>
  p && { id: p.id, code: p.code, name: p.name, ask: p.ask, color: fixColor(p.color), joined: p.joined, key: p.pub, holder: !!p.holder };

// Short number a person can read out and type by hand (plan B when the camera fails).
// 3 digits while there is room, 4 digits if 3-digit numbers keep colliding.
async function allocCode(id) {
  for (let i = 0; i < 60; i++) {
    const n = i < 40 ? 100 + Math.floor(Math.random() * 900) : 1000 + Math.floor(Math.random() * 9000);
    if (await store.setnx(`code:${n}`, id)) return String(n);
  }
  return null;
}

export async function GET(request) {
  const q = new URL(request.url).searchParams;
  const a = q.get('a');
  const id = q.get('id') || '';

  if (a === 'code') {
    const c = String(q.get('c') || '').replace(/\D/g, '');
    const owner = c && (await store.get(`code:${c}`));
    const p = owner && (await getPlayer(owner));
    return p ? json({ player: pub(p) }) : fail('no horse with that number', 404);
  }

  if (a === 'ver') {
    const [v, b] = await store.mget([`ver:${id}`, 'ver:board']);
    return json({ v: Number(v) || 0, b: Number(b) || 0 });
  }

  if (a === 'me') {
    const me = await getPlayer(id);
    if (!me) return fail('not registered', 404);
    if (!me.code) {
      // Joined before short numbers existed: give them one now.
      me.code = await allocCode(id);
      await savePlayer(me);
    }
    const friendIds = await store.smembers(`f:${id}`);
    const [friends, edges, inboxRaw, outRaw] = await Promise.all([
      getPlayers(friendIds),
      store.mget(friendIds.map((f) => `edge:${pair(id, f).join(':')}`)),
      store.hgetall(`req:${id}`),
      store.hgetall(`out:${id}`),
    ]);
    const edgeBy = Object.fromEntries(edges.map(parse).filter(Boolean).map((e) => [e.a === id ? e.b : e.a, e]));
    const inboxIds = Object.keys(inboxRaw);
    const inboxPlayers = await getPlayers(inboxIds);
    return json({
      me: pub(me),
      friends: friends
        .map((f) => ({ ...pub(f), at: edgeBy[f.id]?.at || 0, proof: edgeBy[f.id] }))
        .sort((x, y) => x.at - y.at),
      inbox: inboxPlayers.map((p) => {
        const r = parse(inboxRaw[p.id]);
        return { ...pub(p), ts: r.ts, sig: r.sig };
      }),
      outgoing: Object.keys(outRaw),
      v: Number(await store.get(`ver:${id}`)) || 0,
    });
  }

  if (a === 'board') {
    const [ids, edgeList, v] = await Promise.all([store.smembers('players'), store.smembers('edges'), store.get('ver:board')]);
    const players = await getPlayers(ids);
    const count = {};
    const edges = edgeList.map((e) => {
      const [x, y, at] = e.split('|');
      count[x] = (count[x] || 0) + 1;
      count[y] = (count[y] || 0) + 1;
      return [x, y, Number(at)];
    });
    return json({
      // ask = the "Ask me about" topic from the name tag. The board shows it when someone taps a name.
      players: players.map((p) => ({ id: p.id, name: p.name, ask: p.ask || '', color: fixColor(p.color), joined: p.joined, n: count[p.id] || 0 })),
      edges: edges.sort((x, y) => x[2] - y[2]),
      v: Number(v) || 0,
      store: store.kind,
    });
  }

  return fail('unknown action');
}

export async function POST(request) {
  let body;
  try {
    body = await request.json();
  } catch {
    return fail('bad json');
  }
  const { action } = body;

  // Sign in once per phone: a wallet with the omamori, a pass from the claim
  // page, or the host's guest code. Answers with my horse, or with
  // { me: null } when this phone should fill in a name tag next.
  if (action === 'login') {
    const { pub: key, ts, sig } = body;
    if (!key) return fail('key required');
    if (!fresh(ts)) return fail('clock skew');
    const kid = await idFromPub(key);
    if (!(await verify(key, msg('login', kid, ts), sig))) return fail('bad signature', 401);

    if (!body.wallet && !body.pass) {
      if (!body.guest) return fail('wallet required', 403);
      // Two different answers, so the guest's phone can say what to do next.
      const code = await store.get(GUEST);
      if (!code) return fail('guest closed', 403);
      if (body.guest !== code) return fail('guest code old', 403);
      const mine = await getPlayer(kid);
      if (mine && mine.pub === key) return json({ me: pub(mine), holder: !!mine.holder });
      await store.set(`s:${kid}`, JSON.stringify({ holder: false }), SESSION_TTL);
      return json({ me: null, holder: false });
    }

    const proof = await walletProof(body, kid);
    if (proof.error) return fail(proof.error, proof.status);
    let holds;
    try {
      holds = await chain.holds(proof.address);
    } catch {
      return fail('chain busy', 503);
    }
    // No omamori yet. A pass stays unused, so it can try again once the mint lands.
    if (!holds) return fail('no-sbt', 403);
    if (proof.pass && !(await store.setnx(`pass:${proof.pass}`, '1', PASS_KEEP))) return fail('pass used', 409);

    const wk = walletKey(proof.address);
    // 1. This wallet already has a horse: move it to this phone.
    // 2. This phone plays a guest horse: it becomes the wallet's horse.
    // 3. Otherwise this phone may now register a new horse.
    const owned = await store.get(`w:${wk}`);
    let horse = owned && (await getPlayer(owned));
    if (!horse) {
      const guest = await getPlayer(kid);
      if (guest && guest.pub === key && !guest.wk) horse = guest;
    }
    if (horse) {
      horse.pub = key;
      horse.holder = true;
      horse.wk = wk;
      await savePlayer(horse);
      await store.set(`w:${wk}`, horse.id);
      await bump(horse.id);
      return json({ me: pub(horse), holder: true });
    }
    await store.set(`s:${kid}`, JSON.stringify({ holder: true, wk }), SESSION_TTL);
    return json({ me: null, holder: true });
  }

  if (action === 'register') {
    const { pub: key, ts, sig } = body;
    const name = String(body.name || '').trim().slice(0, 20);
    const ask = String(body.ask || '').trim().slice(0, 40);
    const color = COLORS.includes(body.color) ? body.color : COLORS[0];
    if (!key || !name) return fail('name required');
    if (!fresh(ts)) return fail('clock skew');
    const kid = await idFromPub(key);
    const id = typeof body.id === 'string' && body.id ? body.id : kid;
    if (!(await verify(key, msg('register', id, name, ask, color, ts), sig))) return fail('bad signature', 401);
    const old = await getPlayer(id);
    let p;
    if (old) {
      // Change my own name tag.
      if (old.pub !== key) return fail('not your horse', 403);
      p = { ...old, name, ask, color };
    } else {
      // A new horse needs a phone that signed in first.
      if (id !== kid) return fail('bad id');
      const s = parse(await store.get(`s:${kid}`));
      if (!s) return fail('sign in first', 403);
      if (s.wk) {
        const owned = await store.get(`w:${s.wk}`);
        if (owned && owned !== id && (await getPlayer(owned))) return fail('wallet already has a horse', 409);
        await store.set(`w:${s.wk}`, id);
      }
      p = { id, code: await allocCode(id), pub: key, name, ask, color, joined: Date.now(), holder: !!s.holder, wk: s.wk || null };
      await store.del(`s:${kid}`);
    }
    await savePlayer(p);
    await store.sadd('players', id);
    await bump(id);
    return json({ me: pub(p) });
  }

  if (action === 'request') {
    const { from, to, ts, sig } = body;
    if (!from || !to || from === to) return fail('cannot befriend yourself');
    if (!fresh(ts)) return fail('clock skew');
    const [pf, pt] = await Promise.all([getPlayer(from), getPlayer(to)]);
    if (!pf) return fail('you are not registered', 404);
    if (!pt) return fail('that horse does not exist', 404);
    if (!(await verify(pf.pub, msg('request', from, to, ts), sig))) return fail('bad signature', 401);
    if (await store.get(`edge:${pair(from, to).join(':')}`)) return json({ status: 'friends', to: pub(pt) });

    // Both people scanned each other: two signed requests = mutual consent.
    const reverse = parse(await store.hget(`req:${from}`, to));
    if (reverse) {
      await linkUp({
        from: to, to: from, kind: 'mutual-request',
        reqTs: reverse.ts, reqSig: reverse.sig, reqPub: reverse.pub || pt.pub,
        accTs: ts, accSig: sig, accPub: pf.pub,
      });
      return json({ status: 'friends', to: pub(pt) });
    }
    await store.hset(`req:${to}`, from, JSON.stringify({ ts, sig, pub: pf.pub }));
    await store.hset(`out:${from}`, to, String(ts));
    await bump(from, to);
    return json({ status: 'pending', to: pub(pt) });
  }

  if (action === 'respond') {
    const { from, to, accept, ts, sig } = body; // `to` is the responder
    const req = parse(await store.hget(`req:${to}`, from));
    if (!req) return fail('request not found', 404);
    if (accept) {
      const pt = await getPlayer(to);
      if (!fresh(ts)) return fail('clock skew');
      if (!(await verify(pt.pub, msg('accept', from, to, req.ts, ts), sig))) return fail('bad signature', 401);
      await linkUp({
        from, to, kind: 'request-accept',
        reqTs: req.ts, reqSig: req.sig, reqPub: req.pub,
        accTs: ts, accSig: sig, accPub: pt.pub,
      });
    } else {
      await Promise.all([store.hdel(`req:${to}`, from), store.hdel(`out:${from}`, to)]);
      await bump(from, to);
    }
    return json({ ok: true });
  }

  // Raffle list for the host page /admin: every horse with its thread count.
  // Needs the admin key. Threads are counted per friend, so a pair counts once.
  // The list has no wallet data, because the store keeps none.
  if (action === 'export') {
    const denied = adminDenied(body.key);
    if (denied) return denied;
    const players = await getPlayers(await store.smembers('players'));
    const holders = new Set(players.filter((p) => p.holder).map((p) => p.id));
    const friends = await Promise.all(players.map((p) => store.smembers(`f:${p.id}`)));
    const rows = players.map((p, i) => ({
      code: p.code,
      name: p.name,
      holder: !!p.holder,
      threads: friends[i].length,
      holderThreads: friends[i].filter((f) => holders.has(f)).length,
      joined: p.joined,
    }));
    rows.sort((x, y) => y.threads - x.threads || x.joined - y.joined);
    return json({ goal: GOAL, at: Date.now(), players: rows });
  }

  // Guest entry for the host page /admin. op 'new' makes a new code, so an
  // older guest QR stops working. op 'close' turns guest entry off. Any other
  // op only reads. Answers with the code, or null when guest entry is closed.
  // Guests who already have a horse keep playing in every case.
  if (action === 'guest') {
    const denied = adminDenied(body.key);
    if (denied) return denied;
    if (body.op === 'new') await store.set(GUEST, newGuestCode());
    if (body.op === 'close') await store.del(GUEST);
    return json({ code: (await store.get(GUEST)) || null });
  }

  // Wipe every horse and every thread. Guest entry stays as it is, so a guest
  // QR that is on show keeps working.
  if (action === 'reset') {
    const denied = adminDenied(body.key);
    if (denied) return denied;
    const guest = await store.get(GUEST);
    await store.flush();
    if (guest) await store.set(GUEST, guest);
    return json({ ok: true });
  }

  return fail('unknown action');
}

// Check the wallet part of a login. Two kinds:
//   wallet: signed inside the game, and names this phone's game key.
//   pass:   signed on the claim page, good once, for 15 minutes.
async function walletProof(body, kid) {
  const now = Date.now();
  const same = (a, b) => typeof a === 'string' && typeof b === 'string' && a.toLowerCase() === b.toLowerCase();
  if (body.wallet) {
    const { address, message, signature } = body.wallet;
    const m = readMessage(message);
    if (!m.app || !same(m.wallet, address)) return { error: 'bad sign-in message', status: 400 };
    if (m.key !== kid) return { error: 'sign-in is for another phone', status: 400 };
    if (!m.time || Math.abs(now - m.time) > LOGIN_TTL) return { error: 'sign-in expired', status: 400 };
    if (!(await signedBy(address, message, signature))) return { error: 'bad wallet signature', status: 401 };
    return { address };
  }
  const { a: address, m: message, s: signature } = body.pass || {};
  const m = readMessage(message);
  if (!m.app || !same(m.wallet, address) || !/^[\w-]{16,64}$/.test(m.pass || '')) return { error: 'bad pass', status: 400 };
  if (!m.time || now - m.time > PASS_TTL || m.time - now > SKEW) return { error: 'pass expired', status: 400 };
  if (!(await signedBy(address, message, signature))) return { error: 'bad wallet signature', status: 401 };
  return { address, pass: m.pass };
}

// Store the red thread with both signatures so anyone can re-check it later.
// The signing keys are kept too, so a thread still checks out after someone
// moves their horse to a new phone (which gives it a new key).
async function linkUp({ from, to, reqTs, reqSig, reqPub, accTs, accSig, accPub, kind }) {
  const [a, b] = pair(from, to);
  const at = Date.now();
  const keys = reqPub && accPub ? { [from]: reqPub, [to]: accPub } : undefined;
  const edge = { a, b, from, to, reqTs, reqSig, accTs, accSig, kind, at, keys };
  await store.set(`edge:${a}:${b}`, JSON.stringify(edge));
  await Promise.all([
    store.sadd(`f:${from}`, to),
    store.sadd(`f:${to}`, from),
    store.sadd('edges', `${a}|${b}|${at}`),
    store.hdel(`req:${to}`, from),
    store.hdel(`out:${from}`, to),
    store.hdel(`req:${from}`, to),
    store.hdel(`out:${to}`, from),
  ]);
  await bump(from, to);
}
