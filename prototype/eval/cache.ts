// File-backed cache for LLM / embedding answers during the online eval (gitignored: eval/.cache/).
// Re-running the eval costs nothing for messages already answered.
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { dirname } from 'node:path';
import type { LlmCache } from '../src/engine/llm.ts';

export interface FileCache extends LlmCache {
  flush(): void;
  readonly size: number;
}

export function fileCache(file: string): FileCache {
  let data: Record<string, unknown> = {};
  if (existsSync(file)) {
    try {
      data = JSON.parse(readFileSync(file, 'utf8'));
    } catch {
      data = {};
    }
  }
  let dirty = 0;
  const flush = () => {
    if (!dirty) return;
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(`${file}.tmp`, JSON.stringify(data));
    renameSync(`${file}.tmp`, file);
    dirty = 0;
  };
  return {
    get: (k) => data[k],
    set: (k, v) => {
      data[k] = v;
      if (++dirty >= 25) flush();
    },
    flush,
    get size() {
      return Object.keys(data).length;
    },
  };
}
