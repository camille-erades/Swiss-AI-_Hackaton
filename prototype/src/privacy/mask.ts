// Privacy: mask the member's own personal data in a message BEFORE it is stored or sent to any model.
//
// The engine (engine/index.ts) parses the message, then calls maskParsed() once. Everything that leaves
// the process or is kept (the AI wording check, embeddings, the stored report, campaigns, type examples)
// only ever sees the masked copy. The local rules run in memory on the unmasked parse and keep nothing.
//
// Masked (member side): names after a salutation or a "Name:" label, IBANs, card numbers, AHV numbers,
// phone numbers in the text, the local part of e-mail addresses, street addresses and postcode + town,
// Swiss number plates, member/customer/policy numbers, dates of birth.
// Kept (scam evidence): the sender (name, address, number), link targets and their domains, the domain of
// e-mail addresses in the text, a phone number the message tells you to call or text, amounts, brand
// names, and the words that ASK for something ("send us your IBAN" stays; only the value is masked).

import type { LinkRef, ParsedMessage } from '../types.ts';

export const PLACEHOLDERS = ['[NAME]', '[IBAN]', '[CARD]', '[AHV]', '[PHONE]', '[EMAIL]', '[ADDRESS]', '[PLATE]', '[MEMBER_NO]', '[DATE_OF_BIRTH]'] as const;

const U = 'A-ZÀ-ÖØ-Þ';
const L = 'a-zß-öø-ÿ';
/** One capitalised name word, optionally hyphenated (Anna, Müller, Jean-Luc, D'Amico). */
const NAME_WORD = `[${U}](?:[${L}]+|'[${U}][${L}]+)(?:-[${U}][${L}]+)?`;
/** One to three name words. */
const NAME = `${NAME_WORD}(?:[ \\t]+(?:(?:von|van|de|del|della|di|da|du|le|la)[ \\t]+)?${NAME_WORD}){0,2}`;

/** Words after a salutation that are not a name ("Hallo zusammen", "Bonjour Madame, Monsieur", "Dear Customer"). */
const NOT_A_NAME = new Set(
  [
    'kunde', 'kundin', 'kunden', 'mitglied', 'mitglieder', 'zusammen', 'team', 'damen', 'herren', 'frau', 'herr', 'nutzer', 'nutzerin',
    'madame', 'monsieur', 'mesdames', 'messieurs', 'client', 'cliente', 'clients', 'membre', 'membres', 'tous', 'toutes', 'sociétaire',
    'signora', 'signore', 'signor', 'signori', 'clienti', 'socio', 'socia', 'soci', 'utente', 'tutti', 'membro',
    'customer', 'customers', 'member', 'members', 'user', 'sir', 'madam', 'friend', 'friends', 'team', 'all', 'there', 'everyone',
    'tcs', 'mama', 'mami', 'papa', 'papi', 'mum', 'mom', 'dad', 'maman', 'mamma', 'papà', 'schatz',
    'grüsse', 'grüße', 'gruss', 'gruß', 'valued', 'dear', 'geehrte', 'geehrter', 'salutations', 'saluti',
  ].map((s) => s.toLowerCase()),
);

// Salutations / labels followed by the member's name. The keyword is kept, the name is replaced.
const SALUTATION = new RegExp(
  `(\\b(?:Liebe[rs]?|Sehr geehrte[rs]?(?:[ \\t]+(?:Herr|Frau))?|Geschätzte[rs]?(?:[ \\t]+(?:Herr|Frau))?|Guten Tag(?:[ \\t]+(?:Herr|Frau))?|Hallo(?:[ \\t]+(?:Herr|Frau))?|Hoi|Grüezi(?:[ \\t]+(?:Herr|Frau))?|Grüss Gott(?:[ \\t]+(?:Herr|Frau))?|Herr|Frau|` +
    `Bonjour(?:[ \\t]+(?:Madame|Monsieur|M\\.|Mme))?|Bonsoir|Salut|Cher|Chère|Madame|Monsieur|Mme|M\\.|` +
    `Buongiorno(?:[ \\t]+(?:Signora|Signor|Sig\\.(?:ra)?))?|Buonasera|Ciao|Caro|Cara|Gentile(?:[ \\t]+(?:Signora|Signor|Sig\\.(?:ra)?))?|Egregio(?:[ \\t]+(?:Signor|Sig\\.))?|Signora|Signor|Sig\\.ra|Sig\\.|` +
    `Dear(?:[ \\t]+(?:Mr\\.?|Mrs\\.?|Ms\\.?|Miss|Dr\\.?))?|Hello|Hi|Hey|Mr\\.?|Mrs\\.?|Ms\\.?)[ \\t]+)(${NAME})`,
  'g',
);
const NAME_LABEL = new RegExp(
  `(\\b(?:Name|Vorname|Nachname|Nom|Prénom|Nome|Cognome|Full name|First name|Last name|Karteninhaber(?:in)?|Kontoinhaber(?:in)?|Titulaire(?: du compte)?|Titolare(?: del conto)?|Account holder|Cardholder)[ \\t]*:[ \\t]*)(${NAME})`,
  'gi',
);
// "Ihr TCS-Team" etc. never matches: brand words are upper-case runs, not NAME_WORDs (TCS has no lower-case letters).

