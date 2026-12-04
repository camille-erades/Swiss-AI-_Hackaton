// Brand allow-list (data/synthetic/brands.json) + generic lists (shorteners, free hosting, freemail, TLDs).
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeForMatch } from './text.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
export const BRANDS_FILE = join(HERE, '..', '..', 'data', 'synthetic', 'brands.json');

export interface BrandInfo {
  name: string;
  official_domains: string[];
  official_handles: Record<string, string[]>;
  official_numbers: string[];
  sms_sender_ids: string[];
  /** Regexes (on normalised text) that mean "this message claims to be this brand". */
  aliases: RegExp[];
  /** Tokens that, inside a non-official domain or handle, imitate the brand. */
  domain_tokens: string[];
}

interface BrandsJson {
  brands: Record<string, { official_domains: string[]; official_handles?: Record<string, string[]>; official_numbers?: string[]; sms_sender_ids?: string[] }>;
  shorteners: string[];
  free_hosting_suffixes: string[];
  freemail_domains: string[];
}

// Name aliases. Generic knowledge of the brand names only (no campaign-specific words).
const ALIASES: Record<string, { aliases: RegExp[]; tokens: string[] }> = {
  TCS: { aliases: [/\btcs\b/, /\btouring[\s-]*club\b/], tokens: ['tcs', 'touringclub', 'touring'] },
  'Helvaria Bank': { aliases: [/\bhelvaria\b/], tokens: ['helvaria'] },
  ParcelNord: { aliases: [/\bparcel\s*nord\b/], tokens: ['parcelnord'] },
  // Federal customs (BAZG/OFDF/UDSC), tax administration (ESTV/AFC) and the e-vignette all live on admin.ch.
  BAZG: {
    aliases: [/\bbazg\b/, /\bofdf\b/, /\budsc\b/, /\bestv\b/, /\be-?vignette\b/, /\beidg(enossische|\.)? ?(steuerverwaltung|zollverwaltung)\b/, /\bfederal (tax|customs) (administration|office)\b/, /\badministration federale des (contributions|douanes)\b/],
    tokens: ['bazg', 'estv', 'evignette', 'vignette', 'ofdf'],
  },
  Meta: { aliases: [/\bmeta\b/, /\bfacebook\b/], tokens: ['meta', 'facebook', 'fb'] },
  // Real Swiss brands (data/synthetic/brands.json). Short or common words need extra context.
  PostFinance: { aliases: [/\bpost ?finance\b/], tokens: ['postfinance'] },
  'Swiss Post': {
    aliases: [/\bdie (schweizerische )?post\b/, /\bla poste( suisse)?\b(?! ?(restante|de travail))/, /\bla posta( svizzera)?\b/, /\bswiss ?post\b/, /\bpost\.ch\b/, /\bpost ?logistics\b/, /\bpost-?app\b/],
    // "poste"/"posta" are left out: long tokens may be glued, and they occur in "postage", "composter".
    tokens: ['swisspost', 'postch', 'post', 'postlogistics'],
  },
  SBB: { aliases: [/\bsbb\b/, /\bcff\b/, /\bsbb cff ffs\b/], tokens: ['sbb', 'cff', 'sbbcff'] },
  SwissPass: { aliases: [/\bswiss ?pass\b/], tokens: ['swisspass'] },
  Swisscom: { aliases: [/\bswisscom\b/], tokens: ['swisscom'] },
  Sunrise: { aliases: [/\bsunrise\b/], tokens: ['sunrise'] },
  Salt: { aliases: [/\bsalt mobile\b/, /\bsalt\.ch\b/, /^\s*salt\s*$/], tokens: ['salt', 'saltmobile'] },
  TWINT: { aliases: [/\btwint\b/], tokens: ['twint'] },
  UBS: { aliases: [/\bubs\b/], tokens: ['ubs'] },
  Raiffeisen: { aliases: [/\braiffeisen\b/], tokens: ['raiffeisen'] },
  Kantonalbank: {
    aliases: [/\bkantonalbank\b/, /\b(zurcher|berner|luzerner|st\. ?galler|basler|aargauische|thurgauer|graubundner|schwyzer|zuger) kantonalbank\b/, /\bbanque cantonale\b/, /\bbanca dello stato\b/, /\b(zkb|bcge|bcv|lukb|bekb|sgkb|blkb)\b/],
    tokens: ['kantonalbank', 'banquecantonale', 'zkb', 'bcge', 'bcv', 'lukb', 'bekb', 'sgkb'],
  },
  Migros: { aliases: [/\bmigros\b/], tokens: ['migros'] },
  Coop: { aliases: [/\bcoop\b/], tokens: ['coop'] },
  'Digitec Galaxus': { aliases: [/\bgalaxus\b/, /\bdigitec\b/], tokens: ['galaxus', 'digitec'] },
  Serafe: { aliases: [/\bserafe\b/], tokens: ['serafe'] },
  CSS: { aliases: [/\bcss (versicherung|kranken\w*|assurance|assicurazion\w*|insurance)\b/, /\bcss\.ch\b/, /^\s*css( versicherung)?\s*$/], tokens: ['cssversicherung', 'cssassurance', 'cssch'] },
  Helsana: { aliases: [/\bhelsana\b/], tokens: ['helsana'] },
  Swica: { aliases: [/\bswica\b/], tokens: ['swica'] },
  Sanitas: { aliases: [/\bsanitas\b/], tokens: ['sanitas'] },
  DHL: { aliases: [/\bdhl\b/], tokens: ['dhl'] },
  DPD: { aliases: [/\bdpd\b/], tokens: ['dpd'] },
  UPS: { aliases: [/\bups (paket|package|parcel|express|zustellung|delivery|colis|livraison|pacco|consegna|sendung|kundendienst|customer)/, /\bups\.com\b/, /^\s*ups\s*$/], tokens: ['ups'] },
};

