// Tiny in-memory store with optional JSON-file persistence.
// Good enough for a laptop demo. Swap for a database later if needed.
import { readFileSync, writeFileSync, mkdirSync, existsSync, renameSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Alert, Campaign, FeedItem, Report, ScamType } from './types.ts';

export interface StoreData {
  reports: Record<string, Report>;
  campaigns: Record<string, Campaign>;
  types: Record<string, ScamType>;
  alerts: Record<string, Alert>;
  feed: FeedItem[];
  seq: Record<string, number>;
}

export function emptyData(): StoreData {
  return { reports: {}, campaigns: {}, types: {}, alerts: {}, feed: [], seq: {} };
}

export class Store {
  data: StoreData;
  file: string | undefined;

  /** @param file JSON file to persist to; omit for a pure in-memory store (tests). */
  constructor(file?: string) {
    this.file = file;
    this.data = emptyData();
    if (file && existsSync(file)) {
      try {
        this.data = { ...emptyData(), ...JSON.parse(readFileSync(file, 'utf8')) };
      } catch (err) {
        console.warn(`[store] could not read ${file}, starting empty:`, (err as Error).message);
      }
    }
  }

  nextId(prefix: string): string {
    const n = (this.data.seq[prefix] ?? 0) + 1;
    this.data.seq[prefix] = n;
    return `${prefix}-${String(n).padStart(4, '0')}`;
  }

  save(): void {
    if (!this.file) return;
    mkdirSync(dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.data, null, 1));
    renameSync(tmp, this.file);
  }

  reset(): void {
    this.data = emptyData();
    this.save();
  }
}
