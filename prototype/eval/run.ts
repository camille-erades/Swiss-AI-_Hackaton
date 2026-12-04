// Evaluation of the detection engine on the synthetic dataset.
//
//   node eval/run.ts                         → offline (rules only, no network); writes eval/results.json + eval/RESULTS.md
//   node eval/run.ts --errors train          → also lists misclassified TRAIN messages (for tuning)
//   node --env-file=<secrets outside repo> --env-file=<llm settings outside repo> eval/run.ts --online
//                                            → also runs the engine with the LLM wording check; answers are cached
//                                              in eval/.cache/ (gitignored), writes eval/results-online.json
//   ... --online --splits train              → online on train only (tuning; nothing written)
//
// Rules, prompt and thresholds are tuned on `train` only. `dev` and `heldout_unseen` are reported, never
// inspected: --errors refuses any split other than train. Reports never name the provider or model.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { VerdictLabel } from '../src/types.ts';
import { analyze, SCAM_THRESHOLD, LEGIT_THRESHOLD, ENGINE_VERSION } from '../src/engine/index.ts';
import type { EngineOptions } from '../src/engine/index.ts';
import { LLM_WEIGHT_FACTOR, LLM_OPINION_MIN_CONF, LLM_MAX_ADD } from '../src/engine/llmCombine.ts';
import { LlmCreditError } from '../src/engine/llm.ts';
import { loadMessages, toInput } from './dataset.ts';
import type { DatasetMessage } from './dataset.ts';
import { simulateStream } from './loop.ts';
import { SemanticIndex } from '../src/engine/llmSemantic.ts';
import { createDefaultCampaignEngine } from '../src/campaigns/index.ts';
import type { StreamLoop } from './loop.ts';
import { onlineSetup, warmUp } from './online.ts';
import { handMaintainedBlocks } from './handMaintained.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const LABELS: VerdictLabel[] = ['scam', 'legit', 'uncertain'];
const SPLITS = ['train', 'dev', 'heldout_unseen'] as const;
const ONLINE_FILE = join(HERE, 'results-online.json');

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
type Metrics = ReturnType<typeof metrics>;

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
type FamilyRow = ReturnType<typeof familyTable>[number];

function mdConfusion(cm: Record<string, Record<string, number>>): string {
  const lines = ['| expected \\ predicted | scam | legit | uncertain |', '|---|---:|---:|---:|'];
  for (const e of LABELS) lines.push(`| **${e}** | ${cm[e].scam} | ${cm[e].legit} | ${cm[e].uncertain} |`);
  return lines.join('\n');
}

const f1 = (v: number | null | undefined) => (v === null || v === undefined ? 'n/a' : `${(100 * v).toFixed(1)} %`);

interface ModeResult {
  mode: 'offline' | 'online';
  splits: Record<string, Metrics>;
  families: FamilyRow[];
  analyst_loop: StreamLoop[];
  llm_failures?: number;
}

async function evaluate(mode: 'offline' | 'online', messages: DatasetMessage[], splits: readonly string[], engine: EngineOptions, errorsSplit?: string): Promise<ModeResult> {
  const rows: Row[] = [];
  let llmFailures = 0;
  for (const m of messages) {
    if (!splits.includes(m.split)) continue;
    const { verdict } = await analyze(toInput(m), { types: [], ...engine });
    if (mode === 'online' && verdict.wording_engine.startsWith('offline-rules (LLM failed')) llmFailures++;
    rows.push({ id: m.id, split: m.split, family: m.family, expected: m.expected.verdict, label: m.label, predicted: verdict.verdict, score: verdict.score, signals: verdict.signals });
    if (errorsSplit === 'train' && m.split === 'train' && verdict.verdict !== m.expected.verdict) {
      const exp = new Set(m.expected.signals);
      const got = new Set(verdict.signals);
      console.log(`[${mode}] ${m.id} ${m.family} exp=${m.expected.verdict} got=${verdict.verdict} score=${verdict.score}`);
      console.log(`   missing: ${[...exp].filter((s) => !got.has(s)).join(', ')}`);
      console.log(`   extra:   ${[...got].filter((s) => !exp.has(s)).join(', ')}`);
    }
  }
  const perSplit: Record<string, Metrics> = {};
  for (const s of splits) perSplit[s] = metrics(rows.filter((r) => r.split === s));
  const loops: StreamLoop[] = [];
  for (const s of splits) {
    // Fresh semantic index per stream; offline never uses one.
    const semantic = mode === 'online' ? new SemanticIndex() : undefined;
    const campaigns = createDefaultCampaignEngine({ semantic: semantic ?? null });
    loops.push(await simulateStream(s, messages.filter((m) => m.split === s), { engine: { ...engine, semantic }, campaigns, debugWrongTypes: errorsSplit === 'train' && s === 'train' }));
  }
  return { mode, splits: perSplit, families: familyTable(rows), analyst_loop: loops, llm_failures: mode === 'online' ? llmFailures : undefined };
}