const EXTRA_SHORTENERS = ['goo.gl', 'ow.ly', 'rb.gy', 'shorturl.at', 'tiny.cc', 'rebrand.ly', 'bl.ink', 's.id', 'cutt.us', 'v.gd', 'qrco.de', 'shorturl.com', 'buff.ly', 'lnkd.in', 'tiny.one'];
const EXTRA_FREE_HOSTING = ['github.io', 'vercel.app', 'herokuapp.com', 'firebaseapp.com', 'weebly.com', 'wixsite.com', 'blogspot.com', 'webflow.io', 'framer.app', 'workers.dev', 'repl.co', 'replit.app', 'onrender.com', 'surge.sh', '000webhostapp.com', 'sites.google.com', 'carrd.co', 'ngrok.io', 'ngrok-free.app', 'azurewebsites.net', 'web.core.windows.net', 'storage.googleapis.com', 'ipfs.io', 'square.site', 'godaddysites.com', 'jimdosite.com', 'mystrikingly.com'];
const EXTRA_FREEMAIL = ['gmail.ch', 'googlemail.com', 'hotmail.ch', 'outlook.de', 'live.com', 'msn.com', 'yahoo.de', 'yahoo.fr', 'icloud.com', 'me.com', 'gmx.ch', 'gmx.de', 'gmx.com', 'web.de', 'bluewin.ch', 'protonmail.com', 'aol.com', 'mail.com', 'yandex.com', 'mail.ru', 'laposte.net', 'orange.fr', 'libero.it', 'tutanota.com'];
export const SUSPICIOUS_TLDS = ['xyz', 'top', 'click', 'icu', 'buzz', 'cyou', 'sbs', 'cfd', 'rest', 'zip', 'mov', 'quest', 'monster', 'lol', 'support', 'live', 'online', 'site', 'website', 'info', 'biz', 'shop', 'store', 'cam', 'gq', 'tk', 'ml', 'cf', 'ga', 'work', 'loan', 'win', 'bid', 'date', 'review', 'party', 'trade', 'country', 'kim', 'men', 'stream', 'download', 'racing', 'accountant', 'science', 'faith', 'ru', 'su'];

export interface BrandDb {
  brands: BrandInfo[];
  shorteners: Set<string>;
  freeHosting: string[];
  freemail: Set<string>;
}

let cached: BrandDb | undefined;

export function loadBrands(file = BRANDS_FILE): BrandDb {
  if (cached && file === BRANDS_FILE) return cached;
  let json: BrandsJson = { brands: {}, shorteners: [], free_hosting_suffixes: [], freemail_domains: [] };
  try {
    json = JSON.parse(readFileSync(file, 'utf8'));
  } catch (err) {
    console.warn(`[brands] could not read ${file}:`, (err as Error).message);
  }
  const brands: BrandInfo[] = Object.entries(json.brands).map(([name, b]) => ({
    name,
    official_domains: b.official_domains ?? [],
    official_handles: b.official_handles ?? {},
    official_numbers: b.official_numbers ?? [],
    sms_sender_ids: b.sms_sender_ids ?? [],
    aliases: ALIASES[name]?.aliases ?? [new RegExp(`\\b${normalizeForMatch(name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`)],
    domain_tokens: ALIASES[name]?.tokens ?? [normalizeForMatch(name).replace(/[^a-z0-9]/g, '')],
  }));
  const db: BrandDb = {
    brands,
    shorteners: new Set([...json.shorteners, ...EXTRA_SHORTENERS]),
    freeHosting: [...json.free_hosting_suffixes, ...EXTRA_FREE_HOSTING],
    freemail: new Set([...json.freemail_domains, ...EXTRA_FREEMAIL]),
  };
  if (file === BRANDS_FILE) cached = db;
  return db;
}

