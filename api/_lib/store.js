// Tiny key-value layer. Uses Upstash Redis on Vercel (env vars are added when
// you link an Upstash database), and an in-memory map for local dev.
// `ttl` is in seconds; keys without it live until a reset.
import { Redis } from '@upstash/redis';

const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

function redisStore() {
  const r = new Redis({ url, token, automaticDeserialization: false });
  const obj = (x) => {
    if (!x) return {};
    if (Array.isArray(x)) {
      const o = {};
      for (let i = 0; i < x.length; i += 2) o[x[i]] = x[i + 1];
      return o;
    }
    return x;
  };
  return {
    kind: 'redis',
    get: (k) => r.get(k),
    set: (k, v, ttl) => (ttl ? r.set(k, v, { ex: ttl }) : r.set(k, v)),
    setnx: async (k, v, ttl) => (await r.set(k, v, ttl ? { nx: true, ex: ttl } : { nx: true })) === 'OK',
    del: (k) => r.del(k),
    mget: (keys) => (keys.length ? r.mget(...keys) : []),
    incr: (k) => r.incr(k),
    sadd: (k, m) => r.sadd(k, m),
    smembers: async (k) => (await r.smembers(k)) || [],
    hset: (k, f, v) => r.hset(k, { [f]: v }),
    hget: (k, f) => r.hget(k, f),
    hgetall: async (k) => obj(await r.hgetall(k)),
    hdel: (k, f) => r.hdel(k, f),
    flush: () => r.flushdb(),
  };
}

function memStore() {
  // Survives Vite's module reloads during dev.
  const m = (globalThis.__horseMem ??= new Map());
  const exp = (globalThis.__horseExp ??= new Map()); // key -> expiry time (ms)
  const alive = (k) => {
    const t = exp.get(k);
    if (t && t < Date.now()) {
      m.delete(k);
      exp.delete(k);
    }
    return m.has(k);
  };
  const put = (k, v, ttl) => {
    m.set(k, v);
    if (ttl) exp.set(k, Date.now() + ttl * 1000);
    else exp.delete(k);
  };
  const set = (k) => (m.has(k) ? m.get(k) : (m.set(k, new Set()), m.get(k)));
  const hash = (k) => (m.has(k) ? m.get(k) : (m.set(k, new Map()), m.get(k)));
  return {
    kind: 'memory',
    get: async (k) => (alive(k) ? m.get(k) : null),
    set: async (k, v, ttl) => void put(k, v, ttl),
    setnx: async (k, v, ttl) => (alive(k) ? false : (put(k, v, ttl), true)),
    del: async (k) => void (m.delete(k), exp.delete(k)),
    mget: async (keys) => keys.map((k) => (alive(k) ? m.get(k) : null)),
    incr: async (k) => (m.set(k, (Number(m.get(k)) || 0) + 1), m.get(k)),
    sadd: async (k, v) => void set(k).add(v),
    smembers: async (k) => [...(m.get(k) ?? [])],
    hset: async (k, f, v) => void hash(k).set(f, v),
    hget: async (k, f) => m.get(k)?.get(f) ?? null,
    hgetall: async (k) => Object.fromEntries(m.get(k) ?? []),
    hdel: async (k, f) => void m.get(k)?.delete(f),
    flush: async () => (m.clear(), exp.clear()),
  };
}

export const store = url && token ? redisStore() : memStore();
