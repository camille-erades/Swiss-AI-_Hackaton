// Investigator tools: plain functions over existing engine code. None of them fetches a URL or sees
// anything about the reporting member (they get the parsed message and the engine's signals only).
import type { Campaign, ParsedMessage, Report, ScamType } from '../../types.ts';
import { keywordCoverage, signalOverlap } from '../knownTypes.ts';
import { tokenSimilarity } from '../text.ts';
import type { Hit } from '../signals.ts';

export const TOOL_NAMES = ['sender_check', 'link_check', 'ask_wording_model', 'known_type_lookup', 'similar_campaign_lookup'] as const;
export type ToolName = (typeof TOOL_NAMES)[number];

/** What one tool found. `strength`: 'strong' = scam evidence, 'request' = asks for something sensitive, 'none' = nothing decisive. */
export interface ToolFinding {
  input_summary: string;
  finding: string;
  strength: 'strong' | 'request' | 'none';
}

/** One question to a language model; returns the raw reply text. */
export type AskFn = (system: string, user: string) => Promise<string>;

/** Analyst-certified campaigns similar to a text (fed by the service from the store). */
export type SimilarCampaignFn = (text: string) => Array<{ campaign_id: string; label: string; similarity: number; certified: boolean }>;

export interface ToolContext {
  parsed: ParsedMessage;
  hits: Hit[];
  types: ScamType[];
  similar?: SimilarCampaignFn;
  ask?: AskFn;
  /**
   * Signals of the first AI wording check of this report, when it ran. The wording tool answers from them
   * instead of asking the model again (saves a model call; avoids two contradicting model answers).
   */
  wording?: { hits: Hit[] };
  /** True when a link sandbox / reputation provider is configured. */
  sandbox?: boolean;
}

const IMPERSONATION = ['spoofed_official_domain', 'brand_domain_mismatch', 'freemail_sender_brand', 'lookalike_handle', 'unofficial_number', 'whatsapp_name_mismatch', 'homoglyph_in_name', 'official_sender_unofficial_link'];
const OFFICIAL = ['official_sender_domain', 'official_number', 'official_handle'];
// Link signs only. payment_request_link is a request (ask_wording_model), not counted again here: the
// outcome needs two independent pieces of evidence.
const RISKY_LINK = ['lookalike_domain', 'link_text_mismatch', 'ip_host', 'punycode_domain', 'fake_country_domain', 'free_hosting', 'url_shortener', 'random_string_domain', 'link_reputation', 'risky_attachment_html', 'double_extension'];
export const REQUEST_IDS = ['verification_code_request', 'payment_card_request', 'money_transfer_request', 'credential_request', 'small_fee_request', 'personal_data_request', 'advance_fee_reply', 'payment_request_link'];

const has = (hits: Hit[], ids: string[]) => hits.filter((h) => ids.includes(h.signal)).map((h) => (h.detail ? `${h.signal} (${h.detail})` : h.signal));

export function senderCheck(c: ToolContext): ToolFinding {
  const p = c.parsed;
  const who = p.from_address ? `address @${p.from_domain}` : p.handle_or_number ? 'number/handle' : 'no sender id';
  const input_summary = `${who}${p.from_name ? ', display name given' : ''}`;
  const imp = has(c.hits, IMPERSONATION);
  if (imp.length) return { input_summary, finding: `Sender does not match the brand it claims: ${imp.join(', ')}.`, strength: 'strong' };
  const off = has(c.hits, OFFICIAL);
  if (off.length) return { input_summary, finding: `Sender is on an official allow-list (${off.join(', ')}), but sender ids can be spoofed.`, strength: 'none' };
  return { input_summary, finding: 'No brand impersonation found in the sender.', strength: 'none' };
}

export function linkCheck(c: ToolContext): ToolFinding {
  const hosts = [...new Set(c.parsed.links.map((l) => l.host).filter(Boolean))];
  const input_summary = hosts.length ? `${hosts.length} link host(s): ${hosts.slice(0, 3).map((h) => `${h}.invalid`).join(', ')}` : 'no links';
  const sandbox = c.sandbox ? 'sandbox result included' : 'sandbox not available';
  const risky = has(c.hits, RISKY_LINK);
  if (risky.length) return { input_summary, finding: `Risky link signs: ${risky.join(', ')} (${sandbox}; links are never opened).`, strength: 'strong' };
  return { input_summary, finding: `No risky link signs (${sandbox}; links are never opened).`, strength: 'none' };
}