export function domainMatches(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

/** Brand whose official domain this host belongs to, if any. */
export function officialBrandOfHost(db: BrandDb, host: string): BrandInfo | undefined {
  if (!host) return undefined;
  return db.brands.find((b) => b.official_domains.some((d) => domainMatches(host, d)));
}

export function normalizeNumber(n: string): string {
  return (n ?? '').replace(/[^\d+]/g, '').replace(/^00/, '+');
}

// ITU country calling codes are prefix-free: 1 and 7 have one digit, these have two, all others three.
const TWO_DIGIT_CODES = new Set([
  '20', '27', '30', '31', '32', '33', '34', '36', '39', '40', '41', '43', '44', '45', '46', '47', '48', '49',
  '51', '52', '53', '54', '55', '56', '57', '58', '60', '61', '62', '63', '64', '65', '66',
  '81', '82', '84', '86', '90', '91', '92', '93', '94', '95', '98',
]);

/** Country calling code of an international number ("+1 202 …" → "+1", "+44 7700 …" → "+44", "+352 …" → "+352"). */
export function countryCallingCode(n: string): string | undefined {
  const nn = normalizeNumber(n);
  const d = nn.match(/^\+(\d+)/)?.[1];
  if (!d) return undefined;
  if (d[0] === '1' || d[0] === '7') return `+${d[0]}`;
  if (TWO_DIGIT_CODES.has(d.slice(0, 2))) return `+${d.slice(0, 2)}`;
  return d.length >= 3 ? `+${d.slice(0, 3)}` : undefined;
}

export function isPhoneNumber(s: string): boolean {
  return /^\+?[\d\s().-]{7,}$/.test((s ?? '').trim());
}

export function officialBrandOfNumber(db: BrandDb, n: string): BrandInfo | undefined {
  const nn = normalizeNumber(n);
  if (!nn) return undefined;
  return db.brands.find((b) => b.official_numbers.some((x) => normalizeNumber(x) === nn));
}

export function officialBrandOfSenderId(db: BrandDb, id: string): BrandInfo | undefined {
  const s = (id ?? '').trim().toLowerCase();
  if (!s) return undefined;
  return db.brands.find((b) => b.sms_sender_ids.some((x) => x.toLowerCase() === s));
}

export function officialBrandOfHandle(db: BrandDb, handle: string): BrandInfo | undefined {
  const h = (handle ?? '').trim().replace(/^@/, '').toLowerCase();
  if (!h) return undefined;
  return db.brands.find((b) => Object.values(b.official_handles).some((list) => list.some((x) => x.toLowerCase() === h)));
}

/** Brands named in a piece of text (sender name, subject, body). */
export function brandsMentioned(db: BrandDb, text: string): BrandInfo[] {
  const t = normalizeForMatch(text);
  return db.brands.filter((b) => b.aliases.some((re) => re.test(t)));
}

/** Does a host or handle contain a brand token without being official? */
export function brandTokenIn(db: BrandDb, s: string): BrandInfo | undefined {
  const t = normalizeForMatch(s).replace(/^@/, '');
  const parts = t.split(/[^a-z0-9]+/).filter(Boolean);
  const joined = parts.join('');
  // Short tokens ("tcs", "meta") must be a whole label part; long ones may be glued ("touringclubch").
  return db.brands.find((b) => b.domain_tokens.some((tok) => (tok.length <= 4 ? parts.includes(tok) : joined.includes(tok))));
}

export function isShortener(db: BrandDb, host: string): boolean {
  return [...db.shorteners].some((s) => domainMatches(host, s));
}

export function isFreeHosting(db: BrandDb, host: string): boolean {
  return db.freeHosting.some((s) => host.endsWith(`.${s}`) || host === s);
}

export function isFreemail(db: BrandDb, domain: string): boolean {
  return db.freemail.has(domain);
}

/** Registrable-ish domain: last two labels (good enough for .ch/.com/.net). */
export function baseDomain(host: string): string {
  const parts = host.split('.').filter(Boolean);
  if (parts.length <= 2) return host;
  const two = parts.slice(-2).join('.');
  if (/^(co|com|org|net|ac|gov)\.[a-z]{2}$/.test(two)) return parts.slice(-3).join('.');
  return two;
}
