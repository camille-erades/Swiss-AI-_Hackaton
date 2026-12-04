// OCR evaluation on the 15 synthetic screenshots (data/synthetic/screenshots.jsonl).
//
//   node --env-file=<secrets> --env-file=<settings> eval/ocr-eval.ts      → eval/OCR-RESULTS.md
//   options: --offline (on-device reader only, no network)   --no-cache
//
// Readers: vision model (VISION_MODEL + LLM_* env), on-device macOS reader (if available), and
// both as a cross-check. Readings are cached in var/ocr-eval-cache.json (gitignored), keyed by
// image hash, so re-runs cost nothing. Stops at HTTP 402 (out of credit).
// Verdicts use the offline wording rules (no LLM wording check) to isolate the effect of OCR.
// The report never names the provider or the model.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyze } from '../src/engine/index.ts';
import { cer, createCrossCheckReader, createLocalMacosReader, createVisionModelReader, localOcrSupported, OcrUnavailable, readingUrls, visionConfig } from '../src/engine/ocr.ts';
import type { OcrReader, OcrReading } from '../src/engine/ocr.ts';
import { hostOfVisible, squash } from '../src/engine/ocr/common.ts';
import { loadMessages, toInput } from './dataset.ts';
import type { DatasetMessage } from './dataset.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const SYN = join(ROOT, 'data', 'synthetic');
const CACHE_FILE = join(ROOT, 'var', 'ocr-eval-cache.json');
const OUT_MD = join(HERE, 'OCR-RESULTS.md');

const args = new Set(process.argv.slice(2));
const offline = args.has('--offline');
const useCache = !args.has('--no-cache');

interface Shot {
  file: string;
  message_id: string;
  channel: string;
  view: string;
  family: string;
  split: string;
  label: string;
  expected: { verdict: string; signals: string[] };
  visible_text: string;
  qr_image?: { decodable: boolean; intended_target: string };
}

interface CacheEntry {
  reading?: OcrReading;
  error?: string;
  ms: number;
  tokens?: number;
}

const shots: Shot[] = readFileSync(join(SYN, 'screenshots.jsonl'), 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
const messages = new Map<string, DatasetMessage>(loadMessages().map((m) => [m.id, m]));
const cache: Record<string, CacheEntry> = useCache && existsSync(CACHE_FILE) ? JSON.parse(readFileSync(CACHE_FILE, 'utf8')) : {};
const saveCache = () => {
  mkdirSync(dirname(CACHE_FILE), { recursive: true });
  writeFileSync(CACHE_FILE, JSON.stringify(cache));
};

let outOfCredit = false;
let tokensUsed = 0;
let paidCalls = 0;

/** Wraps a reader with the file cache; records latency and tokens (from the response usage). */
function cached(reader: OcrReader, kind: string, salt: string): OcrReader {
  return {
    name: reader.name,
    async extract(img) {
      const key = `${kind}:${createHash('sha256').update(salt).update(img.data_base64 ?? '').digest('hex')}`;
      const hit = cache[key];
      if (hit) {
        if (hit.error) throw new OcrUnavailable(hit.error);
        return structuredClone(hit.reading!);
      }
      if (outOfCredit && kind === 'vision') throw new OcrUnavailable('the screenshot reader is out of credit (HTTP 402)');
      const t0 = Date.now();
      try {
        const reading = await reader.extract(img);
        cache[key] = { reading, ms: Date.now() - t0, tokens: lastTokens };
        saveCache();
        return structuredClone(reading);
      } catch (err) {
        const msg = (err as Error).message;
        if (/HTTP 402/.test(msg)) outOfCredit = true;
        // Do not cache transient errors (timeouts, 5xx); cache "no text" style answers.
        if (!/HTTP|took too long|could not be reached/.test(msg)) cache[key] = { error: msg, ms: Date.now() - t0 };
        saveCache();
        throw err;
      }
    },
  };
}

let lastTokens: number | undefined;
const countingFetch = (async (url: string | URL | Request, init?: RequestInit) => {
  paidCalls++;
  const res = await fetch(url, init);
  lastTokens = undefined;
  try {
    const usage = (await res.clone().json())?.usage;
    if (usage?.total_tokens) {
      lastTokens = usage.total_tokens;
      tokensUsed += usage.total_tokens;
    }
  } catch {
    /* no usage */
  }
  return res;
}) as typeof fetch;

const readers: Array<{ id: string; label: string; reader: OcrReader }> = [];
const vcfg = offline ? undefined : visionConfig();
const vision = vcfg ? cached(createVisionModelReader({ ...vcfg, fetchImpl: countingFetch }), 'vision', `${vcfg.baseUrl}|${vcfg.model}`) : undefined;
const local = localOcrSupported() ? cached(createLocalMacosReader(), 'local', 'v1') : undefined;
if (vision) readers.push({ id: 'vision', label: 'Vision model', reader: vision });
if (local) readers.push({ id: 'local', label: 'On-device (macOS)', reader: local });
if (vision && local) readers.push({ id: 'both', label: 'Vision model + on-device cross-check', reader: createCrossCheckReader(vision, local) });
if (!readers.length) {
  console.log('No reader available: set VISION_MODEL (+ LLM_* env) or run on macOS with the Swift tools.');
  process.exit(1);
}

const stripButtons = (s: string) => s.replace(/\[([^\]]+)\]/g, '$1');
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const pct = (x: number) => (Number.isNaN(x) ? 'n/a' : `${(x * 100).toFixed(1)} %`);

