// Investigator agent (docs/SPEC.md, "Investigator"). Runs only on "can't tell" verdicts when INVESTIGATOR=on.
//
// A bounded loop: a planner picks the next tool from a fixed list (TOOL_NAMES), at most MAX_STEPS steps,
// stopping early once the evidence is decisive. Online, the planner is the language model answering strict
// JSON {"tool": "<name>" | "stop"}; an invalid answer falls back to the fixed order. Offline, the fixed order.
// Latency cap: at most MAX_MODEL_CALLS model call(s) per report (see below); the wording tool reuses the
// report's first AI wording answer instead of asking again.
//
// Outcome: "scam" when (a) the message is close to an analyst-confirmed type or certified scam campaign, or
// (b) it asks for something sensitive AND the sender impersonates a brand or a link is risky. Otherwise
// it stays "uncertain". The investigator can NEVER produce "legit": a request signal never turns green.
import type { Investigation, ParsedMessage, ScamType } from '../../types.ts';
import type { Hit } from '../signals.ts';
import { chatUrl, extraBodyFromEnv, llmKeyFromEnv, llmProtocolFromEnv, postJsonWithRetry, LlmError } from '../llm.ts';
import { TOOL_NAMES, runTool } from './tools.ts';
import type { AskFn, SimilarCampaignFn, ToolFinding, ToolName } from './tools.ts';

export { TOOL_NAMES, similarFromStore } from './tools.ts';
export type { AskFn, SimilarCampaignFn, ToolName } from './tools.ts';

export const MAX_STEPS = 4;

export function investigatorEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return /^(on|1|true|yes)$/i.test(env.INVESTIGATOR ?? '');
}

export interface InvestigateInput {
  parsed: ParsedMessage;
  hits: Hit[];
  types: ScamType[];
  similar?: SimilarCampaignFn;
  /** One LLM question (wording tool and planner). Undefined = offline. */
  ask?: AskFn;
  /** Signals of the report's first AI wording check (reused by ask_wording_model instead of a new call). */
  wording?: { hits: Hit[] };
  sandbox?: boolean;
  maxSteps?: number;
  /** Model calls the investigator may make per report (planner + wording question). Default MAX_MODEL_CALLS. */
  maxModelCalls?: number;
}

/**
 * At most one model call per report (latency: each call on the hosted model costs ~1–3 s). The wording
 * question gets it when there is no first wording answer to reuse; otherwise the planner uses it to pick
 * the first step and the remaining steps follow the fixed order.
 */
export const MAX_MODEL_CALLS = 1;

/** Checks that run on every investigation (unless it stops early on decisive evidence). */
export const CORE_TOOLS: ToolName[] = ['sender_check', 'link_check', 'ask_wording_model'];

type Strength = ToolFinding['strength'];

/** Deterministic fixed order (offline, and fallback for an invalid planner reply). Tools without data go last. */
export function fixedOrder(i: Pick<InvestigateInput, 'types' | 'similar'>): ToolName[] {
  const order: ToolName[] = [];
  if (i.types.length) order.push('known_type_lookup');
  if (i.similar) order.push('similar_campaign_lookup');
  order.push('sender_check', 'link_check', 'ask_wording_model');
  if (!i.types.length) order.push('known_type_lookup');
  if (!i.similar) order.push('similar_campaign_lookup');
  return order;
}

/** Validate a planner reply: strict JSON object {"tool": one of the remaining tools | "stop"}. */
export function parsePlannerReply(raw: string, remaining: ToolName[]): ToolName | 'stop' | undefined {
  let j: unknown;
  try {
    j = JSON.parse(raw.trim().replace(/^```(?:json)?\s*|\s*```$/g, ''));
  } catch {
    return undefined;
  }
  if (!j || typeof j !== 'object' || Array.isArray(j)) return undefined;
  const tool = (j as { tool?: unknown }).tool;
  if (tool === 'stop') return 'stop';
  return typeof tool === 'string' && (remaining as string[]).includes(tool) ? (tool as ToolName) : undefined;
}

export const PLANNER_PROMPT =
  'You investigate a message that a scam checker could not classify. Pick the next check from the list, or stop when the evidence is already clear. ' +
  'Tools: sender_check (sender vs brand allow-lists), link_check (link signs, never opened), ask_wording_model (does it ask for a code, money or credentials?), ' +
  'known_type_lookup (analyst-confirmed scam types), similar_campaign_lookup (campaigns confirmed as scam). Reply with JSON only: {"tool":"<name>"} or {"tool":"stop"}.';

