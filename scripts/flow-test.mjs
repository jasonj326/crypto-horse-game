// End-to-end check of the game API with the in-memory store.
// Run: npm run test:flow
// The two chain calls (SBT balance, smart-wallet signatures) are swapped for
// local fakes, so the test needs no network.
import assert from 'node:assert/strict';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { GET, POST } from '../api/game.js';
import { chain } from '../api/_lib/wallet.js';
import { idFromPub, msg, newKeys, sign, verify } from '../shared/proto.js';
import { loginMessage, passMessage } from '../shared/pif12.js';

const holders = new Set(); // lower-case addresses that "hold" the SBT
chain.holds = async (a) => holders.has(a.toLowerCase());
chain.verifyContractWallet = async () => false;
process.env.ADMIN_KEY = 'admin-test'; // the host's key for /admin

const post = async (body) => {
  const r = await POST(new Request('http://x/api/game', { method: 'POST', body: JSON.stringify(body) }));
  return { status: r.status, ...(await r.json()) };
};
const get = async (q) => (await GET(new Request('http://x/api/game?' + new URLSearchParams(q)))).json();
// The guest-entry buttons on /admin: op 'new', 'close', or 'get' to read.
const guestEntry = (op) => post({ action: 'guest', key: 'admin-test', op });

const wallet = (hasSbt = true) => {
  const acct = privateKeyToAccount(generatePrivateKey());
  if (hasSbt) holders.add(acct.address.toLowerCase());
  return acct;
};
async function login(k, cred) {
  const ts = Date.now();
  return post({ action: 'login', pub: k.pub, ts, sig: await sign(k.jwk, msg('login', k.id, ts)), ...cred });
}
async function walletLogin(acct, k, { time = Date.now(), keyId = k.id, signer = acct } = {}) {
  const message = loginMessage({ address: acct.address, key: keyId, time });
  const signature = await signer.signMessage({ message });
  return login(k, { wallet: { address: acct.address, message, signature } });
}
async function makePass(acct, { time = Date.now() } = {}) {
  const pass = crypto.randomUUID().replace(/-/g, '');
  const m = passMessage({ address: acct.address, pass, time });
  return { a: acct.address, m, s: await acct.signMessage({ message: m }) };
}
async function register(k, name, id = k.id) {
  const ts = Date.now();
  const sig = await sign(k.jwk, msg('register', id, name, 'ask ' + name, '#c8312a', ts));
  return post({ action: 'register', id, pub: k.pub, name, ask: 'ask ' + name, color: '#c8312a', ts, sig });
}
async function player(name) {
  const k = await newKeys();
  const acct = wallet(true);
  const l = await walletLogin(acct, k);
  assert.equal(l.status, 200, 'login ' + name);
  assert.equal(l.me, null, 'new wallet gets a name tag first');
  assert.equal((await register(k, name)).status, 200, 'register ' + name);
  return { ...k, name, acct };
}
async function request(a, b) {
  const ts = Date.now();
  return post({ action: 'request', from: a.id, to: b.id, ts, sig: await sign(a.jwk, msg('request', a.id, b.id, ts)) });
}
async function accept(from, to) {
  const { inbox } = await get({ a: 'me', id: to.id });
  const req = inbox.find((p) => p.id === from.id);
  const ts = Date.now();
  return post({ action: 'respond', from: from.id, to: to.id, accept: true, ts, sig: await sign(to.jwk, msg('accept', from.id, to.id, req.ts, ts)) });
}

const checks = [];
const ok = (label) => checks.push(label);

const david = await player('David');
const jason = await player('Jason');

// 0. Everyone gets a short number that finds them (plan B for typing by hand).
const dMe = (await get({ a: 'me', id: david.id })).me;
assert.match(dMe.code, /^\d{3,4}$/);
assert.equal((await get({ a: 'code', c: dMe.code })).player.id, david.id);
assert.equal((await get({ a: 'code', c: '0000' })).error, 'no horse with that number');
const jMe = (await get({ a: 'me', id: jason.id })).me;
assert.notEqual(jMe.code, dMe.code);
ok('short number codes are unique and look up the right horse');

// 1. Request -> pending, shows in Jason's inbox.
assert.equal((await request(david, jason)).status, 'pending');
assert.equal((await get({ a: 'me', id: jason.id })).inbox.length, 1);
ok('request lands in the other inbox');

// 2. Accept -> both have each other.
assert.equal((await accept(david, jason)).ok, true);
assert.deepEqual((await get({ a: 'me', id: david.id })).friends.map((f) => f.name), ['Jason']);
assert.deepEqual((await get({ a: 'me', id: jason.id })).friends.map((f) => f.name), ['David']);
ok('accept links both players');

