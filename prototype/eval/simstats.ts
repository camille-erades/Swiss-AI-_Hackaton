// Tuning aid (TRAIN split only): distribution of text similarity within a scam family vs across
// families, for the similarity measures used by campaign grouping and type matching.
//   node eval/simstats.ts
import { loadMessages } from './dataset.ts';
import { textSimilarity, tokenSimilarity } from '../src/engine/text.ts';

const train = loadMessages().filter((m) => m.split === 'train');
const text = (m: (typeof train)[number]) => `${m.subject ?? ''}\n${m.body}`;
const measures: Record<string, (a: string, b: string) => number> = { trigram: textSimilarity, token: tokenSimilarity };

function quantiles(xs: number[]): string {
  const s = [...xs].sort((a, b) => a - b);
  const q = (p: number) => s[Math.min(s.length - 1, Math.floor(p * s.length))]?.toFixed(2);
  return `p10=${q(0.1)} p50=${q(0.5)} p90=${q(0.9)} p99=${q(0.99)} max=${s[s.length - 1]?.toFixed(2)}`;
}

for (const [name, f] of Object.entries(measures)) {
  const same: number[] = [];
  const sameLang: number[] = [];
  const diff: number[] = [];
  const diffSameLang: number[] = [];
  for (let i = 0; i < train.length; i++) {
    for (let j = i + 1; j < train.length; j++) {
      const a = train[i];
      const b = train[j];
      const s = f(text(a), text(b));
      if (a.family === b.family) {
        same.push(s);
        if (a.language === b.language) sameLang.push(s);
      } else {
        diff.push(s);
        if (a.language === b.language) diffSameLang.push(s);
      }
    }
  }
  console.log(`${name}: same family          ${quantiles(same)}`);
  console.log(`${name}: same family+language ${quantiles(sameLang)}`);
  console.log(`${name}: other family         ${quantiles(diff)}`);
  console.log(`${name}: other family, same language ${quantiles(diffSameLang)}`);
}
