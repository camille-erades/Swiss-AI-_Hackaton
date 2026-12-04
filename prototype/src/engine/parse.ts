// Input parsing: plain text, pasted raw e-mail (headers + body), HTML links (text vs href).
// Never fetches anything.
import type { Attachment, AuthResults, Channel, LinkRef, ParsedMessage, ReportInput } from '../types.ts';
import { cleanText } from './text.ts';

const URL_RE = /\b(?:https?:\/\/|www\.)[^\s<>"'\]\[)]+/gi;

export function hostOf(href: string): string {
  let h = href.trim();
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(h)) h = `http://${h}`;
  try {
    return new URL(h).hostname.toLowerCase().replace(/\.$/, '');
  } catch {
    const m = h.match(/^[a-z]+:\/\/([^/:?#\s]+)/i);
    return m ? m[1].toLowerCase() : '';
  }
}

/** Display-safe URL: host gets ".invalid" appended so it can never resolve. */
export function safeHref(href: string): string {
  const host = hostOf(href);
  if (!host) return '';
  let rest = '';
  const m = href.match(/^[a-z]+:\/\/[^/]+(\/.*)?$/i) ?? href.match(/^[^/]+(\/.*)?$/);
  if (m && m[1]) rest = m[1];
  return `hxxp://${host}.invalid${rest}`;
}

export function makeLink(text: string, href: string, source: string): LinkRef {
  const cleanHref = href.trim().replace(/[.,;:!?]+$/, '');
  return { text: text.trim() || cleanHref, href: cleanHref, host: hostOf(cleanHref), href_safe: safeHref(cleanHref), source };
}

export function domainOfAddress(addr: string): string {
  const m = (addr ?? '').match(/@([^>\s]+)/);
  return m ? m[1].toLowerCase().replace(/[>.]+$/, '') : '';
}

/** "Name <a@b.c>" → {name, address} */
export function parseAddressHeader(v: string): { name: string; address: string } {
  const s = (v ?? '').trim();
  const m = s.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>/);
  if (m) return { name: decodeMimeWords(m[1].trim()), address: m[2].trim().toLowerCase() };
  const a = s.match(/[^\s<>"]+@[^\s<>"]+/);
  return { name: '', address: a ? a[0].toLowerCase() : '' };
}

function decodeMimeWords(s: string): string {
  return s.replace(/=\?([^?]+)\?([bBqQ])\?([^?]*)\?=/g, (_all, _cs, enc, data) => {
    try {
      if (enc.toUpperCase() === 'B') return Buffer.from(data, 'base64').toString('utf8');
      return Buffer.from(data.replace(/_/g, ' ').replace(/=([0-9A-F]{2})/gi, (_m: string, h: string) => String.fromCharCode(parseInt(h, 16))), 'latin1').toString('utf8');
    } catch {
      return data;
    }
  });
}

function decodeQuotedPrintable(s: string): string {
  const bytes = s.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/gi, (_m, h) => String.fromCharCode(parseInt(h, 16)));
  return Buffer.from(bytes, 'latin1').toString('utf8');
}

export function looksLikeRawEmail(text: string): boolean {
  if (!text) return false;
  const head = text.slice(0, 4000);
  const hasFrom = /^from:\s*.+$/im.test(head);
  const headerLines = head.split(/\r?\n/).slice(0, 40).filter((l) => /^[A-Za-z-]{2,40}:\s/.test(l)).length;
  return hasFrom && headerLines >= 2 && /^(subject|to|date|received|return-path|authentication-results|message-id|reply-to):/im.test(head);
}

interface RawEmail {
  headers: Map<string, string[]>;
  body: string;
  html: string;
  attachments: Attachment[];
}

function parseHeaderBlock(block: string): Map<string, string[]> {
  const headers = new Map<string, string[]>();
  const unfolded = block.replace(/\r?\n[ \t]+/g, ' ');
  for (const line of unfolded.split(/\r?\n/)) {
    const m = line.match(/^([A-Za-z0-9-]+):\s*(.*)$/);
    if (!m) continue;
    const k = m[1].toLowerCase();
    if (!headers.has(k)) headers.set(k, []);
    headers.get(k)!.push(m[2]);
  }
  return headers;
}

function splitHeadBody(s: string): [string, string] {
  const m = s.match(/\r?\n\r?\n/);
  if (!m || m.index === undefined) return [s, ''];
  return [s.slice(0, m.index), s.slice(m.index + m[0].length)];
}

function decodePart(headers: Map<string, string[]>, body: string): string {
  const cte = (headers.get('content-transfer-encoding')?.[0] ?? '').toLowerCase();
  if (cte.includes('base64')) {
    try {
      return Buffer.from(body.replace(/\s+/g, ''), 'base64').toString('utf8');
    } catch {
      return body;
    }
  }
  if (cte.includes('quoted-printable')) return decodeQuotedPrintable(body);
  return body;
}

function parseMime(headers: Map<string, string[]>, body: string, out: RawEmail, depth = 0): void {
  const ct = headers.get('content-type')?.[0] ?? 'text/plain';
  const boundary = ct.match(/boundary="?([^";]+)"?/i)?.[1];
  if (/multipart\//i.test(ct) && boundary && depth < 5) {
    const parts = body.split(new RegExp(`--${boundary.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:--)?\\s*\\r?\\n`));
    for (const p of parts.slice(1)) {
      const [ph, pb] = splitHeadBody(p);
      parseMime(parseHeaderBlock(ph), pb, out, depth + 1);
    }
    return;
  }
  const disp = headers.get('content-disposition')?.[0] ?? '';
  const fname = disp.match(/filename\*?="?([^";]+)"?/i)?.[1] ?? ct.match(/name="?([^";]+)"?/i)?.[1];
  if (/attachment/i.test(disp) || (fname && !/text\/(plain|html)/i.test(ct))) {
    out.attachments.push({ name: decodeMimeWords(fname ?? 'attachment'), mime: ct.split(';')[0].trim() });
    return;
  }
  const decoded = decodePart(headers, body);
  if (/text\/html/i.test(ct)) out.html += decoded;
  else if (!out.body) out.body = decoded;
  else out.body += `\n${decoded}`;
}

