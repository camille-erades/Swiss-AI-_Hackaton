// Deterministic pseudo-random helpers. Same seed -> same dataset.

export function hashSeed(str) {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return h >>> 0;
}

export function makeRng(seed) {
  let a = typeof seed === 'number' ? seed >>> 0 : hashSeed(String(seed));
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const rng = {
    next,
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
    pick: (arr) => arr[Math.floor(next() * arr.length)],
    chance: (p) => next() < p,
    shuffle: (arr) => {
      const out = arr.slice();
      for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
      }
      return out;
    },
    digits: (n) => {
      let s = '';
      for (let i = 0; i < n; i++) s += String(Math.floor(next() * 10));
      return s;
    },
    alnum: (n) => {
      const c = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      let s = '';
      for (let i = 0; i < n; i++) s += c[Math.floor(next() * c.length)];
      return s;
    },
  };
  return rng;
}

// Split n items over weighted keys with the largest-remainder method,
// so small campaigns still get exact, reproducible counts.
export function allocate(n, weights) {
  const keys = Object.keys(weights);
  const total = keys.reduce((s, k) => s + weights[k], 0);
  const raw = keys.map((k) => ({ k, v: (weights[k] / total) * n }));
  const out = {};
  let used = 0;
  for (const r of raw) {
    out[r.k] = Math.floor(r.v);
    used += out[r.k];
  }
  raw
    .map((r) => ({ k: r.k, rem: r.v - Math.floor(r.v) }))
    .sort((x, y) => y.rem - x.rem || keys.indexOf(x.k) - keys.indexOf(y.k))
    .slice(0, n - used)
    .forEach((r) => (out[r.k] += 1));
  const list = [];
  for (const k of keys) for (let i = 0; i < out[k]; i++) list.push(k);
  return list;
}
