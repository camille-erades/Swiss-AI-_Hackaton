// External lookups behind interfaces. Defaults do nothing (no network).
//
// LinkReputationProvider — workstream E (link sandbox / domain age). Must scan privately
//   (unlisted), server-side only, never on the member's device. Default: off.
// OcrProvider — screenshot → text. Default: not connected (returns a clear reason).
import type { LinkRef, ScreenshotInput } from '../types.ts';
import type { Hit } from './signals.ts';

export interface LinkReputationProvider {
  readonly name: string;
  /** Return hits such as {signal: 'link_reputation', detail} or {signal: 'young_domain'}. */
  check(links: LinkRef[]): Promise<Hit[]>;
}

export const noLinkReputation: LinkReputationProvider = {
  name: 'off',
  async check() {
    return [];
  },
};

export interface OcrResult {
  text: string;
  /** 0..1 */
  confidence?: number;
}

export interface OcrProvider {
  readonly name: string;
  /** Return null when OCR is not available. */
  extract(img: ScreenshotInput): Promise<OcrResult | null>;
}

export const noOcr: OcrProvider = {
  name: 'not-connected',
  async extract() {
    return null;
  },
};
