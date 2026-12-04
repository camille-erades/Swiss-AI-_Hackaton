// Offline evaluation of the detection engine on the synthetic dataset (no LLM, no network).
//
//   node eval/run.ts                         → prints tables, writes eval/results.json + eval/RESULTS.md
//   node eval/run.ts --errors train          → also lists misclassified TRAIN messages (for tuning)
//
// Rules are tuned on `train` only. `dev` and `heldout_unseen` are reported, never inspected:
// --errors refuses any split other than train.
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { VerdictLabel } from '../src/types.ts';
import { analyze, SCAM_THRESHOLD, LEGIT_THRESHOLD, ENGINE_VERSION } from '../src/engine/index.ts';
import { loadMessages, toInput } from './dataset.ts';
import type { DatasetMessage } from './dataset.ts';
import { simulateStream } from './loop.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const LABELS: VerdictLabel[] = ['scam', 'legit', 'uncertain'];
const SPLITS = ['train', 'dev', 'heldout_unseen'] as const;

interface Row {
  id: string;
  split: string;
  family: string;
  expected: VerdictLabel;
  label: string;
  predicted: VerdictLabel;
  score: number;
  signals: string[];
}

function pct(n: number, d: number): string {
  return d ? `${((100 * n) / d).toFixed(1)} %` : 'n/a';
}

function metrics(rows: Row[]) {
  const cm: Record<string, Record<string, number>> = {};
  for (const e of LABELS) cm[e] = { scam: 0, legit: 0, uncertain: 0 };
  for (const r of rows) cm[r.expected][r.predicted]++;
  const n = (e: VerdictLabel) => LABELS.reduce((a, p) => a + cm[e][p], 0);
  const correct = LABELS.reduce((a, l) => a + cm[l][l], 0);
  // Hidden-truth view: how many real scams (label) end up as "scam", and how many genuine (label legit) as "scam".
  const trueScams = rows.filter((r) => r.label === 'scam');
  const trueLegit = rows.filter((r) => r.label === 'legit');
  return {
    n: rows.length,
    confusion: cm,
    accuracy: rows.length ? correct / rows.length : 0,
    scam_recall: n('scam') ? cm.scam.scam / n('scam') : null,
    scam_caught_or_flagged: n('scam') ? (cm.scam.scam + cm.scam.uncertain) / n('scam') : null,
    false_alarm_rate_legit: n('legit') ? cm.legit.scam / n('legit') : null,
    legit_recall: n('legit') ? cm.legit.legit / n('legit') : null,
    uncertain_accuracy: n('uncertain') ? cm.uncertain.uncertain / n('uncertain') : null,
    uncertain_n: n('uncertain'),
    hidden_truth: {
      scam_labelled: trueScams.length,
      scam_labelled_called_legit: trueScams.filter((r) => r.predicted === 'legit').length,
      legit_labelled: trueLegit.length,
      legit_labelled_called_scam: trueLegit.filter((r) => r.predicted === 'scam').length,
    },
  };
}

function familyTable(rows: Row[]) {
  const fams = new Map<string, Row[]>();
  for (const r of rows) {
    const k = `${r.split}|${r.family}`;
    if (!fams.has(k)) fams.set(k, []);
    fams.get(k)!.push(r);
  }
  return [...fams.entries()]
    .map(([k, rs]) => {
      const [split, family] = k.split('|');
      const c = { scam: 0, legit: 0, uncertain: 0 } as Record<VerdictLabel, number>;
      for (const r of rs) c[r.predicted]++;
      return { split, family, expected: rs[0].expected, n: rs.length, ...c, correct: rs.filter((r) => r.predicted === r.expected).length };
    })
    .sort((a, b) => SPLITS.indexOf(a.split as (typeof SPLITS)[number]) - SPLITS.indexOf(b.split as (typeof SPLITS)[number]) || a.family.localeCompare(b.family));
}

function mdConfusion(cm: Record<string, Record<string, number>>): string {
  const lines = ['| expected \\ predicted | scam | legit | uncertain |', '|---|---:|---:|---:|'];
  for (const e of LABELS) lines.push(`| **${e}** | ${cm[e].scam} | ${cm[e].legit} | ${cm[e].uncertain} |`);
  return lines.join('\n');
}