function summaryTable(md: string[], results: ModeResult[]) {
  md.push('| split | mode | n | accuracy | scam recall | scam caught or "can\'t tell" | false alarms on legit | legit recall | "can\'t tell" set accuracy |');
  md.push('|---|---|---:|---:|---:|---:|---:|---:|---:|');
  for (const s of SPLITS) {
    for (const r of results) {
      const m = r.splits[s];
      if (!m) continue;
      md.push(`| ${s} | ${r.mode} | ${m.n} | ${f1(m.accuracy)} | ${f1(m.scam_recall)} | ${f1(m.scam_caught_or_flagged)} | ${f1(m.false_alarm_rate_legit)} | ${f1(m.legit_recall)} | ${f1(m.uncertain_accuracy)} (n=${m.uncertain_n}) |`);
    }
  }
  md.push('');
}

function loopTable(md: string[], results: ModeResult[]) {
  md.push('| split | mode | messages | alerts | types added | certified safe | campaigns | multi-language campaigns | campaigns per scam family | campaign purity | later variants recognised as their type | scam variants given another family\'s type | genuine/ambiguous wrongly matched to a type | automatic / needed a human |');
  md.push('|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|');
  for (const s of SPLITS) {
    for (const r of results) {
      const l = r.analyst_loop.find((x) => x.split === s);
      if (!l) continue;
      const g = l.grouping;
      md.push(`| ${s} | ${r.mode} | ${l.messages} | ${l.alerts} | ${l.types_added} | ${l.certified_safe} | ${l.campaigns} | ${g?.multilingual_campaigns ?? 'n/a'} | ${g?.campaigns_per_scam_family ?? 'n/a'} | ${g ? f1(g.purity) : 'n/a'} | ${l.families.reduce((a, f) => a + f.recognised_after_type, 0)} / ${l.families.reduce((a, f) => a + f.after_type, 0)} | ${l.families.reduce((a, f) => a + f.wrong_type, 0)} | ${l.false_type_matches} / ${l.non_scam_messages} | ${l.counters.automatic} / ${l.counters.needed_human} |`);
    }
  }
  md.push('');
}