export function parseRawEmail(raw: string): RawEmail {
  const [head, body] = splitHeadBody(raw.replace(/^\s+/, ''));
  const headers = parseHeaderBlock(head);
  const out: RawEmail = { headers, body: '', html: '', attachments: [] };
  parseMime(headers, body, out);
  return out;
}

export function parseAuthResults(values: string[]): AuthResults {
  const joined = values.join('; ').toLowerCase();
  const pick = (k: string) => joined.match(new RegExp(`\\b${k}=([a-z]+)`))?.[1];
  return { spf: pick('spf'), dkim: pick('dkim'), dmarc: pick('dmarc') };
}

/** Extract <a href> links (text vs real target) and visible text from HTML. */
export function htmlToTextAndLinks(html: string): { text: string; links: LinkRef[] } {
  const links: LinkRef[] = [];
  const withButtons = html.replace(/<a\b[^>]*href\s*=\s*["']?([^"'\s>]+)["']?[^>]*>([\s\S]*?)<\/a>/gi, (_m, href: string, inner: string) => {
    const t = decodeEntities(inner.replace(/<[^>]+>/g, '')).trim();
    if (/^(https?:|www\.)/i.test(href)) links.push(makeLink(t, decodeEntities(href), 'html'));
    return ` [${t}] `;
  });
  const text = decodeEntities(
    withButtons
      .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|tr|li|h\d)>/gi, '\n')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n\n')
    .trim();
  return { text, links };
}

function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_m, d) => String.fromCodePoint(Number(d)));
}

export function linksFromText(text: string): LinkRef[] {
  const out: LinkRef[] = [];
  for (const m of text.matchAll(URL_RE)) out.push(makeLink(m[0], m[0], 'text'));
  return out;
}

