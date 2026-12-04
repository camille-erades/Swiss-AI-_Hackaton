// Known-type matching: compares a message with analyst-defined scam types (POST /api/types).
//
//   score = max(text similarity to the type's examples, semantic similarity (online, cross-language),
//               0.45 * keyword coverage, signal profile) + 0.1 * distinctive-signal overlap
//   match if score >= TYPE_MATCH_THRESHOLD
//
// Text similarity = content-word Jaccard (text.ts tokenSimilarity). On train, pairs from different
// families reach at most 0.29 (p99 0.13); variants of one family in one language have median 0.57.
// Generic signals (urgency, threats, ...) are shared by many families, so signals only add a bonus.
import type { ParsedMessage, ScamType } from '../types.ts';
import { normalizeForMatch, tokenSimilarity } from './text.ts';
import { profileSimilarity, TYPE_STRICTNESS } from './llmSemantic.ts';
import type { SemanticProfile } from './llmSemantic.ts';

export const TYPE_MATCH_THRESHOLD = 0.3;

/** Signals too common across scam families to identify a type. */
const GENERIC_SIGNALS = new Set(['urgency', 'threat_of_loss', 'generic_greeting', 'no_links', 'no_sensitive_request', 'insufficient_context', 'unknown_sender', 'no_brand_claim', 'link_only', 'unknown_link_domain', 'link_domain_unrelated', 'brand_domain_mismatch', 'auth_fail', 'payment_card_request', 'credential_request', 'emoji_heavy', 'zero_width_chars', 'homoglyph_in_name']);

export interface TypeMatch {
  type: ScamType;
  score: number;
  detail: string;
}

/** Fraction of the type's keywords found in the text (fuzzy: each word of a keyword must appear, prefix match allowed). */
export function keywordCoverage(text: string, keywords: string[]): { coverage: number; hits: string[] } {
  if (!keywords.length) return { coverage: 0, hits: [] };
  const t = normalizeForMatch(text);
  const words = t.split(/[^a-z0-9]+/).filter(Boolean);
  const hits: string[] = [];
  for (const k of keywords) {
    const parts = normalizeForMatch(k).split(/[^a-z0-9]+/).filter((x) => x.length >= 2);
    if (!parts.length) continue;
    const ok = parts.every((part) => t.includes(part) || (part.length >= 5 && words.some((w) => w.startsWith(part.slice(0, part.length - 2)))));
    if (ok) hits.push(k);
  }
  // Saturates: 3 matching keywords count as full coverage.
  return { coverage: Math.min(1, hits.length / Math.min(3, keywords.length)), hits };
}

export function signalOverlap(found: string[], typeSignals: string[]): number {
  const distinctive = typeSignals.filter((s) => !GENERIC_SIGNALS.has(s));
  if (!distinctive.length) return 0;
  const f = new Set(found);
  return distinctive.filter((s) => f.has(s)).length / distinctive.length;
}

/** Language-independent: Jaccard of the distinctive signals (needs >= 3 on the type). */
export const PROFILE_FACTOR = 0.32;
export function signalProfile(found: string[], typeSignals: string[]): number {
  const a = new Set(found.filter((s) => !GENERIC_SIGNALS.has(s) && !s.startsWith('official') && s !== 'known_type_match'));
  const b = new Set(typeSignals.filter((s) => !GENERIC_SIGNALS.has(s)));
  if (b.size < 3) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

/**
 * Optional cross-language matching (online): the message's semantic profile and a lookup of the
 * examples' profiles. Similarity is on the same scale as the text similarity (llmSemantic.ts).
 */
export interface SemanticMatch {
  profile: SemanticProfile;
  lookup: (exampleText: string) => SemanticProfile | undefined;
}

export function matchKnownTypes(p: ParsedMessage, signals: string[], types: ScamType[], sem?: SemanticMatch): TypeMatch | undefined {
  const text = `${p.subject}\n${p.body_clean}`;
  let best: TypeMatch | undefined;
  for (const t of types) {
    const exSim = t.examples.length ? Math.max(...t.examples.map((e) => tokenSimilarity(text, e))) : 0;
    const semSim = sem && t.examples.length ? Math.max(...t.examples.map((e) => profileSimilarity(sem.profile, sem.lookup(e), TYPE_STRICTNESS))) : 0;
    const kw = keywordCoverage(text, t.keywords);
    const sig = signalOverlap(signals, t.signals);
    const profile = signalProfile(signals, t.signals);
    const score = Math.max(exSim, semSim, 0.45 * kw.coverage, PROFILE_FACTOR * profile) + 0.1 * sig;
    const detail = [
      kw.hits.length ? `keywords: ${kw.hits.slice(0, 3).join(', ')}` : '',
      exSim >= semSim && exSim ? `similar to reported examples (${Math.round(exSim * 100)}%)` : '',
      semSim > exSim ? 'same pattern as reported examples, also across languages' : '',
    ]
      .filter(Boolean)
      .join('; ');
    if (!best || score > best.score) best = { type: t, score, detail };
  }
  return best && best.score >= TYPE_MATCH_THRESHOLD ? best : undefined;
}
