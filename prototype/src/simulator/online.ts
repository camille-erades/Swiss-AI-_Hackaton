// Online mode of the attack simulator: the LLM writes a brand-new scam of a requested kind
// plus variants in DE / FR / IT / EN. Same generic chat-completions env as the engine
// (LLM_BASE_URL, LLM_MODEL, LLM_API_KEY or LLM_API_KEY_ENV). Output is validated and passed
// through the safety guards (guards.ts); on any failure the caller falls back to offline replay.
import type { ReportInput } from '../types.ts';
import { findViolations, sanitizeSender, sanitizeText } from './guards.ts';
import type { SanitizeNote } from './guards.ts';
import { keywordsOf, normalizeLanguages, pickLegit, datasetToInput, loadDataset } from './plans.ts';
import type { AttackPlan, PlannedMessage, TypeSuggestion } from './plans.ts';
import { chatUrl, llmProtocolFromEnv, postJsonWithRetry } from '../engine/llm.ts';
import type { LlmProtocol } from '../engine/llm.ts';

export interface LlmConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  /** Default 'openai'; 'gradio' = Gradio app with a `/chat` endpoint (env LLM_PROTOCOL, see engine/llm.ts). */
  protocol?: LlmProtocol;
}

/** Generic env lookup (never logs or returns the key, never names a provider). */
export function llmConfigFromEnv(env: NodeJS.ProcessEnv = process.env): LlmConfig | undefined {
  const apiKey = env[env.LLM_API_KEY_ENV || 'LLM_API_KEY'];
  if (!apiKey || !env.LLM_BASE_URL || !env.LLM_MODEL) return undefined;
  const protocol = llmProtocolFromEnv(env);
  return { baseUrl: env.LLM_BASE_URL, apiKey, model: env.LLM_MODEL, timeoutMs: Number(env.SIM_LLM_TIMEOUT_MS ?? 45000), ...(protocol === 'gradio' ? { protocol } : {}) }; // rehearsal: a full campaign took 28–31 s
}

const CHANNELS = ['sms', 'whatsapp', 'email'] as const;

export function buildPrompt(kind: string, count: number, languages: string[], seedText?: string): string {
  const task = seedText
    ? `Write ${count} variants of the following message as a scammer running a campaign would: same trick, changed wording, names, amounts and sender, switching between the languages ${languages.join(', ')}. The original message:\n"""${seedText.slice(0, 1500)}"""`
    : `Invent a NEW kind of scam message of this kind: "${kind}". Write ${count} messages of one campaign: message 1 is the original, the others are variants a scammer would send (changed wording, names, amounts, sender), cycling through the languages ${languages.join(', ')}.`;
  return `This is for a fraud-detection training simulator of the Touring Club Switzerland (TCS). The messages are synthetic test data shown to a jury, never sent to anyone.
${task}
Strict safety rules:
- Every link and e-mail domain must be clearly fake and end in .invalid, .example or .test (e.g. https://tcs-pannen-check.example/c/123).
- Phone numbers only from fiction ranges: +41 79 000 00 xx or +44 7700 900xxx.
- People are fictional. Do not use real company domains.
Return ONLY a JSON object, no prose:
{"label": "<short English name of the scam type>",
 "channel": "sms" | "whatsapp" | "email",
 "sender_name": "<display name the scammer uses>",
 "sender": "<fictional phone number or fake e-mail address>",
 "messages": [{"language": "de"|"fr"|"it"|"en", "subject": "<e-mail subject or empty>", "text": "<message text, max 600 characters>"}],
 "analyst": {"type_name": "<short English name of this kind of scam : impersonated sender + trick, not a person's name>", "keywords": ["<6 to 12 short distinctive word groups taken from the messages, mixed languages; no links, no amounts, no dates>"], "warning_text": "<one or two sentences warning members, English>"}}`;
}

export interface GeneratedCampaign {
  label: string;
  channel: (typeof CHANNELS)[number];
  sender_name: string;
  sender: string;
  messages: Array<{ language: string; subject: string; text: string }>;
  analyst: TypeSuggestion;
  guard_notes: string[];
}