async function main() {
  const args = process.argv.slice(2);
  const errIdx = args.indexOf('--errors');
  const errorsSplit = errIdx >= 0 ? args[errIdx + 1] : undefined;
  if (errorsSplit && errorsSplit !== 'train') {
    console.error('Refusing: misclassified messages may only be listed for the train split (no peeking at dev / heldout).');
    process.exit(2);
  }

  const messages: DatasetMessage[] = loadMessages();
  const rows: Row[] = [];
  for (const m of messages) {
    const { verdict } = await analyze(toInput(m), { types: [], useLlm: false });
    rows.push({ id: m.id, split: m.split, family: m.family, expected: m.expected.verdict, label: m.label, predicted: verdict.verdict, score: verdict.score, signals: verdict.signals });
    if (errorsSplit === 'train' && m.split === 'train' && verdict.verdict !== m.expected.verdict) {
      const exp = new Set(m.expected.signals);
      const got = new Set(verdict.signals);
      console.log(`${m.id} ${m.family} exp=${m.expected.verdict} got=${verdict.verdict} score=${verdict.score}`);
      console.log(`   missing: ${[...exp].filter((s) => !got.has(s)).join(', ')}`);
      console.log(`   extra:   ${[...got].filter((s) => !exp.has(s)).join(', ')}`);
    }
  }

  const perSplit: Record<string, ReturnType<typeof metrics>> = {};
  for (const s of SPLITS) perSplit[s] = metrics(rows.filter((r) => r.split === s));
  const families = familyTable(rows);
  const loops = [];
  for (const s of SPLITS) loops.push(await simulateStream(s, messages.filter((m) => m.split === s)));

  const result = {
    generated_at: new Date().toISOString(),
    engine_version: ENGINE_VERSION,
    mode: 'offline rules, no LLM, no network; links hidden in QR images not passed to the engine',
    thresholds: { scam: SCAM_THRESHOLD, legit: LEGIT_THRESHOLD },
    splits: perSplit,
    families,
    analyst_loop: loops,
  };
  writeFileSync(join(HERE, 'results.json'), `${JSON.stringify(result, null, 2)}\n`);

  // ---- console + markdown ----
  const md: string[] = [];
  md.push('# Engine evaluation (synthetic data)', '');
  md.push(`Engine ${ENGINE_VERSION}, offline rules only (no LLM, no network). Thresholds: scam if score ≥ ${SCAM_THRESHOLD}; legit if score ≤ ${LEGIT_THRESHOLD} and the sender is verified official; otherwise "can't tell".`);
  md.push('Rules were tuned on `train` only. `dev` = new waves of known families; `heldout_unseen` = 4 scam families never seen while building the rules.');
  md.push('Links hidden in QR images are not passed to the engine (OCR / QR decoding is not connected). Regenerate with `npm run eval`.', '');
  md.push('## Summary', '');
  md.push('| split | n | accuracy | scam recall | scam caught or "can\'t tell" | false alarms on legit | legit recall | "can\'t tell" set accuracy |');
  md.push('|---|---:|---:|---:|---:|---:|---:|---:|');
  for (const s of SPLITS) {
    const m = perSplit[s];
    const f = (v: number | null) => (v === null ? 'n/a' : `${(100 * v).toFixed(1)} %`);
    md.push(`| ${s} | ${m.n} | ${f(m.accuracy)} | ${f(m.scam_recall)} | ${f(m.scam_caught_or_flagged)} | ${f(m.false_alarm_rate_legit)} | ${f(m.legit_recall)} | ${f(m.uncertain_accuracy)} (n=${m.uncertain_n}) |`);
  }
  md.push('');
  for (const s of SPLITS) {
    md.push(`## ${s}: confusion matrix`, '', mdConfusion(perSplit[s].confusion), '');
    const ht = perSplit[s].hidden_truth;
    md.push(`Hidden truth: ${ht.scam_labelled_called_legit} of ${ht.scam_labelled} real scams called "legit"; ${ht.legit_labelled_called_scam} of ${ht.legit_labelled} genuine messages called "scam".`, '');
  }
  md.push('## Per family', '', '| split | family | expected | n | → scam | → legit | → can\'t tell | correct |', '|---|---|---|---:|---:|---:|---:|---:|');
  for (const f of families) md.push(`| ${f.split} | ${f.family} | ${f.expected} | ${f.n} | ${f.scam} | ${f.legit} | ${f.uncertain} | ${pct(f.correct, f.n)} |`);
  md.push('', '## The analyst loop (campaigns → alert → new type → recognised)', '');
  md.push('Each split is replayed as one mixed stream in time order through the full app (engine + default campaign grouping + alerts), starting with an empty type store. A simulated analyst handles every alert: if most of the alerted campaign is scam, they add a type from it (name only; examples and signals come from the campaign, no hand-written keywords), otherwise they certify it safe. Grouping and type-matching thresholds were tuned on `train` only.', '');
  md.push('| split | messages | alerts | types added | certified safe | campaigns | genuine/ambiguous wrongly matched to a type | automatic / needed a human |', '|---|---:|---:|---:|---:|---:|---:|---:|');
  for (const l of loops) md.push(`| ${l.split} | ${l.messages} | ${l.alerts} | ${l.types_added} | ${l.certified_safe} | ${l.campaigns} | ${l.false_type_matches} / ${l.non_scam_messages} | ${l.counters.automatic} / ${l.counters.needed_human} |`);
  md.push('');
  for (const l of loops) {
    md.push(`### ${l.split}`, '', '| scam family | n | before its type: scam / can\'t tell / legit | type added after n-th variant | later variants recognised as that type | wrong type |', '|---|---:|---:|---:|---:|---:|');
    for (const f of l.families) md.push(`| ${f.family} | ${f.n} | ${f.scam_before_type} / ${f.uncertain_before_type} / ${f.legit_before_type} | ${f.type_added_after ?? 'never'} | ${f.recognised_after_type} / ${f.after_type} | ${f.wrong_type} |`);
    md.push('');
  }
  writeFileSync(join(HERE, 'RESULTS.md'), `${md.join('\n')}\n`);
  console.log(md.join('\n'));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
