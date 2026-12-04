// Text helpers: zero-width removal, look-alike (homoglyph) folding, tokens, similarity.

export const ZERO_WIDTH_RE = /[​-‍⁠﻿­᠎]/g;

export function hasZeroWidth(s: string): boolean {
  return /[​-‍⁠﻿᠎]/.test(s);
}

export function stripZeroWidth(s: string): string {
  return s.replace(ZERO_WIDTH_RE, '');
}

// Greek / Cyrillic letters that look like Latin ones.
const HOMOGLYPHS: Record<string, string> = {
  // Cyrillic upper
  'А': 'A', 'В': 'B', 'С': 'C', 'Е': 'E', 'Н': 'H', 'І': 'I', 'Ј': 'J', 'К': 'K', 'М': 'M', 'О': 'O', 'Р': 'P', 'Ѕ': 'S', 'Т': 'T', 'Х': 'X', 'У': 'Y', 'Ԛ': 'Q', 'Ԝ': 'W',
  // Cyrillic lower
  'а': 'a', 'с': 'c', 'е': 'e', 'һ': 'h', 'і': 'i', 'ј': 'j', 'о': 'o', 'р': 'p', 'ѕ': 's', 'х': 'x', 'у': 'y', 'ԁ': 'd', 'ԛ': 'q', 'ԝ': 'w', 'ӏ': 'l',
  // Greek upper
  'Α': 'A', 'Β': 'B', 'Ε': 'E', 'Ζ': 'Z', 'Η': 'H', 'Ι': 'I', 'Κ': 'K', 'Μ': 'M', 'Ν': 'N', 'Ο': 'O', 'Ρ': 'P', 'Τ': 'T', 'Υ': 'Y', 'Χ': 'X',
  // Greek lower
  'ο': 'o', 'ν': 'v', 'ι': 'i', 'κ': 'k', 'ρ': 'p', 'τ': 't', 'υ': 'u', 'χ': 'x', 'α': 'a',
};

const HOMOGLYPH_RE = new RegExp(`[${Object.keys(HOMOGLYPHS).join('')}]`, 'g');

export function foldHomoglyphs(s: string): string {
  return s.replace(HOMOGLYPH_RE, (c) => HOMOGLYPHS[c] ?? c);
}

/** Normalised text for matching: no zero-width chars, look-alikes folded. Case kept. */
export function cleanText(s: string): string {
  return foldHomoglyphs(stripZeroWidth(s ?? ''));
}

const LATIN = /[A-Za-zÀ-ɏ]/;
const NON_LATIN_LETTER = /[Ͱ-ϿЀ-ӿԀ-ԯ]/;

/** True if some word mixes Latin letters with Greek/Cyrillic look-alikes (e.g. "Mеta" with a Cyrillic е). */
export function hasMixedScriptWord(s: string): boolean {
  for (const word of stripZeroWidth(s ?? '').split(/[\s.,;:!?()\[\]«»"'/@_-]+/)) {
    if (word.length < 2) continue;
    if (LATIN.test(word) && NON_LATIN_LETTER.test(word)) return true;
    // A whole word of look-alikes inside otherwise Latin text ("Ѕ" alone is caught above when attached).
  }
  // Single look-alike capital used as an initial inside Latin text, e.g. "Βusiness" handled above; "Touring Сlub" too.
  return false;
}

/** Lower-case, strip accents, zero-width and look-alikes. */
export function normalizeForMatch(s: string): string {
  return cleanText(s)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[’‘`´]/g, "'");
}

export function tokens(s: string): string[] {
  return normalizeForMatch(s)
    .replace(/https?:\/\/\S+/g, ' ')
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3 && !/^\d+$/.test(t));
}

export function charTrigrams(s: string): Set<string> {
  const t = ` ${normalizeForMatch(s).replace(/https?:\/\/\S+/g, ' ').replace(/[^a-z]+/g, ' ').trim()} `;
  const out = new Set<string>();
  for (let i = 0; i < t.length - 2; i++) out.add(t.slice(i, i + 3));
  return out;
}

export function jaccard<T>(a: Set<T>, b: Set<T>): number {
  if (a.size === 0 && b.size === 0) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

/** Dice coefficient over char trigrams: fuzzy text similarity, robust to small edits. */
export function textSimilarity(a: string, b: string): number {
  const A = charTrigrams(a);
  const B = charTrigrams(b);
  if (A.size === 0 || B.size === 0) return 0;
  let inter = 0;
  for (const x of A) if (B.has(x)) inter++;
  return (2 * inter) / (A.size + B.size);
}

// Very common words in DE/FR/IT/EN that say nothing about the topic.
const STOP = new Set(
  'the and for you your our are this that with have has will from not can all any was were been please here more than into out who what when which there their them they his her its about would could should hello dear thank thanks regards best kind der die das und ist sie ihr ihre ihren ihrem ihnen wir uns unser unsere ein eine einen einem einer mit von fur auf aus bei bis nach noch nur oder sich sind wird werden wurde nicht auch als wie was wenn dass zum zur dem den des bitte freundliche grusse guten tag hallo liebe lieber les des une est vous votre vos nous notre nos pour par avec dans sur pas qui que quoi sont ete etre avez avons aux ces cette son ses leur bonjour merci cordialement salutations madame monsieur gli della delle degli dei del alla alle allo per con una uno sono suo sua suoi sue nostro nostra nostri che non come anche dal dalla gentile cordiali saluti grazie buongiorno'.split(' '),
);

export function contentTokens(s: string): Set<string> {
  return new Set(tokens(s).filter((t) => t.length >= 4 && !STOP.has(t)).map((t) => t.slice(0, 7)));
}

/** Jaccard over content words (stop words removed, crude 7-char stemming). Lower baseline than trigrams. */
export function tokenSimilarity(a: string, b: string): number {
  return jaccard(contentTokens(a), contentTokens(b));
}

export function countEmoji(s: string): number {
  const m = s.match(/\p{Extended_Pictographic}/gu);
  return m ? m.length : 0;
}
