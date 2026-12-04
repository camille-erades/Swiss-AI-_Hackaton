// Screenshot reading (OCR) for the engine.
//
//   readScreenshot(input, reader) → { input: input + text/links/sender read from the image, hits }
//
// Readers (all behind the OcrProvider interface from providers.ts):
//   - vision model on any chat-completions endpoint    (env VISION_MODEL; reuses LLM_BASE_URL and
//     LLM_API_KEY / LLM_API_KEY_ENV; optional VISION_BASE_URL, VISION_TIMEOUT_MS, VISION_EXTRA_BODY)
//   - on-device text recognition on macOS              (env OCR_LOCAL=on | auto)
//   - both: the second reader double-checks the first; strong disagreement adds an
//     "uncertain reading" reason
//   - none: "OCR not connected" reason, verdict stays "can't tell" unless other input decides it
// OCR=off disables screenshot reading entirely.
//
// Safety: URLs read from an image are passed to the engine as hostile data and never fetched.
// QR codes are only noted ("QR code present"), never decoded or visited. Image bytes stay in
// memory; nothing here logs image content or read text.
import type { ReportInput, SenderInput } from '../types.ts';
import type { Hit } from './signals.ts';
import { noOcr } from './providers.ts';
import { llmProtocolFromEnv } from './llm.ts';
import type { OcrProvider } from './providers.ts';
import { hostOfVisible, OcrUnavailable, onlyWebAddresses, squash, words } from './ocr/common.ts';
import type { OcrReader, OcrReading } from './ocr/common.ts';
import { createVisionModelReader } from './ocr/vision-model.ts';
import { createLocalMacosReader, localOcrSupported } from './ocr/local-macos.ts';

export type { OcrReading, OcrReader } from './ocr/common.ts';
export { OcrUnavailable, cer } from './ocr/common.ts';
export { createVisionModelReader, parseVisionAnswer } from './ocr/vision-model.ts';
export { createLocalMacosReader, localOcrSupported } from './ocr/local-macos.ts';

/** Below this reading confidence the member is told the reading may be unreliable. */
export const LOW_CONFIDENCE = 0.6;
/** Below this word agreement between two readers the reading counts as uncertain. */
export const MIN_AGREEMENT = 0.6;

// ---------- cross-check ----------

function coverage(ws: string[], other: string): number {
  if (!ws.length) return 1;
  const o = squash(other);
  return ws.filter((w) => o.includes(squash(w))).length / ws.length;
}

/** Compare two readings of the same image. 1 = full agreement. */
export function compareReadings(a: OcrReading, b: OcrReading): { agreement: number; linkMismatch: string[] } {
  const agreement = Math.min(coverage(words(a.message_text || a.text), b.text), coverage(words(b.message_text || b.text), a.text));
  const linkMismatch: string[] = [];
  const bText = squash(b.text);
  const aText = squash(a.text);
  for (const u of a.urls) {
    const h = hostOfVisible(u);
    if (h && !bText.includes(squash(h))) linkMismatch.push(h);
  }
  for (const u of b.urls) {
    const h = hostOfVisible(u);
    if (h && !aText.includes(squash(h)) && !linkMismatch.includes(h)) linkMismatch.push(h);
  }
  return { agreement: Math.round(agreement * 100) / 100, linkMismatch };
}

/** Run two readers on the same image; the first one's reading wins, the second double-checks it. */
export function createCrossCheckReader(primary: OcrReader, second: OcrReader): OcrReader {
  return {
    name: `${primary.name}+${second.name}`,
    async extract(img) {
      const [p, s] = await Promise.allSettled([primary.extract(img), second.extract(img)]);
      if (p.status === 'rejected' && s.status === 'rejected') throw p.reason;
      if (p.status === 'rejected') return (s as PromiseFulfilledResult<OcrReading>).value;
      const reading = p.value;
      if (s.status === 'rejected') return reading;
      const { agreement, linkMismatch } = compareReadings(reading, s.value);
      reading.readers = [primary.name, second.name];
      reading.confidence = Math.round(reading.confidence * (0.5 + 0.5 * agreement) * 100) / 100;
      if (!reading.qr_code && s.value.qr_code) reading.qr_code = true;
      const parts: string[] = [];
      if (linkMismatch.length) parts.push(`a web address was read differently: ${linkMismatch.slice(0, 3).join(', ')}`);
      if (agreement < MIN_AGREEMENT) parts.push(`only ${Math.round(agreement * 100)} % of the words match`);
      if (parts.length) reading.disagreement = parts.join('; ');
      return reading;
    },
  };
}

