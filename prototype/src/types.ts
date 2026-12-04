// Shared types for the TCS scam-check prototype.
// UI (workstream A), campaigns (C), analyst console (D) and the engine (B) all use these.
// Keep this file free of runtime code: it is imported with `import type` only.

/**
 * 'call' = TCS Call Guard: `text` is the caller's words so far (one turn per line), `sender.handle_or_number`
 * the displayed number (can be faked), `sender.name` the claimed identity. A call is never "legit"; for a call
 * only an explicit `share_with_tcs: true` shares the report (omitted = private check, rules only).
 */
export type Channel = 'email' | 'whatsapp' | 'sms' | 'instagram' | 'call' | 'other';
export type VerdictLabel = 'scam' | 'legit' | 'uncertain';

/** A link found in a message. `href` is hostile data: never fetch it, never render it as a clickable link. */
export interface LinkRef {
  /** What the reader sees (button text, or the URL itself in chats). */
  text: string;
  /** Real target. Treat as hostile. */
  href: string;
  /** Lower-cased host of `href` ('' if unparsable). */
  host: string;
  /** Display-safe version: host + '.invalid' so it can never resolve. Show this in UIs. */
  href_safe: string;
  /** Where the link came from: 'text', 'html', 'input', 'qr-image'. */
  source?: string;
}

export interface Attachment {
  name: string;
  mime?: string;
}

export interface AuthResults {
  spf?: string;
  dkim?: string;
  dmarc?: string;
}

/** Info about the message sender (NOT the reporting member). */
export interface SenderInput {
  name?: string;
  /** E-mail address of the sender. */
  address?: string;
  /** Phone number, WhatsApp number, SMS sender id or social handle (e.g. "@tcs.official"). */
  handle_or_number?: string;
  reply_to?: string;
  /** Social / WhatsApp Business metadata if known. */
  meta?: {
    followers?: number;
    posts?: number;
    verified?: boolean;
    business_account?: boolean;
    business_name?: string;
    joined?: string;
  };
}

export interface ScreenshotInput {
  filename?: string;
  mime?: string;
  /** Base64 image data (JSON uploads). Multipart uploads fill this server-side. */
  data_base64?: string;
  size_bytes?: number;
}

/** Body of POST /api/reports (JSON). Multipart form uploads map onto the same fields. */
export interface ReportInput {
  channel?: Channel;
  /** Plain text of the message (chat text or e-mail body). */
  text?: string;
  /** A pasted raw e-mail including headers (From, Reply-To, Authentication-Results, ...). */
  raw_email?: string;
  subject?: string;
  sender?: SenderInput;
  /** Extra links the member pasted; strings or {text, href}. */
  links?: Array<string | { text?: string; href: string }>;
  attachments?: Attachment[];
  auth?: AuthResults;
  screenshot?: ScreenshotInput;
  /**
   * "Share with TCS" switch. Only an explicit `false` makes a private check: verdict for the member
   * only, nothing stored, grouped, alerted, counted or added to the feed. Omitted = shared.
   * Exception: on channel 'call' only an explicit `true` shares; omitted = private.
   */
  share_with_tcs?: boolean;
  /** Optional ISO timestamp of when the message was received (used for "expired offer" checks). */
  received_at?: string;
  /** Anything about the reporting member is dropped server-side (privacy). */
  reporter?: unknown;
}

/** Normalised message the engine works on. Produced by engine/parse.ts. */
export interface ParsedMessage {
  channel: Channel;
  subject: string;
  /** Body text as received (may contain zero-width / look-alike characters). */
  body: string;
  /** Body with zero-width chars removed and look-alike letters folded to Latin, for matching. */
  body_clean: string;
  from_name: string;
  from_address: string;
  from_domain: string;
  reply_to: string;
  return_path: string;
  auth: AuthResults;
  handle_or_number: string;
  sender_meta: SenderInput['meta'];
  links: LinkRef[];
  attachments: Attachment[];
  received_at?: string;
  has_screenshot: boolean;
  /** Notes from parsing, e.g. "raw e-mail headers parsed". */
  notes: string[];
}

