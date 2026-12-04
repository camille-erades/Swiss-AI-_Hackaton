// Offline screenshot reader using the text recognition built into macOS (Vision framework).
// A tiny Swift CLI (macos-text.swift) is compiled once with swiftc into prototype/var/ocr/
// (gitignored). The image is passed on stdin and never written to disk. No network.
// On other systems, or without the Swift compiler, the reader reports itself as unavailable.
import { spawn, execFile } from 'node:child_process';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Channel, ScreenshotInput } from '../../types.ts';
import { findEmails, findHandles, findPhones, findUrls, guessApp, imageBytes, numberFrom, OcrUnavailable } from './common.ts';
import type { OcrReader, OcrReading } from './common.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const SWIFT_SRC = join(HERE, 'macos-text.swift');
const DEFAULT_BIN_DIR = resolve(HERE, '..', '..', '..', 'var', 'ocr');
/** Only these compiler locations are used, so a missing toolchain never triggers an install dialog. */
const SWIFTC_PATHS = ['/Library/Developer/CommandLineTools/usr/bin/swiftc', '/Applications/Xcode.app/Contents/Developer/Toolchains/XcodeDefault.xctoolchain/usr/bin/swiftc'];

export interface RawLine {
  text: string;
  confidence: number;
  x: number;
  y: number;
  h: number;
}

export function localOcrSupported(): boolean {
  return process.platform === 'darwin' && SWIFTC_PATHS.some((p) => existsSync(p));
}

let building: Promise<string> | undefined;
/** A failed build is remembered for this process, so requests do not retry the compiler each time. */
let buildFailed: OcrUnavailable | undefined;

/** Compile the Swift helper if missing or older than its source. Returns the binary path. */
export function ensureLocalBinary(binDir = DEFAULT_BIN_DIR): Promise<string> {
  const bin = join(binDir, 'macos-text');
  try {
    if (existsSync(bin) && statSync(bin).mtimeMs >= statSync(SWIFT_SRC).mtimeMs) return Promise.resolve(bin);
  } catch {
    /* fall through to a rebuild */
  }
  if (buildFailed) return Promise.reject(buildFailed);
  if (building) return building;
  const swiftc = SWIFTC_PATHS.find((p) => existsSync(p));
  if (process.platform !== 'darwin' || !swiftc) return Promise.reject(new OcrUnavailable('on-device text recognition is only available on macOS with the Swift tools'));
  building = new Promise<string>((ok, fail) => {
    const failed = () => {
      building = undefined;
      buildFailed = new OcrUnavailable('the on-device text recognition helper could not be built on this computer');
      fail(buildFailed);
    };
    try {
      mkdirSync(binDir, { recursive: true });
      execFile(swiftc, ['-O', SWIFT_SRC, '-o', bin], { timeout: 180_000 }, (err) => {
        if (err || !existsSync(bin)) return failed();
        building = undefined;
        ok(bin);
      });
    } catch {
      failed();
    }
  });
  return building;
}

function runBinary(bin: string, buf: Buffer, timeoutMs: number): Promise<{ lines: RawLine[]; qr_code: boolean }> {
  return new Promise((ok, fail) => {
    const child = spawn(bin, [], { stdio: ['pipe', 'pipe', 'pipe'], timeout: timeoutMs });
    const out: Buffer[] = [];
    child.stdout.on('data', (c: Buffer) => out.push(c));
    child.stderr.resume();
    child.on('error', () => fail(new OcrUnavailable('on-device text recognition failed to start')));
    child.on('close', (code) => {
      if (code !== 0) return fail(new OcrUnavailable('on-device text recognition could not read the image'));
      try {
        const o = JSON.parse(Buffer.concat(out).toString('utf8'));
        ok({ lines: Array.isArray(o.lines) ? o.lines : [], qr_code: o.qr_code === true });
      } catch {
        fail(new OcrUnavailable('on-device text recognition returned no result'));
      }
    });
    child.stdin.on('error', () => {});
    child.stdin.end(buf);
  });
}

interface Row {
  text: string;
  y: number;
  h: number;
  conf: number;
  len: number;
}