// ---------- configuration ----------

/** Vision reader settings from env, or undefined when not configured. Contains the key: never log it. */
export function visionConfig(env: NodeJS.ProcessEnv = process.env) {
  const keyVar = env.VISION_API_KEY_ENV || env.LLM_API_KEY_ENV || 'LLM_API_KEY';
  const apiKey = env.VISION_API_KEY || env[keyVar];
  // A Gradio LLM endpoint (LLM_PROTOCOL=gradio) has no vision chat API: then only VISION_BASE_URL counts.
  const baseUrl = env.VISION_BASE_URL || (llmProtocolFromEnv(env) === 'gradio' ? undefined : env.LLM_BASE_URL);
  const model = env.VISION_MODEL;
  if (!apiKey || !baseUrl || !model) return undefined;
  let extraBody: Record<string, unknown> | undefined;
  const extra = env.VISION_EXTRA_BODY ?? env.LLM_EXTRA_BODY;
  if (extra) {
    try {
      const o = JSON.parse(extra);
      if (o && typeof o === 'object' && !Array.isArray(o)) extraBody = o;
    } catch {
      extraBody = undefined;
    }
  }
  return { apiKey, baseUrl, model, extraBody, timeoutMs: Number(env.VISION_TIMEOUT_MS ?? 45000) };
}

function localWanted(env: NodeJS.ProcessEnv): boolean {
  const v = (env.OCR_LOCAL ?? 'off').toLowerCase();
  if (['on', '1', 'true', 'yes'].includes(v)) return true;
  if (v === 'auto') return localOcrSupported();
  return false;
}

/** 'off' | 'vision-model' | 'on-device' | 'vision-model+on-device'. Never names a provider. */
export function ocrMode(env: NodeJS.ProcessEnv = process.env): string {
  if ((env.OCR ?? '').toLowerCase() === 'off') return 'off';
  const parts = [visionConfig(env) ? 'vision-model' : '', localWanted(env) ? 'on-device' : ''].filter(Boolean);
  return parts.join('+') || 'off';
}

const fromEnvCache = new Map<string, OcrProvider>();

/** Screenshot reader from env (memoised per configuration), or noOcr when nothing is configured. */
export function ocrFromEnv(env: NodeJS.ProcessEnv = process.env): OcrProvider {
  if ((env.OCR ?? '').toLowerCase() === 'off') return noOcr;
  const vision = visionConfig(env);
  const local = localWanted(env);
  const sig = JSON.stringify([vision?.baseUrl, vision?.model, vision?.timeoutMs, Boolean(vision?.apiKey), local]);
  const cached = fromEnvCache.get(sig);
  if (cached) return cached;
  const readers: OcrReader[] = [];
  if (vision) readers.push(createVisionModelReader(vision));
  if (local) readers.push(createLocalMacosReader());
  const provider: OcrProvider = readers.length === 2 ? createCrossCheckReader(readers[0], readers[1]) : readers[0] ?? noOcr;
  fromEnvCache.set(sig, provider);
  return provider;
}

// ---------- engine step ----------

function readerLabel(r: OcrReading): string {
  if (r.readers && r.readers.length > 1) return 'two independent readers';
  if (r.engine === 'on-device') return 'on-device text recognition';
  return 'a vision model';
}

/** Web addresses of a reading (e-mail domains and handles listed as "URLs" are dropped). */
export function readingUrls(r: OcrReading): string[] {
  const list = (v: unknown) => (Array.isArray(v) ? v.map(String) : []);
  return onlyWebAddresses(list(r.urls), [...list(r.emails), r.sender_email ?? ''], [...list(r.handles), r.sender_handle ?? '']);
}

