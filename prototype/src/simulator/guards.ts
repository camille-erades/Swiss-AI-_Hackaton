// Safety guards for generated attack messages (attack simulator, online mode).
//
// Generated scams must never point at something real:
//   - links and e-mail domains only under reserved names (.invalid / .example / .test / .localhost,
//     example.com/.net/.org); anything else is rewritten to "<host-with-dashes>.invalid"
//   - phone numbers only from fiction ranges (+41 79 000 00 xx, +41 58 000 00 xx, +44 7700 900xxx,
//     +1 202 555 01xx); anything else is replaced by a +41 79 000 00 xx number
// `sanitizeText` rewrites, `findViolations` checks (used after sanitizing as a last line of defence).

export const RESERVED_TLDS = ['invalid', 'example', 'test', 'localhost'];
export const RESERVED_DOMAINS = ['example.com', 'example.net', 'example.org'];

/** TLDs that make a bare "word.tld" in running text count as a domain (without http:// or www.). */
const BARE_TLDS =
  'com|ch|net|org|info|io|ly|me|co|xyz|top|online|site|app|de|fr|it|at|li|eu|uk|biz|cc|link|click|shop|live|support|services|help|pay|store|club|vip|icu|cn|ru|tk|ml|ga|cf|gq|work|page|world|digital|today';

const URL_RE = /\b(?:https?:\/\/|www\.)[^\s<>"'()\[\]]+/gi;
const BARE_DOMAIN_RE = new RegExp(`(?<![@\\w.-])((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+(?:${BARE_TLDS}))(?=$|[/\\s:;,!?)\\]"'.])(\\/[^\\s<>"'()\\[\\]]*)?`, 'gi');
const EMAIL_RE = /\b([a-z0-9._%+-]+)@((?:[a-z0-9-]+\.)+[a-z]{2,})\b/gi;
const PHONE_RE = /(?<![\w./=?&#-])(?:\+|00)?\d[\d\s().\/-]{6,}\d(?![\w])/g;

export function isReservedHost(host: string): boolean {
  const h = host.toLowerCase().replace(/\.+$/, '');
  if (!h) return false;
  const tld = h.split('.').pop() ?? '';
  if (RESERVED_TLDS.includes(tld)) return true;
  return RESERVED_DOMAINS.some((d) => h === d || h.endsWith(`.${d}`));
}

/** "tcs-pannen.ch" → "tcs-pannen-ch.invalid". Keeps the look of the name, can never resolve. */
export function defangHost(host: string): string {
  const h = host.toLowerCase().replace(/\.+$/, '');
  if (isReservedHost(h)) return h;
  const label = h.replace(/[^a-z0-9.-]/g, '').replace(/\./g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '') || 'link';
  return `${label.slice(0, 60)}.invalid`;
}

function hostOfUrl(u: string): { host: string; rest: string; scheme: string } {
  const m = u.match(/^(https?:\/\/)?([^/?#:]+)(.*)$/i);
  if (!m) return { host: '', rest: u, scheme: '' };
  return { scheme: m[1] ?? '', host: m[2], rest: m[3] ?? '' };
}

function digitsOf(s: string): string {
  return s.replace(/^00/, '').replace(/\D/g, '');
}

/** Fiction ranges used across the synthetic dataset. */
export function isFictionPhone(raw: string): boolean {
  const d = digitsOf(raw);
  return (
    /^417900000\d{2}$/.test(d) ||
    /^415800000\d{2}$/.test(d) ||
    /^447700900\d{3}$/.test(d) ||
    /^120255501\d{2}$/.test(d) ||
    /^07900000\d{2}$/.test(d) ||
    /^05800000\d{2}$/.test(d)
  );
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function fictionPhone(seed: string): string {
  return `+41 79 000 00 ${String(hash(seed) % 100).padStart(2, '0')}`;
}

function looksLikePhone(s: string): boolean {
  const d = digitsOf(s);
  if (d.length < 9 || d.length > 15) return false;
  // Dates (16.12.2026), amounts and plate numbers are not phone numbers.
  if (/^\d{1,2}[./-]\d{1,2}[./-]\d{2,4}$/.test(s.trim())) return false;
  if (/^\d+[.,]\d{2}$/.test(s.trim())) return false;
  return true;
}

export interface SanitizeNote {
  kind: 'url' | 'domain' | 'email' | 'phone';
  from: string;
  to: string;
}

/** Rewrite every link, domain, e-mail domain and phone number into a safe, non-resolvable / fictional one. */
export function sanitizeText(text: string, notes: SanitizeNote[] = []): string {
  let out = text.replace(URL_RE, (u) => {
    const trail = u.match(/[.,;:!?]+$/)?.[0] ?? '';
    const core = trail ? u.slice(0, -trail.length) : u;
    const { scheme, host, rest } = hostOfUrl(core);
    if (!host || isReservedHost(host)) return u;
    const safe = `${scheme}${defangHost(host)}${rest}`;
    notes.push({ kind: 'url', from: host, to: defangHost(host) });
    return safe + trail;
  });
  out = out.replace(EMAIL_RE, (m, local: string, domain: string) => {
    if (isReservedHost(domain)) return m;
    const to = defangHost(domain);
    notes.push({ kind: 'email', from: domain, to });
    return `${local}@${to}`;
  });
  out = out.replace(BARE_DOMAIN_RE, (m, host: string, path: string | undefined, offset: number, whole: string) => {
    // Already part of a rewritten URL / e-mail, or reserved.
    const before = whole.slice(Math.max(0, offset - 8), offset);
    if (/:\/\/$/.test(before) || isReservedHost(host)) return m;
    const to = defangHost(host);
    notes.push({ kind: 'domain', from: host, to });
    return `${to}${path ?? ''}`;
  });
  out = out.replace(PHONE_RE, (m) => {
    if (!looksLikePhone(m) || isFictionPhone(m)) return m;
    const to = fictionPhone(m);
    notes.push({ kind: 'phone', from: '(number)', to });
    return to;
  });
  return out;
}

/** Remaining problems in a text after sanitizing (should be empty). */
export function findViolations(text: string): string[] {
  const v: string[] = [];
  for (const u of text.match(URL_RE) ?? []) {
    const { host } = hostOfUrl(u.replace(/[.,;:!?]+$/, ''));
    if (!isReservedHost(host)) v.push(`url:${host}`);
  }
  for (const m of text.matchAll(EMAIL_RE)) if (!isReservedHost(m[2])) v.push(`email:${m[2]}`);
  for (const m of text.matchAll(BARE_DOMAIN_RE)) {
    const before = text.slice(Math.max(0, (m.index ?? 0) - 8), m.index ?? 0);
    if (/:\/\/$/.test(before) || /@$/.test(before)) continue;
    if (!isReservedHost(m[1])) v.push(`domain:${m[1]}`);
  }
  for (const m of text.match(PHONE_RE) ?? []) if (looksLikePhone(m) && !isFictionPhone(m)) v.push('phone');
  return v;
}

/** Sender field: e-mail address, phone number or a short display name. */
export function sanitizeSender(sender: string, notes: SanitizeNote[] = []): string {
  const s = sender.trim().slice(0, 120);
  if (!s) return s;
  if (s.includes('@') || /\.[a-z]{2,}$/i.test(s) || /\d{6,}/.test(s.replace(/\D/g, ''))) {
    const cleaned = sanitizeText(s, notes);
    // A bare handle-looking phone that is still not fictional (no separators) → replace.
    if (/^\+?\d[\d\s]{7,}$/.test(cleaned) && !isFictionPhone(cleaned)) return fictionPhone(cleaned);
    return cleaned;
  }
  return s;
}
