// Detection engine entry point (workstream B).
//
//   analyze(input, ctx) → { parsed, verdict }
//
// Pipeline: parse → sender checks → link checks → wording (LLM if configured, else offline rules;
// offline rules always run) → optional link-reputation provider → known-type matching → combine.
//
// Combination: every signal has a weight (signals.ts). score = sum of weights of distinct signals.
//   known type matched                     → scam
//   score >= SCAM_THRESHOLD                → scam
//   score <= LEGIT_THRESHOLD and the sender is verified official (domain+auth, number, handle) → legit
//   otherwise                              → uncertain ("can't tell")
import type { ParsedMessage, Reason, ReportInput, ScamType, Verdict, VerdictLabel } from '../types.ts';
import { parseInput } from './parse.ts';
import { loadBrands, officialBrandOfHost } from './brands.ts';
import { senderChecks } from './sender.ts';
import { linkChecks } from './links.ts';
import { contentChecks } from './content.ts';
import { matchKnownTypes } from './knownTypes.ts';
import { analyzerFromEnv } from './llm.ts';
import type { WordingAnalyzer, WordingResult } from './llm.ts';
import { llmHits, LLM_WEIGHT_FACTOR } from './llmCombine.ts';
import { buildProfile, defaultSemanticIndex, embedderFromEnv, semanticKey, semanticKeyOfText } from './llmSemantic.ts';
import type { Embedder, SemanticIndex, SemanticProfile } from './llmSemantic.ts';
import { noLinkReputation } from './providers.ts';
import { ocrFromEnv, readScreenshot } from './ocr.ts';
import type { LinkReputationProvider, OcrProvider } from './providers.ts';
import { SIGNALS, softTextOf, textOf, weightOf } from './signals.ts';
import type { Hit } from './signals.ts';
import { hasZeroWidth, normalizeForMatch } from './text.ts';
import { maskParsed } from '../privacy/mask.ts';
import { CALL_DROPPED_OFFICIAL } from './patterns-call.ts';
import { askFromEnv, investigate, investigatorEnabled } from './investigator/index.ts';
import type { AskFn, SimilarCampaignFn } from './investigator/index.ts';

export const ENGINE_VERSION = '0.2.0';
export const SCAM_THRESHOLD = 3;
export const LEGIT_THRESHOLD = 0.5;
/** LLM-only signals count a bit less than rule signals (see llmCombine.ts for all LLM thresholds). */
export { LLM_WEIGHT_FACTOR };

export interface EngineOptions {
  /** Set false to force the offline wording rules (eval, tests). Default: use LLM if configured. */
  useLlm?: boolean;
  /** Override the wording analyzer (tests, other providers). Default: from env LLM_*. */
  wording?: WordingAnalyzer;
  /** Embeddings for cross-language grouping. Default: from env EMBED_MODEL (only when the LLM is not disabled). */
  embedder?: Embedder;
  /** Where semantic profiles are stored (campaign engine reads them). Default: the process-wide index. */
  semantic?: SemanticIndex;
  linkReputation?: LinkReputationProvider;
  ocr?: OcrProvider;
  /** Reference "now" (for expired-offer checks); default: message received_at or the current time. */
  now?: Date;
  /** Investigator agent on "can't tell" verdicts. Default: env INVESTIGATOR=on. */
  investigator?: boolean;
  /** Override the investigator's LLM question function (tests). Default: from env LLM_*. */
  investigatorAsk?: AskFn;
  /** Certified scam campaigns for the investigator's similar_campaign_lookup (the service passes the store). */
  similarCampaigns?: SimilarCampaignFn;
}

export interface EngineContext extends EngineOptions {
  /** Analyst-defined scam types (the feedback loop). */
  types: ScamType[];
}

export interface AnalyzeResult {
  parsed: ParsedMessage;
  verdict: Verdict;
  hits: Hit[];
  /** The LLM's answer when the wording check ran (fingerprint, scam type, language, opinion). */
  wording?: WordingResult;
  /** Semantic profile stored for cross-language grouping (online only). */
  profile?: SemanticProfile;
}

const BENIGN_EVIDENCE = new Set(['official_sender_domain', 'official_number', 'official_handle']);
const REQUEST_SIGNALS = new Set(['payment_card_request', 'money_transfer_request', 'credential_request', 'verification_code_request', 'small_fee_request', 'personal_data_request', 'advance_fee_reply']);