function dedupeLinks(links: LinkRef[]): LinkRef[] {
  const seen = new Set<string>();
  const norm = (s: string) => s.trim().replace(/^\[|\]$/g, '').replace(/\/+$/, '').toLowerCase();
  // URLs that are only the *visible text* of a real link (e.g. "[https://bank.ch/login]" whose
  // target is elsewhere) must not count as links of their own.
  const visibleTexts = new Set(links.filter((l) => l.source !== 'text').map((l) => norm(l.text)));
  const knownHrefs = new Set(links.filter((l) => l.source !== 'text').map((l) => norm(l.href)));
  return links.filter((l) => {
    const k = `${l.text}|${l.href}`;
    if (l.source === 'text' && (visibleTexts.has(norm(l.href)) || knownHrefs.has(norm(l.href)))) return false;
    if (!l.host || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

function guessChannel(input: ReportInput, isEmail: boolean): Channel {
  if (input.channel) return input.channel;
  return isEmail ? 'email' : 'other';
}

/** Turn a report input into a normalised ParsedMessage. Pure, no network. */
export function parseInput(input: ReportInput): ParsedMessage {
  const notes: string[] = [];
  let raw = input.raw_email;
  if (!raw && input.text && looksLikeRawEmail(input.text)) {
    raw = input.text;
    notes.push('Pasted text looks like a raw e-mail; headers were parsed.');
  }

  let subject = input.subject ?? '';
  let body = input.text ?? '';
  let fromName = input.sender?.name ?? '';
  let fromAddress = (input.sender?.address ?? '').toLowerCase();
  let replyTo = (input.sender?.reply_to ?? '').toLowerCase();
  let returnPath = '';
  let auth: AuthResults = { ...(input.auth ?? {}) };
  const links: LinkRef[] = [];
  const attachments: Attachment[] = [...(input.attachments ?? [])];

  if (raw) {
    const em = parseRawEmail(raw);
    const h = (k: string) => em.headers.get(k)?.[0] ?? '';
    const from = parseAddressHeader(h('from'));
    fromName = fromName || from.name;
    fromAddress = fromAddress || from.address;
    const rt = parseAddressHeader(h('reply-to'));
    replyTo = replyTo || rt.address;
    returnPath = parseAddressHeader(h('return-path')).address;
    subject = subject || decodeMimeWords(h('subject'));
    const ar = parseAuthResults([...(em.headers.get('authentication-results') ?? []), ...(em.headers.get('arc-authentication-results') ?? [])]);
    const rspf = (em.headers.get('received-spf')?.[0] ?? '').match(/^\s*([a-z]+)/i)?.[1]?.toLowerCase();
    auth = { spf: auth.spf ?? ar.spf ?? rspf, dkim: auth.dkim ?? ar.dkim, dmarc: auth.dmarc ?? ar.dmarc };
    let text = em.body.trim();
    if (em.html) {
      const conv = htmlToTextAndLinks(em.html);
      links.push(...conv.links);
      if (!text) text = conv.text;
    }
    body = text || body;
    attachments.push(...em.attachments);
    notes.push('Raw e-mail headers parsed (From, Reply-To, Return-Path, Authentication-Results). Recipient headers dropped.');
  } else if (/<a\b[^>]*href/i.test(body) || /<(html|body|div|p)\b/i.test(body)) {
    const conv = htmlToTextAndLinks(body);
    links.push(...conv.links);
    body = conv.text;
    notes.push('HTML detected; link targets extracted.');
  }

  for (const l of input.links ?? []) {
    if (typeof l === 'string') links.push(makeLink(l, l, 'input'));
    else if (l && typeof l.href === 'string') links.push(makeLink(l.text ?? l.href, l.href, 'input'));
  }
  links.push(...linksFromText(body));

  const isEmail = Boolean(raw) || Boolean(fromAddress) || input.channel === 'email';
  return {
    channel: guessChannel(input, isEmail),
    subject,
    body,
    body_clean: cleanText(body),
    from_name: fromName,
    from_address: fromAddress,
    from_domain: domainOfAddress(fromAddress),
    reply_to: replyTo,
    return_path: returnPath,
    auth,
    handle_or_number: input.sender?.handle_or_number ?? '',
    sender_meta: input.sender?.meta,
    links: dedupeLinks(links),
    attachments,
    received_at: input.received_at,
    has_screenshot: Boolean(input.screenshot),
    notes,
  };
}