const IBAN = /\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]{4}){3,7}(?:[ ]?[A-Z0-9]{1,3})?\b/g;
const AHV = /\b756[.\s]?\d{4}[.\s]?\d{4}[.\s]?\d{2}\b/g;
const CARD = /\b\d{4}(?:[ -]?\d{4}){2}(?:[ -]?\d{1,4}){1,2}\b/g;
const EMAIL = /\b[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g;
const PHONE = /(?<![\w/@.])(?:\+|00)?\d[\d ()./-]{7,}\d(?![\w/@])/g;
/** A number the message tells you to call / text / WhatsApp is scam evidence: kept. */
const CALL_TO_ACTION = /\b(anruf|anrufen|rufen|ruf|wählen|whatsapp|telegram|signal|sms an|schreib|hotline|kontakt|kontaktieren|appel|appelez|appeler|contactez|contacter|composez|écrivez|chiama|chiamare|chiamate|contatta|contattare|scrivi|call|text|contact|dial|reach us|callback|rückruf)\b[^\n]{0,40}$/i;

const STREET_WORD = '(?:[A-ZÀ-Ö][\\wÀ-ÿ.-]*(?:strasse|straße|str\\.|gasse|weg|platz|allee)|(?:Rue|Avenue|Av\\.|Chemin|Ch\\.|Route|Rte|Boulevard|Bd|Place|Quai|Via|Viale|Piazza|Corso|Vicolo)(?:[ \\t]+(?:de|du|des|de la|della|del|dei|di|d\'))?[ \\t]+[A-ZÀ-Ö][\\wÀ-ÿ\'-]*(?:[ \\t]+[A-ZÀ-Ö][\\wÀ-ÿ\'-]*)?)';
const STREET = new RegExp(`\\b${STREET_WORD}[ \\t]+\\d{1,4}[a-z]?\\b`, 'g');
const STREET_EN = /\b\d{1,4}[ \t]+[A-Z][a-z]+(?:[ \t]+[A-Z][a-z]+)?[ \t]+(?:Street|St\.|Road|Rd\.|Avenue|Ave\.|Lane|Way|Drive)\b/g;
/** Postcode + town, after a line start, comma or masked street ("8001 Zürich", "CH-1003 Lausanne"). */
const POSTCODE_TOWN = /(^|[\n,;]|\[ADDRESS\])([ \t]*)(?:CH-)?[1-9]\d{3}[ \t]+(?!(?:Franken|Francs|Franchi|Euro|Dollar|Punkte|Points|Punti|Mitglieder|Members|Membres|Kunden)\b)[A-ZÀ-Ö][a-zà-ÿ]+(?:[ \t-]+(?:St\.[ \t]*)?[A-ZÀ-Ö][a-zà-ÿ]+)?(?=[ \t]*(?:$|[\n,;.]))/gm;

const CANTONS = 'AG|AI|AR|BE|BL|BS|FR|GE|GL|GR|JU|LU|NE|NW|OW|SG|SH|SO|SZ|TG|TI|UR|VD|VS|ZG|ZH';
/** "ZH 123456", "VD-12345"; 1–2 digit plates only after a plate keyword. */
const PLATE = new RegExp(`\\b(?:${CANTONS})[ -]?\\d{3,6}\\b(?![.,]\\d|[ \\t]*(?:CHF|Fr\\.|%|€))`, 'g');
const PLATE_LABEL = new RegExp(
  `(\\b(?:Kennzeichen|Kontrollschild|Nummernschild|Autonummer|plaque(?: d'immatriculation)?|immatriculation|targa|plate|licen[cs]e plate|number plate)[ \\t]*:?[ \\t]*)(?:${CANTONS})[ -]?\\d{1,6}\\b`,
  'gi',
);
const MEMBER_NO = /(\b(?:Mitglieder-?nummer|Mitgliedsnummer|Mitglied-?Nr\.?|Mitglied(?:schaft)?|Kundennummer|Kunden-?Nr\.?|Policen-?(?:nummer|Nr\.?)|Police-?Nr\.?|Vertrags-?(?:nummer|Nr\.?)|Referenz(?:nummer)?|num[ée]ro de (?:membre|sociétaire|client|police|contrat)|n° (?:de )?(?:membre|sociétaire|client|police)|no de (?:membre|client)|numero (?:di )?(?:socio|membro|cliente|polizza|contratto)|n\. (?:socio|cliente)|member(?:ship)? (?:number|no\.?|id)|customer (?:number|no\.?|id)|policy (?:number|no\.?)|account (?:number|no\.?)|contract (?:number|no\.?))[ \t]*(?:[:#]|n°|nr\.?)?[ \t]*)([A-Z]{0,4}[- ]?\d[\dA-Z./-]{2,})/gi;
const DATE = String.raw`(?:\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|\d{1,2}\.?[ \t]+[A-Za-zÀ-ÿ]+\.?[ \t]+\d{4}|\d{4}-\d{2}-\d{2})`;
const DOB = new RegExp(
  `(\\b(?:Geburtsdatum|geboren am|geb\\.|Jahrgang|date de naissance|né(?:e)? le|data di nascita|nat[oa] il|date of birth|DOB|born on|birth date|birthday)[ \\t]*:?[ \\t]*)${DATE}`,
  'gi',
);

/** Replace with a placeholder, keeping links (evidence) except personal data in their query string. */
function maskOutsideLinks(text: string, fn: (chunk: string) => string): string {
  const parts = text.split(/(https?:\/\/[^\s<>"']+|www\.[^\s<>"']+)/i);
  return parts.map((p, i) => (i % 2 === 1 ? maskUrl(p) : fn(p))).join('');
}

/** Host and path stay (evidence); personal data in the query string (?email=…&iban=…) is masked. */
export function maskUrl(u: string): string {
  const i = u.indexOf('?');
  if (i < 0) return u;
  const query = u.slice(i + 1);
  const masked = maskChunk(decodeSafe(query));
  return masked === decodeSafe(query) ? u : u.slice(0, i + 1) + masked.replace(/\s/g, '+');
}

function maskChunk(s: string): string {
  let t = s;
  t = t.replace(DOB, '$1[DATE_OF_BIRTH]');
  t = t.replace(MEMBER_NO, '$1[MEMBER_NO]');
  t = t.replace(IBAN, (m) => (/\d.*\d.*\d.*\d/.test(m.slice(4)) ? '[IBAN]' : m));
  t = t.replace(AHV, '[AHV]');
  t = t.replace(CARD, (m) => (m.replace(/\D/g, '').length >= 13 ? '[CARD]' : m));
  t = t.replace(EMAIL, (_m, domain: string) => `[EMAIL]@${domain}`);
  t = t.replace(PLATE_LABEL, '$1[PLATE]');
  t = t.replace(PLATE, '[PLATE]');
  t = t.replace(STREET, '[ADDRESS]');
  t = t.replace(STREET_EN, '[ADDRESS]');
  t = t.replace(POSTCODE_TOWN, (_m, pre: string, sp: string) => `${pre}${sp}[ADDRESS]`);
  t = t.replace(/\[ADDRESS\](?:,?[ \t]*\[ADDRESS\])+/g, '[ADDRESS]');
  t = t.replace(PHONE, (m, offset: number, whole: string) => {
    const digits = m.replace(/\D/g, '');
    if (digits.length < 9 || digits.length > 15) return m; // amounts, dates, codes, references
    if (/^\d{1,2}[./]\d{1,2}[./]\d{2,4}$/.test(m.trim())) return m;
    const before = whole.slice(Math.max(0, offset - 60), offset);
    return CALL_TO_ACTION.test(before) ? m : '[PHONE]';
  });
  const keepName = (pre: string, name: string): string => {
    const first = name.split(/[ \t]+/)[0].toLowerCase();
    if (NOT_A_NAME.has(first)) return pre + name;
    return `${pre}[NAME]`;
  };
  t = t.replace(SALUTATION, (_m, pre: string, name: string) => keepName(pre, name));
  t = t.replace(NAME_LABEL, (_m, pre: string, name: string) => keepName(pre, name));
  return t;
}

/** Mask the member's personal data in free text (links are kept as they are). */
export function maskText(text: string): string {
  if (!text) return text;
  return maskOutsideLinks(text, maskChunk);
}

/** Personal data inside a link's query string (?email=…&iban=…) is masked; host and path stay. */
function maskLink(l: LinkRef): LinkRef {
  return { ...l, href: maskUrl(l.href), href_safe: maskUrl(l.href_safe), text: maskText(l.text) };
}

function decodeSafe(s: string): string {
  try {
    return decodeURIComponent(s.replace(/\+/g, ' '));
  } catch {
    return s;
  }
}

/**
 * The masked copy of a parsed message: subject, body and link query strings masked; sender fields
 * (the scammer's name, address, number) kept as evidence; attachment names masked.
 */
export function maskParsed(p: ParsedMessage): ParsedMessage {
  return {
    ...p,
    subject: maskText(p.subject),
    body: maskText(p.body),
    body_clean: maskText(p.body_clean),
    links: p.links.map(maskLink),
    attachments: p.attachments.map((a) => ({ ...a, name: maskText(a.name) })),
  };
}