/** Group recognised lines into visual rows (top to bottom, left to right). */
export function toRows(lines: RawLine[]): Row[] {
  const sorted = [...lines].filter((l) => l.text?.trim()).sort((a, b) => a.y - b.y || a.x - b.x);
  const rows: Array<{ items: RawLine[]; y: number; h: number }> = [];
  for (const l of sorted) {
    const row = rows.find((r) => Math.abs(r.y + r.h / 2 - (l.y + l.h / 2)) < Math.max(r.h, l.h) * 0.5);
    if (row) row.items.push(l);
    else rows.push({ items: [l], y: l.y, h: l.h });
  }
  return rows
    .map((r) => {
      const items = r.items.sort((a, b) => a.x - b.x);
      const len = items.reduce((a, i) => a + i.text.length, 0);
      return { text: items.map((i) => i.text.trim()).join(' '), y: r.y, h: r.h, len, conf: items.reduce((a, i) => a + i.confidence * i.text.length, 0) / Math.max(1, len) };
    })
    .sort((a, b) => a.y - b.y);
}

/** Prefixes of "https://" — a URL split at the very start ("h" / "ttps://…"). */
function isSchemePrefix(tok: string): boolean {
  return tok.length > 0 && 'https://'.startsWith(tok.toLowerCase()) && tok.length < 8;
}

/**
 * Chat bubbles wrap long URLs over two lines ("https://t.l" / "y/QMLG2D", "h" / "ttps://…").
 * Re-join such splits so the link is read as one address.
 */
export function joinWrappedUrls(lines: string[]): string[] {
  const out = [...lines];
  for (let i = 0; i < out.length - 1; i++) {
    const last = out[i].split(/\s+/).pop() ?? '';
    const next = out[i + 1].trimStart();
    const first = next.split(/\s+/)[0] ?? '';
    if (!first) continue;
    const brokenScheme = isSchemePrefix(last) && /^(ttps?:|tps?:|ps?:|s?:\/\/|\/\/|:\/\/)/i.test(first) && `${last}${first}`.toLowerCase().startsWith('http');
    const brokenHost = /^(https?:\/\/|www\.)[^/\s]+$/i.test(last) && /^[a-z0-9.-]*\/[^\s]*$/i.test(first);
    if (brokenScheme || brokenHost) {
      out[i] = out[i].slice(0, out[i].length - last.length) + last + first;
      out[i + 1] = next.slice(first.length).trimStart();
      if (!out[i + 1]) {
        out.splice(i + 1, 1);
        i--;
      }
    }
  }
  return out;
}

