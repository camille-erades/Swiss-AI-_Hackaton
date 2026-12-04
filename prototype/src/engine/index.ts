// Detection engine entry point (workstream B).
// analyze(input, ctx) → { parsed, verdict }. Pure apart from the optional LLM call.
import type { ParsedMessage, ReportInput, ScamType, Verdict } from '../types.ts';
import { parseInput } from './parse.ts';

export const ENGINE_VERSION = '0.1.0-skeleton';

export interface EngineOptions {
  /** Set false to force the offline wording rules (eval, tests). */
  useLlm?: boolean;
}

export interface EngineContext extends EngineOptions {
  /** Analyst-defined scam types (the feedback loop). */
  types: ScamType[];
}

export interface AnalyzeResult {
  parsed: ParsedMessage;
  verdict: Verdict;
}

export async function analyze(input: ReportInput, _ctx: EngineContext): Promise<AnalyzeResult> {
  const parsed = parseInput(input);
  const verdict: Verdict = {
    verdict: 'uncertain',
    confidence: 0.2,
    reasons: [
      { signal: 'engine_stub', text_en: 'Detection engine is still being built; this is a placeholder verdict.', weight: 0 },
      ...(parsed.has_screenshot ? [{ signal: 'ocr_not_connected', text_en: 'Screenshot received, but reading text from images (OCR) is not connected yet. Please paste the message text instead.', weight: 0 }] : []),
    ],
    signals: [],
    score: 0,
    wording_engine: 'none',
    engine_version: ENGINE_VERSION,
  };
  return { parsed, verdict };
}