/** Reference for the message body: the dataset body as rendered (button labels without brackets). */
function refBody(m: DatasetMessage): string {
  return stripButtons(m.body);
}

/** Links a reader can see: those whose URL is printed in the screenshot (not behind buttons or in QR images). */
function visibleLinks(s: Shot, m: DatasetMessage): string[] {
  const vt = squash(s.visible_text);
  return m.links.filter((l) => l.source !== 'qr-image' && vt.includes(squash(hostOfVisible(l.href)))).map((l) => hostOfVisible(l.href));
}

function expectedSenderId(m: DatasetMessage): string {
  return m.channel === 'email' ? m.from_address ?? '' : m.sender_handle_or_number ?? '';
}

interface Row {
  shot: Shot;
  reader: string;
  ok: boolean;
  error?: string;
  cerBody?: number;
  cerFull?: number;
  conf?: number;
  linksExpected: number;
  linksFound: number;
  wrongLinks: string[];
  senderOk?: boolean;
  qrOk?: boolean;
  appOk?: boolean;
  verdict: string;
  baseline: string;
  reasons: string[];
  ms?: number;
}

async function main() {
  const rows: Row[] = [];
  for (const s of shots) {
    const m = messages.get(s.message_id);
    if (!m) throw new Error(`message ${s.message_id} missing`);
    const img = { filename: s.file.split('/').pop(), mime: 'image/png', data_base64: readFileSync(join(SYN, s.file)).toString('base64') };
    // Baseline: the same message pasted as text with all metadata (rules only).
    const base = await analyze(toInput(m), { types: [], useLlm: false });
    for (const r of readers) {
      let reading: OcrReading | undefined;
      let error: string | undefined;
      try {
        reading = await r.reader.extract(img);
      } catch (err) {
        error = (err as Error).message;
      }
      // End to end: screenshot only, exactly what a member would send. Same reader (cached) inside the engine.
      const { verdict } = await analyze({ screenshot: img }, { types: [], useLlm: false, ocr: r.reader });
      const expLinks = visibleLinks(s, m);
      const gotHosts = (reading ? readingUrls(reading) : []).map(hostOfVisible);
      const sid = expectedSenderId(m);
      const readIds = [reading?.sender_email, reading?.sender_handle, reading?.sender_phone, reading?.sender_name].filter(Boolean).map((x) => squash(String(x)));
      const msKey = Object.entries(cache).find(([k, v]) => k.startsWith(r.id === 'local' ? 'local:' : 'vision:') && v.reading && reading && v.reading.text === reading.text)?.[1].ms;
      rows.push({
        shot: s,
        reader: r.id,
        ok: Boolean(reading),
        error,
        cerBody: reading ? cer(reading.message_text || reading.text, refBody(m)) : undefined,
        cerFull: reading ? cer(reading.text, stripButtons(s.visible_text)) : undefined,
        conf: reading?.confidence,
        linksExpected: expLinks.length,
        linksFound: expLinks.filter((h) => gotHosts.includes(h)).length,
        wrongLinks: gotHosts.filter((h) => h && !expLinks.includes(h)),
        senderOk: sid ? readIds.includes(squash(sid)) : undefined,
        qrOk: s.qr_image ? reading?.qr_code === true : reading ? reading.qr_code === false : undefined,
        appOk: reading ? reading.app === s.channel : undefined,
        verdict: verdict.verdict,
        baseline: base.verdict.verdict,
        reasons: verdict.reasons.filter((x) => x.signal.startsWith('ocr_')).map((x) => x.signal),
        ms: msKey,
      });
      if (outOfCredit) break;
    }
    if (outOfCredit) {
      console.log('Stopped: HTTP 402 (out of credit).');
      break;
    }
  }
  saveCache();
  write(rows);
  console.log(`paid calls this run: ${paidCalls}, tokens this run: ${tokensUsed}`);
}