function round(n: number, d = 2): number {
  const f = 10 ** d;
  return Math.round(n * f) / f;
}

export interface DecideOptions {
  /** Two screenshot readers disagreed (ocr_uncertain_reading): a "legit" verdict drops to "can't tell"; scam stays. */
  uncertainReading?: boolean;
  /**
   * The message asks for something sensitive (a code, card or bank details, credentials, a fee or payment,
   * personal data). Sender ids, display names and pasted mail headers can be spoofed, so such a message is
   * never "legit": at best "can't tell".
   */
  hasRequest?: boolean;
}

/** Signals meaning "the message asks you for something sensitive" (rules or the LLM). */
export const REQUEST_SIGNALS_NO_LEGIT = new Set([...REQUEST_SIGNALS, 'payment_request_link']);
/**
 * Log-in and card wording also appears in genuine notices that send you to the official app or site
 * ("log in as usual through our app", "paid with the payment method you chose"). These two block "legit"
 * only when the message gives another way to hand them over: no official link and no pointer to the app.
 * Codes, fees, personal data and payment links always block "legit".
 */
const SOFT_REQUESTS = new Set(['credential_request', 'payment_card_request']);
const POINTS_TO_APP = /\b(app|application|applicazione|e-banking)\b/;

function blocksLegit(hits: Hit[], parsed: ParsedMessage, unofficialLinks: number): boolean {
  const req = hits.filter((h) => REQUEST_SIGNALS_NO_LEGIT.has(h.signal));
  if (!req.length) return false;
  if (req.some((h) => !SOFT_REQUESTS.has(h.signal))) return true;
  if (unofficialLinks > 0) return true;
  const officialLinkOnly = parsed.links.length > 0;
  const pointsToApp = POINTS_TO_APP.test(normalizeForMatch(`${parsed.subject}\n${parsed.body_clean}`));
  return !(officialLinkOnly || pointsToApp);
}

export function decide(score: number, hasBenignEvidence: boolean, typeMatched: boolean, opts: DecideOptions = {}): { verdict: VerdictLabel; confidence: number } {
  if (typeMatched) return { verdict: 'scam', confidence: round(Math.min(0.99, 0.85 + Math.max(0, score) / 60)) };
  if (score >= SCAM_THRESHOLD) return { verdict: 'scam', confidence: round(Math.min(0.99, 0.6 + (score - SCAM_THRESHOLD) * 0.08)) };
  if (score <= LEGIT_THRESHOLD && hasBenignEvidence) {
    // We may have read the wrong text: never reassure on an uncertain reading (and never call it scam on that basis).
    if (opts.uncertainReading) return { verdict: 'uncertain', confidence: 0.45 };
    // A request for a code, card, password, fee or personal data is never "legit", whoever the sender claims to be.
    if (opts.hasRequest) return { verdict: 'uncertain', confidence: 0.5 };
    return { verdict: 'legit', confidence: round(Math.min(0.97, 0.6 + (LEGIT_THRESHOLD - score) * 0.1)) };
  }
  // uncertain: confidence = how sure we are that it really is unclear (low near the thresholds)
  const mid = (SCAM_THRESHOLD + LEGIT_THRESHOLD) / 2;
  const half = (SCAM_THRESHOLD - LEGIT_THRESHOLD) / 2;
  return { verdict: 'uncertain', confidence: round(0.35 + 0.25 * (1 - Math.min(1, Math.abs(score - mid) / half))) };
}

