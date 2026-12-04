// Renders the Call Guard demo calls (data/calls/*.json) and the whisper clips (data/calls/whispers.json) into
// public/calls/: one mono MP3 per call, one per whisper class and language, and the timeline JSON the member page
// replays (DESIGN contract: id, lang, variant, audio, duration_ms, turns with measured start_ms/end_ms,
// whisper_slots, whispers, expect). Whispers are separate clips; the call audio leaves a silent slot for them.
// With --listen it also writes public/calls/listen/<id>.mp3: the call with its slot whispers mixed in, for people
// who only want to hear the scene.
//
//   node scripts/voice-call.ts --engine say --cast <cast.json>                 (local macOS voices, free)
//   node --env-file=<file outside the repo> scripts/voice-call.ts --engine tts --cast <cast.json outside the repo> \
//        --base-url <speech API base> --key-env <NAME> --model <model> [--dry-run] [--max-credits 1.0]
//
// Options: --script <file> (repeatable; default all data/calls/*.json except whispers.json)  --out-dir public/calls
//          --cache-dir var/tts-cache  --whisper-langs de,fr,it,en  --credits-per-1k 0.19  --listen  --no-whispers
//
// Cast file (kept outside the repo):
//   { "roles": { "guard": {"voice": "...", "speed": 0.95, "rate": 175}, "caller": {...}, "member": {...} },
//     "lang":  { "fr": { "caller": {...}, "member": {...} } },        per-language overrides (optional)
//     "takes": { "fake-police.de.stage:4": 2, "whisper:handover.de": 2 } }  bump to force a retake (optional)
// "speed" is sent to the speech endpoint; "rate" (words per minute) is used by `say`; "tempo" is a local,
// pitch-preserving speed-up applied after synthesis (for endpoints that ignore "speed").
// The endpoint receives { model, voice, input, response_format: "wav", speed } at <base-url>/audio/speech.
// Every answer is cached by request content, so reruns and retakes only pay for changed lines. HTTP 402 stops the run.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

export const SAMPLE_RATE = 24000;
const PROTOTYPE = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const msToSamples = (ms: number) => Math.round((ms * SAMPLE_RATE) / 1000);
export const samplesToMs = (n: number) => Math.round((n * 1000) / SAMPLE_RATE);

export type Speaker = 'system' | 'guard' | 'caller' | 'member';
export type ScriptTurn = {
  i: number; speaker: Speaker; kind: string; text?: string; gloss_en?: string; audience?: string;
  ms?: number; gap_before_ms?: number; cut?: boolean;
  /** With `cut`: how much of the end of the spoken clip is dropped (default 220 ms). */
  cut_ms?: number;
  /** What the voice says when it differs from the transcript text (e.g. "117" read digit by digit). */
  spoken?: string;
};
export type CallScript = {
  id: string; lang: string; variant: string; max_duration_ms?: number;
  /** Scales every turn's gap_before_ms (tighter turn-taking for the stage cuts). */
  gap_scale?: number;
  caller: { number: string; claimed: string };
  turns: ScriptTurn[];
  whisper_slots: { after_turn: number; class: string; gap_ms: number }[];
  end?: 'hangup' | 'line-cut';
  expect: { after_turn: number; level: number }[];
};
type Role = { voice: string; speed?: number; rate?: number; tempo?: number };
type Cast = { roles: Record<string, Role>; lang?: Record<string, Record<string, Role>>; takes?: Record<string, number> };

// ---------------------------------------------------------------------------------------------------------------
// Pure mixing maths (tested in test/call-timeline.test.ts)

/** Places clips one after another: each starts `gaps[k]` ms after the previous one ends (or after 0 for k = 0). */
export function layout(clipMs: number[], gaps: number[]): { start: number; end: number }[] {
  const out: { start: number; end: number }[] = [];
  let cursor = 0;
  clipMs.forEach((len, k) => {
    const start = cursor + Math.max(0, gaps[k] ?? 0);
    out.push({ start, end: start + len });
    cursor = start + len;
  });
  return out;
}

/** Adds `src` into `dst` at sample offset `at`, growing the buffer when needed; clips to 16 bit. */
export function mixInto(dst: Int16Array, src: Int16Array, at: number): Int16Array {
  let out = dst;
  if (at + src.length > dst.length) {
    out = new Int16Array(at + src.length);
    out.set(dst);
  }
  for (let k = 0; k < src.length; k++) {
    const v = out[at + k] + src[k];
    out[at + k] = v > 32767 ? 32767 : v < -32768 ? -32768 : v;
  }
  return out;
}

