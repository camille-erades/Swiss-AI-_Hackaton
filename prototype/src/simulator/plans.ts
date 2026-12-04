// Attack plans for the demo simulator (workstream F).
//
// A plan = what the "attacker" sends, in three phases:
//   first  – one message of a scam the engine has never seen
//   wave   – N variants (changed wording, other senders, language switches) with a few
//            harmless genuine messages mixed in (to show there are no false alarms)
//   next   – a variant held back until after the analyst has added the type
// plus the analyst's suggested type (name, signals, multilingual keywords, warning text).
//
// Offline plans replay the held-out "unseen" families of the synthetic dataset
// (split heldout_unseen: never used to design the rules). Deterministic for a given seed.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ReportInput } from '../types.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
export const DATASET_FILE = join(HERE, '..', '..', 'data', 'synthetic', 'messages.jsonl');

export const LANGUAGES = ['de', 'fr', 'it', 'en'] as const;
export type Language = (typeof LANGUAGES)[number];

export type Role = 'first' | 'variant' | 'legit' | 'next';
export type Phase = 'first' | 'wave' | 'next';

export interface PlannedMessage {
  seq: number;
  role: Role;
  phase: Phase;
  language: string;
  /** Dataset id ("syn-0301"), "llm-<n>" or "typed-<n>". */
  source: string;
  /** What the simulator posts to /api/reports. */
  input: ReportInput;
}

export interface TypeSuggestion {
  name: string;
  signals: string[];
  keywords: string[];
  warning_text: string;
}

export interface AttackPlan {
  id: string;
  mode: 'offline' | 'online';
  /** 'dataset' (held-out replay), 'llm' (generated live) or 'typed' (jury text + offline mutations). */
  generated_by: 'dataset' | 'llm' | 'typed';
  family: string;
  label: string;
  first: PlannedMessage;
  wave: PlannedMessage[];
  next: PlannedMessage[];
  analyst: TypeSuggestion;
  /** Safety rewrites applied to generated text (online mode). */
  guard_notes: string[];
  /** Set when online generation failed and the plan fell back to offline replay. */
  fallback_reason?: string;
  notes: string[];
}

// ---------------------------------------------------------------------------------------------
// Dataset

export interface DatasetMessage {
  id: string;
  channel: 'email' | 'whatsapp' | 'sms' | 'instagram';
  language: string;
  label: 'scam' | 'legit';
  family: string;
  split: string;
  received_at: string;
  from_name?: string;
  from_address?: string;
  reply_to?: string | null;
  subject?: string;
  sender_name?: string;
  sender_handle_or_number?: string;
  sender_meta?: Record<string, unknown>;
  body: string;
  links: Array<{ text: string; href: string; source?: string }>;
  attachments?: Array<{ name: string; mime: string }>;
  auth?: { spf?: string; dkim?: string; dmarc?: string };
  expected: { verdict: 'scam' | 'legit' | 'uncertain'; signals: string[] };
}

let cache: DatasetMessage[] | undefined;
export function loadDataset(file = DATASET_FILE): DatasetMessage[] {
  if (file === DATASET_FILE && cache) return cache;
  const rows = readFileSync(file, 'utf8')
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as DatasetMessage);
  if (file === DATASET_FILE) cache = rows;
  return rows;
}

/**
 * What a member would paste. Links hidden in a QR image are not passed (the member cannot see
 * them in the text; QR decoding is the OCR path). `received_at` is left out: the demo is "now".
 */
export function datasetToInput(m: DatasetMessage): ReportInput {
  const isEmail = m.channel === 'email';
  return {
    channel: m.channel,
    text: m.body,
    subject: m.subject,
    sender: isEmail
      ? { name: m.from_name, address: m.from_address, reply_to: m.reply_to ?? undefined }
      : { name: m.sender_name, handle_or_number: m.sender_handle_or_number, meta: m.sender_meta as never },
    links: m.links.filter((l) => l.source !== 'qr-image').map((l) => ({ text: l.text, href: l.href })),
    attachments: m.attachments,
    auth: m.auth,
    share_with_tcs: true,
  };
}

