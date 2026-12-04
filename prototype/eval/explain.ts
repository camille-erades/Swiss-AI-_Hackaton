// Explain the engine's verdict for TRAIN messages (tuning aid). Refuses dev / heldout ids.
//   node eval/explain.ts syn-0127 [syn-0042 ...]
import { analyze } from '../src/engine/index.ts';
import { loadMessages, toInput } from './dataset.ts';

const ids = new Set(process.argv.slice(2));
for (const m of loadMessages()) {
  if (!ids.has(m.id)) continue;
  if (m.split !== 'train') {
    console.log(`${m.id}: not in train split — refusing to show it.`);
    continue;
  }
  const { verdict } = await analyze(toInput(m), { types: [], useLlm: false });
  console.log(`${m.id} ${m.family} expected=${m.expected.verdict} got=${verdict.verdict} score=${verdict.score}`);
  for (const r of verdict.reasons) console.log(`  ${r.weight >= 0 ? '+' : ''}${r.weight}  ${r.signal}: ${r.text_en}`);
  console.log(`  signals: ${verdict.signals.join(', ')}`);
}
