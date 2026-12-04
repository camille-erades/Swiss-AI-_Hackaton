// Known-type matching: compares a message with analyst-defined scam types (POST /api/types).
// Score = 0.45 * best example similarity (char trigrams) + 0.30 * keyword coverage + 0.25 * signal overlap.
import type { ParsedMessage, ScamType } from '../types.ts';
import { normalizeForMatch, textSimilarity } from './text.ts';

export const TYPE_MATCH_THRESHOLD = 0.38;

export interface TypeMatch {
  type: ScamType;
  score: number;
  detail: string;
}

/** Fraction of the type's keywords found in the text (fuzzy: a keyword matches if all its words appear as prefixes). */
export function keywordCoverage(text: string, keywords: string[]): { coverage: number; hits: string[] } {
  if (!keywords.length) return { coverage: 0, hits: [] };
  const t = normalizeForMatch(text);
  const words = new Set(t.split(/[^a-z0-9]+/).filter(Boolean));
  const hits: string[] = [];
  for (const k of keywords) {
    const parts = normalizeForMatch(k).split(/[^a-z0-9]+/).filter((x) => x.length >= 2);
    if (!parts.length) continue;
    const ok = parts.every((part) => t.includes(part) || [...words].some((w) => w.length >= 4 && part.length >= 4 && (w.startsWith(part.slice(0, Math.max(4, part.length - 2))))));
    if (ok) hits.push(k);
  }
  // Saturates: 3 matching keywords count as full coverage.
  return { coverage: Math.min(1, hits.length / Math.min(3, keywords.length)), hits };
}

export function signalOverlap(found: string[], typeSignals: string[]): number {
  if (!typeSignals.length) return 0;
  const f = new Set(found);
  return typeSignals.filter((s) => f.has(s)).length / typeSignals.length;
}

export function matchKnownTypes(p: ParsedMessage, signals: string[], types: ScamType[]): TypeMatch | undefined {
  const text = `${p.subject}\n${p.body_clean}`;
  let best: TypeMatch | undefined;
  for (const t of types) {
    const exSim = t.examples.length ? Math.max(...t.examples.map((e) => textSimilarity(text, e))) : 0;
    const kw = keywordCoverage(text, t.keywords);
    const sig = signalOverlap(signals, t.signals);
    // Re-weight over the parts the analyst actually provided.
    const parts: Array<[number, number]> = [];
    if (t.examples.length) parts.push([0.45, exSim]);
    if (t.keywords.length) parts.push([0.3, kw.coverage]);
    if (t.signals.length) parts.push([0.25, sig]);
    if (!parts.length) continue;
    const wsum = parts.reduce((a, [w]) => a + w, 0);
    let score = parts.reduce((a, [w, v]) => a + w * v, 0) / wsum;
    // A near-duplicate of an example is enough on its own.
    score = Math.max(score, exSim >= 0.6 ? exSim : 0);
    // Keywords alone are not enough unless most of them hit.
    if (!t.examples.length && !t.signals.length && kw.coverage < 0.67) score = Math.min(score, TYPE_MATCH_THRESHOLD - 0.01);
    const detail = [kw.hits.length ? `keywords: ${kw.hits.slice(0, 3).join(', ')}` : '', exSim ? `text similarity ${exSim.toFixed(2)}` : '', t.signals.length ? `signals ${Math.round(sig * 100)}%` : ''].filter(Boolean).join('; ');
    if (!best || score > best.score) best = { type: t, score, detail };
  }
  return best && best.score >= TYPE_MATCH_THRESHOLD ? best : undefined;
}