/** Decide from the findings so far. Never returns "legit". */
export function decideOutcome(steps: Array<{ tool: ToolName; strength: Strength }>, tooShort = false): 'scam' | 'uncertain' {
  const strong = (t: ToolName) => steps.some((s) => s.tool === t && s.strength === 'strong');
  if (strong('known_type_lookup') || strong('similar_campaign_lookup')) return 'scam';
  // Too little text (insufficient_context): models over-read tiny texts, so request + sender/link never decides.
  if (tooShort) return 'uncertain';
  const request = steps.some((s) => s.strength === 'request');
  if (request && (strong('sender_check') || strong('link_check'))) return 'scam';
  return 'uncertain';
}

export async function investigate(i: InvestigateInput): Promise<Investigation> {
  const max = Math.min(i.maxSteps ?? MAX_STEPS, MAX_STEPS);
  const done: Array<{ tool: ToolName; strength: Strength; input_summary: string; finding: string }> = [];
  const budget = Math.max(0, i.maxModelCalls ?? MAX_MODEL_CALLS);
  let calls = 0;
  // Count every model call against the budget; past it, the tools answer without the model.
  const ask: AskFn | undefined = i.ask && ((system, user) => (calls++, (i.ask as AskFn)(system, user)));
  // Keep one call for the wording question when there is no first wording answer to reuse.
  const plannerBudget = budget - (ask && !i.wording ? 1 : 0);
  let plannerCalls = 0;
  let planner: Investigation['planner'] = 'fixed-order';
  const tooShort = i.hits.some((h) => h.signal === 'insufficient_context');
  while (done.length < max) {
    const left = fixedOrder(i).filter((t) => !done.some((d) => d.tool === t));
    if (!left.length) break;
    // The core checks (sender, links, wording) always fit in the step cap: once the steps left are only
    // enough for them, the lookups (which may have no data yet) are no longer offered.
    const coreLeft = left.filter((t) => CORE_TOOLS.includes(t));
    const remaining = coreLeft.length && max - done.length <= coreLeft.length ? coreLeft : left;
    let next: ToolName | 'stop' | undefined;
    if (ask && plannerCalls < plannerBudget) {
      plannerCalls++;
      if (planner === 'fixed-order') planner = 'model';
      const so_far = done.map((d) => `${d.tool}: ${d.finding}`).join('\n') || '(nothing yet)';
      try {
        next = parsePlannerReply(await ask(PLANNER_PROMPT, `Remaining tools: ${remaining.join(', ')}\nFindings so far:\n${so_far}`), remaining);
      } catch {
        next = undefined;
      }
      if (next === undefined) planner = 'model+fallback';
      // The model may stop only once something was checked.
      if (next === 'stop' && !done.length) next = undefined;
    }
    if (next === 'stop') break;
    const tool = next ?? remaining[0];
    const ctx = { parsed: i.parsed, hits: i.hits, types: i.types, similar: i.similar, ask: calls < budget ? ask : undefined, wording: i.wording, sandbox: i.sandbox };
    const f = await runTool(tool, ctx);
    done.push({ tool, ...f });
    if (decideOutcome(done, tooShort) === 'scam') break; // decisive: stop early
  }
  const outcome = decideOutcome(done, tooShort);
  return {
    steps: done.map(({ tool, input_summary, finding }) => ({ tool, input_summary, finding })),
    outcome: outcome === 'scam' ? 'scam' : 'uncertain',
    planner,
  };
}

/** One focused LLM question through the configured chat endpoint (same env as the wording check). */
export function askFromEnv(env: NodeJS.ProcessEnv = process.env): AskFn | undefined {
  const apiKey = llmKeyFromEnv(env);
  if (!apiKey || !env.LLM_BASE_URL || !env.LLM_MODEL) return undefined;
  const protocol = llmProtocolFromEnv(env);
  return (system, user) =>
    postJsonWithRetry<string>({
      url: chatUrl(env.LLM_BASE_URL as string, protocol),
      protocol,
      apiKey,
      timeoutMs: Number(env.LLM_TIMEOUT_MS ?? 15000),
      fetchImpl: fetch,
      retries: 0,
      body: {
        ...(extraBodyFromEnv(env) ?? {}),
        model: env.LLM_MODEL,
        temperature: 0,
        max_tokens: 60,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
      },
      parse: (json) => {
        const c = (json as { choices?: Array<{ message?: { content?: string } }> })?.choices?.[0]?.message?.content;
        if (typeof c !== 'string') throw new LlmError('no content', false);
        return c;
      },
    });
}
