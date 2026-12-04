// Text helpers: template filling, look-alike letters, zero-width characters,
// fictional names, dates and amounts. All people and numbers are invented.

// Template syntax:
//   {{var}}        -> value from vars (missing vars throw, to catch typos)
//   {a|b|c}        -> one alternative, chosen by the rng (no nesting of
//                     alternatives; {{var}} inside an alternative is fine)
export function fill(template, vars, rng) {
  let s = template.replace(/\{\{(\w+)\}\}/g, (_, k) => {
    if (!(k in vars)) throw new Error(`template var missing: ${k} in "${template.slice(0, 60)}"`);
    return String(vars[k]);
  });
  s = s.replace(/\{([^{}]*\|[^{}]*)\}/g, (_, alts) => rng.pick(alts.split('|')));
  return s;
}

// Latin -> Cyrillic / Greek look-alikes (the trick seen as "Μеta" in the real samples).
const CONFUSABLE = {
  a: 'а', e: 'е', o: 'о', c: 'с', p: 'р', x: 'х', i: 'і',
  A: 'Α', B: 'Β', C: 'С', E: 'Ε', H: 'Η', K: 'Κ', M: 'Μ',
  O: 'Ο', P: 'Ρ', S: 'Ѕ', T: 'Т', X: 'Χ',
};

export function homoglyph(str, rng, maxSwaps = 2) {
  const idx = [];
  for (let i = 0; i < str.length; i++) if (CONFUSABLE[str[i]]) idx.push(i);
  if (!idx.length) return str;
  const chosen = rng.shuffle(idx).slice(0, Math.min(maxSwaps, idx.length));
  const chars = str.split('');
  for (const i of chosen) chars[i] = CONFUSABLE[chars[i]];
  return chars.join('');
}

const ZW = ['​', '‌', '‍', '⁠'];

// Insert zero-width characters inside 1-3 longer words (keyword-filter evasion).
export function zeroWidth(str, rng) {
  const words = str.split(' ');
  const cands = words.map((w, i) => (w.length >= 6 && /^[\p{L}]+[.,!:]?$/u.test(w) ? i : -1)).filter((i) => i >= 0);
  if (!cands.length) return str;
  for (const i of rng.shuffle(cands).slice(0, rng.int(1, Math.min(3, cands.length)))) {
    const w = words[i];
    const at = rng.int(1, w.length - 2);
    words[i] = w.slice(0, at) + rng.pick(ZW) + w.slice(at);
  }
  return words.join(' ');
}

export const hasConfusable = (s) => /[Ͱ-ϿЀ-ӿ]/.test(s) && /[A-Za-z]/.test(s);
export const hasZeroWidth = (s) => /[​-‍⁠﻿]/.test(s);

const FIRST = {
  de: ['Anna', 'Lukas', 'Sabine', 'Reto', 'Claudia', 'Martin', 'Nadine', 'Urs', 'Simone', 'Patrick', 'Andrea', 'Beat'],
  fr: ['Camille', 'Julien', 'Sophie', 'Nicolas', 'Léa', 'Olivier', 'Mathilde', 'Yves', 'Chloé', 'Laurent'],
  it: ['Giulia', 'Marco', 'Chiara', 'Luca', 'Sara', 'Davide', 'Elena', 'Fabio'],
  en: ['Emma', 'James', 'Olivia', 'Daniel', 'Sarah', 'Thomas', 'Laura', 'Michael'],
};
const LAST = {
  de: ['Brunner', 'Keller', 'Hofstetter', 'Zbinden', 'Graber', 'Wyss', 'Ammann', 'Locher', 'Rüegg', 'Baumgartner'],
  fr: ['Rochat', 'Favre', 'Monnier', 'Perrin', 'Dubois', 'Cuendet', 'Jaquier', 'Bovet'],
  it: ['Bernasconi', 'Rusconi', 'Bianchi', 'Galli', 'Ferrari', 'Pedrazzini', 'Lepori'],
  en: ['Carter', 'Hughes', 'Bennett', 'Walsh', 'Morgan', 'Fletcher'],
};

export function person(lang, rng) {
  const first = rng.pick(FIRST[lang]);
  const last = rng.pick(LAST[lang]);
  return { first, last, full: `${first} ${last}` };
}

export function chf(rng, min, max, cents = true) {
  const v = rng.int(min, max);
  const c = cents ? rng.pick(['00', '50', '90', '95', '40', '80']) : '00';
  return `CHF ${v}.${c}`;
}

const pad = (n) => String(n).padStart(2, '0');
export function dateStr(d, lang) {
  return `${pad(d.getUTCDate())}.${pad(d.getUTCMonth() + 1)}.${d.getUTCFullYear()}`;
}
export function addDays(iso, days, hours = 0) {
  const d = new Date(iso);
  d.setUTCDate(d.getUTCDate() + days);
  d.setUTCHours(d.getUTCHours() + hours);
  return d;
}

// Fictional phone ranges only.
export const phone = {
  ch: (rng) => `+41 79 000 00 ${rng.digits(2)}`, // fictional per task brief
  chLandline: (rng) => `+41 58 000 00 ${rng.digits(2)}`,
  uk: (rng) => `+44 7700 900${rng.digits(3)}`, // Ofcom drama range
  us: (rng) => `+1 202 555 01${rng.digits(2)}`, // 555-01xx fiction range
};