export async function analyze(input: ReportInput, ctx: EngineContext): Promise<AnalyzeResult> {
  const hits: Hit[] = [];
  // Screenshot: read text, links and sender (engine/ocr.ts). Reader from env (VISION_MODEL,
  // OCR_LOCAL) unless the context passes one; none configured → "OCR not connected" reason.
  const shot = await readScreenshot(input, ctx.ocr ?? ocrFromEnv());
  const effective = shot.input;
  hits.push(...shot.hits);

  const parsed = parseInput(effective);
  // Privacy (privacy/mask.ts): the member's personal data (names, IBAN, phone, address, plate, member
  // number, birth date) is masked here, once. Only `masked` goes to the AI check, the embeddings and the
  // caller (which stores it); the local rules below read `parsed` in memory and keep nothing.
  const masked = maskParsed(parsed);
  const db = loadBrands();
  const sender = senderChecks(parsed, db);
  const isCall = parsed.channel === 'call';
  // Call Guard: a caller ID can be faked, so for calls official-sender evidence is dropped before scoring.
  // A call is therefore never "legit"; the best state is "no warning signs so far".
  if (isCall) {
    sender.hits = sender.hits.filter((h) => !CALL_DROPPED_OFFICIAL.has(h.signal));
    sender.facts.officialSender = undefined;
  }
  hits.push(...sender.hits);
  hits.push(...linkChecks(parsed, db, sender.facts));

  if (hasZeroWidth(`${parsed.from_name} ${parsed.subject} ${parsed.body}`)) hits.push({ signal: 'zero_width_chars' });

  const unofficialLinks = parsed.links.filter((l) => !officialBrandOfHost(db, l.host));
  const linksOfficialOrNone = unofficialLinks.length === 0;

  // SMS sender ids, numbers and display names can be spoofed: an "official" chat/SMS sender
  // that links outside the official domains loses its benign evidence.
  if (!parsed.from_address && sender.facts.officialSender && unofficialLinks.length) {
    for (let i = hits.length - 1; i >= 0; i--) if (hits[i].signal === 'official_number' || hits[i].signal === 'official_handle') hits.splice(i, 1);
    hits.push({ signal: 'official_sender_unofficial_link', detail: unofficialLinks[0].host });
    sender.facts.officialSender = undefined;
  }

  const now = ctx.now ?? (parsed.received_at ? new Date(parsed.received_at) : new Date());
  const ruleHits = contentChecks(parsed, { linksOfficialOrNone, hasUnofficialLink: !linksOfficialOrNone, now });
  hits.push(...ruleHits);

  // LLM wording check (optional). Rule hits always stay; the LLM can add signals (llmCombine.ts).
  let wordingEngine = 'offline-rules';
  let wordingResult: WordingResult | undefined;
  let wordingFailed = false;
  const wordCount = parsed.body_clean.replace(/https?:\/\/\S+/g, ' ').split(/\s+/).filter((w) => /\p{L}{2,}/u.test(w)).length;
  // "Too little content" is decided on the rule signals only (the LLM tends to over-read tiny texts).
  const tooLittle = wordCount < 25 && !hits.some((h) => REQUEST_SIGNALS.has(h.signal));
  const wording = ctx.useLlm === false ? undefined : (ctx.wording ?? analyzerFromEnv());
  if (wording && parsed.body_clean.trim()) {
    try {
      wordingResult = await wording.analyze(masked);
      wordingEngine = `${wordingResult.engine}+offline-rules`;
      hits.push(...llmHits(hits, wordingResult, { short: wordCount < 25 }));
    } catch (err) {
      wordingFailed = true;
      wordingEngine = `offline-rules (LLM failed: ${(err as Error).message})`;
    }
  }

  // Semantic profile (llmSemantic.ts): the LLM's English fingerprint + optional embeddings, stored in the
  // semantic index so campaigns and type matching can group DE/FR/IT/EN variants of one scam.
  const semIndex = ctx.semantic ?? defaultSemanticIndex;
  const embedder = ctx.useLlm === false ? undefined : (ctx.embedder ?? embedderFromEnv());
  let profile: SemanticProfile | undefined;
  if (wordingResult || embedder) {
    profile = await buildProfile(embedder, `${masked.subject}\n${masked.body}`.trim(), wordingResult);
    if (profile) semIndex.set(semanticKey(masked.subject, masked.body), profile);
    // Type examples without a profile yet (e.g. added by hand): embed them once (cached).
    if (profile?.embedding && embedder) {
      const missing = ctx.types.flatMap((t) => t.examples).filter((e) => !semIndex.get(semanticKeyOfText(e))?.embedding).slice(0, 50);
      for (const e of missing) {
        const p = await buildProfile(embedder, e.trim());
        if (p) semIndex.set(semanticKeyOfText(e), p);
      }
    }
  }

  // Link reputation / sandbox (workstream E). Off by default.
  const rep = ctx.linkReputation ?? noLinkReputation;
  if (parsed.links.length) hits.push(...(await rep.check(parsed.links).catch(() => [])));

  // Context signals
  if (tooLittle) hits.push({ signal: 'insufficient_context' });
  if (!sender.facts.claimedBrand) hits.push({ signal: 'no_brand_claim' });
  if (!sender.facts.officialSender && !sender.facts.claimedBrand) hits.push({ signal: 'unknown_sender' });

  // Distinct signals only (first occurrence wins)
  const distinct: Hit[] = [];
  for (const h of hits) if (!distinct.some((d) => d.signal === h.signal)) distinct.push(h);

  const signalIds = distinct.map((h) => h.signal);
  // Semantic (cross-language) type matching is not used when the sender is verified official:
  // a genuine TCS renewal reminder must not inherit the fake-renewal type.
  const officialEvidence = distinct.some((h) => BENIGN_EVIDENCE.has(h.signal));
  const sem = profile && !officialEvidence ? { profile, lookup: (text: string) => semIndex.get(semanticKeyOfText(text)) } : undefined;
  const match = matchKnownTypes(parsed, signalIds, ctx.types, sem);
  if (match) distinct.unshift({ signal: 'known_type_match', detail: `${match.type.name}; ${match.detail}` });

  const score = round(distinct.reduce((a, h) => a + weightOf(h), 0));
  const hasBenign = !isCall && distinct.some((h) => BENIGN_EVIDENCE.has(h.signal));
  const { verdict, confidence } = decide(score, hasBenign, Boolean(match), {
    uncertainReading: distinct.some((h) => h.signal === 'ocr_uncertain_reading'),
    hasRequest: blocksLegit(distinct, parsed, unofficialLinks.length),
  });

  const reasons: Reason[] = distinct
    // Screenshot reasons (ocr_*) explain with weight 0; "read from screenshot" (ocr_read) goes last, others first.
    .filter((h) => (weightOf(h) !== 0 || h.signal.startsWith('ocr_') || (h.signal === 'insufficient_context' && verdict === 'uncertain')) && h.signal !== 'ocr_read')
    .map((h): Reason => {
      const weight = round(weightOf(h));
      // On a legit verdict a risk point decided nothing: neutral wording, shown apart as "not decisive".
      if (verdict === 'legit' && weight > 0) return { signal: h.signal, text_en: softTextOf(h), weight, decisive: false };
      return { signal: h.signal, text_en: textOf(h), weight };
    })
    .sort((a, b) => {
      // For a scam verdict show risk first; for legit show reassuring reasons first.
      const dir = verdict === 'legit' ? 1 : -1;
      if (a.signal === 'known_type_match') return -1;
      if (b.signal === 'known_type_match') return 1;
      if (a.signal.startsWith('ocr_')) return -1;
      if (b.signal.startsWith('ocr_')) return 1;
      return dir * (a.weight - b.weight);
    })
    .slice(0, 10);
  const ocrRead = distinct.find((h) => h.signal === 'ocr_read');
  if (ocrRead) reasons.push({ signal: ocrRead.signal, text_en: textOf(ocrRead), weight: 0 });

  const v: Verdict = {
    verdict,
    confidence,
    reasons,
    signals: [...new Set(distinct.map((h) => h.signal))],
    score,
    wording_engine: wordingEngine,
    engine_version: ENGINE_VERSION,
  };
  if (match) {
    v.type_id = match.type.id;
    v.type_name = match.type.name;
    v.warning_text = match.type.warning_text;
  }
  // Investigator agent (engine/investigator): "can't tell" only; may upgrade to scam, never to legit.
  // It works on the masked copy (it may ask the model a question).
  if (v.verdict === 'uncertain' && (ctx.investigator ?? investigatorEnabled())) {
    // If the AI wording check just failed (down, timeout), do not wait for the model again.
    const ask = ctx.useLlm === false || wordingFailed ? undefined : (ctx.investigatorAsk ?? askFromEnv());
    const inv = await investigate({
      parsed: masked,
      hits: distinct,
      types: ctx.types,
      similar: ctx.similarCampaigns,
      ask,
      wording: wordingResult ? { hits: wordingResult.hits } : undefined,
      sandbox: Boolean(ctx.linkReputation),
    });
    v.investigation = inv;
    if (inv.outcome === 'scam') {
      v.verdict = 'scam';
      v.confidence = 0.7;
      v.reasons.unshift({ signal: 'investigator', text_en: 'A step-by-step check found decisive warning signs (see "How we checked").', weight: 0 });
    }
  }
  // `parsed` returned to callers is the masked copy: that is what gets stored and shown.
  return { parsed: masked, verdict: v, hits: distinct, wording: wordingResult, profile };
}

export { SIGNALS };