async function main() {
  const args = process.argv.slice(2);
  const errIdx = args.indexOf('--errors');
  const errorsSplit = errIdx >= 0 ? args[errIdx + 1] : undefined;
  if (errorsSplit && errorsSplit !== 'train') {
    console.error('Refusing: misclassified messages may only be listed for the train split (no peeking at dev / heldout).');
    process.exit(2);
  }
  const online = args.includes('--online');
  const splIdx = args.indexOf('--splits');
  const splits: readonly string[] = splIdx >= 0 ? args[splIdx + 1].split(',') : SPLITS;
  const partial = splits.length !== SPLITS.length;

  const messages: DatasetMessage[] = loadMessages();
  const offline = await evaluate('offline', messages, splits, { useLlm: false }, errorsSplit);

  let onlineRes: (ModeResult & { generated_at: string; usage?: unknown; model: string }) | undefined;
  if (online) {
    const setup = onlineSetup(HERE);
    if (!setup) {
      console.error('--online: no LLM configured (LLM_BASE_URL, LLM_MODEL and a key via LLM_API_KEY / LLM_API_KEY_ENV).');
      process.exit(2);
    }
    const subset = messages.filter((m) => splits.includes(m.split));
    try {
      const w = await warmUp(setup, subset);
      if (w.failed) console.error(`  ${w.failed} LLM calls failed in warm-up (will fall back to offline rules or retry)`);
      const r = await evaluate('online', messages, splits, { wording: setup.wording, embedder: setup.embedder, semantic: new SemanticIndex() }, errorsSplit);
      setup.cache.flush();
      onlineRes = { ...r, generated_at: new Date().toISOString(), usage: setup.usage, model: 'open-weight LLM (online)' };
    } catch (err) {
      setup.cache.flush();
      if (err instanceof LlmCreditError) {
        console.error('Stopped: the LLM endpoint reports no credit (HTTP 402). Cached answers are kept; re-run later.');
        process.exit(3);
      }
      throw err;
    }
    console.error(`  LLM usage this run (uncached calls): ${JSON.stringify(setup.usage)}`);
    if (!partial) writeFileSync(ONLINE_FILE, `${JSON.stringify(onlineRes, null, 2)}\n`);
  } else if (existsSync(ONLINE_FILE)) {
    onlineRes = JSON.parse(readFileSync(ONLINE_FILE, 'utf8'));
  }

  if (partial) {
    // Tuning run: print, write nothing.
    const md: string[] = [];
    summaryTable(md, onlineRes && online ? [offline, onlineRes] : [offline]);
    loopTable(md, onlineRes && online ? [offline, onlineRes] : [offline]);
    for (const r of onlineRes && online ? [offline, onlineRes] : [offline]) {
      for (const l of r.analyst_loop) {
        const wrong = l.families.reduce((a, f) => a + f.wrong_type, 0);
        const rec = l.families.reduce((a, f) => a + f.recognised_after_type, 0);
        const after = l.families.reduce((a, f) => a + f.after_type, 0);
        md.push(`${l.split} ${r.mode}: later variants recognised ${rec}/${after}, wrong type ${wrong}`);
      }
    }
    console.log(md.join('\n'));
    return;
  }

  const result = {
    generated_at: new Date().toISOString(),
    engine_version: ENGINE_VERSION,
    mode: 'offline rules, no LLM, no network; links hidden in QR images not passed to the engine',
    thresholds: { scam: SCAM_THRESHOLD, legit: LEGIT_THRESHOLD },
    splits: offline.splits,
    families: offline.families,
    analyst_loop: offline.analyst_loop,
  };
  writeFileSync(join(HERE, 'results.json'), `${JSON.stringify(result, null, 2)}\n`);

  // ---- console + markdown ----
  const both = onlineRes ? [offline, onlineRes] : [offline];
  const md: string[] = [];
  md.push('# Engine evaluation (synthetic data)', '');
  md.push(`Engine ${ENGINE_VERSION}. Thresholds: scam if score ≥ ${SCAM_THRESHOLD}; legit if score ≤ ${LEGIT_THRESHOLD} and the sender is verified official; otherwise "can't tell".`);
  md.push('- **offline**: deterministic rules only, no network.');
  md.push(
    onlineRes
      ? `- **online**: the same rules plus the LLM wording check with an ${onlineRes.model} (results from ${onlineRes.generated_at.slice(0, 10)}). LLM-only signals count ${LLM_WEIGHT_FACTOR}× their weight, the model's opinion counts only at confidence ≥ ${LLM_OPINION_MIN_CONF}, and the LLM adds at most +${LLM_MAX_ADD} to the score. Calls that fail fall back to the offline rules (${onlineRes.llm_failures ?? 0} fell back).`
      : '- **online**: not run yet (`node --env-file=<secrets> --env-file=<llm settings> eval/run.ts --online`).',
  );
  md.push('', 'Rules, prompt and thresholds were tuned on `train` only. `dev` = new waves of known families; `heldout_unseen` = 4 scam families never seen while building the rules or the prompt.');
  md.push('Links hidden in QR images are not passed to the engine (OCR / QR decoding is not part of this eval). Regenerate with `npm run eval` (offline; keeps the last online results) or with `--online`.', '');
  md.push('> **Caveat — held-out contamination (2026-12-04):** the offline verification-code rule (`src/engine/content.ts`, `asksForCode`) was strengthened after a live demo of a held-out family missed German wording ("Bestätigungscode … hier zurück"). The new patterns were written from first principles for DE/FR/IT/EN and tested on new hand-written examples (`test/codeRequest.test.ts`), not on dataset text, but the change was triggered by a held-out miss, so the `heldout_unseen` score of `breakdown-verification-code` (offline 3/8 → 7/8 scam) is no longer a clean measurement. The other three held-out families are unaffected.', '');
  md.push('## Summary: offline vs online', '');
  summaryTable(md, both);
  const resultsFile = join(HERE, 'RESULTS.md');
  const kept = existsSync(resultsFile) ? handMaintainedBlocks(readFileSync(resultsFile, 'utf8')) : '';
  if (kept) md.push(kept, '');
  md.push('## The analyst loop (campaigns → alert → new type → recognised)', '');
  md.push('Each split is replayed as one mixed stream in time order through the full app (engine + default campaign grouping + alerts), starting with an empty type store. The stream mixes German, French, Italian and English variants of each family. A simulated analyst handles every alert: if most of the alerted campaign is scam, they add a type from it (name only; examples and signals come from the campaign, no hand-written keywords), otherwise they certify it safe. "Needed a human" counts every report that was "can\'t tell" or sat in a campaign with an open alert. Grouping and type-matching thresholds were tuned on `train` only.', '');
  loopTable(md, both);
  md.push(
    'Online, campaigns use the semantic similarity of `src/engine/llmSemantic.ts` (mean of the cosines of the multilingual text embedding and of the embedding of the LLM\'s English fingerprint; thresholds tuned on train pairs only), so DE/FR/IT/EN variants of one wave share a campaign and reach the burst alert sooner: fewer campaigns per family, more types added early, and many more later variants recognised automatically. Known limitation: neighbouring families that mean almost the same thing (fake TCS renewal vs fake ETI cover, fake Meta verification vs fake bank lock) end up in one campaign, so the type created from it also catches the neighbour ("another family\'s type"). The offline mode shows the same pairs, but less often.',
    '',
  );
  for (const s of SPLITS) {
    md.push(`## ${s}: confusion matrix`, '');
    for (const r of both) {
      const m = r.splits[s];
      if (!m) continue;
      md.push(`**${r.mode}**`, '', mdConfusion(m.confusion), '');
      const ht = m.hidden_truth;
      md.push(`Hidden truth: ${ht.scam_labelled_called_legit} of ${ht.scam_labelled} real scams called "legit"; ${ht.legit_labelled_called_scam} of ${ht.legit_labelled} genuine messages called "scam".`, '');
    }
  }
  md.push('## Per family', '', '| split | family | expected | n | mode | → scam | → legit | → can\'t tell | correct |', '|---|---|---|---:|---|---:|---:|---:|---:|');
  for (const f of offline.families) {
    for (const r of both) {
      const x = r.families.find((y) => y.split === f.split && y.family === f.family);
      if (x) md.push(`| ${f.split} | ${f.family} | ${f.expected} | ${f.n} | ${r.mode} | ${x.scam} | ${x.legit} | ${x.uncertain} | ${pct(x.correct, x.n)} |`);
    }
  }
  md.push('');
  for (const r of both) {
    for (const l of r.analyst_loop) {
      md.push(`### Analyst loop, ${l.split} (${r.mode})`, '', '| scam family | n | before its type: scam / can\'t tell / legit | type added after n-th variant | later variants recognised as that type | wrong type |', '|---|---:|---:|---:|---:|---:|');
      for (const f of l.families) md.push(`| ${f.family} | ${f.n} | ${f.scam_before_type} / ${f.uncertain_before_type} / ${f.legit_before_type} | ${f.type_added_after ?? 'never'} | ${f.recognised_after_type} / ${f.after_type} | ${f.wrong_type} |`);
      md.push('');
    }
  }
  writeFileSync(join(HERE, 'RESULTS.md'), `${md.join('\n')}\n`);
  console.log(md.slice(0, 40).join('\n'));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