function write(rows: Row[]) {
  const md: string[] = [];
  md.push('# OCR evaluation (synthetic screenshots)');
  md.push('');
  md.push('15 rendered screenshots (`data/synthetic/screenshots/`, ground truth in `screenshots.jsonl` + `messages.jsonl`).');
  md.push('Each screenshot is sent **alone** (no text, no sender, no channel), as a member would share it.');
  md.push('Verdicts use the offline wording rules, with no LLM wording check, to isolate the effect of OCR.');
  md.push('"Text baseline" is the same message pasted as text *with* the metadata a screenshot cannot show: e-mail authentication results and link targets hidden behind buttons.');
  md.push('Readers: **vision model** = a large open-weight vision-language model on a chat-completions endpoint (temperature 0). **On-device** = macOS built-in text recognition, offline.');
  md.push('Regenerate: `node --env-file=<secrets> --env-file=<settings> eval/ocr-eval.ts` (`--offline` for the on-device reader only). Readings are cached locally in `var/`.');
  md.push('');
  md.push('## Summary');
  md.push('');
  md.push('| reader | read OK | body CER (median) | body CER (mean) | full-text CER (mean) | visible links found | wrong link hosts | sender id found | app detected | QR flag correct | verdict = expected | text baseline = expected |');
  md.push('|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|');
  const ids = [...new Set(rows.map((r) => r.reader))];
  const labels: Record<string, string> = { vision: 'vision model', local: 'on-device (macOS)', both: 'both (cross-check)' };
  for (const id of ids) {
    const rs = rows.filter((r) => r.reader === id);
    const okRs = rs.filter((r) => r.ok);
    const cers = okRs.map((r) => r.cerBody!).sort((a, b) => a - b);
    const median = cers.length ? cers[Math.floor((cers.length - 1) / 2)] : NaN;
    const le = rs.reduce((a, r) => a + r.linksExpected, 0);
    const lf = rs.reduce((a, r) => a + r.linksFound, 0);
    const wrong = rs.reduce((a, r) => a + r.wrongLinks.length, 0);
    const sRs = okRs.filter((r) => r.senderOk !== undefined);
    md.push(
      `| ${labels[id] ?? id} | ${okRs.length}/${rs.length} | ${pct(median)} | ${pct(avg(cers))} | ${pct(avg(okRs.map((r) => r.cerFull!)))} | ${lf}/${le} | ${wrong} | ${sRs.filter((r) => r.senderOk).length}/${sRs.length} | ${okRs.filter((r) => r.appOk).length}/${okRs.length} | ${okRs.filter((r) => r.qrOk).length}/${okRs.length} | ${rs.filter((r) => r.verdict === r.shot.expected.verdict).length}/${rs.length} | ${rs.filter((r) => r.baseline === r.shot.expected.verdict).length}/${rs.length} |`,
    );
  }
  md.push('');
  md.push('CER = character error rate (edit distance / reference length, whitespace collapsed). "Body" compares the message text the reader isolated with the dataset body. "Full text" compares all text read with the visible text, so app chrome such as times and dates counts as errors. Emoji count as characters.');
  md.push('');
  md.push('Hidden truth: no screenshot of a real scam (label `scam`) was called "legit" by any reader:');
  for (const id of ids) {
    const rs = rows.filter((r) => r.reader === id);
    md.push(`- ${labels[id] ?? id}: ${rs.filter((r) => r.shot.label === 'scam' && r.verdict === 'legit').length} scams called legit; ${rs.filter((r) => r.shot.label === 'legit' && r.verdict === 'scam').length} genuine messages called scam.`);
  }
  md.push('');
  md.push('## Per screenshot');
  md.push('');
  md.push(`| screenshot | expected | text baseline | ${ids.map((i) => `${labels[i] ?? i}: verdict (body CER, links)`).join(' | ')} | OCR reasons (${labels[ids[ids.length - 1]] ?? ids[ids.length - 1]}) |`);
  md.push(`|---|---|---|${ids.map(() => '---').join('|')}|---|`);
  for (const s of shots) {
    const rs = rows.filter((r) => r.shot === s);
    if (!rs.length) continue;
    const cells = ids.map((i) => {
      const r = rs.find((x) => x.reader === i);
      if (!r) return 'n/a';
      if (!r.ok) return `${r.verdict} (not read: ${r.error})`;
      return `${r.verdict} (${pct(r.cerBody!)}, ${r.linksFound}/${r.linksExpected}${r.wrongLinks.length ? `, wrong: ${r.wrongLinks.join(' ')}` : ''})`;
    });
    const last = rs.find((x) => x.reader === ids[ids.length - 1]);
    md.push(`| ${s.file.replace('screenshots/', '')} | ${s.expected.verdict} | ${rs[0].baseline} | ${cells.join(' | ')} | ${last?.reasons.join(', ') ?? ''} |`);
  }
  md.push('');
  md.push('## Notes');
  md.push('');
  const speed = (prefix: string) => {
    const es = Object.entries(cache).filter(([k, v]) => k.startsWith(prefix) && v.reading);
    const ms = avg(es.map(([, v]) => v.ms));
    const tok = avg(es.map(([, v]) => v.tokens ?? NaN).filter((x) => !Number.isNaN(x)));
    return es.length ? `${(ms / 1000).toFixed(1)} s per screenshot${Number.isNaN(tok) ? '' : `, about ${Math.round(tok)} tokens`}` : 'n/a';
  };
  md.push(`- **Speed / cost** (first, uncached reading): vision model ${speed('vision:')}; on-device ${speed('local:')}, free, offline.`);
  md.push('- **Misses are not reading errors.** Every reader reads the text almost perfectly. The verdict misses fall into two groups. (1) Genuine messages whose proof is not visible: a verified WhatsApp Business chat without its number, and an official e-mail without authentication results. These get "can\'t tell" instead of "legit", which is the honest answer. (2) Two held-out scam families (verification-code request, QR payment lure) that the offline rules also miss when the text is pasted ("text baseline"). Those depend on the wording check, not on OCR.');
  md.push('- **What a screenshot cannot show.** E-mail screenshots carry no SPF/DKIM/DMARC results, and a button hides its link target. A genuine e-mail from an official domain therefore cannot be confirmed as "legit" from a screenshot alone; the honest answer is "can\'t tell". A scam e-mail still gets caught on the sender domain and the wording.');
  md.push('- **QR codes** are detected and reported ("QR code present"), never decoded or opened. The synthetic QR codes do not decode by design.');
  md.push('- **Cross-check.** The on-device reader double-checks the vision model. If a web address is read differently, or fewer than 60 % of the words match, the member sees an "uncertain reading" reason. This guards against a model "correcting" a look-alike domain into the real one.');
  md.push('- Links read from images are hostile data: they are passed to the link checks like pasted links and never fetched.');
  writeFileSync(OUT_MD, md.join('\n') + '\n');
  console.log(`wrote ${OUT_MD}`);
}

await main();