// 3. Forged signature is rejected.
const amy = await player('Amy');
const forged = await post({ action: 'request', from: amy.id, to: david.id, ts: Date.now(), sig: await sign(jason.jwk, msg('request', amy.id, david.id, Date.now())) });
assert.equal(forged.status, 401);
ok('forged signature rejected (401)');

// 4. Old timestamp is rejected.
const oldTs = Date.now() - 60 * 60 * 1000;
const stale = await post({ action: 'request', from: amy.id, to: david.id, ts: oldTs, sig: await sign(amy.jwk, msg('request', amy.id, david.id, oldTs)) });
assert.equal(stale.status, 400);
ok('stale timestamp rejected');

// 5. Both scan each other -> instant link, no accept needed.
await request(amy, david);
assert.equal((await request(david, amy)).status, 'friends');
ok('mutual scan links instantly');

// 6. Self-request is refused.
assert.equal((await request(david, david)).status, 400);
ok('cannot befriend yourself');

// 7. Fill David up to 12 threads and check the board.
for (let i = 0; i < 10; i++) {
  const p = await player('P' + i);
  await request(p, david);
  await accept(p, david);
}
const board = await get({ a: 'board' });
const d = board.players.find((p) => p.id === david.id);
assert.equal(d.n, 12);
assert.equal(board.edges.length, 12);
ok('board counts 12 threads for David');

// 8. Version counter moves, so polling phones notice changes.
const v1 = (await get({ a: 'ver', id: david.id })).v;
await request(await player('Late'), david);
assert.ok((await get({ a: 'ver', id: david.id })).v > v1);
ok('version counter bumps on change');

// ---------- sign-in with the PIF12 omamori (SBT) ----------

// 9. Who may not get a horse.
{
  const k = await newKeys();
  const nobody = wallet(false);
  const r = await walletLogin(nobody, k);
  assert.equal(r.status, 403);
  assert.equal(r.error, 'no-sbt');
  assert.equal((await login(k, {})).status, 403, 'no wallet and no guest code');
  assert.equal((await register(k, 'Sneaky')).status, 403, 'register without signing in');
  ok('no SBT, no wallet, or no sign-in: no horse (403)');
}

// 10. Wallet proofs that must fail.
{
  const k = await newKeys();
  const other = await newKeys();
  const eve = wallet(true);
  const mallory = wallet(false);
  assert.equal((await walletLogin(eve, k, { keyId: other.id })).status, 400, 'proof names another phone key');
  assert.equal((await walletLogin(eve, k, { signer: mallory })).status, 401, 'signed by a different wallet');
  assert.equal((await walletLogin(eve, k, { time: Date.now() - 20 * 60 * 1000 })).status, 400, 'old proof');
  ok('wallet proof for another phone, forged or expired: rejected');
}

// 11. Same wallet on a new phone: same horse, threads kept, old phone locked out.
{
  const k2 = await newKeys();
  const r = await walletLogin(david.acct, k2);
  assert.equal(r.status, 200);
  assert.equal(r.me.id, david.id);
  assert.equal(r.me.key, k2.pub);
  const moved = { ...k2, id: david.id };
  const mine = await get({ a: 'me', id: david.id });
  assert.equal(mine.friends.length, 12);
  assert.equal((await request(david, await player('Old phone test'))).status, 401, 'old key no longer works');
  assert.equal((await request(moved, await player('New phone test'))).status, 'pending');
  // Every thread still checks out with the keys stored next to it.
  const e = mine.friends.find((f) => f.id === jason.id).proof;
  assert.ok(await verify(e.keys[e.from], msg('request', e.from, e.to, e.reqTs), e.reqSig));
  assert.ok(await verify(e.keys[e.to], msg('accept', e.from, e.to, e.reqTs, e.accTs), e.accSig));
  ok('same wallet on a new phone gets the same horse; threads still verify');
}

// 12. Guest entry: the host opens, replaces and closes it on /admin. A guest
// who later signs in with a wallet keeps the horse.
{
  const k = await newKeys();
  assert.equal((await post({ action: 'guest', key: 'wrong', op: 'new' })).status, 403, 'guest entry needs the admin key');
  const closed = await login(k, { guest: 'anything' });
  assert.deepEqual([closed.status, closed.error], [403, 'guest closed']);
  const { code } = await guestEntry('new');
  assert.match(code, /^[\w-]{12}$/);
  assert.equal((await guestEntry('get')).code, code, 'the host page reads the same code back');
  const wrong = await login(k, { guest: 'wrong' });
  assert.deepEqual([wrong.status, wrong.error], [403, 'guest code old']);
  const r = await login(k, { guest: code });
  assert.equal(r.status, 200);
  assert.equal(r.holder, false);
  const reg = await register(k, 'Guest');
  assert.equal(reg.me.holder, false);
  const up = await walletLogin(wallet(true), k);
  assert.equal(up.me.id, k.id, 'the guest horse becomes the wallet horse');
  assert.equal(up.me.holder, true);
  const { code: next } = await guestEntry('new');
  assert.notEqual(next, code);
  assert.equal((await login(await newKeys(), { guest: code })).error, 'guest code old', 'a new code turns the old QR off');
  assert.equal((await guestEntry('close')).code, null);
  assert.equal((await login(await newKeys(), { guest: next })).error, 'guest closed');
  ok('guest entry: the host opens, replaces and closes it; a guest who signs in keeps the horse');
}

