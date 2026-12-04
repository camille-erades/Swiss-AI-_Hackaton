// Live demo / rehearsal driver: runs the whole demo story against a RUNNING server.
//
//   node scripts/demo.ts --scenario unseen-sms-code
//   node scripts/demo.ts --scenario unseen-qr-parking --pause          (Enter between steps)
//   echo "Your message" | node scripts/demo.ts --scenario jury-typed
//   node scripts/demo.ts --scenario unseen-sms-code --online --env-file=/path/outside/repo/llm.env
//
// Steps: reset → unseen scam → wave of variants (+ genuine messages) → new-type alert →
// simulated analyst adds the type → next variant recognised → early-warning feed item.
// Prints the counter "handled automatically vs needed a human" after each step.
// Posts to /api/reports directly, so it works even without the /api/simulate routes.
//
// Options: --base http://localhost:3000  --variants 5  --languages de,fr,it,en  --interval-ms 800
//          --seed 1  --legit 2  --channel sms (jury-typed)  --prompt "<kind>" (online)  --no-reset
//          --no-analyst  --pause  --json (machine-readable summary at the end)
import { existsSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { buildOfflinePlan, buildTypedPlan, SCENARIOS, guessFamily } from '../src/simulator/index.ts';
import type { AttackPlan, PlannedMessage } from '../src/simulator/index.ts';
import { generateCampaign, llmConfigFromEnv, planFromGenerated } from '../src/simulator/online.ts';

type Args = Record<string, string | boolean>;

function parseArgs(argv: string[]): Args {
  const a: Args = {};
  for (let i = 0; i < argv.length; i++) {
    const t = argv[i];
    if (!t.startsWith('--')) continue;
    const eq = t.indexOf('=');
    if (eq > 0) a[t.slice(2, eq)] = t.slice(eq + 1);
    else if (argv[i + 1] !== undefined && !argv[i + 1].startsWith('--')) a[t.slice(2)] = argv[++i];
    else a[t.slice(2)] = true;
  }
  return a;
}

const args = parseArgs(process.argv.slice(2));
const BASE = String(args.base ?? 'http://localhost:3000').replace(/\/+$/, '');
const SCENARIO = String(args.scenario ?? 'unseen-sms-code');
const VARIANTS = Number(args.variants ?? 5);
const INTERVAL = Number(args['interval-ms'] ?? 800);
const SEED = Number(args.seed ?? 1);
const LEGIT = Number(args.legit ?? 2);
const PAUSE = Boolean(args.pause);
const ALL_SCENARIOS = [...Object.keys(SCENARIOS), 'jury-typed'];

if (args.help || !ALL_SCENARIOS.includes(SCENARIO)) {
  console.log(`usage: node scripts/demo.ts --scenario <${ALL_SCENARIOS.join('|')}> [--pause] [--online] [--base URL]`);
  process.exit(args.help ? 0 : 2);
}

for (const [k, v] of Object.entries(args)) if (k === 'env-file' && typeof v === 'string') {
  if (existsSync(v)) process.loadEnvFile(v);
  else console.warn('[env] env file not found (ignored)');
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function api(method: string, path: string, body?: unknown): Promise<{ status: number; json: any }> {
  const res = await fetch(BASE + path, {
    method,
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let json: any = null;
  try {
    json = await res.json();
  } catch {
    /* empty */
  }
  return { status: res.status, json };
}

const rl = PAUSE ? createInterface({ input: process.stdin, output: process.stdout }) : undefined;
async function step(title: string): Promise<void> {
  console.log(`\n━━ ${title} ━━`);
  if (rl) await rl.question('   (Enter to continue) ');
}

async function counter(): Promise<{ reports: number; automatic: number; needed_human: number }> {
  const s = await api('GET', '/api/stats');
  const c = s.json ?? { reports: 0, automatic: 0, needed_human: 0 };
  console.log(`   ▸ counter: ${c.reports} reports · ${c.automatic} handled automatically · ${c.needed_human} needed a human`);
  return c;
}

const ICON: Record<string, string> = { scam: '🚩 SCAM', legit: '✅ LEGIT', uncertain: '❔ CAN\'T TELL' };

interface Sent {
  m: PlannedMessage;
  report?: any;
}

async function send(m: PlannedMessage): Promise<Sent> {
  const r = await api('POST', '/api/reports', m.input);
  if (r.status !== 201) {
    console.log(`   #${m.seq} [${m.role}/${m.language}] ERROR ${r.status} ${JSON.stringify(r.json)}`);
    return { m };
  }
  const v = r.json.verdict;
  const preview = `${m.input.subject ? m.input.subject + ' — ' : ''}${m.input.text ?? ''}`.replace(/\s+/g, ' ').slice(0, 90);
  console.log(`   #${m.seq} [${m.role}/${m.language}/${m.input.channel}] ${ICON[v.verdict] ?? v.verdict} (${Math.round(v.confidence * 100)}%)${v.type_name ? ` · type "${v.type_name}"` : ''} · ${v.campaign_id} · ${r.json.handled_by}`);
  console.log(`       "${preview}…"`);
  for (const reason of v.reasons.filter((x: any) => x.weight > 0).slice(0, 3)) console.log(`       – ${reason.text_en}`);
  return { m, report: r.json };
}

async function readStdin(): Promise<string> {
  if (process.stdin.isTTY) {
    const q = createInterface({ input: process.stdin, output: process.stdout });
    const line = await q.question('Paste the jury message (one line), then Enter:\n> ');
    q.close();
    return line;
  }
  const chunks: Buffer[] = [];
  for await (const c of process.stdin) chunks.push(c as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

async function buildPlan(): Promise<AttackPlan> {
  const languages = typeof args.languages === 'string' ? args.languages : undefined;
  if (SCENARIO === 'jury-typed') {
    const text = typeof args.text === 'string' ? args.text : await readStdin();
    if (!text.trim()) throw new Error('no message given on stdin');
    const cfg = args.online ? llmConfigFromEnv() : undefined;
    if (cfg) {
      try {
        return planFromGenerated(await generateCampaign(cfg, { seedText: text, variants: VARIANTS, languages, legit: LEGIT, seed: SEED }), { variants: VARIANTS, legit: LEGIT, seed: SEED });
      } catch (err) {
        console.log(`   (LLM variants failed: ${(err as Error).message}; using offline variants)`);
      }
    }
    return buildTypedPlan({ text, channel: (args.channel as any) ?? 'sms', variants: VARIANTS, legit: LEGIT, seed: SEED });
  }
  const family = SCENARIOS[SCENARIO].family;
  if (args.online) {
    const cfg = llmConfigFromEnv();
    if (!cfg) console.log('   (no LLM configured: offline replay of the held-out family)');
    else {
      try {
        const prompt = typeof args.prompt === 'string' ? args.prompt : SCENARIOS[SCENARIO].title;
        return planFromGenerated(await generateCampaign(cfg, { prompt, variants: VARIANTS, languages, legit: LEGIT, seed: SEED }), { variants: VARIANTS, legit: LEGIT, seed: SEED });
      } catch (err) {
        console.log(`   (LLM generation failed: ${(err as Error).message}; offline replay instead)`);
      }
    }
  }
  return buildOfflinePlan({ family: family ?? guessFamily(String(args.prompt ?? '')), variants: VARIANTS, languages, legit: LEGIT, seed: SEED });
}

async function main(): Promise<void> {
  const health = await api('GET', '/api/health').catch(() => null);
  if (!health || health.status !== 200) {
    console.error(`No server at ${BASE}. Start it first: cd prototype && node src/server.ts`);
    process.exit(1);
  }
  console.log(`TCS scam check demo · scenario ${SCENARIO} · server ${BASE} · LLM wording check ${health.json.llm}`);

  if (!args['no-reset']) {
    const r = await api('POST', '/api/demo/reset');
    if (r.status === 200) console.log('   demo state reset');
    else console.log(`   (reset not available: HTTP ${r.status}; to start clean, stop the server and delete prototype/var/store.json)`);
  }

  const plan = await buildPlan();
  console.log(`   attack: "${plan.label}" (${plan.generated_by}${plan.fallback_reason ? `; ${plan.fallback_reason}` : ''})`);
  for (const g of plan.guard_notes) console.log(`   guard: ${g}`);
  for (const n of plan.notes) console.log(`   note: ${n}`);
  const before = await counter();

  await step('1. An unseen scam arrives');
  const first = await send(plan.first);
  await counter();

  await step(`2. A wave of ${plan.wave.filter((m) => m.role === 'variant').length} variants (+${plan.wave.filter((m) => m.role === 'legit').length} genuine messages)`);
  const wave: Sent[] = [];
  for (let i = 0; i < plan.wave.length; i++) {
    if (i > 0 && INTERVAL > 0) await sleep(INTERVAL);
    wave.push(await send(plan.wave[i]));
  }
  const attackReports = [first, ...wave.filter((w) => w.m.role === 'variant')].map((s) => s.report).filter(Boolean);
  const byCampaign = new Map<string, number>();
  for (const r of attackReports) byCampaign.set(r.verdict.campaign_id, (byCampaign.get(r.verdict.campaign_id) ?? 0) + 1);
  console.log(`   grouping: ${attackReports.length} attack messages → ${byCampaign.size} campaign(s): ${[...byCampaign.entries()].map(([c, n]) => `${c} ×${n}`).join(', ')}`);
  const legitWrong = wave.filter((w) => w.m.role === 'legit' && w.report && w.report.verdict.verdict === 'scam').length;
  console.log(`   genuine messages flagged as scam: ${legitWrong}`);
  await counter();

  await step('3. New-type alert for the TCS analyst');
  const alerts = (await api('GET', '/api/alerts?status=open')).json ?? [];
  const ourIds = new Set(attackReports.map((r: any) => r.id));
  const ours = alerts.filter((a: any) => ourIds.has(a.report_id) || byCampaign.has(a.campaign_id));
  for (const a of ours) console.log(`   ⚠ ${a.kind} alert ${a.id} on ${a.campaign_id} (${a.campaign?.report_ids?.length ?? '?'} reports): ${a.reason_en}`);
  if (!ours.length) console.log('   no open alert for this attack (the engine flagged it on its own, see verdicts above)');

  let typeId: string | undefined;
  if (!args['no-analyst']) {
    await step('4. Analyst adds the new type');
    // The analyst works on the alerted campaign with the most reports of this attack.
    const campaignId = [...byCampaign.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c).find((c) => ours.some((a: any) => a.campaign_id === c)) ?? [...byCampaign.keys()][0];
    const t = await api('POST', '/api/types', { ...plan.analyst, campaign_id: campaignId });
    if (t.status !== 201) console.log(`   ERROR ${t.status} ${JSON.stringify(t.json)}`);
    else {
      typeId = t.json.id;
      console.log(`   type ${t.json.id} "${t.json.name}" from campaign ${campaignId}`);
      console.log(`   keywords: ${t.json.keywords.join(' · ')}`);
      console.log(`   warning: ${t.json.warning_text}`);
    }
    await counter();
  }

  await step('5. The next variant is recognised instantly');
  const after: Sent[] = [];
  for (const m of plan.next) after.push(await send(m));
  const recognised = after.filter((s) => s.report && typeId && s.report.verdict.type_id === typeId).length;
  console.log(`   recognised as the new type: ${recognised}/${after.length}`);
  await counter();

  await step('6. Early-warning feed');
  const feed = (await api('GET', '/api/feed')).json;
  for (const item of (feed?.items ?? []).slice(0, 3)) console.log(`   📣 ${item.title} — ${item.warning_text}`);
  const end = await counter();

  if (args.json) {
    console.log(
      JSON.stringify({
        scenario: SCENARIO,
        plan: plan.id,
        generated_by: plan.generated_by,
        first_verdict: first.report?.verdict.verdict,
        campaigns: Object.fromEntries(byCampaign),
        alerts: ours.map((a: any) => a.kind),
        legit_flagged_scam: legitWrong,
        recognised_after_type: `${recognised}/${after.length}`,
        counters_before: before,
        counters_after: end,
      }),
    );
  }
  rl?.close();
}

main().catch((err) => {
  console.error('demo failed:', (err as Error).message);
  rl?.close();
  process.exit(1);
});