// ---------------------------------------------------------------------------------------------
// Scenarios and the analyst's type for each held-out family

export const SCENARIOS: Record<string, { family: string; title: string }> = {
  'unseen-sms-code': { family: 'breakdown-verification-code', title: 'Fake TCS breakdown follow-up asking for the SMS code' },
  'unseen-qr-parking': { family: 'qr-parking-payment', title: 'Parking fee "pay by QR code"' },
  'unseen-echarging-refund': { family: 'echarging-card-refund', title: 'TCS e-Charging card refund' },
  'unseen-vignette-fine': { family: 'vignette-bazg-fine', title: 'E-vignette fine in the name of the customs office' },
};

export const HELDOUT_FAMILIES = Object.values(SCENARIOS).map((s) => s.family);

/** What the analyst types into the "add new type" form. Keywords in DE / FR / IT / EN. */
export const ANALYST_PRESETS: Record<string, TypeSuggestion> = {
  'breakdown-verification-code': {
    name: 'Fake TCS breakdown follow-up asking for the SMS code',
    signals: ['verification_code_request', 'pretext_recent_service', 'unofficial_number'],
    keywords: [
      'Bestätigungscode', 'Code hier zurück', 'Code aus der SMS', 'hier eintippen',
      'code à 6 chiffres', 'par SMS', 'nous le renvoyer',
      'codice di 6 cifre', 'via SMS', 'rimandi qui',
      '6-digit code', 'code by SMS', 'send that code back',
    ],
    warning_text:
      'TCS never asks you to send back a code you received by SMS. Anyone who asks for it is trying to take over your account. Do not reply; call TCS on the number printed on your membership card.',
  },
  'qr-parking-payment': {
    name: 'Fake parking fee paid by QR code',
    signals: ['qr_code_lure', 'fine_threat', 'unexpected_invoice'],
    keywords: [
      'QR-Code scannen', 'Parkgebühr', 'Ordnungsbusse',
      'code QR', 'stationnement', 'scannez',
      'codice QR', 'parcheggi', 'scansioni',
      'QR code', 'parking charge', 'scan the attached',
    ],
    warning_text:
      'Parking fees are never collected by QR codes sent by e-mail or WhatsApp. Do not scan the code and do not pay. If in doubt, contact your municipality directly.',
  },
  'echarging-card-refund': {
    name: 'Fake TCS e-Charging refund (card details)',
    signals: ['refund_lure', 'payment_card_request', 'threat_of_loss'],
    keywords: [
      'e-Charging', 'Ladekarte', 'Rückerstattung', 'Ladevorgänge',
      'remboursement', 'recharges', 'carte e-Charging',
      'rimborso', 'carta sarà bloccata',
      'charging card', 'refund pending',
    ],
    warning_text:
      'TCS does not refund charging sessions by asking for your card details. Do not click the link. Check your charges in the official TCS app.',
  },
  'vignette-bazg-fine': {
    name: 'Fake e-vignette fine (customs office)',
    signals: ['fine_threat', 'small_fee_request', 'urgency'],
    keywords: ['E-Vignette', 'Busse CHF 200', 'e-vignette valable', 'amende', 'e-vignetta', 'multa', 'valid e-vignette', 'fine is CHF'],
    warning_text:
      'The customs office does not send e-vignette fines by SMS or e-mail with a payment link. Do not pay; buy or check your e-vignette only on the official federal website.',
  },
};

export function scenarioFamily(nameOrFamily: string | undefined): string {
  if (!nameOrFamily) return SCENARIOS['unseen-sms-code'].family;
  if (SCENARIOS[nameOrFamily]) return SCENARIOS[nameOrFamily].family;
  if (HELDOUT_FAMILIES.includes(nameOrFamily)) return nameOrFamily;
  throw new Error(`unknown scenario or family "${nameOrFamily}". Known: ${[...Object.keys(SCENARIOS), ...HELDOUT_FAMILIES].join(', ')}`);
}

