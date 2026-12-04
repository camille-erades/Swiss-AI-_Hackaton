// Language-neutral "semantic profile" of a message, for cross-language campaign grouping and
// analyst-type matching (DE/FR/IT/EN variants of one scam end up in one campaign).
//
//   profile = { fingerprint (English one-liner from the LLM), scam_type, language, embedding }
//
// Embeddings come from an OpenAI-compatible /embeddings endpoint (env EMBED_MODEL, same LLM_BASE_URL
// and key). Without embeddings the LLM's English fingerprint is compared word by word; without any
// LLM nothing is stored and the offline text similarity (campaigns/, knownTypes.ts) is used alone.
//
// Profiles live in a SemanticIndex keyed by the message text (subject + body), so the campaign engine
// (synchronous) and type matching can look them up for any stored report or type example.
import { createHash } from 'node:crypto';
import { cacheKey, llmKeyFromEnv, llmProtocolFromEnv, memoryCache, postJsonWithRetry, usageOf, LlmError } from './llm.ts';
import type { LlmCache, TokenUsage } from './llm.ts';
import { tokens } from './text.ts';

export interface SemanticProfile {
  fingerprint?: string;
  scam_type?: string;
  language?: string;
  /** Embedding of the message text (subject + body). */
  embedding?: number[];
  /** Embedding of the English fingerprint. */
  fp_embedding?: number[];
}

/**
 * Thresholds, tuned on the TRAIN split only (eval/semstats-online.ts). On train, the mean of the
 * text-embedding and fingerprint-embedding cosines at ≥ 0.76 keeps 68 % of same-family pairs (67 % of
 * cross-language pairs) and 0.04 % of other-family pairs; the median other-family pair is 0.49.
 * The offline word similarity keeps 0 % of cross-language pairs.
 */
export const EMB_SAME = 0.76;
export const EMB_BASE = 0.49;
/** Text embedding alone (no fingerprint, e.g. the LLM call failed): stricter (train: 0.70 → 0.5 % other-family pairs). */
export const EMB_SAME_TEXT = 0.74;
/** Similarity scale shared with the offline text similarity: 0.3 = "same campaign / same type". */
export const SAME_SCORE = 0.3;

export function semanticKey(subject: string | undefined, body: string | undefined): string {
  return createHash('sha256').update(`${subject ?? ''}\n${body ?? ''}`.trim()).digest('hex').slice(0, 24);
}

/** Key for a type example / stored text that is already "subject\nbody". */
export function semanticKeyOfText(text: string): string {
  return createHash('sha256').update(text.trim()).digest('hex').slice(0, 24);
}

export class SemanticIndex {
  private m = new Map<string, SemanticProfile>();
  get(key: string): SemanticProfile | undefined {
    return this.m.get(key);
  }
  set(key: string, p: SemanticProfile): void {
    this.m.set(key, { ...(this.m.get(key) ?? {}), ...p });
  }
  has(key: string): boolean {
    return this.m.has(key);
  }
  get size(): number {
    return this.m.size;
  }
}

/** Process-wide index used by the app (server). Eval and tests pass their own. */
export const defaultSemanticIndex = new SemanticIndex();

export function cosine(a: number[], b: number[]): number {
  if (!a?.length || a.length !== b?.length) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

const FP_STOP = new Set(['the', 'and', 'for', 'via', 'with', 'your', 'from', 'link', 'asks', 'ask', 'message', 'claims', 'claim', 'user', 'reader', 'recipient', 'none']);

function fpTokens(s: string): Set<string> {
  return new Set(tokens(s).filter((t) => !FP_STOP.has(t)).map((t) => t.slice(0, 6)));
}

/** Word overlap of two English fingerprints (0..1). */
export function fingerprintSimilarity(a?: string, b?: string): number {
  if (!a || !b) return 0;
  const A = fpTokens(a);
  const B = fpTokens(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const x of A) if (B.has(x)) inter++;
  return inter / (A.size + B.size - inter);
}

/** Fingerprint word overlap at/above which two messages count as the same pattern (no embeddings; train: 0.34 → 0.3 % other-family pairs, max 0.58). */
export const FP_SAME = 0.4;

const scale = (c: number, same: number) => Math.max(0, ((c - EMB_BASE) / (same - EMB_BASE)) * SAME_SCORE);

/**
 * Semantic similarity of two profiles on the offline similarity scale (SAME_SCORE = same pattern):
 * mean of text- and fingerprint-embedding cosines when both exist, else text embedding alone,
 * else English-fingerprint word overlap. 0 when nothing comparable.
 */
export function profileSimilarity(a?: SemanticProfile, b?: SemanticProfile, strictness = 0): number {
  if (!a || !b) return 0;
  if (a.embedding && b.embedding) {
    const ct = cosine(a.embedding, b.embedding);
    if (a.fp_embedding && b.fp_embedding) return scale((ct + cosine(a.fp_embedding, b.fp_embedding)) / 2, EMB_SAME + strictness);
    return scale(ct, EMB_SAME_TEXT + strictness);
  }
  if (a.fingerprint && b.fingerprint) return (fingerprintSimilarity(a.fingerprint, b.fingerprint) / (FP_SAME + strictness)) * SAME_SCORE;
  return 0;
}

/**
 * Extra strictness for matching a report to an analyst-defined TYPE (vs grouping into a campaign): a type
 * has many examples and the best one counts, so neighbouring families (fake renewal vs fake ETI cover)
 * would otherwise inherit each other's type. Tuned on TRAIN (eval/run.ts --online --splits train).
 */
export const TYPE_STRICTNESS = 0.06;

/** Profile of a message: embeds the text and the fingerprint (if any). Never throws. */
export async function buildProfile(embedder: Embedder | undefined, text: string, w?: { fingerprint?: string; scam_type?: string; language?: string }): Promise<SemanticProfile | undefined> {
  const p: SemanticProfile = { fingerprint: w?.fingerprint, scam_type: w?.scam_type, language: w?.language };
  if (embedder) {
    try {
      const inputs = w?.fingerprint ? [text, w.fingerprint] : [text];
      const v = await embedder.embed(inputs);
      p.embedding = v[0];
      if (w?.fingerprint) p.fp_embedding = v[1];
    } catch {
      // embeddings are optional: fall back to the fingerprint / offline similarity
    }
  }
  return p.embedding || p.fingerprint ? p : undefined;
}

// ---------- embeddings client ----------

export interface Embedder {
  readonly name: string;
  embed(texts: string[]): Promise<number[][]>;
}

export interface EmbedderConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  cache?: LlmCache;
  retries?: number;
  retryDelayMs?: number;
  onUsage?: (u: TokenUsage) => void;
}

