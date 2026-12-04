// Shared OCR types and helpers. No network, no logging of image content.
//
// Everything read from an image is hostile data: URLs are listed, never fetched; QR codes are
// only noted as present, never decoded or visited.
import type { Channel, ScreenshotInput } from '../../types.ts';
import type { OcrProvider, OcrResult } from '../providers.ts';

/** What a screenshot reader returns. Superset of the engine's OcrResult. */
export interface OcrReading extends OcrResult {
  /** All visible text, top to bottom, line breaks kept. */
  text: string;
  /** Only the message itself (no app chrome), if the reader could tell. */
  message_text?: string;
  subject?: string;
  /** 0..1 */
  confidence: number;
  /** Generic reader label, e.g. 'vision-model', 'on-device'. Never a provider or model name. */
  engine: string;
  app?: Channel;
  sender_name?: string;
  sender_handle?: string;
  sender_phone?: string;
  sender_email?: string;
  sender_meta?: { followers?: number; posts?: number; verified?: boolean; business_account?: boolean };
  /** URLs / domains exactly as visible (hostile: never fetch). */
  urls: string[];
  handles: string[];
  phones: string[];
  emails: string[];
  /** A QR code is visible. Its target is never decoded. */
  qr_code: boolean;
  /** Set by the cross-check when two readers disagree. */
  disagreement?: string;
  /** Readers that took part (cross-check). */
  readers?: string[];
}

export interface OcrReader extends OcrProvider {
  extract(img: ScreenshotInput): Promise<OcrReading>;
}

/** Error whose message is safe to show to members (no hostnames, no model ids, no image data). */
export class OcrUnavailable extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = 'OcrUnavailable';
  }
}

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

/** Image bytes + sniffed MIME type. Throws OcrUnavailable for non-images. */
export function imageBytes(img: ScreenshotInput): { buf: Buffer; mime: string } {
  if (!img?.data_base64) throw new OcrUnavailable('the screenshot data is missing');
  const buf = Buffer.from(img.data_base64, 'base64');
  if (!buf.length) throw new OcrUnavailable('the screenshot is empty');
  if (buf.length > MAX_IMAGE_BYTES) throw new OcrUnavailable('the screenshot is too large (max 10 MB)');
  const mime = sniffMime(buf);
  if (!mime) throw new OcrUnavailable('the file is not a supported image (PNG, JPEG, WebP, GIF or HEIC)');
  return { buf, mime };
}

export function sniffMime(b: Buffer): string | undefined {
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (b.length >= 6 && b.toString('ascii', 0, 3) === 'GIF') return 'image/gif';
  if (b.length >= 12 && b.toString('ascii', 4, 8) === 'ftyp' && /^(heic|heix|mif1|msf1|hevc)/.test(b.toString('ascii', 8, 12))) return 'image/heic';
  return undefined;
}

// ---------- text extraction (used for local readers and to double-check model output) ----------