const CHROME = [
  /^<$/,
  /^[A-Z]{1,2}$/, // avatar initials (3-letter sender ids such as "TCS" are kept)
  /^\d{4}-\d{2}-\d{2}$/,
  /^\d{1,2}[:.]\d{2}( ?[ap]m)?$/i,
  /^(message|nachricht|messaggio)\s*…?\.{0,3}$/i,
  /^(text message|imessage|sms|inbox|instagram)$/i,
  /^business account\b/i,
  /^@\S+\s*[•·]\s*instagram$/i,
  /not in your contacts/i,
  /\b(followers|abonnés|follower)\b/i,
  /^to me\b/i,
  /^(today|yesterday|heute|gestern|aujourd'hui|hier|oggi|ieri)$/i,
];

function isChrome(t: string): boolean {
  return CHROME.some((re) => re.test(t.trim()));
}

/** Build an OcrReading from raw recognised lines (exported for tests). */
export function readingFromLines(lines: RawLine[], qr_code: boolean): OcrReading {
  const rawRows = toRows(lines);
  // Re-join wrapped URLs within the rows (the joined row keeps the first row's position).
  const rows: Row[] = [];
  for (let i = 0; i < rawRows.length; i++) {
    const pair = i + 1 < rawRows.length ? joinWrappedUrls([rawRows[i].text, rawRows[i + 1].text]) : [rawRows[i].text];
    if (pair.length === 1 && i + 1 < rawRows.length) {
      rows.push({ ...rawRows[i], text: pair[0], len: pair[0].length });
      i++;
    } else if (pair[0] !== rawRows[i].text) {
      rows.push({ ...rawRows[i], text: pair[0] });
      rawRows[i + 1] = { ...rawRows[i + 1], text: pair[1] };
    } else rows.push(rawRows[i]);
  }
  const text = rows.map((r) => r.text).join('\n');
  if (!text.trim()) throw new OcrUnavailable('no text was found in the screenshot');
  const totalLen = rows.reduce((a, r) => a + r.len, 0);
  const confidence = Math.round((rows.reduce((a, r) => a + r.conf * r.len, 0) / Math.max(1, totalLen)) * 100) / 100;
  const app: Channel | undefined = guessApp(text);
  const emails = findEmails(text);

  let sender_name: string | undefined;
  let sender_email: string | undefined;
  let subject: string | undefined;
  let bodyStart = 0;
  let sender_id: string | undefined;
  const senderRow = emails.length ? rows.findIndex((r) => r.text.toLowerCase().includes(emails[0])) : -1;
  if (app === 'email' && senderRow >= 0) {
    sender_email = emails[0];
    sender_name = rows[senderRow].text.slice(0, rows[senderRow].text.toLowerCase().indexOf(emails[0])).replace(/[<"\s]+$/, '').replace(/^from:\s*/i, '').trim() || undefined;
    const above = rows.slice(0, senderRow).filter((r) => !isChrome(r.text));
    if (above.length) subject = above.sort((a, b) => b.h - a.h)[0].text;
    bodyStart = senderRow + 1;
    while (bodyStart < rows.length && (isChrome(rows[bodyStart].text) || /^to me\b|^an mich\b|^à moi\b|^\d{4}-\d{2}-\d{2}/i.test(rows[bodyStart].text))) bodyStart++;
  } else {
    // Chat apps: the header is the top band of the screen.
    const header = rows.filter((r) => r.y < 0.075 && !isChrome(r.text));
    const nameRow = header.filter((r) => !/^@/.test(r.text) && !/^(\+|00)\d/.test(r.text)).sort((a, b) => b.len - a.len)[0];
    sender_name = nameRow?.text;
    if (app === 'sms' && sender_name && !findPhones(sender_name).length) sender_id = sender_name;
    bodyStart = rows.findIndex((r) => r.y >= 0.075);
    if (bodyStart < 0) bodyStart = rows.length;
  }
  // Avatar initials often land on the same row as the name ("TC Touring Club Schweiz").
  if (sender_name) sender_name = sender_name.replace(/^[<‹]\s*/, '').replace(/^[A-Z]{1,2}\s+(?=\S)/, '').trim() || undefined;
  const bodyRows = rows.slice(bodyStart).filter((r) => !isChrome(r.text) && r.text !== sender_name && !/^@\S+( · \S+)?$/.test(r.text));
  const message_text = bodyRows.map((r) => r.text).join('\n').trim() || undefined;

  const handles = findHandles(text);
  const phones = findPhones(text);
  const headerText = rows.slice(0, Math.max(1, bodyStart)).map((r) => r.text).join('\n');
  const followers = text.match(/(\d[\d’',.]*\s*[km]?)\s*(?:followers|abonnés|follower)/i)?.[1];
  const posts = text.match(/(\d[\d’',.]*\s*[km]?)\s*(?:posts|beiträge|publications|post)\b/i)?.[1];
  const reading: OcrReading = {
    text,
    message_text,
    subject,
    confidence,
    engine: 'on-device',
    app,
    sender_name,
    sender_email,
    sender_handle: findHandles(headerText)[0] ?? (app === 'instagram' ? handles[0] : sender_id),
    sender_phone: findPhones(headerText)[0] ?? (app === 'whatsapp' || app === 'sms' ? phones[0] : undefined),
    urls: findUrls(text),
    handles,
    phones,
    emails,
    qr_code,
  };
  const business = /business account|compte professionnel|unternehmenskonto/i.test(text);
  const meta = {
    followers: numberFrom(followers),
    posts: numberFrom(posts),
    business_account: business || undefined,
    verified: business && /business account\s*[•·]\s*verified|verifiziert|vérifié/i.test(text) ? true : undefined,
  };
  if (Object.values(meta).some((v) => v !== undefined)) reading.sender_meta = meta;
  return reading;
}

export interface LocalReaderOptions {
  binDir?: string;
  timeoutMs?: number;
}

export function createLocalMacosReader(opts: LocalReaderOptions = {}): OcrReader {
  return {
    name: 'on-device',
    async extract(img: ScreenshotInput): Promise<OcrReading> {
      const { buf } = imageBytes(img);
      const bin = await ensureLocalBinary(opts.binDir);
      const { lines, qr_code } = await runBinary(bin, buf, opts.timeoutMs ?? 20_000);
      return readingFromLines(lines, qr_code);
    },
  };
}