// 13. Pass from the claim page: waits for the mint, then works once.
{
  const fresh = wallet(false); // just claimed, mint not on chain yet
  const pass = await makePass(fresh);
  const k = await newKeys();
  const early = await login(k, { pass });
  assert.equal(early.status, 403);
  assert.equal(early.error, 'no-sbt');
  holders.add(fresh.address.toLowerCase()); // the mint lands
  const r = await login(k, { pass });
  assert.equal(r.status, 200);
  assert.equal(r.me, null);
  assert.equal((await register(k, 'Fresh')).me.holder, true);
  assert.equal((await login(await newKeys(), { pass })).status, 409, 'a pass works once');
  const old = await makePass(wallet(true), { time: Date.now() - 20 * 60 * 1000 });
  assert.equal((await login(await newKeys(), { pass: old })).status, 400, 'pass older than 15 minutes');
  ok('claim-page pass: waits for the mint, works once, expires');
}

// 14. No wallet address is stored or shown anywhere.
{
  const dump = JSON.stringify([...globalThis.__horseMem.entries()].map(([k, v]) => [k, v instanceof Set ? [...v] : v instanceof Map ? [...v] : v])).toLowerCase();
  for (const a of holders) assert.ok(!dump.includes(a.slice(2)), 'address found in the store');
  const all = JSON.stringify(await get({ a: 'me', id: david.id })) + JSON.stringify(await get({ a: 'board' }));
  assert.ok(!all.includes('"wk"'), 'wallet hash leaked in the API');
  ok('no wallet address in the store or the API');
}

// 15. Raffle list for the host page /admin: needs the admin key, counts each
// friend once, marks guests, and carries no wallet data.
{
  delete process.env.ADMIN_KEY;
  assert.equal((await post({ action: 'export', key: 'x' })).status, 503, 'no admin key on the server');
  process.env.ADMIN_KEY = 'admin-test';
  assert.equal((await post({ action: 'export' })).status, 403, 'no key');
  assert.equal((await post({ action: 'export', key: 'wrong' })).status, 403, 'wrong key');

  // A guest tied to Jason. Scanning again must not add a second thread.
  const k = await newKeys();
  await login(k, { guest: (await guestEntry('new')).code });
  await register(k, 'Visitor');
  const visitor = { ...k, name: 'Visitor' };
  await request(visitor, jason);
  await accept(visitor, jason);
  assert.equal((await request(visitor, jason)).status, 'friends');

  const r = await post({ action: 'export', key: 'admin-test' });
  assert.equal(r.status, 200);
  assert.equal(r.goal, 12);
  const row = (name) => r.players.find((p) => p.name === name);
  assert.equal(r.players[0].name, 'David', 'most threads first');
  assert.deepEqual([row('David').threads, row('David').holderThreads, row('David').holder], [12, 12, true]);
  assert.deepEqual([row('Jason').threads, row('Jason').holderThreads], [2, 1], 'one thread from a holder, one from a guest');
  assert.deepEqual([row('Visitor').threads, row('Visitor').holderThreads, row('Visitor').holder], [1, 1, false]);
  assert.match(row('David').code, /^\d{3,4}$/);
  const text = JSON.stringify(r).toLowerCase();
  for (const field of ['"wk"', '"pub"', '"key"', '"id"']) assert.ok(!text.includes(field), field + ' in the raffle list');
  for (const a of holders) assert.ok(!text.includes(a.slice(2)), 'address in the raffle list');
  ok('raffle list: admin key only, one thread per friend, guests marked, no wallet data');
}

// 16. Reset wipes every horse and thread, and keeps guest entry as it is.
{
  const { code } = await guestEntry('new');
  assert.equal((await post({ action: 'reset', key: 'wrong' })).status, 403);
  assert.equal((await post({ action: 'reset', key: 'admin-test' })).ok, true);
  assert.equal((await get({ a: 'board' })).players.length, 0, 'no horses after a reset');
  assert.equal((await guestEntry('get')).code, code, 'reset keeps the guest code');
  assert.equal((await login(await newKeys(), { guest: code })).status, 200);
  ok('reset: wipes horses and threads, keeps guest entry');
}

// 17. A key id is always its own hash (sanity check for the new id field).
assert.equal(await idFromPub(jason.pub), jason.id);

console.log(checks.map((c) => '  ✓ ' + c).join('\n'));
console.log(`\n${checks.length}/${checks.length} checks passed (store: ${board.store})`);
