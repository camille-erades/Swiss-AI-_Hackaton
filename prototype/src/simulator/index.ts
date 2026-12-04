// Attack simulator for the live demo (workstream F).
//
//   const sim = createSimulator({ submit: svc.submitReport, counters: svc.counters });
//   await sim.simulate({ mode: 'offline', family: 'unseen-sms-code', phase: 'first' });
//   await sim.simulate({ phase: 'wave', interval_ms: 1500 });   // same plan, the variants
//   ... analyst adds the type ...
//   await sim.simulate({ phase: 'next' });                       // recognised instantly
//
// Modes: 'offline' (default, deterministic replay of held-out families) or 'online' (the LLM
// writes a new scam + variants; falls back to offline on any failure). See plans.ts / online.ts.
import type { Counters, Report, ReportInput } from '../types.ts';
import { buildOfflinePlan, buildTypedPlan, planMessages, scenarioFamily, SCENARIOS } from './plans.ts';
import type { AttackPlan, Phase, PlannedMessage } from './plans.ts';
import { generateCampaign, llmConfigFromEnv, planFromGenerated } from './online.ts';
import type { LlmConfig } from './online.ts';

export * from './plans.ts';
export { sanitizeText, findViolations, isReservedHost, isFictionPhone } from './guards.ts';
export { validateGenerated, buildPrompt, llmConfigFromEnv } from './online.ts';

export interface SimulateRequest {
  mode?: 'offline' | 'online';
  /** Scenario name (unseen-sms-code, ...) or held-out family id. Offline mode. */
  family?: string;
  scenario?: string;
  /** Online mode: what kind of scam to invent. */
  prompt?: string;
  /** A message typed by the jury: becomes the first message; variants are derived from it. */
  text?: string;
  channel?: ReportInput['channel'];
  variants?: number;
  languages?: string[] | string;
  interval_ms?: number;
  /** first | wave | next | all (= first + wave). Default: all. */
  phase?: Phase | 'all';
  legit?: number;
  seed?: number;
  /** Wait until the phase is sent before answering (default false: runs in the background). */
  wait?: boolean;
}

export interface SentResult {
  seq: number;
  role: PlannedMessage['role'];
  phase: Phase;
  language: string;
  source: string;
  channel?: string;
  preview: string;
  report_id?: string;
  verdict?: string;
  confidence?: number;
  type_name?: string;
  campaign_id?: string;
  handled_by?: string;
  top_reasons?: string[];
  error?: string;
  sent_at: string;
}

export interface SimulatorStatus {
  running: boolean;
  phase?: Phase | 'all';
  queued: number;
  plan?: Omit<AttackPlan, 'first' | 'wave' | 'next'> & { counts: { first: number; wave: number; next: number; legit: number } };
  sent: SentResult[];
  counters?: Counters;
  llm: 'online' | 'offline';
  scenarios: string[];
}

export interface SimulatorDeps {
  submit: (input: ReportInput) => Promise<Report>;
  counters?: () => Counters;
  llm?: LlmConfig | null;
  sleep?: (ms: number) => Promise<void>;
  now?: () => Date;
}

export class SimulatorBusyError extends Error {}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function createSimulator(deps: SimulatorDeps) {
  const sleep = deps.sleep ?? defaultSleep;
  const now = deps.now ?? (() => new Date());
  const llm = deps.llm === undefined ? llmConfigFromEnv() : deps.llm ?? undefined;
  let plan: AttackPlan | undefined;
  let sent: SentResult[] = [];
  let running: Promise<void> | undefined;
  let currentPhase: Phase | 'all' | undefined;
  let queued = 0;
  let generation = 0;

  async function makePlan(req: SimulateRequest): Promise<AttackPlan> {
    const id = `sim-${now().getTime().toString(36)}`;
    const family = req.scenario || req.family;
    if (req.text && req.text.trim()) {
      if (req.mode === 'online' && llm) {
        try {
          const p = planFromGenerated(await generateCampaign(llm, { seedText: req.text, variants: req.variants, languages: req.languages, legit: req.legit, seed: req.seed }), { variants: req.variants, legit: req.legit, seed: req.seed, id });
          return withTypedFirst(p, buildTypedPlan({ text: req.text, channel: req.channel, variants: 0, legit: 0, seed: req.seed, id }).first);
        } catch (err) {
          const p = buildTypedPlan({ text: req.text, channel: req.channel, variants: req.variants, legit: req.legit, seed: req.seed, id });
          p.fallback_reason = `LLM generation failed (${(err as Error).message}); used offline variants`;
          return p;
        }
      }
      return buildTypedPlan({ text: req.text, channel: req.channel, variants: req.variants, legit: req.legit, seed: req.seed, id });
    }
    if (req.mode === 'online') {
      const fallbackFamily = family ?? guessFamily(req.prompt);
      if (!llm) {
        const p = buildOfflinePlan({ family: fallbackFamily, variants: req.variants, languages: req.languages, legit: req.legit, seed: req.seed, id });
        p.fallback_reason = 'no LLM configured; replaying a held-out family instead';
        return p;
      }
      try {
        const g = await generateCampaign(llm, { prompt: req.prompt, variants: req.variants, languages: req.languages, legit: req.legit, seed: req.seed });
        return planFromGenerated(g, { variants: req.variants, legit: req.legit, seed: req.seed, id });
      } catch (err) {
        const p = buildOfflinePlan({ family: fallbackFamily, variants: req.variants, languages: req.languages, legit: req.legit, seed: req.seed, id });
        p.fallback_reason = `LLM generation failed (${(err as Error).message}); replaying a held-out family instead`;
        return p;
      }
    }
    return buildOfflinePlan({ family: scenarioFamily(family), variants: req.variants, languages: req.languages, legit: req.legit, seed: req.seed, id });
  }

