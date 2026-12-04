// Load the synthetic dataset and map messages to API inputs (what a member would paste).
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ReportInput, VerdictLabel } from '../src/types.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
export const MESSAGES_FILE = join(HERE, '..', 'data', 'synthetic', 'messages.jsonl');

export interface DatasetMessage {
  id: string;
  channel: 'email' | 'whatsapp' | 'sms' | 'instagram';
  language: string;
  label: 'scam' | 'legit';
  family: string;
  campaign_id: string;
  split: 'train' | 'dev' | 'heldout_unseen';
  received_at: string;
  from_name?: string;
  from_address?: string;
  reply_to?: string | null;
  subject?: string;
  sender_name?: string;
  sender_handle_or_number?: string;
  sender_meta?: Record<string, unknown>;
  body: string;
  links: Array<{ text: string; href: string; kind: string; source?: string }>;
  attachments?: Array<{ name: string; mime: string }>;
  auth?: { spf: string; dkim: string; dmarc: string };
  expected: { verdict: VerdictLabel; signals: string[]; explanation_en: string };
}

export function loadMessages(file = MESSAGES_FILE): DatasetMessage[] {
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l));
}

/**
 * What the engine gets. Links hidden inside a QR image (`source: "qr-image"`) are NOT passed:
 * a member pasting the text could not see them, and OCR/QR decoding is not connected.
 */
export function toInput(m: DatasetMessage): ReportInput {
  const isEmail = m.channel === 'email';
  return {
    channel: m.channel,
    text: m.body,
    subject: m.subject,
    sender: isEmail
      ? { name: m.from_name, address: m.from_address, reply_to: m.reply_to ?? undefined }
      : { name: m.sender_name, handle_or_number: m.sender_handle_or_number, meta: m.sender_meta as ReportInput['sender'] extends infer S ? S extends { meta?: infer M } ? M : never : never },
    links: m.links.filter((l) => l.source !== 'qr-image').map((l) => ({ text: l.text, href: l.href })),
    attachments: m.attachments,
    auth: m.auth,
    received_at: m.received_at,
  };
}