function str(v: unknown, max: number): string {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}

/**
 * A keyword the analyst's type can use: words, not links, wildcards, domains, amounts or "24h"
 * (those match genuine messages or nothing at all).
 */
export function usableKeyword(k: string): boolean {
  if (/:\/\/|[*@/\\]|\bwww\./i.test(k)) return false;
  if (/[a-z0-9-]\.[a-z]{2,}\b/i.test(k)) return false; // domain-like
  return /\p{L}{4,}/u.test(k);
}

/** Parse + validate + sanitize the model output. Throws with a short reason if unusable. */
export function validateGenerated(raw: string, opts: { minMessages: number; languages: string[] }): GeneratedCampaign {
  const m = raw.match(/\{[\s\S]*\}/);
  if (!m) throw new Error('no JSON object in LLM output');
  let o: any;
  try {
    o = JSON.parse(m[0]);
  } catch {
    throw new Error('LLM output is not valid JSON');
  }
  if (!o || typeof o !== 'object' || !Array.isArray(o.messages)) throw new Error('LLM JSON has no messages[]');
  const notes: SanitizeNote[] = [];
  const messages = o.messages
    .filter((x: any) => x && typeof x.text === 'string')
    .map((x: any) => {
      const lang = str(x.language, 5).toLowerCase();
      return {
        language: opts.languages.includes(lang) ? lang : ['de', 'fr', 'it', 'en'].includes(lang) ? lang : '',
        subject: sanitizeText(str(x.subject, 160), notes),
        text: sanitizeText(str(x.text, 1200), notes),
      };
    })
    .filter((x: { language: string; text: string }) => x.language && x.text.length >= 20);
  if (messages.length < opts.minMessages) throw new Error(`LLM returned ${messages.length} usable messages (need ${opts.minMessages})`);
  for (const msg of messages) {
    const v = findViolations(`${msg.subject}\n${msg.text}`);
    if (v.length) throw new Error(`unsafe content left after sanitizing (${v.join(', ')})`);
  }
  const channel = CHANNELS.includes(o.channel) ? o.channel : 'sms';
  const sender = sanitizeSender(str(o.sender, 120), notes) || '+44 7700 900111';
  if (findViolations(sender).length) throw new Error('unsafe sender');
  const a = o.analyst && typeof o.analyst === 'object' ? o.analyst : {};
  const keywords = (Array.isArray(a.keywords) ? a.keywords : [])
    .map((k: unknown) => sanitizeText(str(k, 60)))
    .filter((k: string) => k.length >= 3 && !findViolations(k).length && usableKeyword(k))
    .slice(0, 16);
  const label = str(o.label, 100) || 'Generated scam campaign';
  // The type name: models sometimes put a person's name ("the analyst") into `name`, so the
  // campaign label is preferred over it.
  const typeName = str(a.type_name, 100) || label;
  return {
    label,
    channel,
    sender_name: sanitizeText(str(o.sender_name, 80), notes),
    sender,
    messages,
    analyst: {
      name: typeName,
      signals: [],
      keywords: keywords.length >= 2 ? keywords : keywordsOf(messages.map((x: { text: string }) => x.text).join(' '), 8),
      warning_text:
        sanitizeText(str(a.warning_text, 400)) ||
        'TCS has seen several members receive this message. Do not click links, do not reply and never share codes or card details.',
    },
    guard_notes: [...new Set(notes.map((n) => `${n.kind} rewritten → ${n.to}`))],
  };
}

export interface OnlineOptions {
  prompt?: string;
  /** Jury text: generate variants of this message instead of a new scam. */
  seedText?: string;
  variants?: number;
  languages?: string[] | string;
  legit?: number;
  seed?: number;
  id?: string;
}