const TLD = '(?:[a-z]{2,24}|xn--[a-z0-9-]{2,30})';
/** URL with scheme, www., or a bare domain with a letter TLD (+ optional path). */
const URL_RE = new RegExp(`\\b(?:https?:\\/\\/[^\\s<>"']+|www\\.[^\\s<>"']+|(?:[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?\\.)+${TLD}(?:\\/[^\\s<>"']*)?)`, 'gi');
const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,24}/gi;
const HANDLE_RE = /(?:^|[\s(])(@[a-z0-9._]{2,40})/gi;
const PHONE_RE = /(?:\+|00)\d[\d\s/.-]{6,18}\d/g;
/** Bare words that look like domains but are not (file names, abbreviations). */
const NOT_DOMAIN = /\.(?:png|jpe?g|gif|pdf|docx?|xlsx?|zip|html?|txt)$/i;

function trimUrl(u: string): string {
  return u.replace(/[.,;:!?)\]»"']+$/, '');
}

export function findEmails(text: string): string[] {
  return uniq((text.match(EMAIL_RE) ?? []).map((e) => e.toLowerCase()));
}

export function findUrls(text: string): string[] {
  // Handles like "@touring.club_ch" contain dots but are not web addresses.
  const withoutEmails = text.replace(EMAIL_RE, ' ').replace(/(^|[\s(])@[a-z0-9._]{2,40}/gi, '$1 ');
  const out: string[] = [];
  for (const m of withoutEmails.matchAll(URL_RE)) {
    const u = trimUrl(m[0]);
    if (!u || NOT_DOMAIN.test(u)) continue;
    // Bare "word.word" needs a dot-separated host with a plausible TLD; skip "e.g", "z.B" etc.
    const host = u.replace(/^https?:\/\//i, '').split(/[/?#]/)[0];
    if (!/^https?:\/\//i.test(u) && !/^www\./i.test(u)) {
      const tld = host.split('.').pop() ?? '';
      if (tld.length < 2 || /^\d+$/.test(tld) || host.split('.').some((p) => !p)) continue;
      // Avoid sentence joins without space ("Hello.World"): require lower-case host.
      if (host !== host.toLowerCase()) continue;
    }
    out.push(u);
  }
  return uniq(out);
}

export function findHandles(text: string): string[] {
  const withoutEmails = text.replace(EMAIL_RE, ' ');
  return uniq([...withoutEmails.matchAll(HANDLE_RE)].map((m) => m[1].replace(/[.]+$/, '')));
}

export function findPhones(text: string): string[] {
  return uniq((text.match(PHONE_RE) ?? []).map((p) => p.replace(/\s+/g, ' ').trim()));
}

/**
 * Readers (especially models) sometimes list e-mail domains or social handles as "URLs".
 * Keep only real web addresses: drop anything with "@", a bare e-mail domain, or a handle's name.
 */
export function onlyWebAddresses(urls: string[], emails: string[], handles: string[]): string[] {
  const emailDomains = new Set(emails.map((e) => e.split('@')[1]?.toLowerCase()).filter(Boolean));
  const handleNames = new Set(handles.map((h) => h.replace(/^@/, '').toLowerCase()));
  return urls.filter((u) => {
    if (!u || u.includes('@')) return false;
    const bare = !/^[a-z]+:\/\//i.test(u) && !/[/?#]/.test(u);
    const host = hostOfVisible(u);
    if (bare && (emailDomains.has(host) || handleNames.has(u.toLowerCase()))) return false;
    return Boolean(host) && host.includes('.') && !/_/.test(host);
  });
}

export function uniq<T>(xs: T[]): T[] {
  return [...new Set(xs)];
}

/** Lower-cased host of a visible URL ('' if none). */
export function hostOfVisible(u: string): string {
  return u.replace(/^[a-z]+:\/\//i, '').split(/[/?#\s]/)[0].toLowerCase().replace(/\.$/, '');
}

/** Letters/digits only, lower-case, for tolerant comparisons. */
export function squash(s: string): string {
  return s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\p{L}\p{N}]+/gu, '');
}

export function words(s: string): string[] {
  return s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3);
}

/** Levenshtein distance (two rows). */
export function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  let cur = new Array<number>(b.length + 1);
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca === b.charCodeAt(j - 1) ? 0 : 1));
    }
    [prev, cur] = [cur, prev];
  }
  return prev[b.length];
}

/** Character error rate of `hyp` against reference `ref` (whitespace collapsed). */
export function cer(hyp: string, ref: string): number {
  const n = (s: string) => s.replace(/\s+/g, ' ').trim();
  const r = n(ref);
  if (!r.length) return hyp.trim() ? 1 : 0;
  return editDistance(n(hyp), r) / r.length;
}

/** Guess the app from visible chrome (only used when the member did not pick a channel). */
export function guessApp(text: string): Channel | undefined {
  const t = text.toLowerCase();
  if (/\binstagram\b|\bfollowers\b|\babonnés\b|\bfollower\b/.test(t)) return 'instagram';
  if (/whatsapp|business account|not in your contacts|compte professionnel|unternehmenskonto/.test(t)) return 'whatsapp';
  if (/\binbox\b|\bto me\b|\bposteingang\b|\bboîte de réception\b|^from:|\bsubject:|<[^<>\s]+@[^<>\s]+>/m.test(t)) return 'email';
  if (/\btext message\b|\bimessage\b|\btextnachricht\b|^sms$/m.test(t)) return 'sms';
  return undefined;
}

export function numberFrom(s: string | undefined): number | undefined {
  if (!s) return undefined;
  const m = s.replace(/[’',\s]/g, '').match(/^(\d+(?:\.\d+)?)(k|m)?$/i);
  if (!m) return undefined;
  const n = Number(m[1]) * (m[2]?.toLowerCase() === 'k' ? 1000 : m[2]?.toLowerCase() === 'm' ? 1e6 : 1);
  return Number.isFinite(n) ? Math.round(n) : undefined;
}