export interface Reason {
  /** Signal id (see prototype/data/synthetic/signals.json, plus engine-only ids such as known_type_match). */
  signal: string;
  /** Plain-language explanation for the member, in English. */
  text_en: string;
  /** Contribution to the risk score. Positive = more likely scam, negative = more likely legit. */
  weight: number;
  /**
   * false = a risk point that did not decide the verdict (the message is legit anyway); the member card shows it
   * under "Also noticed (not decisive)" with neutral wording. Absent = counts as usual.
   */
  decisive?: boolean;
}

export interface Verdict {
  verdict: VerdictLabel;
  /** 0..1, how sure the engine is about `verdict`. */
  confidence: number;
  reasons: Reason[];
  /** All signal ids that fired (risk, benign and neutral). */
  signals: string[];
  campaign_id?: string;
  type_id?: string;
  type_name?: string;
  /** Warning text from the analyst-defined scam type, if matched. */
  warning_text?: string;
  /** Raw risk score before thresholds (for debugging / analyst view). */
  score: number;
  /** Which wording analyser ran: 'llm:<model>' or 'offline-rules'. */
  wording_engine: string;
  engine_version: string;
  /** Step trace of the investigator agent (INVESTIGATOR=on, "can't tell" verdicts only). */
  investigation?: Investigation;
}

/** Investigator agent trace (engine/investigator). Its outcome is never "legit". */
export interface Investigation {
  steps: Array<{ tool: string; input_summary: string; finding: string }>;
  /** 'scam' = upgraded from "can't tell"; 'uncertain' = still can't tell. */
  outcome: 'scam' | 'uncertain';
  /** Who chose the steps: the language model, the model with a fixed-order fallback, or the fixed order (offline). */
  planner?: 'model' | 'model+fallback' | 'fixed-order';
}

/** 'watching': a lone "can't tell" kept in the queue without an analyst alert (yet). */
export type ReportStatus = 'auto' | 'watching' | 'needs_review' | 'confirmed_scam' | 'confirmed_safe';

/** Stored report. Contains no reporter identity. */
export interface Report {
  id: string;
  created_at: string;
  channel: Channel;
  subject: string;
  text: string;
  sender: {
    name: string;
    address: string;
    handle_or_number: string;
    reply_to: string;
  };
  links: LinkRef[];
  attachments: Attachment[];
  screenshot?: { filename?: string; mime?: string; size_bytes?: number };
  share_with_tcs: boolean;
  verdict: Verdict;
  status: ReportStatus;
  /** 'automatic' if the engine settled it, 'human' if it needed an analyst. */
  handled_by: 'automatic' | 'human';
}

/** Analyst-defined scam type (POST /api/types). Feeds back into detection. */
export interface ScamType {
  id: string;
  name: string;
  /** Signal ids typical for this type. */
  signals: string[];
  /** Keywords / phrases (any language). */
  keywords: string[];
  /** Warning shown to members and in the early-warning feed. */
  warning_text: string;
  /** Example texts (filled from the source campaign). Used for similarity matching. */
  examples: string[];
  created_at: string;
  source_campaign_id?: string;
}

export type CampaignStatus = 'open' | 'certified_scam' | 'certified_safe';

export interface Campaign {
  id: string;
  report_ids: string[];
  first_seen: string;
  last_seen: string;
  status: CampaignStatus;
  type_id?: string;
  /** Short label for the analyst (first subject / first words). */
  label: string;
  /** Most frequent signals across the campaign's reports. */
  top_signals: string[];
  verdict_counts: Record<VerdictLabel, number>;
}

export interface Alert {
  id: string;
  kind: 'new_type' | 'burst';
  campaign_id: string;
  report_id: string;
  created_at: string;
  status: 'open' | 'resolved';
  reason_en: string;
}

export interface FeedItem {
  id: string;
  created_at: string;
  kind: 'new_type' | 'certified_scam' | 'certified_safe';
  title: string;
  warning_text: string;
  type_id?: string;
  campaign_id?: string;
}

export interface Counters {
  reports: number;
  automatic: number;
  needed_human: number;
}