export async function generateCampaign(cfg: LlmConfig, opts: OnlineOptions): Promise<GeneratedCampaign> {
  const languages = normalizeLanguages(opts.languages);
  const variants = Math.max(1, Math.min(12, Math.floor(opts.variants ?? 5)));
  const count = variants + 2; // first + wave + one held back for after the analyst step
  const doFetch = cfg.fetchImpl ?? fetch;
  if (cfg.protocol === 'gradio') {
    const content = await postJsonWithRetry<string>({
      url: chatUrl(cfg.baseUrl, 'gradio'),
      protocol: 'gradio',
      apiKey: cfg.apiKey,
      timeoutMs: cfg.timeoutMs ?? 30000,
      fetchImpl: doFetch,
      retries: 0,
      body: {
        temperature: 0.8,
        max_tokens: 2500,
        messages: [{ role: 'user', content: buildPrompt(opts.prompt || 'TCS breakdown follow-up asking for the SMS code', count, languages, opts.seedText) }],
      },
      parse: (json) => (json as { choices?: Array<{ message?: { content?: string } }> })?.choices?.[0]?.message?.content ?? '',
    });
    return validateGenerated(content, { minMessages: 3, languages });
  }
  const res = await doFetch(`${cfg.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${cfg.apiKey}` },
    body: JSON.stringify({
      model: cfg.model,
      temperature: 0.8,
      max_tokens: 2500,
      messages: [{ role: 'user', content: buildPrompt(opts.prompt || 'TCS breakdown follow-up asking for the SMS code', count, languages, opts.seedText) }],
    }),
    signal: AbortSignal.timeout(cfg.timeoutMs ?? 30000),
  });
  if (!res.ok) throw new Error(`LLM HTTP ${res.status}`);
  const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
  return validateGenerated(data.choices?.[0]?.message?.content ?? '', { minMessages: 3, languages });
}

export function planFromGenerated(g: GeneratedCampaign, opts: OnlineOptions): AttackPlan {
  const seed = Number.isFinite(opts.seed) ? Number(opts.seed) : 1;
  const isEmail = g.channel === 'email';
  const mkInput = (msg: { subject: string; text: string }, i: number): ReportInput => ({
    channel: g.channel,
    text: msg.text,
    subject: isEmail ? msg.subject || undefined : undefined,
    sender: isEmail
      ? { name: g.sender_name || undefined, address: g.sender.includes('@') ? g.sender : `info@${g.sender_name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'sender'}.invalid` }
      : { name: g.sender_name || undefined, handle_or_number: i === 0 || !/^\+/.test(g.sender) ? g.sender : `+44 7700 900${String(200 + i * 7).padStart(3, '0')}` },
    share_with_tcs: true,
  });
  const msgs = g.messages;
  const nextMsg = msgs.length >= 3 ? msgs[msgs.length - 1] : undefined;
  const waveMsgs = msgs.slice(1, nextMsg ? -1 : undefined).slice(0, Math.max(0, Math.floor(opts.variants ?? 5)));
  let seq = 0;
  const pm = (msg: (typeof msgs)[number], i: number, role: PlannedMessage['role'], phase: PlannedMessage['phase']): PlannedMessage => ({
    seq: ++seq,
    role,
    phase,
    language: msg.language,
    source: `llm-${i}`,
    input: mkInput(msg, i),
  });
  const first = pm(msgs[0], 0, 'first', 'first');
  const wave: PlannedMessage[] = waveMsgs.map((m, i) => pm(m, i + 1, 'variant', 'wave'));
  pickLegit(opts.legit ?? 2, seed, loadDataset()).forEach((m, i) =>
    wave.splice(Math.min(wave.length, 2 + i * 3), 0, { seq: 0, role: 'legit', phase: 'wave', language: m.language, source: m.id, input: datasetToInput(m) }),
  );
  const next = nextMsg ? [pm(nextMsg, msgs.length - 1, 'next', 'next')] : [];
  let s = 1;
  for (const m of [...wave, ...next]) m.seq = ++s;
  return {
    id: opts.id ?? `sim-llm-${Date.now().toString(36)}`,
    mode: 'online',
    generated_by: 'llm',
    family: 'generated',
    label: g.label,
    first,
    wave,
    next,
    analyst: g.analyst,
    guard_notes: g.guard_notes,
    notes: [],
  };
}