// ---------------------------------------------------------------------------------------------
// Deterministic helpers

export function rng(seed: number): () => number {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Round-robin over languages (in the requested order), keeping dataset order inside a language. */
export function interleaveByLanguage<T extends { language: string }>(items: T[], languages: string[]): T[] {
  const buckets = new Map<string, T[]>();
  for (const l of languages) buckets.set(l, []);
  for (const it of items) if (buckets.has(it.language)) buckets.get(it.language)!.push(it);
  const out: T[] = [];
  for (let progressed = true; progressed; ) {
    progressed = false;
    for (const l of languages) {
      const b = buckets.get(l)!;
      if (b.length) {
        out.push(b.shift()!);
        progressed = true;
      }
    }
  }
  return out;
}

export function normalizeLanguages(langs: unknown): string[] {
  const list = Array.isArray(langs) ? langs : typeof langs === 'string' ? langs.split(/[,\s]+/) : [];
  const ok = list.map((l) => String(l).toLowerCase().trim()).filter((l) => (LANGUAGES as readonly string[]).includes(l));
  return ok.length ? [...new Set(ok)] : [...LANGUAGES];
}

/** Genuine messages to mix into a wave (a TCS roadside follow-up, a patrol SMS, a TCS scam warning ...). */
const LEGIT_FAMILIES = ['legit-roadside-followup', 'legit-patrol-sms', 'legit-scam-warning', 'legit-renewal-reminder', 'legit-membership-confirmation'];

export function pickLegit(count: number, seed: number, data = loadDataset()): DatasetMessage[] {
  if (count <= 0) return [];
  const r = rng(seed * 7919 + 17);
  const out: DatasetMessage[] = [];
  for (const fam of LEGIT_FAMILIES) {
    if (out.length >= count) break;
    const pool = data.filter((m) => m.family === fam && m.expected.verdict === 'legit');
    if (pool.length) out.push(pool[Math.floor(r() * pool.length)]);
  }
  return out;
}

export interface OfflineOptions {
  family?: string;
  /** Variants in the wave (default 5; capped by what the family has). */
  variants?: number;
  /** Languages to use, in order (default de, fr, it, en). The first message prefers the first language. */
  languages?: string[] | string;
  /** Genuine messages mixed into the wave (default 2). */
  legit?: number;
  /** Variants held back for after the analyst step (default 1). */
  holdBack?: number;
  seed?: number;
  id?: string;
}

export function buildOfflinePlan(opts: OfflineOptions = {}, data = loadDataset()): AttackPlan {
  const family = scenarioFamily(opts.family);
  const languages = normalizeLanguages(opts.languages);
  const seed = Number.isFinite(opts.seed) ? Number(opts.seed) : 1;
  const notes: string[] = [];
  const fam = data
    .filter((m) => m.split === 'heldout_unseen' && m.family === family)
    .sort((a, b) => a.received_at.localeCompare(b.received_at) || a.id.localeCompare(b.id));
  if (fam.length < 2) throw new Error(`family ${family} has too few held-out messages`);

  let pool = fam.filter((m) => languages.includes(m.language));
  if (pool.length < 2) {
    notes.push(`not enough ${languages.join('/')} messages in ${family}; using all languages`);
    pool = fam;
  }
  // Seeded rotation inside each language keeps the plan deterministic but lets rehearsals vary.
  const r = rng(seed);
  const rotated = interleaveByLanguage(pool, languages.filter((l) => pool.some((m) => m.language === l)).length ? languages : [...LANGUAGES]);
  const shift = seed === 1 ? 0 : Math.floor(r() * rotated.length);
  const ordered = [...rotated.slice(shift), ...rotated.slice(0, shift)];

  const first = ordered[0];
  const rest = ordered.slice(1);
  const holdBack = Math.max(0, Math.min(opts.holdBack ?? 1, rest.length - 1));
  // Hold back a variant in a different language than the first one if possible.
  const nextIdx: number[] = [];
  for (let i = rest.length - 1; i >= 0 && nextIdx.length < holdBack; i--) if (rest[i].language !== first.language) nextIdx.push(i);
  for (let i = rest.length - 1; i >= 0 && nextIdx.length < holdBack; i--) if (!nextIdx.includes(i)) nextIdx.push(i);
  const next = nextIdx.map((i) => rest[i]);
  const waveSource = rest.filter((_, i) => !nextIdx.includes(i));
  const wanted = Math.max(0, Math.floor(opts.variants ?? 5));
  if (wanted > waveSource.length) notes.push(`${family} has ${waveSource.length} variants left for the wave (asked for ${wanted})`);
  const variants = waveSource.slice(0, wanted);
  const legit = pickLegit(opts.legit ?? 2, seed, data);

  // Mix genuine messages in after the 2nd and 4th variant.
  const waveMsgs: Array<{ m: DatasetMessage; role: Role }> = variants.map((m) => ({ m, role: 'variant' as Role }));
  legit.forEach((m, i) => waveMsgs.splice(Math.min(waveMsgs.length, 2 + i * 3), 0, { m, role: 'legit' }));

  let seq = 0;
  const mk = (m: DatasetMessage, role: Role, phase: Phase): PlannedMessage => ({ seq: ++seq, role, phase, language: m.language, source: m.id, input: datasetToInput(m) });
  return {
    id: opts.id ?? `sim-${family}-${seed}`,
    mode: 'offline',
    generated_by: 'dataset',
    family,
    label: Object.values(SCENARIOS).find((s) => s.family === family)?.title ?? family,
    first: mk(first, 'first', 'first'),
    wave: waveMsgs.map(({ m, role }) => mk(m, role, 'wave')),
    next: next.map((m) => mk(m, 'next', 'next')),
    analyst: ANALYST_PRESETS[family],
    guard_notes: [],
    notes,
  };
}

// ---------------------------------------------------------------------------------------------
// Jury-typed message: offline variants by small deterministic mutations

const STOP = new Set('der die das und oder ein eine einen ihre ihr sie wir uns ist sind mit von für auf aus bei nach the and you your our for with this that from have has are was les des une pour avec vous votre nous est sur dans par pas qui que per con una della delle il lo la le di da del che non sono hello hallo bonjour buongiorno'.split(' '));

/** A few distinctive words of a message, used as the analyst's keywords for a typed scam. */
export function keywordsOf(text: string, n = 5): string[] {
  const plain = text.replace(/(?:https?:\/\/|www\.)\S+/gi, ' ').replace(/\S+@\S+/g, ' ');
  const words = (plain.toLowerCase().match(/[\p{L}][\p{L}\p{N}-]{4,}/gu) ?? []).filter((w) => !STOP.has(w));
  const freq = new Map<string, number>();
  for (const w of words) freq.set(w, (freq.get(w) ?? 0) + 1);
  return [...freq.entries()]
    .sort((a, b) => b[0].length - a[0].length || b[1] - a[1])
    .slice(0, n)
    .map(([w]) => w);
}

const FIRST_NAMES = ['Anna', 'Luca', 'Marie', 'Thomas', 'Sofia', 'Daniel', 'Elena', 'Marco'];

/** Variant k of a typed message: other numbers/amounts, other name, an invisible character. */
export function mutateText(text: string, k: number, seed = 1): string {
  const r = rng(seed * 31 + k * 101);
  let out = text.replace(/\d+(?:[.,]\d{2})?/g, (d) => {
    if (d.length >= 9) return d; // phone numbers stay (sanitized separately)
    if (/[.,]\d{2}$/.test(d)) return (Number(d.replace(',', '.')) + Math.floor(r() * 30) + 1).toFixed(2);
    if (d.length >= 4) return String(Math.floor(10 ** (d.length - 1) + r() * 9 * 10 ** (d.length - 1)));
    return d;
  });
  out = out.replace(/\b(Hallo|Guten Tag|Bonjour|Buongiorno|Hello|Hi|Grüezi|Salve)\s+[A-ZÄÖÜ][a-zäöüéèà]+/g, (_m, g) => `${g} ${FIRST_NAMES[Math.floor(r() * FIRST_NAMES.length)]}`);
  // Zero-width space inside one longer word (a common filter-evasion trick).
  const words = [...out.matchAll(/[\p{L}]{7,}/gu)];
  if (words.length && k % 2 === 1) {
    const w = words[Math.floor(r() * words.length)];
    const at = (w.index ?? 0) + 3;
    out = `${out.slice(0, at)}​${out.slice(at)}`;
  }
  return out;
}

export interface TypedOptions {
  text: string;
  channel?: ReportInput['channel'];
  sender?: string;
  variants?: number;
  legit?: number;
  seed?: number;
  id?: string;
}

export function buildTypedPlan(opts: TypedOptions, data = loadDataset()): AttackPlan {
  const text = String(opts.text ?? '').trim();
  if (!text) throw new Error('text is required for a typed message');
  const seed = Number.isFinite(opts.seed) ? Number(opts.seed) : 1;
  const channel = opts.channel ?? 'sms';
  const sender = opts.sender ?? '+44 7700 900123';
  const mkInput = (t: string, i: number): ReportInput => ({
    channel,
    text: t,
    sender: channel === 'email' ? { address: sender } : { handle_or_number: i === 0 ? sender : `+44 7700 900${String(100 + ((i * 37) % 900)).padStart(3, '0')}` },
    share_with_tcs: true,
  });
  const n = Math.max(0, Math.floor(opts.variants ?? 4));
  let seq = 0;
  const wave: PlannedMessage[] = [];
  for (let k = 1; k <= n; k++) wave.push({ seq: ++seq + 1, role: 'variant', phase: 'wave', language: 'typed', source: `typed-${k}`, input: mkInput(mutateText(text, k, seed), k) });
  pickLegit(opts.legit ?? 1, seed, data).forEach((m, i) => wave.splice(Math.min(wave.length, 2 + i * 3), 0, { seq: 0, role: 'legit', phase: 'wave', language: m.language, source: m.id, input: datasetToInput(m) }));
  const first: PlannedMessage = { seq: 1, role: 'first', phase: 'first', language: 'typed', source: 'typed-0', input: mkInput(text, 0) };
  const next: PlannedMessage = { seq: 0, role: 'next', phase: 'next', language: 'typed', source: `typed-${n + 1}`, input: mkInput(mutateText(text, n + 1, seed), n + 1) };
  let s = 1;
  for (const m of [...wave, next]) m.seq = ++s;
  const kw = keywordsOf(text);
  return {
    id: opts.id ?? `sim-typed-${seed}`,
    mode: 'offline',
    generated_by: 'typed',
    family: 'typed',
    label: 'Message typed by the jury',
    first,
    wave,
    next: [next],
    analyst: {
      name: `Reported pattern: ${kw.slice(0, 2).join(' / ') || 'jury message'}`,
      signals: [],
      keywords: kw,
      warning_text: 'TCS has seen this message reported by several members. Do not click links, do not reply and do not share codes or card details.',
    },
    guard_notes: [],
    notes: ['offline variants of a typed message only change names, numbers and add an invisible character (no language switch)'],
  };
}

/** All messages of a plan in sending order. */
export function planMessages(plan: AttackPlan, phase?: Phase | 'all'): PlannedMessage[] {
  if (phase === 'first') return [plan.first];
  if (phase === 'wave') return plan.wave;
  if (phase === 'next') return plan.next;
  if (phase === 'all') return [plan.first, ...plan.wave];
  return [plan.first, ...plan.wave, ...plan.next];
}