/** Text sent for embedding: links reduced to hosts, capped length. */
export function textForEmbedding(text: string): string {
  return text
    .replace(/(?:https?:\/\/|www\.)\S+/gi, (u) => u.replace(/^https?:\/\//i, '').split(/[/?#]/)[0])
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 2000);
}

export function createOpenAiCompatibleEmbedder(cfg: EmbedderConfig): Embedder {
  const doFetch = cfg.fetchImpl ?? fetch;
  const cache = cfg.cache ?? memoryCache(2000);
  return {
    name: 'embeddings',
    async embed(texts) {
      const prepared = texts.map(textForEmbedding);
      const keys = prepared.map((t) => cacheKey('embed', cfg.model, t));
      const out: Array<number[] | undefined> = keys.map((k) => cache.get(k) as number[] | undefined);
      const missing = [...new Set(prepared.filter((_, i) => !out[i]))];
      for (let i = 0; i < missing.length; i += 32) {
        const batch = missing.slice(i, i + 32);
        const vecs = await postJsonWithRetry<number[][]>({
          url: `${cfg.baseUrl.replace(/\/+$/, '')}/embeddings`,
          apiKey: cfg.apiKey,
          timeoutMs: cfg.timeoutMs ?? 15000,
          fetchImpl: doFetch,
          retries: cfg.retries,
          retryDelayMs: cfg.retryDelayMs,
          body: { model: cfg.model, input: batch, encoding_format: 'float' },
          parse: (json) => {
            cfg.onUsage?.(usageOf(json));
            const data = (json as { data?: Array<{ embedding?: number[]; index?: number }> })?.data;
            if (!Array.isArray(data) || data.length !== batch.length) throw new LlmError('embeddings: unexpected response', true);
            const sorted = [...data].sort((x, y) => (x.index ?? 0) - (y.index ?? 0));
            if (!sorted.every((d) => Array.isArray(d.embedding) && d.embedding.length)) throw new LlmError('embeddings: missing vectors', true);
            return sorted.map((d) => d.embedding as number[]);
          },
        });
        batch.forEach((t, j) => cache.set(cacheKey('embed', cfg.model, t), vecs[j]));
      }
      return keys.map((k, i) => out[i] ?? (cache.get(k) as number[]));
    },
  };
}

const envEmbedders = new Map<string, Embedder>();

export function embedderFromEnv(env: NodeJS.ProcessEnv = process.env, opts: Partial<EmbedderConfig> = {}): Embedder | undefined {
  // Optional EMBED_API_KEY_ENV: embeddings from another endpoint than the LLM, with their own key.
  const apiKey = env.EMBED_API_KEY_ENV ? env[env.EMBED_API_KEY_ENV] || undefined : llmKeyFromEnv(env);
  // A Gradio LLM endpoint (LLM_PROTOCOL=gradio) has no /embeddings: then only EMBED_BASE_URL counts.
  const base = env.EMBED_BASE_URL || (llmProtocolFromEnv(env) === 'gradio' ? undefined : env.LLM_BASE_URL);
  if (!apiKey || !base || !env.EMBED_MODEL) return undefined;
  const memoKey = opts.cache || opts.fetchImpl ? undefined : cacheKey(base, env.EMBED_MODEL, apiKey);
  if (memoKey && envEmbedders.has(memoKey)) return envEmbedders.get(memoKey);
  const e = createOpenAiCompatibleEmbedder({ baseUrl: base, apiKey, model: env.EMBED_MODEL, timeoutMs: Number(env.LLM_TIMEOUT_MS ?? 15000), ...opts });
  if (memoKey) envEmbedders.set(memoKey, e);
  return e;
}