function mergeSender(input: SenderInput | undefined, r: OcrReading): SenderInput | undefined {
  const read: SenderInput = {};
  if (r.sender_name) read.name = r.sender_name;
  if (r.sender_email) read.address = r.sender_email;
  let handle = r.app === 'instagram' ? r.sender_handle || r.sender_phone : r.sender_phone || r.sender_handle;
  // An SMS shows only a sender id ("TCS") or a number; the id is what the member would type as sender.
  if (!handle && r.app === 'sms' && r.sender_name) handle = r.sender_name;
  if (handle) read.handle_or_number = handle;
  if (r.sender_meta) read.meta = { ...r.sender_meta };
  const out: SenderInput = { ...read };
  for (const [k, v] of Object.entries(input ?? {})) if (v !== undefined && v !== '') (out as Record<string, unknown>)[k] = v;
  if (read.meta && input?.meta) out.meta = { ...read.meta, ...input.meta };
  return Object.keys(out).length ? out : undefined;
}

export interface ScreenshotStep {
  /** The report input with what was read from the screenshot merged in (member's own fields win). */
  input: ReportInput;
  /** Context hits for the verdict reasons (weight 0: they explain, they do not score). */
  hits: Hit[];
  reading?: OcrReading;
}

/**
 * Read the screenshot (if any) and merge text, links and sender into the input.
 * Never throws: an unavailable reader becomes a plain-language reason.
 */
export async function readScreenshot(input: ReportInput, reader: OcrProvider = noOcr): Promise<ScreenshotStep> {
  if (!input.screenshot) return { input, hits: [] };
  if (reader === noOcr || reader.name === 'not-connected') return { input, hits: [{ signal: 'ocr_not_connected' }] };
  let reading: OcrReading | null;
  try {
    reading = (await reader.extract(input.screenshot)) as OcrReading | null;
  } catch (err) {
    const why = err instanceof OcrUnavailable ? err.message : 'the screenshot could not be read';
    return { input, hits: [{ signal: 'ocr_unavailable', weight: 0, detail: `Screenshot received, but ${why}. Please paste the message text instead.` }] };
  }
  if (!reading || !reading.text?.trim()) {
    return { input, hits: [{ signal: 'ocr_unavailable', weight: 0, detail: 'Screenshot received, but no text could be read from it. Please paste the message text instead.' }] };
  }
  const body = (reading.message_text || reading.text).trim();
  const urls = readingUrls(reading);
  const effective: ReportInput = {
    ...input,
    channel: input.channel ?? (reading.app && reading.app !== 'other' ? reading.app : undefined),
    text: [input.text?.trim(), body].filter(Boolean).join('\n\n'),
    subject: input.subject || reading.subject || undefined,
    sender: mergeSender(input.sender, reading),
    links: [...(input.links ?? []), ...urls.map((u) => ({ text: u, href: u }))],
  };
  const conf = Math.max(0, Math.min(1, reading.confidence ?? 0.75));
  const hits: Hit[] = [
    { signal: 'ocr_read', weight: 0, detail: `Text read from the screenshot by ${readerLabel(reading)} (reading confidence ${Math.round(conf * 100)} %). If it does not match what you see, paste the message text instead.` },
  ];
  if (conf < LOW_CONFIDENCE) hits.push({ signal: 'ocr_low_confidence', weight: 0, detail: 'Parts of the screenshot were hard to read, so this check may be less reliable.' });
  if (reading.disagreement) hits.push({ signal: 'ocr_uncertain_reading', weight: 0, detail: `Uncertain reading: two screenshot readers disagree (${reading.disagreement}). Compare with the original before you trust this result.` });
  if (reading.qr_code) hits.push({ signal: 'ocr_qr_code', weight: 0, detail: 'A QR code is visible in the screenshot. We do not scan or open QR codes; do not scan it unless you are sure who sent it.' });
  return { input: effective, hits, reading };
}
