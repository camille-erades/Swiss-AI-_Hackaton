// Tuning aid (TRAIN split only): how well do semantic similarities separate scam families, also
// across languages? Compares embeddings of the message text, embeddings of the LLM's English
// fingerprint, and fingerprint word overlap. Uses the eval cache (eval/.cache/), so re-runs are free.
//   node --env-file=<secrets> --env-file=<llm settings> eval/semstats-online.ts
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseInput } from '../src/engine/parse.ts';
import { cosine, fingerprintSimilarity } from '../src/engine/llmSemantic.ts';
import { tokenSimilarity } from '../src/engine/text.ts';
import { loadMessages, toInput } from './dataset.ts';
import { onlineSetup } from './online.ts';

const setup = onlineSetup(dirname(fileURLToPath(import.meta.url)));
if (!setup?.embedder) {
  console.error('needs LLM + EMBED_MODEL configured');
  process.exit(2);
}
const train = loadMessages().filter((m) => m.split === 'train');
const fps: string[] = [];
for (const m of train) fps.push((await setup.wording.analyze(parseInput(toInput(m)))).fingerprint ?? '');
const texts = train.map((m) => `${m.subject ?? ''}\n${m.body}`.trim());
const embText = await setup.embedder.embed(texts);
const embFp = await setup.embedder.embed(fps.map((f) => f || '-'));
setup.cache.flush();

const measures: Record<string, (i: number, j: number) => number> = {
  'offline text': (i, j) => tokenSimilarity(texts[i], texts[j]),
  'emb(text)': (i, j) => cosine(embText[i], embText[j]),
  'emb(fingerprint)': (i, j) => cosine(embFp[i], embFp[j]),
  'fingerprint words': (i, j) => fingerprintSimilarity(fps[i], fps[j]),
  'mean emb(text), emb(fingerprint)': (i, j) => (cosine(embText[i], embText[j]) + cosine(embFp[i], embFp[j])) / 2,
};

function q(xs: number[]): string {
  const s = [...xs].sort((a, b) => a - b);
  const p = (x: number) => s[Math.min(s.length - 1, Math.floor(x * s.length))]?.toFixed(2);
  return `p10=${p(0.1)} p50=${p(0.5)} p90=${p(0.9)} p99=${p(0.99)} max=${s[s.length - 1]?.toFixed(2)}`;
}

const isScam = (i: number) => train[i].expected.verdict === 'scam';
for (const [name, f] of Object.entries(measures)) {
  const sameXLang: number[] = [];
  const sameLang: number[] = [];
  const diff: number[] = [];
  const legitVsScam: number[] = [];
  for (let i = 0; i < train.length; i++) {
    for (let j = i + 1; j < train.length; j++) {
      const s = f(i, j);
      const a = train[i];
      const b = train[j];
      if (a.family === b.family) (a.language === b.language ? sameLang : sameXLang).push(s);
      else {
        diff.push(s);
        if (isScam(i) !== isScam(j) && (a.label === 'legit' || b.label === 'legit')) legitVsScam.push(s);
      }
    }
  }
  console.log(`\n${name}`);
  console.log(`  same family, same language : ${q(sameLang)}`);
  console.log(`  same family, other language: ${q(sameXLang)}`);
  console.log(`  other family               : ${q(diff)}`);
  console.log(`  genuine vs scam            : ${q(legitVsScam)}`);
  // best single threshold: maximise (same-family pairs above) - (other-family pairs above) * 5
  let best = { t: 0, tpr: 0, fpr: 0, score: -1 };
  const same = [...sameLang, ...sameXLang];
  for (let t = 0.05; t < 1; t += 0.01) {
    const tpr = same.filter((x) => x >= t).length / same.length;
    const fpr = diff.filter((x) => x >= t).length / diff.length;
    const score = tpr - 20 * fpr;
    if (score > best.score) best = { t, tpr, fpr, score };
  }
  const xl = sameXLang.filter((x) => x >= best.t).length / Math.max(1, sameXLang.length);
  console.log(`  threshold ${best.t.toFixed(2)}: same-family pairs above ${(100 * best.tpr).toFixed(1)} % (cross-language ${(100 * xl).toFixed(1)} %), other-family above ${(100 * best.fpr).toFixed(2)} %`);
}
console.error(`usage: ${JSON.stringify(setup.usage)}`);
