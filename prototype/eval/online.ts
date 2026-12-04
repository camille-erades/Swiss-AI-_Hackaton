// Online eval helpers: LLM analyzer (+ embeddings) from env with a gitignored file cache,
// token accounting, and a concurrent warm-up pass. Never prints keys, hosts or model ids.
import { join } from 'node:path';
import type { WordingAnalyzer } from '../src/engine/llm.ts';
import { analyzerFromEnv, llmCreditExhausted, LlmCreditError } from '../src/engine/llm.ts';
import { parseInput } from '../src/engine/parse.ts';
import { embedderFromEnv } from '../src/engine/llmSemantic.ts';
import type { Embedder } from '../src/engine/llmSemantic.ts';
import { fileCache } from './cache.ts';
import type { FileCache } from './cache.ts';
import { toInput } from './dataset.ts';
import type { DatasetMessage } from './dataset.ts';

export interface OnlineSetup {
  wording: WordingAnalyzer;
  /** Embeddings (optional, env EMBED_MODEL). */
  embedder?: Embedder;
  cache: FileCache;
  usage: { calls: number; prompt_tokens: number; completion_tokens: number };
}

export function onlineSetup(evalDir: string): OnlineSetup | undefined {
  const cache = fileCache(join(evalDir, '.cache', 'llm-cache.json'));
  const usage = { calls: 0, prompt_tokens: 0, completion_tokens: 0 };
  const wording = analyzerFromEnv(process.env, {
    cache,
    onUsage: (u) => {
      usage.calls++;
      usage.prompt_tokens += u.prompt_tokens;
      usage.completion_tokens += u.completion_tokens;
    },
  });
  if (!wording) return undefined;
  const embedder = embedderFromEnv(process.env, {
    cache,
    onUsage: (u) => {
      usage.calls++;
      usage.prompt_tokens += u.prompt_tokens;
    },
  });
  return { wording, embedder, cache, usage };
}

/** Fill the cache with a few parallel calls. Stops on HTTP 402 (no credit). */
export async function warmUp(setup: OnlineSetup, messages: DatasetMessage[], concurrency = 4): Promise<{ failed: number }> {
  let next = 0;
  let failed = 0;
  let done = 0;
  const worker = async () => {
    while (next < messages.length && !llmCreditExhausted()) {
      const m = messages[next++];
      try {
        await setup.wording.analyze(parseInput(toInput(m)));
      } catch (err) {
        if (err instanceof LlmCreditError) break;
        failed++;
      }
      if (++done % 25 === 0) {
        setup.cache.flush();
        process.stderr.write(`  warm-up ${done}/${messages.length}\n`);
      }
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
  setup.cache.flush();
  if (llmCreditExhausted()) throw new LlmCreditError();
  return { failed };
}
