#!/usr/bin/env node
// Regenerates messages.jsonl, signals.json and brands.json from the family
// definitions. Deterministic: same seed -> byte-identical output.
//
//   node prototype/data/synthetic/scripts/generate.mjs [--seed tcs-synth-v1]
//
// No network access, no API keys. All text is template-written for this dataset.

import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildFamily } from './lib/build.mjs';
import { SIGNALS, BRANDS, SHORTENERS, FREE_HOSTING_SUFFIXES, FREEMAIL } from './lib/vocab.mjs';
import * as tcs from './families/known-tcs.mjs';
import * as general from './families/known-general.mjs';
import * as heldout from './families/heldout.mjs';
import * as legit from './families/legit.mjs';
import * as uncertain from './families/uncertain.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, '..');
const args = process.argv.slice(2);
const seed = args.includes('--seed') ? args[args.indexOf('--seed') + 1] : 'tcs-synth-v1';

const families = [tcs, general, heldout, legit, uncertain].flatMap((m) => Object.values(m));
let all = [];
for (const def of families) all = all.concat(buildFamily(def, seed));

// inbox order: by time, then family/campaign for ties
all.sort((a, b) => a.received_at.localeCompare(b.received_at) || a.family.localeCompare(b.family) || a.campaign_id.localeCompare(b.campaign_id));

const ordered = all.map((m, i) => {
  const { family, campaign_id, split, label, brand_claimed, received_at, channel, language, expected, variant, ...content } = m;
  return {
    id: `syn-${String(i + 1).padStart(4, '0')}`,
    channel,
    language,
    label,
    family,
    campaign_id,
    split,
    brand_claimed,
    received_at,
    ...content,
    expected,
    variant,
    synthetic: true,
  };
});

writeFileSync(join(outDir, 'messages.jsonl'), ordered.map((m) => JSON.stringify(m)).join('\n') + '\n');

const signals = Object.fromEntries(Object.entries(SIGNALS).map(([id, [polarity, description]]) => [id, { polarity, description }]));
writeFileSync(join(outDir, 'signals.json'), JSON.stringify(signals, null, 2) + '\n');

writeFileSync(
  join(outDir, 'brands.json'),
  JSON.stringify(
    {
      _warning: 'SYNTHETIC allow-list for the prototype. Only tcs.ch and admin.ch are real domains; every other brand, handle and number is fictional.',
      brands: BRANDS,
      shorteners: SHORTENERS,
      free_hosting_suffixes: FREE_HOSTING_SUFFIXES,
      freemail_domains: FREEMAIL,
    },
    null,
    2,
  ) + '\n',
);

const by = (k) => ordered.reduce((acc, m) => ((acc[m[k]] = (acc[m[k]] || 0) + 1), acc), {});
console.log(`wrote ${ordered.length} messages (seed ${seed})`);
console.log('label', by('label'));
console.log('split', by('split'));
console.log('language', by('language'));
console.log('channel', by('channel'));