  async function sendOne(m: PlannedMessage): Promise<SentResult> {
    const base: SentResult = {
      seq: m.seq,
      role: m.role,
      phase: m.phase,
      language: m.language,
      source: m.source,
      channel: m.input.channel,
      preview: `${m.input.subject ? m.input.subject + ' — ' : ''}${m.input.text ?? ''}`.replace(/\s+/g, ' ').slice(0, 140),
      sent_at: now().toISOString(),
    };
    try {
      const r = await deps.submit(m.input);
      return {
        ...base,
        report_id: r.id,
        verdict: r.verdict.verdict,
        confidence: r.verdict.confidence,
        type_name: r.verdict.type_name,
        campaign_id: r.verdict.campaign_id,
        handled_by: r.handled_by,
        top_reasons: r.verdict.reasons.filter((x) => x.weight > 0).slice(0, 3).map((x) => x.text_en),
      };
    } catch (err) {
      return { ...base, error: (err as Error).message };
    }
  }

  async function runPhase(msgs: PlannedMessage[], intervalMs: number, gen: number): Promise<void> {
    queued = msgs.length;
    for (let i = 0; i < msgs.length; i++) {
      if (gen !== generation) return; // reset/stop
      if (i > 0 && intervalMs > 0) await sleep(intervalMs);
      if (gen !== generation) return;
      sent.push(await sendOne(msgs[i]));
      queued = msgs.length - i - 1;
    }
  }

  /** Start (or continue) a simulated attack. Throws SimulatorBusyError while a phase is still sending. */
  async function simulate(req: SimulateRequest = {}): Promise<SimulatorStatus> {
    if (running) throw new SimulatorBusyError('a simulated wave is still being sent; wait or reset');
    const phase = req.phase ?? 'all';
    if (!['first', 'wave', 'next', 'all'].includes(phase)) throw new Error('phase must be first, wave, next or all');
    const askedFamily = req.scenario || req.family;
    const otherFamily = Boolean(askedFamily && plan && plan.generated_by === 'dataset' && scenarioFamily(askedFamily) !== plan.family);
    const fresh = phase === 'first' || phase === 'all' || !plan || Boolean(req.text) || otherFamily;
    const intervalMs = Math.max(0, Math.min(10000, Math.floor(req.interval_ms ?? 1500)));
    const gen = generation;
    currentPhase = phase;
    let resolveRun!: () => void;
    running = new Promise<void>((r) => (resolveRun = r));
    try {
      if (fresh) {
        plan = await makePlan(req);
        sent = [];
      }
    } catch (err) {
      running = undefined;
      resolveRun();
      throw err;
    }
    const msgs = planMessages(plan!, phase);
    const done = runPhase(msgs, phase === 'first' || phase === 'next' ? 0 : intervalMs, gen).finally(() => {
      running = undefined;
      currentPhase = undefined;
      queued = 0;
      resolveRun();
    });
    // A single message (first / next) is answered with its verdict; waves run in the background.
    if (req.wait ?? (phase === 'first' || phase === 'next')) await done;
    return status();
  }

  function status(): SimulatorStatus {
    const p = plan;
    return {
      running: Boolean(running),
      phase: currentPhase,
      queued,
      plan: p
        ? {
            id: p.id,
            mode: p.mode,
            generated_by: p.generated_by,
            family: p.family,
            label: p.label,
            analyst: p.analyst,
            guard_notes: p.guard_notes,
            fallback_reason: p.fallback_reason,
            notes: p.notes,
            counts: { first: 1, wave: p.wave.filter((m) => m.role === 'variant').length, next: p.next.length, legit: p.wave.filter((m) => m.role === 'legit').length },
          }
        : undefined,
      sent: [...sent],
      counters: deps.counters?.(),
      llm: llm ? 'online' : 'offline',
      scenarios: Object.keys(SCENARIOS),
    };
  }

  /** Wait for the current phase to finish (tests, CLI). */
  async function idle(): Promise<void> {
    while (running) await running;
  }

  /** Forget the plan and stop sending (the store is reset separately). */
  function reset(): void {
    generation++;
    plan = undefined;
    sent = [];
    queued = 0;
  }

  return { simulate, status, idle, reset, currentPlan: () => plan };
}

export type Simulator = ReturnType<typeof createSimulator>;

/**
 * Online variants of a jury message: the jury's own text is the first message (as typed), and the
 * model's first message becomes the first variant of the wave.
 */
export function withTypedFirst(plan: AttackPlan, typed: PlannedMessage): AttackPlan {
  const first: PlannedMessage = { ...typed, role: 'first', phase: 'first' };
  const wave: PlannedMessage[] = [{ ...plan.first, role: 'variant', phase: 'wave' }, ...plan.wave];
  let seq = 1;
  first.seq = 1;
  for (const m of [...wave, ...plan.next]) m.seq = ++seq;
  return { ...plan, first, wave };
}

/** Map a free-text prompt to the closest held-out family (used for the offline fallback). */
export function guessFamily(prompt?: string): string {
  const p = (prompt ?? '').toLowerCase();
  if (/qr|park|stationn|parcheg/.test(p)) return 'qr-parking-payment';
  if (/charg|lade|refund|rückerst|rembours|rimbors/.test(p)) return 'echarging-card-refund';
  if (/vignet|bazg|customs|zoll|douane|fine|busse|amende|multa/.test(p)) return 'vignette-bazg-fine';
  return 'breakdown-verification-code';
}