/** Scales a clip to a target RMS (dBFS), never letting the peak exceed -1 dBFS. */
export function normalise(pcm: Int16Array, targetDb = -20): Int16Array {
  let sum = 0, peak = 1;
  for (const s of pcm) { sum += s * s; peak = Math.max(peak, Math.abs(s)); }
  const rms = Math.sqrt(sum / Math.max(1, pcm.length)) || 1;
  const gain = Math.min((32768 * 10 ** (targetDb / 20)) / rms, (32768 * 10 ** (-1 / 20)) / peak);
  return Int16Array.from(pcm, (s) => Math.max(-32768, Math.min(32767, Math.round(s * gain))));
}

/** Removes leading and trailing silence (10 ms frames under ~-53 dBFS), keeping a short margin. */
export function trimSilence(pcm: Int16Array, threshold = 70): Int16Array {
  const frame = msToSamples(10);
  let first = -1, last = 0;
  for (let s = 0; s < pcm.length; s += frame) {
    const g = pcm.subarray(s, s + frame);
    let e = 0;
    for (const v of g) e += v * v;
    if (e / g.length >= threshold * threshold) { if (first < 0) first = s; last = s + g.length; }
  }
  if (first < 0) throw Error('clip is silent');
  return pcm.slice(Math.max(0, first - msToSamples(30)), Math.min(pcm.length, last + msToSamples(60)));
}

/** Shortens every pause inside a clip (10 ms frames under the threshold) to at most `maxMs`. */
export function compressPauses(pcm: Int16Array, maxMs = 280, threshold = 120): Int16Array {
  const frame = msToSamples(10), keep = Math.max(1, Math.round(maxMs / 10));
  const parts: Int16Array[] = [];
  let run = 0;
  for (let s = 0; s < pcm.length; s += frame) {
    const g = pcm.subarray(s, s + frame);
    let e = 0;
    for (const v of g) e += v * v;
    const quiet = e / g.length < threshold * threshold;
    run = quiet ? run + 1 : 0;
    if (!quiet || run <= keep) parts.push(g);
  }
  return concat(parts);
}

