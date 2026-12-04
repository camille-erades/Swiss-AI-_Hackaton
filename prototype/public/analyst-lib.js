// Pure helpers of the analyst console (no DOM). Imported by analyst.js and by test/analyst-ui.test.ts.

export const LANGS = ['de', 'fr', 'it', 'en'];
export const LANG_NAMES = { de: 'German', fr: 'French', it: 'Italian', en: 'English', other: 'other languages' };

/** Make a URL or host impossible to click or resolve: hxxps://evil[.]example */
export function defang(s) {
  return String(s ?? '')
    .replace(/^http/i, 'hxxp')
    .replace(/\./g, '[.]');
}

/**
 * Redact a message for display: links defanged, e-mail addresses, IBANs and phone numbers masked.
 * Returns parts [{text, redacted?}] so the UI can style the masks; never HTML.
 */
export function redactParts(text) {
  const re = /(https?:\/\/[^\s<>"']+|www\.[^\s<>"']+)|([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})|(\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){3,7}(?: ?[A-Z0-9]{1,3})?\b)|(\+?\d[\d ()\/.-]{7,}\d)/g;
  const out = [];
  let last = 0;
  const s = String(text ?? '');
  for (const m of s.matchAll(re)) {
    // Short digit runs (dates, amounts) are not phone numbers: keep them.
    if (m[4] && m[4].replace(/\D/g, '').length < 9) continue;
    if (m.index > last) out.push({ text: s.slice(last, m.index) });
    if (m[1]) out.push({ text: defang(m[1]), link: true });
    else if (m[2]) out.push({ text: '[e-mail]', redacted: true });
    else if (m[3]) out.push({ text: '[IBAN]', redacted: true });
    else out.push({ text: '[phone]', redacted: true });
    last = m.index + m[0].length;
  }
  if (last < s.length) out.push({ text: s.slice(last) });
  return out;
}

export function redact(text) {
  return redactParts(text).map((p) => p.text).join('');
}

function capitalise(s) {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

/** Suggested type name: the AI fingerprint ("TCS | breakdown follow-up | send SMS code") or the campaign label. */
export function suggestName(campaign, insight) {
  const fp = insight?.fingerprints?.[0];
  if (fp) {
    const parts = fp.split('|').map((x) => x.trim()).filter(Boolean);
    if (parts.length >= 2) return capitalise(`${parts[0]}: ${parts.slice(1).join(' – ')}`).slice(0, 90);
    return capitalise(fp).slice(0, 90);
  }
  // Without a fingerprint, name it after what the messages ask for. Never the campaign label: that is a
  // member's message text, and the type name is shown to every member in the early-warning feed.
  const top = campaign?.top_signals ?? [];
  const what = top.map((s) => NAME_BY_SIGNAL[s]).find(Boolean);
  return what ? `New scam ${what}` : 'New scam type';
}

const NAME_BY_SIGNAL = {
  verification_code_request: 'asking for an SMS code',
  payment_card_request: 'asking for card details',
  credential_request: 'asking you to log in',
  payment_request_link: 'asking for payment through a link',
  small_fee_request: 'asking for a small fee',
  personal_data_request: 'asking for personal data',
  advance_fee_reply: 'promising money for a reply',
  prize_unexpected: 'promising a prize',
  refund_lure: 'promising a refund',
  fine_threat: 'threatening a fine',
  guaranteed_return: 'promising guaranteed returns',
};

export function draftWarning() {
  return `Scam warning: TCS has confirmed that messages like this are a scam. TCS never asks you to send back an SMS code, a password or card details by message. Do not reply and do not open any link. If in doubt, call TCS on the number printed on your membership card.`;
}

const NOT_TYPE_SIGNALS = new Set(['known_type_match', 'no_links', 'no_sensitive_request', 'unknown_sender', 'no_brand_claim', 'insufficient_context']);

/** Signals to preselect: the campaign's top signals that point to a scam. */
export function preselectSignals(campaign, vocab) {
  const pol = new Map((vocab ?? []).map((s) => [s.id, s.polarity]));
  return (campaign?.top_signals ?? []).filter((s) => !NOT_TYPE_SIGNALS.has(s) && !s.startsWith('official') && (pol.get(s) ?? 'risk') === 'risk').slice(0, 5);
}

/** Split an edited keyword field ("a, b\nc") into a clean list. */
export function splitKeywords(s) {
  return String(s ?? '')
    .split(/[,;\n]/)
    .map((x) => x.trim())
    .filter(Boolean);
}

/** Body of POST /api/types — the same shape the demo CLI sends ({name, signals, keywords, warning_text, campaign_id}). */
export function buildTypeBody({ name, signals, keywordsByLang, warning_text, campaign_id }) {
  const keywords = [];
  for (const v of Object.values(keywordsByLang ?? {})) for (const k of splitKeywords(v)) if (!keywords.some((x) => x.toLowerCase() === k.toLowerCase())) keywords.push(k);
  const body = { name: String(name ?? '').trim(), signals: [...new Set(signals ?? [])], keywords, warning_text: String(warning_text ?? '').trim() };
  if (campaign_id) body.campaign_id = campaign_id;
  return body;
}

const KW_HINTS = {
  de: /[äöüß]|\b(der|die|das|und|hier|aus|zurück|sie|ihr|ihre|code aus|eintippen|gebühr|busse|bestätigung|rückerstattung|karte)\b/i,
  fr: /[àâçéèêëîïôûù]|\b(le|la|les|des|par|nous|vous|votre|chiffres|renvoyer|stationnement|scannez|amende|remboursement)\b/i,
  it: /\b(il|di|del|della|cifre|codice|qui|rimandi|parcheggi|scansioni|multa|rimborso|tramite)\b/i,
};

/** Best-effort language of one keyword (to place suggested keywords in the DE/FR/IT/EN fields). */
export function keywordLanguage(k) {
  for (const lang of ['de', 'fr', 'it']) if (KW_HINTS[lang].test(k)) return lang;
  return 'en';
}

export function keywordsByLanguage(keywords) {
  const out = { de: [], fr: [], it: [], en: [] };
  for (const k of keywords ?? []) out[keywordLanguage(k)].push(k);
  return out;
}

/** Most frequent risk reasons over the campaign's reports: [{signal, text, count}]. */
export function topReasons(reports, max = 6) {
  const m = new Map();
  for (const r of reports ?? []) {
    const seen = new Set();
    for (const reason of r?.verdict?.reasons ?? []) {
      if (!(reason.weight > 0) || reason.signal === 'known_type_match' || seen.has(reason.signal)) continue;
      seen.add(reason.signal);
      const e = m.get(reason.signal) ?? { signal: reason.signal, text: reason.text_en, count: 0 };
      e.count++;
      m.set(reason.signal, e);
    }
  }
  return [...m.values()].sort((a, b) => b.count - a.count).slice(0, max);
}

export function fmtTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function verdictLabel(v) {
  return v === 'scam' ? 'Scam' : v === 'legit' ? 'Legit' : "Can't tell";
}
