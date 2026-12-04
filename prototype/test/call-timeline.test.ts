import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { compressPauses, layout, mixInto, normalise, trimSilence, samplesToMs, SAMPLE_RATE } from '../scripts/voice-call.ts';
import { startTestServer } from './helpers.ts';

const ROOT = join(import.meta.dirname, '..');
const CALLS = join(ROOT, 'public', 'calls');
const DATA = join(ROOT, 'data', 'calls');
const timelines = readdirSync(CALLS).filter((f) => f.endsWith('.timeline.json') && f !== 'dev-fixture.timeline.json');

test('the demo calls have timelines', () => {
  for (const id of ['fake-police.en.stage', 'fake-police.en.full', 'fake-police.de.stage', 'fake-police.fr.stage']) {
    assert.ok(timelines.includes(`${id}.timeline.json`), id);
  }
});

for (const file of timelines) {
  test(`timeline ${file} follows the contract`, () => {
    const t = JSON.parse(readFileSync(join(CALLS, file), 'utf8'));
    for (const k of ['id', 'lang', 'variant', 'audio', 'duration_ms', 'transcript_source', 'caller', 'turns', 'whisper_slots', 'whispers', 'expect']) {
      assert.ok(k in t, `missing ${k}`);
    }
    assert.equal(file, `${t.id}.timeline.json`);
    assert.equal(t.transcript_source, 'script');
    assert.match(t.caller.number, /^\+41 (58|79) 000 00 \d\d$/);
    assert.ok(existsSync(join(ROOT, 'public', t.audio)), t.audio);
    assert.ok(statSync(join(ROOT, 'public', t.audio)).size < 1.5 * 1024 * 1024, 'call audio under 1.5 MB');
    let lastI = -1, lastEnd = 0;
    for (const turn of t.turns) {
      assert.ok(['system', 'guard', 'caller', 'member'].includes(turn.speaker), turn.speaker);
      assert.ok(turn.i > lastI, 'turn numbers increase');
      assert.ok(turn.start_ms >= lastEnd && turn.end_ms > turn.start_ms, `times increase at turn ${turn.i}`);
      if (turn.speaker === 'caller') assert.ok(turn.text.trim().length > 0, 'caller turns have text');
      lastI = turn.i; lastEnd = turn.end_ms;
    }
    assert.ok(t.duration_ms >= lastEnd);
    const ids = new Set(t.turns.map((x: { i: number }) => x.i));
    for (const s of t.whisper_slots) {
      assert.ok(ids.has(s.after_turn), `slot after missing turn ${s.after_turn}`);
      const after = t.turns.find((x: { i: number }) => x.i === s.after_turn);
      const next = t.turns.find((x: { i: number }) => x.i > s.after_turn);
      assert.ok(s.start_ms >= after.end_ms && (!next || s.start_ms + s.max_ms <= next.start_ms));
      assert.ok(['pressure', 'handover', 'alarm'].includes(s.class));
      assert.ok(t.whispers[s.class].duration_ms <= s.max_ms, 'the whisper fits its slot');
    }
    for (const cls of ['pressure', 'handover', 'alarm']) {
      assert.ok(existsSync(join(ROOT, 'public', t.whispers[cls].audio)), t.whispers[cls].audio);
    }
    for (const e of t.expect) assert.ok(ids.has(e.after_turn) && [0, 1, 2, 3].includes(e.level));
    if (t.variant === 'stage') assert.ok(t.duration_ms <= 48000, `stage cut is ${t.duration_ms} ms (at most 48 s)`);
    // Generic metadata only.
    assert.deepEqual(Object.keys(t).filter((k) => /model|provider|engine/i.test(k)), []);
  });
}

test('timelines carry the script text verbatim', () => {
  for (const f of readdirSync(DATA).filter((x) => x.startsWith('fake-police.'))) {
    const s = JSON.parse(readFileSync(join(DATA, f), 'utf8'));
    const t = JSON.parse(readFileSync(join(CALLS, `${s.id}.timeline.json`), 'utf8'));
    assert.deepEqual(t.turns.map((x: { text: string }) => x.text), s.turns.map((x: { text?: string }) => x.text ?? ''));
    assert.deepEqual(t.expect, s.expect);
  }
});

test('all 12 whisper clips exist', () => {
  for (const cls of ['pressure', 'handover', 'alarm']) for (const l of ['de', 'fr', 'it', 'en']) {
    assert.ok(existsSync(join(CALLS, 'whisper', `${cls}.${l}.mp3`)), `${cls}.${l}`);
  }
});

test('mixing maths: layout, mixing, trimming, loudness', () => {
  assert.deepEqual(layout([1000, 500, 200], [0, 300, 100]), [{ start: 0, end: 1000 }, { start: 1300, end: 1800 }, { start: 1900, end: 2100 }]);
  assert.deepEqual(layout([100], [-50]), [{ start: 0, end: 100 }]);
  const a = new Int16Array([1, 2, 3]);
  const b = mixInto(a, new Int16Array([10, 10, 10]), 2);
  assert.deepEqual([...b], [1, 2, 13, 10, 10]);
  assert.deepEqual([...mixInto(new Int16Array([30000]), new Int16Array([30000]), 0)], [32767]);
  const tone = Int16Array.from({ length: SAMPLE_RATE / 10 }, (_, k) => Math.round(8000 * Math.sin(k / 3)));
  const padded = new Int16Array(SAMPLE_RATE);
  padded.set(tone, SAMPLE_RATE / 2);
  const trimmed = trimSilence(padded);
  assert.ok(Math.abs(samplesToMs(trimmed.length) - 100 - 90) <= 20, `trimmed to ${samplesToMs(trimmed.length)} ms`);
  const gappy = new Int16Array(SAMPLE_RATE * 2);
  gappy.set(tone, 0);
  gappy.set(tone, SAMPLE_RATE * 2 - tone.length);
  assert.ok(Math.abs(samplesToMs(compressPauses(gappy, 280).length) - 480) <= 20, 'a long pause shrinks to 280 ms');
  const loud = normalise(tone, -20);
  const rms = Math.sqrt(loud.reduce((s, v) => s + v * v, 0) / loud.length);
  assert.ok(Math.abs(20 * Math.log10(rms / 32768) + 20) < 0.5);
});

test('audio files are served with audio MIME types', async () => {
  const srv = await startTestServer();
  try {
    const res = await fetch(srv.base + '/calls/fake-police.de.stage.mp3');
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'audio/mpeg');
    await res.arrayBuffer();
    const tl = await fetch(srv.base + '/calls/fake-police.de.stage.timeline.json');
    assert.match(tl.headers.get('content-type') ?? '', /application\/json/);
    await tl.text();
  } finally {
    await srv.close();
  }
});