export const WORDING_QUESTION =
  'You check one message a club member received. Question: does this message ask the reader to hand over a code, money, card or bank details, a password or log-in, or personal data? ' +
  'Reply with JSON only: {"answer":"yes"|"no","what":"<max 8 words>"}';

/** Plain words for a request signal in the trace ("Rules found a code request"). */
const REQUEST_WORDS: Record<string, string> = {
  verification_code_request: 'a code request',
  payment_card_request: 'a card or payment details request',
  money_transfer_request: 'a money-transfer request',
  credential_request: 'a log-in request',
  small_fee_request: 'a fee request',
  personal_data_request: 'a personal-data request',
  advance_fee_reply: 'an advance-fee request',
  payment_request_link: 'a payment link',
};
const requestWords = (ids: string[]) => [...new Set(ids.map((id) => REQUEST_WORDS[id] ?? id))].join(' and ');
const requestIds = (hits: Hit[]) => [...new Set(hits.filter((h) => REQUEST_IDS.includes(h.signal)).map((h) => h.signal))];
// Hits added from the AI wording check carry a "language model" detail (llmCombine.ts); the rest are rule hits.
const fromModel = (h: Hit) => /^language model\b/.test(h.detail ?? '');

/**
 * The model's yes/no answer: the requested JSON {"answer","what"}, or (some smaller models) a plain
 * `no, what: "..."` / `Yes - card details`. Anything else → undefined (rules answer instead).
 */