function tone(freqs: number[], ms: number, db: number, fadeMs = 15): Int16Array {
  const n = msToSamples(ms), fade = msToSamples(fadeMs), amp = 32768 * 10 ** (db / 20);
  return Int16Array.from({ length: n }, (_, k) => {
    const env = Math.min(1, k / fade, (n - k) / fade);
    return Math.round(amp * env * freqs.reduce((a, f) => a + Math.sin((2 * Math.PI * f * k) / SAMPLE_RATE), 0) / freqs.length);
  });
}
const silence = (ms: number) => new Int16Array(msToSamples(ms));
function concat(parts: Int16Array[]): Int16Array {
  const out = new Int16Array(parts.reduce((a, p) => a + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
/** Swiss ringback: 425 Hz, 1 s on. */
export const ringTone = (ms: number) => concat([tone([425], Math.min(ms, 1000), -20, 20), silence(Math.max(0, ms - 1000))]);
/** Two soft notes before every whisper. */
export const chime = () => {
  const n = (f: number, ms: number) => {
    const t = tone([f, f * 2], ms, -16, 8);
    return Int16Array.from(t, (v, k) => Math.round(v * Math.exp((-4 * k) / t.length)));
  };
  return concat([n(880, 160), n(1318.5, 280), silence(100)]);
};
function click(): Int16Array {
  const t = silence(25);
  for (let k = 0; k < t.length; k++) t[k] = Math.round(9000 * Math.exp(-k / 40) * (k % 2 ? 1 : -1));
  return t;
}
/** Hang-up click followed by the Swiss busy tone (425 Hz, 0.5 s on / 0.5 s off). */
export const lineEnd = (busy: boolean) =>
  busy ? concat([click(), silence(120), tone([425], 350, -24), silence(300), tone([425], 350, -24), silence(80)]) : concat([click(), silence(300)]);

/** Light line hiss for the caller's phone leg (deterministic). */
function addHiss(pcm: Int16Array, db = -52, seed = 7): Int16Array {
  let x = seed;
  const amp = 32768 * 10 ** (db / 20);
  return Int16Array.from(pcm, (v) => {
    x = (x * 1103515245 + 12345) & 0x7fffffff;
    return Math.max(-32768, Math.min(32767, v + Math.round(((x / 0x7fffffff) * 2 - 1) * amp)));
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Audio I/O through ffmpeg

function ffmpeg(args: string[], input?: Buffer): Buffer {
  return execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-nostdin', ...args], { input, maxBuffer: 256 * 1024 ** 2 });
}
const toPcm = (buf: Buffer) => new Int16Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
const pcmBuf = (pcm: Int16Array) => Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength);
const PCM_OUT = ['-ac', '1', '-ar', String(SAMPLE_RATE), '-f', 's16le', 'pipe:1'];
const PCM_IN = ['-f', 's16le', '-ac', '1', '-ar', String(SAMPLE_RATE), '-i', 'pipe:0'];

/** Caller voice through a telephone band (300–3400 Hz) with a little compression. */
export const PHONE_FILTER = 'highpass=f=300,highpass=f=300,lowpass=f=3400,lowpass=f=3400,acompressor=threshold=-18dB:ratio=3:attack=5:release=80';

function decodeFile(path: string): Int16Array {
  return toPcm(ffmpeg(['-i', path, ...PCM_OUT]));
}
function filterPcm(pcm: Int16Array, filter: string): Int16Array {
  return toPcm(ffmpeg([...PCM_IN, '-af', filter, ...PCM_OUT], pcmBuf(pcm)));
}
function encodeMp3(pcm: Int16Array, path: string, kbps = 48) {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = path + '.' + process.pid + '.tmp.mp3';
  ffmpeg([...PCM_IN, '-c:a', 'libmp3lame', '-b:a', kbps + 'k', '-map_metadata', '-1', '-id3v2_version', '0', '-write_xing', '1', '-y', tmp], pcmBuf(pcm));
  renameSync(tmp, path);
}

// ---------------------------------------------------------------------------------------------------------------
// Speech engines

type Opts = {
  engine: 'say' | 'tts'; cast: Cast; cacheDir: string; dryRun: boolean; baseUrl?: string; model?: string; key?: string;
  maxCredits: number; creditsPer1k: number;
};
type Job = { label: string; lang: string; role: string; text: string; take: number };

function roleFor(cast: Cast, role: string, lang: string): Role {
  const r = cast.lang?.[lang]?.[role] ?? cast.roles[role];
  if (!r?.voice) throw Error(`cast has no voice for role ${role} (${lang})`);
  return r;
}
function requestFor(o: Opts, job: Job) {
  const r = roleFor(o.cast, job.role, job.lang);
  if (o.engine === 'say') return { engine: 'say', voice: r.voice, rate: r.rate ?? 175, input: job.text, take: job.take };
  return { model: o.model, voice: r.voice, input: job.text, response_format: 'wav', speed: r.speed ?? 1 };
}
function cachePath(o: Opts, job: Job) {
  const body = JSON.stringify({ ...requestFor(o, job), take: job.take });
  return join(o.cacheDir, createHash('sha256').update(body).digest('hex') + (o.engine === 'say' ? '.aiff' : '.wav'));
}

let spent = 0;
async function synthesize(o: Opts, job: Job): Promise<string> {
  const path = cachePath(o, job);
  if (existsSync(path)) return path;
  mkdirSync(o.cacheDir, { recursive: true });
  const tmp = path + '.' + process.pid + '.tmp';
  if (o.engine === 'say') {
    const r = requestFor(o, job) as { voice: string; rate: number; input: string };
    execFileSync('say', ['-v', r.voice, '-r', String(r.rate), '-o', tmp + '.aiff', r.input]);
    renameSync(tmp + '.aiff', path);
    return path;
  }
  if (!o.key || !o.baseUrl || !o.model) throw Error('--engine tts needs --base-url, --model and a key in the --key-env variable');
  const body = JSON.stringify(requestFor(o, job));
  for (let attempt = 0; attempt < 5; attempt++) {
    let res: Response;
    try {
      res = await fetch(o.baseUrl.replace(/\/$/, '') + '/audio/speech', {
        method: 'POST', headers: { Authorization: 'Bearer ' + o.key, 'Content-Type': 'application/json' }, body,
        signal: AbortSignal.timeout(120_000), redirect: 'error',
      });
    } catch {
      if (attempt < 3) { await new Promise((r) => setTimeout(r, 1500 * (attempt + 1))); continue; }
      throw Error(`speech request failed (transport) for ${job.label}`);
    }
    if (res.status === 402) { await res.body?.cancel(); throw Object.assign(Error(`HTTP 402 at ${job.label}: credit exhausted, stopping`), { stop402: true }); }
    if (!res.ok) {
      await res.body?.cancel();
      if ((res.status === 429 || res.status >= 500) && attempt < 4) { await new Promise((r) => setTimeout(r, 2000 * 2 ** attempt)); continue; }
      throw Error(`speech endpoint returned HTTP ${res.status} for ${job.label}`);
    }
    const audio = Buffer.from(await res.arrayBuffer());
    if (audio.length < 44 || audio.toString('ascii', 0, 4) !== 'RIFF') throw Error(`speech endpoint returned a non-WAV body for ${job.label}`);
    writeFileSync(tmp, audio);
    renameSync(tmp, path);
    spent += ([...job.text].length * o.creditsPer1k) / 1000;
    console.log(`  rendered ${job.label} (${[...job.text].length} chars)`);
    return path;
  }
  throw Error(`speech retries exhausted for ${job.label}`);
}

/** Loads one spoken line as processed PCM: trimmed, role filter, loudness. */
async function line(o: Opts, job: Job, tempo = 1, cutMs = 0): Promise<Int16Array> {
  let pcm = compressPauses(trimSilence(decodeFile(await synthesize(o, job))), 200);
  const filters: string[] = [];
  // Per-role "tempo" from the cast (pitch-preserving, applied locally) times the fit-to-slot tempo.
  const total = tempo * (roleFor(o.cast, job.role, job.lang).tempo ?? 1);
  if (Math.abs(total - 1) > 0.001) filters.push(`atempo=${total.toFixed(4)}`);
  if (job.role === 'caller') filters.push(PHONE_FILTER);
  if (filters.length) pcm = filterPcm(pcm, filters.join(','));
  pcm = normalise(pcm, job.role === 'caller' ? -19 : job.role === 'member' ? -21 : -20);
  if (job.role === 'caller') pcm = addHiss(pcm);
  if (cutMs > 0) pcm = pcm.slice(0, Math.max(0, pcm.length - msToSamples(cutMs))); // the line drops mid-word
  return pcm;
}

// ---------------------------------------------------------------------------------------------------------------

type Whispers = { classes: Record<string, Record<string, string>>; spoken_overrides?: Record<string, [string, string][]> };
const spoken = (w: Whispers, lang: string, text: string) =>
  (w.spoken_overrides?.[lang] ?? []).reduce((t, [a, b]) => t.split(a).join(b), text);

async function renderWhispers(o: Opts, w: Whispers, langs: string[], outDir: string) {
  const out: Record<string, Record<string, { audio: string; duration_ms: number; pcm: Int16Array }>> = {};
  for (const [cls, byLang] of Object.entries(w.classes)) {
    for (const lang of langs) {
      if (!byLang[lang]) continue;
      // An optional "whisper" role (same voice, usually a little brisker) falls back to the guard role.
      const role = o.cast.lang?.[lang]?.whisper || o.cast.roles.whisper ? 'whisper' : 'guard';
      const job: Job = { label: `whisper:${cls}.${lang}`, lang, role, text: spoken(w, lang, byLang[lang]), take: o.cast.takes?.[`whisper:${cls}.${lang}`] ?? 0 };
      if (o.dryRun) { await account(o, job); continue; }
      const pcm = concat([chime(), await line(o, job), silence(120)]);
      const rel = `calls/whisper/${cls}.${lang}.mp3`;
      encodeMp3(pcm, join(outDir, 'whisper', `${cls}.${lang}.mp3`));
      (out[lang] ??= {})[cls] = { audio: rel, duration_ms: samplesToMs(pcm.length), pcm };
    }
  }
  return out;
}

const pending = new Map<string, number>();
async function account(o: Opts, job: Job) {
  if (o.engine !== 'tts' || existsSync(cachePath(o, job))) return;
  pending.set(cachePath(o, job), [...job.text].length);
}

async function renderCall(o: Opts, s: CallScript, whispers: Awaited<ReturnType<typeof renderWhispers>>, outDir: string, listen: boolean) {
  const jobFor = (t: ScriptTurn): Job => ({ label: `${s.id}:${t.i}`, lang: s.lang, role: t.speaker, text: (t.spoken ?? t.text!).replace(/\s*—\s*$/, ''), take: o.cast.takes?.[`${s.id}:${t.i}`] ?? 0 });
  if (o.dryRun) { for (const t of s.turns) if (t.text) await account(o, jobFor(t)); return; }
  const slotAfter = new Map(s.whisper_slots.map((w) => [w.after_turn, w]));
  const wh = whispers[s.lang] ?? {};
  const slotGap = (after: number) => {
    const w = slotAfter.get(after);
    if (!w) return 0;
    return Math.max(w.gap_ms, (wh[w.class]?.duration_ms ?? 0) + 200);
  };
  // Fit-to-slot tempo: the caller takes the full factor, the member half of it (she stays unhurried), the guard none.
  const roleTempo = (speaker: string, f: number) => (speaker === 'caller' ? f : speaker === 'member' ? 1 + (f - 1) / 2 : 1);
  const build = async (f: number) => {
    const clips: Int16Array[] = [];
    for (const t of s.turns) clips.push(t.kind === 'ring' ? ringTone(t.ms ?? 1000) : await line(o, jobFor(t), roleTempo(t.speaker, f), t.cut ? t.cut_ms ?? 220 : 0));
    const gaps = s.turns.map((t, k) => Math.round((t.gap_before_ms ?? 0) * (s.gap_scale ?? 1)) + (k > 0 ? slotGap(s.turns[k - 1].i) : 0));
    return { clips, gaps };
  };
  let tempo = 1;
  let { clips, gaps } = await build(1);
  const ends = samplesToMs(lineEnd(s.end === 'line-cut').length);
  const total = (c: Int16Array[], g: number[]) => layout(c.map((p) => samplesToMs(p.length)), g).at(-1)!.end + ends;
  if (s.max_duration_ms && total(clips, gaps) > s.max_duration_ms) {
    // atempo scales a clip's length by exactly 1/tempo, so the factor is solved on the measured lengths, then applied once.
    const base = clips.map((p) => samplesToMs(p.length));
    const predicted = (f: number) => layout(base.map((ms, k) => ms / roleTempo(s.turns[k].speaker, f)), gaps).at(-1)!.end + ends;
    let lo = 1, hi = 1.3;
    for (let n = 0; n < 30; n++) { const mid = (lo + hi) / 2; if (predicted(mid) > s.max_duration_ms - 100) lo = mid; else hi = mid; }
    tempo = hi;
    ({ clips, gaps } = await build(tempo));
  }
  const spans = layout(clips.map((p) => samplesToMs(p.length)), gaps);
  let all = new Int16Array(0);
  clips.forEach((c, k) => { all = mixInto(all, c, msToSamples(spans[k].start)); });
  all = concat([all, lineEnd(s.end === 'line-cut')]);
  encodeMp3(all, join(outDir, `${s.id}.mp3`));
  const turns = s.turns.map((t, k) => ({
    i: t.i, speaker: t.speaker, kind: t.kind, ...(t.audience ? { audience: t.audience } : {}),
    start_ms: spans[k].start, end_ms: spans[k].end, text: t.text ?? '', ...(t.gloss_en ? { gloss_en: t.gloss_en } : {}),
  }));
  const whisperSlots = s.whisper_slots.map((w) => {
    const k = s.turns.findIndex((t) => t.i === w.after_turn);
    const start = spans[k].end + 150;
    return { after_turn: w.after_turn, class: w.class, start_ms: start, max_ms: spans[k + 1] ? spans[k + 1].start - start : slotGap(w.after_turn) };
  });
  const pick = (lang: string) => Object.fromEntries(Object.entries(whispers[lang] ?? {}).map(([c, v]) => [c, { audio: v.audio, duration_ms: v.duration_ms }]));
  const timeline = {
    id: s.id, lang: s.lang, variant: s.variant, audio: `calls/${s.id}.mp3`, duration_ms: samplesToMs(all.length),
    transcript_source: 'script', voices: o.engine === 'say' ? 'synthetic (local fallback voices)' : 'synthetic (cloud voices)',
    caller: s.caller, turns, whisper_slots: whisperSlots, whispers: pick(s.lang),
    whispers_by_lang: Object.fromEntries(Object.keys(whispers).map((l) => [l, pick(l)])),
    expect: s.expect,
  };
  writeFileSync(join(outDir, `${s.id}.timeline.json`), JSON.stringify(timeline, null, 2) + '\n');
  if (listen) {
    let mix = all;
    for (const w of whisperSlots) {
      const clip = wh[w.class]?.pcm;
      if (clip) mix = mixInto(mix, clip, msToSamples(w.start_ms));
    }
    encodeMp3(mix, join(outDir, 'listen', `${s.id}.mp3`), 64);
  }
  console.log(`${s.id}: ${(samplesToMs(all.length) / 1000).toFixed(1)} s${tempo !== 1 ? `, tempo ${tempo.toFixed(3)}` : ''}`);
}

async function main() {
  const { values } = parseArgs({ options: {
    script: { type: 'string', multiple: true }, 'out-dir': { type: 'string', default: join(PROTOTYPE, 'public', 'calls') },
    engine: { type: 'string', default: 'say' }, 'base-url': { type: 'string' }, 'key-env': { type: 'string' }, model: { type: 'string' },
    cast: { type: 'string' }, 'cache-dir': { type: 'string', default: join(PROTOTYPE, 'var', 'tts-cache') },
    'max-credits': { type: 'string', default: '1.0' }, 'credits-per-1k': { type: 'string', default: '0.19' },
    'dry-run': { type: 'boolean', default: false }, 'whisper-langs': { type: 'string', default: 'de,fr,it,en' },
    listen: { type: 'boolean', default: false }, 'no-whispers': { type: 'boolean', default: false },
  } });
  const engine = values.engine as 'say' | 'tts';
  if (engine !== 'say' && engine !== 'tts') throw Error('--engine must be say or tts');
  if (!values.cast) throw Error('--cast <file> is required (keep it outside the repo)');
  const cast = JSON.parse(readFileSync(values.cast, 'utf8')) as Cast;
  let key: string | undefined;
  if (values['key-env']) { key = process.env[values['key-env']]; delete process.env[values['key-env']]; }
  const o: Opts = {
    engine, cast, key, baseUrl: values['base-url'], model: values.model, dryRun: values['dry-run']!,
    cacheDir: resolve(values['cache-dir']!), maxCredits: Number(values['max-credits']), creditsPer1k: Number(values['credits-per-1k']),
  };
  const dataDir = join(PROTOTYPE, 'data', 'calls');
  const scriptFiles = values.script?.length ? values.script : readdirSync(dataDir).filter((f) => f.endsWith('.json') && f !== 'whispers.json').map((f) => join(dataDir, f));
  const scripts = scriptFiles.map((f) => JSON.parse(readFileSync(f, 'utf8')) as CallScript);
  const w = JSON.parse(readFileSync(join(dataDir, 'whispers.json'), 'utf8')) as Whispers;
  const langs = values['no-whispers'] ? [...new Set(scripts.map((s) => s.lang))] : values['whisper-langs']!.split(',');
  const outDir = resolve(values['out-dir']!);
  mkdirSync(outDir, { recursive: true });

  // Cost gate first: count uncached characters for the whole run.
  const dry = { ...o, dryRun: true };
  await renderWhispers(dry, w, langs, outDir);
  for (const s of scripts) await renderCall(dry, s, {}, outDir, false);
  const chars = [...pending.values()].reduce((a, b) => a + b, 0);
  const cost = (chars * o.creditsPer1k) / 1000;
  console.log(`uncached: ${pending.size} lines, ${chars} characters, about ${cost.toFixed(3)} credits (${engine})`);
  if (o.dryRun) return;
  if (engine === 'tts' && cost > o.maxCredits) throw Error(`estimated ${cost.toFixed(3)} credits exceeds --max-credits ${o.maxCredits}; nothing sent`);

  const whispers = await renderWhispers(o, w, langs, outDir);
  for (const s of scripts) await renderCall(o, s, whispers, outDir, values.listen!);
  if (engine === 'tts') console.log(`spent about ${spent.toFixed(3)} credits on ${basename(o.cacheDir)}`);
}

if (import.meta.main) {
  main().catch((e: unknown) => {
    // Never print response bodies, headers or the environment.
    console.error(e instanceof Error ? e.message : 'voice render failed');
    process.exitCode = (e as { stop402?: boolean })?.stop402 ? 42 : 1;
  });
}
