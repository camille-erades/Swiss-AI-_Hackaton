// How the LLM wording check is combined with the offline rules (explicit thresholds).
//
//   1. Rule hits always stay. A signal the rules already found is not counted twice.
//   2. A signal only the LLM found counts LLM_WEIGHT_FACTOR × its catalogue weight; the reason text is
//      the plain-language catalogue text, with the model's short English reason as detail.
//   3. Opinion: "scam" with confidence ≥ LLM_OPINION_MIN_CONF adds `llm_suspicious_wording`;
//      "legit" with confidence ≥ LLM_OPINION_MIN_CONF and no request signal from the LLM adds
//      `llm_benign_wording` (small negative weight; "legit" still needs a verified official sender).
//   4. The LLM's total positive contribution is capped at LLM_MAX_ADD (LLM_MAX_ADD_SHORT for messages
//      under 25 words, where "too little content" is decided by the rule signals only), so the model alone cannot push
//      a message far past the scam threshold; the "can't tell" band (engine/index.ts decide()) stays.
import type { Hit } from './signals.ts';
import { weightOf } from './signals.ts';
import type { WordingResult } from './llm.ts';

/** LLM-only signals count a bit less than rule signals. */
export const LLM_WEIGHT_FACTOR = 0.75;
/** Minimum model confidence for its overall opinion to count. */
export const LLM_OPINION_MIN_CONF = 0.7;
/** Cap on the summed positive weight the LLM may add. */
export const LLM_MAX_ADD = 3;
/** Lower cap for very short messages (< 25 words): there is little wording to judge (on train the model over-read link-only texts). */
export const LLM_MAX_ADD_SHORT = 0.75;

const REQUEST_SIGNALS = new Set(['payment_card_request', 'credential_request', 'verification_code_request', 'small_fee_request', 'personal_data_request', 'advance_fee_reply']);

/** Hits to add on top of `ruleHits` (which are not modified). */
export function llmHits(ruleHits: Hit[], res: WordingResult, opts: { short?: boolean } = {}): Hit[] {
  const maxAdd = opts.short ? LLM_MAX_ADD_SHORT : LLM_MAX_ADD;
  const have = new Set(ruleHits.map((h) => h.signal));
  const add: Hit[] = [];
  for (const h of res.hits) {
    if (have.has(h.signal) || add.some((x) => x.signal === h.signal)) continue;
    add.push({ signal: h.signal, weight: weightOf({ signal: h.signal }) * LLM_WEIGHT_FACTOR, detail: h.detail ? `language model: ${h.detail}` : 'language model' });
  }
  const conf = res.confidence ?? (res.opinion ? 0.8 : 0);
  if (res.opinion === 'scam' && conf >= LLM_OPINION_MIN_CONF) {
    add.push({ signal: 'llm_suspicious_wording', detail: res.rationale ?? res.scam_type });
  } else if (res.opinion === 'legit' && conf >= LLM_OPINION_MIN_CONF && !res.hits.some((h) => REQUEST_SIGNALS.has(h.signal))) {
    add.push({ signal: 'llm_benign_wording' });
  }
  // Cap the positive contribution (scale positive weights down proportionally).
  const pos = add.reduce((a, h) => a + Math.max(0, weightOf(h)), 0);
  if (pos > maxAdd) {
    const f = maxAdd / pos;
    for (const h of add) {
      const w = weightOf(h);
      if (w > 0) h.weight = Math.round(w * f * 100) / 100;
    }
  }
  return add;
}
