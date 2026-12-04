// Read-only helper routes for the analyst console (public/analyst.html).
// Registered in server.ts with one line: `...analystRoutes(svc)` in the routes table.
//
//   GET /api/signals                 signal vocabulary: [{id, polarity, description}] (data/synthetic/signals.json
//                                    plus engine-only ids from engine/signals.ts)
//   GET /api/campaigns/:id/insight   what the analyst needs to describe a campaign: languages and channels of its
//                                    reports, the LLM's English fingerprints (online only), frequent words per
//                                    language (keyword suggestions); for phone calls the displayed numbers
//                                    (`caller_numbers`, number → count) and `claimed_identities`. Nothing is written.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { IncomingMessage } from 'node:http';
import type { Campaign, Report } from '../types.ts';
import { SIGNALS } from '../engine/signals.ts';
import { cleanText, normalizeForMatch, tokens } from '../engine/text.ts';
import { defaultSemanticIndex, semanticKey } from '../engine/llmSemantic.ts';
import type { SemanticIndex } from '../engine/llmSemantic.ts';
import { callerNumberKey, isCallReport } from '../campaigns/index.ts';

export type RouteHandler = (req: IncomingMessage, params: string[], url: URL) => Promise<[number, unknown]>;
export type Route = [string, RegExp, RouteHandler];

export interface AnalystHost {
  getCampaign: (id: string) => Campaign & { reports: Report[] };
}

export interface SignalInfo {
  id: string;
  polarity: string;
  description: string;
}

const SIGNALS_FILE = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'data', 'synthetic', 'signals.json');

export function signalVocabulary(): SignalInfo[] {
  let fromFile: Record<string, { polarity?: string; description?: string }> = {};
  try {
    fromFile = JSON.parse(readFileSync(SIGNALS_FILE, 'utf8'));
  } catch {
    // the engine catalogue alone is enough
  }
  const out: SignalInfo[] = [];
  const seen = new Set<string>();
  for (const [id, s] of Object.entries(fromFile)) {
    out.push({ id, polarity: s.polarity ?? 'risk', description: s.description ?? '' });
    seen.add(id);
  }
  for (const [id, def] of Object.entries(SIGNALS)) {
    if (seen.has(id)) continue;
    out.push({ id, polarity: def.weight > 0 ? 'risk' : def.weight < 0 ? 'benign' : 'neutral', description: def.text() });
  }
  return out;
}

// Language guess from very common words (DE/FR/IT/EN). Good enough to label example messages.
const LANG_WORDS: Record<string, string[]> = {
  de: ['der', 'die', 'das', 'und', 'ist', 'sie', 'ihr', 'ihre', 'wir', 'mit', 'von', 'für', 'fur', 'auf', 'bitte', 'nicht', 'den', 'dem', 'ein', 'eine', 'hier', 'zu', 'uns', 'schicken', 'senden'],
  fr: ['le', 'la', 'les', 'des', 'une', 'est', 'vous', 'votre', 'nous', 'pour', 'par', 'avec', 'dans', 'sur', 'pas', 'qui', 'que', 'merci', 'bonjour', 'au', 'du', 'ici'],
  it: ['il', 'lo', 'gli', 'della', 'delle', 'per', 'con', 'una', 'sono', 'che', 'non', 'suo', 'sua', 'grazie', 'buongiorno', 'ci', 'qui', 'di', 'da', 'del', 'al', 'ha'],
  en: ['the', 'and', 'you', 'your', 'our', 'are', 'this', 'that', 'with', 'have', 'please', 'from', 'here', 'to', 'we', 'us', 'of', 'is', 'for', 'it'],
};

function languageCounts(text: string): [string, number][] {
  const words = text.toLowerCase().split(/[^\p{L}]+/u).filter(Boolean);
  return Object.entries(LANG_WORDS)
    .map(([lang, list]): [string, number] => { const set = new Set(list); return [lang, words.filter((w) => set.has(w)).length]; })
    .sort((a, b) => b[1] - a[1]);
}

export function guessLanguage(text: string): string {
  const [best, bestN] = languageCounts(text)[0];
  return bestN >= 2 ? best : 'other';
}

/** The word guess only when it is clear (at least 6 common words, three times the runner-up), else null. */
export function clearLanguage(text: string): string | null {
  const [[best, n1], [, n2]] = languageCounts(text);
  return n1 >= 6 && n1 >= 3 * n2 ? best : null;
}

// Words that say nothing about the scam (stop words, greetings, the brand itself).
const BORING = new Set(
  'about which there their would could should hello dear thank thanks regards please sehr geehrte freundliche grusse gruessen guten hallo liebe lieber bitte vielen danke ihren ihrem ihnen unser unsere nicht werden wurde konnen bonjour merci cordialement salutations madame monsieur votre notre avons cette gentile cordiali saluti grazie buongiorno nostro nostra questo questa vostro vostra touring club suisse schweiz svizzero tcs'.split(' '),
);