export function parseYesNo(raw: string): { answer: 'yes' | 'no'; what: unknown } | undefined {
  const m = raw.match(/\{[\s\S]*\}/);
  if (m) {
    try {
      const j = JSON.parse(m[0]) as { answer?: unknown; what?: unknown };
      if (j && (j.answer === 'yes' || j.answer === 'no')) return { answer: j.answer, what: j.what };
    } catch {
      // not JSON: try the plain form
    }
  }
  const lead = /^\s*["'`*]*(yes|no)\b["'`*]*[\s,.:;-]*(?:what\s*[:=]\s*)?["']?([^"'\n]*)/i.exec(raw);
  return lead ? { answer: lead[1].toLowerCase() as 'yes' | 'no', what: lead[2].trim() } : undefined;
}

export async function askWordingModel(c: ToolContext): Promise<ToolFinding> {
  const input_summary = 'Does it ask to hand over a code, money, credentials or personal data?';
  // Requests are decided by the rules first: a model "no" never removes a request the rules found
  // (the model is advisory here; smaller models answer "no" even to card or code requests).
  const ruleIds = requestIds(c.hits.filter((h) => !fromModel(h)));
  const rulesFound = ruleIds.length ? `Rules found ${requestWords(ruleIds)} (${ruleIds.join(', ')})` : '';
  const keepRules = `${rulesFound}; the model did not — keeping the rules' finding.`;
  // 1. The first AI wording check of this report already answers the question: no second model call.
  if (c.wording) {
    const accepted = requestIds(c.hits.filter(fromModel));
    const agreed = requestIds(c.wording.hits).filter((id) => ruleIds.includes(id));
    const modelIds = [...new Set([...agreed, ...accepted])];
    if (ruleIds.length && modelIds.length) return { input_summary, finding: `${rulesFound}; the model's wording check agrees (${requestWords(modelIds)}).`, strength: 'request' };
    if (ruleIds.length) return { input_summary, finding: keepRules, strength: 'request' };
    if (modelIds.length) return { input_summary, finding: `Model's wording check found ${requestWords(modelIds)} (${modelIds.join(', ')}); the rules did not.`, strength: 'request' };
    return { input_summary, finding: "Neither the rules nor the model's wording check found a request for a code, money, credentials or personal data.", strength: 'none' };
  }
  // 2. No first answer to reuse: one focused question.
  if (c.ask) {
    try {
      const text = `${c.parsed.subject}\n${c.parsed.body_clean}`.trim().slice(0, 2500);
      const j = parseYesNo(await c.ask(WORDING_QUESTION, text));
      if (j) {
        const what = typeof j.what === 'string' ? j.what.replace(/[<>]/g, '').slice(0, 60) : '';
        if (j.answer === 'yes') return { input_summary, finding: `Model: yes${what ? ` (${what})` : ''}${rulesFound ? `; ${rulesFound.charAt(0).toLowerCase()}${rulesFound.slice(1)}` : ''}.`, strength: 'request' };
        if (ruleIds.length) return { input_summary, finding: keepRules, strength: 'request' };
        return { input_summary, finding: 'Model: no.', strength: 'none' };
      }
    } catch {
      // fall through to the rule answer
    }
    if (ruleIds.length) return { input_summary, finding: `Model not available; ${rulesFound.charAt(0).toLowerCase()}${rulesFound.slice(1)}.`, strength: 'request' };
    return { input_summary, finding: 'Model not available; rules found no request for a code, money or credentials.', strength: 'none' };
  }
  // 3. No AI check configured for this report: the rules answer.
  if (ruleIds.length) return { input_summary, finding: `No AI check here; ${rulesFound.charAt(0).toLowerCase()}${rulesFound.slice(1)}.`, strength: 'request' };
  return { input_summary, finding: 'No AI check here; rules found no request for a code, money or credentials.', strength: 'none' };
}

/** Known-type lookup with a looser bar than automatic matching: keyword coverage AND signal overlap must both be present. */
export function knownTypeLookup(c: ToolContext): ToolFinding {
  const input_summary = `${c.types.length} analyst-confirmed type(s)`;
  if (!c.types.length) return { input_summary, finding: 'No analyst-confirmed types yet.', strength: 'none' };
  const text = `${c.parsed.subject}\n${c.parsed.body_clean}`;
  const found = c.hits.map((h) => h.signal);
  let best: { name: string; cov: number; ov: number } | undefined;
  for (const t of c.types) {
    const cov = keywordCoverage(text, t.keywords).coverage;
    const ov = signalOverlap(found, t.signals);
    if (!best || cov + ov > best.cov + best.ov) best = { name: t.name, cov, ov };
  }
  if (best && best.cov >= 0.2 && best.ov >= 0.5) return { input_summary, finding: `Close to confirmed type "${best.name}" (keywords ${Math.round(best.cov * 100)}%, signals ${Math.round(best.ov * 100)}%).`, strength: 'strong' };
  return { input_summary, finding: best ? `Nearest type "${best.name}" is not close enough.` : 'No close type.', strength: 'none' };
}

export function similarCampaignLookup(c: ToolContext): ToolFinding {
  const input_summary = 'compare wording with campaigns TCS confirmed as scam';
  if (!c.similar) return { input_summary, finding: 'Campaign data not available here.', strength: 'none' };
  const list = c.similar(`${c.parsed.subject}\n${c.parsed.body_clean}`).sort((a, b) => b.similarity - a.similarity);
  const top = list.find((x) => x.certified);
  if (top && top.similarity >= 0.3) return { input_summary, finding: `Very similar to confirmed scam campaign "${top.label}" (similarity ${top.similarity.toFixed(2)}).`, strength: 'strong' };
  return { input_summary, finding: list.length ? 'No confirmed scam campaign is close enough.' : 'No confirmed scam campaigns yet.', strength: 'none' };
}

export async function runTool(name: ToolName, c: ToolContext): Promise<ToolFinding> {
  switch (name) {
    case 'sender_check': return senderCheck(c);
    case 'link_check': return linkCheck(c);
    case 'ask_wording_model': return askWordingModel(c);
    case 'known_type_lookup': return knownTypeLookup(c);
    case 'similar_campaign_lookup': return similarCampaignLookup(c);
  }
}

/** Similar-campaign lookup over the store: certified scam campaigns, content-word similarity to their first reports. */
export function similarFromStore(data: { campaigns: Record<string, Campaign>; reports: Record<string, Report> }): SimilarCampaignFn {
  return (text) =>
    Object.values(data.campaigns)
      .filter((c) => c.status === 'certified_scam')
      .map((c) => {
        const sims = c.report_ids.slice(0, 10).map((id) => data.reports[id]).filter(Boolean).map((r) => tokenSimilarity(text, `${r.subject}\n${r.text}`));
        return { campaign_id: c.id, label: c.label, similarity: sims.length ? Math.max(...sims) : 0, certified: true };
      });
}
