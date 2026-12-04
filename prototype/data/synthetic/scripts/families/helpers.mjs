// Small builders shared by the family files.
// Every non-tcs.ch domain in this folder is INVENTED for the dataset. Never fetch them.

import { phone } from '../lib/text.mjs';

export const AUTH = {
  pass: { spf: 'pass', dkim: 'pass', dmarc: 'pass' },
  // scammer-owned domain with its own valid SPF/DKIM: passing auth is not a safety signal
  ownDomain: [
    { spf: 'pass', dkim: 'pass', dmarc: 'pass' },
    { spf: 'pass', dkim: 'none', dmarc: 'none' },
    { spf: 'pass', dkim: 'pass', dmarc: 'bestguesspass' },
  ],
  spoof: [
    { spf: 'fail', dkim: 'none', dmarc: 'fail' },
    { spf: 'softfail', dkim: 'none', dmarc: 'fail' },
  ],
  messy: [
    { spf: 'none', dkim: 'pass', dmarc: 'none' },
    { spf: 'softfail', dkim: 'none', dmarc: 'none' },
    { spf: 'pass', dkim: 'fail', dmarc: 'permerror' },
    { spf: 'none', dkim: 'none', dmarc: 'none' },
  ],
};

// from(rng, lang) -> {name, address, kind}
// names: string | {de, fr, it, en}; locals: list; domains: [{host, kind}]
export function fromPool(names, locals, domains) {
  return (rng, lang) => {
    const nm = typeof names === 'function' ? names(rng, lang) : Array.isArray(names) ? rng.pick(names) : rng.pick(names[lang] || names.de);
    const d = rng.pick(domains);
    return { name: nm, address: `${rng.pick(locals)}@${d.host}`, kind: d.kind };
  };
}

export const num = {
  ch: (rng) => phone.ch(rng),
  uk: (rng) => phone.uk(rng),
  us: (rng) => phone.us(rng),
};

export const L = (host, kind, paths) => ({ host, kind, paths });