/** Frequent content words of one language's reports (in at least half of them when there are several). */
export function frequentWords(texts: string[], max = 5): string[] {
  const df = new Map<string, number>();
  for (const t of texts) for (const w of new Set(tokens(t).filter((x) => x.length >= 5 && !BORING.has(x)))) df.set(w, (df.get(w) ?? 0) + 1);
  const min = texts.length >= 2 ? Math.ceil(texts.length / 2) : 1;
  // Counting uses the folded form ("bestatigungscode"); the analyst sees the word as written
  // in the messages ("Bestätigungscode"), the most frequent spelling, lower case on a tie.
  const surface = new Map<string, Map<string, number>>();
  for (const t of texts) {
    for (const w of cleanText(t).replace(/https?:\/\/\S+/g, ' ').match(/[\p{L}\p{N}]+/gu) ?? []) {
      const key = normalizeForMatch(w);
      if (!df.has(key)) continue;
      const forms = surface.get(key) ?? new Map<string, number>();
      forms.set(w, (forms.get(w) ?? 0) + 1);
      surface.set(key, forms);
    }
  }
  const display = (key: string): string => {
    const forms = [...(surface.get(key)?.entries() ?? [])];
    forms.sort((a, b) => b[1] - a[1] || Number(b[0] === b[0].toLowerCase()) - Number(a[0] === a[0].toLowerCase()));
    return forms[0]?.[0] ?? key;
  };
  return [...df.entries()]
    .filter(([, n]) => n >= min)
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
    .slice(0, max)
    .map(([w]) => display(w));
}

export function campaignInsight(c: Campaign & { reports: Report[] }, semantic: SemanticIndex = defaultSemanticIndex) {
  const reports = c.reports.map((r) => {
    const p = semantic.get(semanticKey(r.subject, r.text));
    // A clear word count wins over the model's label: an English call full of Swiss names was labelled "de".
    const text = `${r.subject}\n${r.text}`;
    const lang = (clearLanguage(text) ?? (p?.language && p.language !== 'other' ? p.language : guessLanguage(text))).toLowerCase();
    return { id: r.id, language: lang, channel: r.channel, fingerprint: p?.fingerprint, scam_type: p?.scam_type };
  });
  const count = (xs: string[]) => {
    const m: Record<string, number> = {};
    for (const x of xs) m[x] = (m[x] ?? 0) + 1;
    return m;
  };
  const keywords_by_language: Record<string, string[]> = {};
  for (const lang of new Set(reports.map((r) => r.language))) {
    const texts = c.reports.filter((_, i) => reports[i].language === lang && c.reports[i].verdict.verdict !== 'legit').map((r) => `${r.subject}\n${r.text}`);
    if (texts.length) keywords_by_language[lang] = frequentWords(texts);
  }
  // Phone calls (TCS Call Guard): displayed numbers and claimed identities, so the console can say
  // "Displayed number … · reported 3× · can be faked". One entry per number (spellings folded by
  // callerNumberKey; the first spelling seen is shown). Withheld numbers are counted as "withheld".
  const caller_numbers: Record<string, number> = {};
  const claimed_identities: Record<string, number> = {};
  const shownAs = new Map<string, string>();
  for (const r of c.reports) {
    if (!isCallReport(r)) continue;
    const raw = (r.sender?.handle_or_number ?? '').trim();
    const key = callerNumberKey(raw) || raw.replace(/\D/g, '') || 'withheld';
    if (!shownAs.has(key)) shownAs.set(key, raw || 'withheld');
    const shown = shownAs.get(key)!;
    caller_numbers[shown] = (caller_numbers[shown] ?? 0) + 1;
    const claimed = (r.sender?.name ?? '').trim();
    if (claimed) claimed_identities[claimed] = (claimed_identities[claimed] ?? 0) + 1;
  }
  return {
    campaign_id: c.id,
    languages: count(reports.map((r) => r.language)),
    channels: count(reports.map((r) => r.channel)),
    caller_numbers,
    claimed_identities,
    fingerprints: [...new Set(reports.map((r) => r.fingerprint).filter((x): x is string => Boolean(x)))].slice(0, 5),
    scam_types: [...new Set(reports.map((r) => r.scam_type).filter((x): x is string => Boolean(x)))].slice(0, 5),
    keywords_by_language,
    reports,
  };
}

export function analystRoutes(host: AnalystHost, opts: { semantic?: SemanticIndex } = {}): Route[] {
  return [
    ['GET', /^\/api\/signals$/, async () => [200, signalVocabulary()]],
    ['GET', /^\/api\/campaigns\/([^/]+)\/insight$/, async (_q, p) => [200, campaignInsight(host.getCampaign(p[0]), opts.semantic)]],
  ];
}
