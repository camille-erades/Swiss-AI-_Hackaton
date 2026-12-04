import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  CRITICAL, PRESSURE, rawLevel, step, initialState, accepts, markSpoken, whisperClassFor, callerTextUpTo,
  revealText, slotAfter, checkBody, lastCallerTurn, callDuration, riskReasons, defaultCall,
} from '../public/call-guard-lib.js';

const fixture = JSON.parse(readFileSync(new URL('../public/calls/dev-fixture.timeline.json', import.meta.url), 'utf8'));

const v = (verdict: string, signals: string[], score = 0, reasons: Array<{ signal: string; weight: number; decisive?: boolean }> = []) =>
  ({ verdict, signals, score, reasons: reasons.map((r) => ({ text_en: `${r.signal} text`, ...r })) });

test('raw level follows the rule: alarm, warning, notice, listening', () => {
  assert.ok(CRITICAL.has('fake_authority_money') && CRITICAL.has('call_cash_handover'));
  assert.ok(PRESSURE.has('call_secrecy') && PRESSURE.has('call_stay_on_line'));
  assert.equal(rawLevel(v('scam', ['fake_authority_money'], 3.75)), 3);
  assert.equal(rawLevel(v('scam', ['known_type_match'], 2)), 3);
  assert.equal(rawLevel(v('scam', ['urgency', 'threat_of_loss'], 3)), 2, 'scam without a critical ask is a warning');
  assert.equal(rawLevel(v('uncertain', ['call_secrecy', 'call_stay_on_line'], 2)), 2, 'two pressure patterns');
  assert.equal(rawLevel(v('uncertain', ['call_secrecy'], 0.5)), 1, 'one pressure pattern');
  assert.equal(rawLevel(v('uncertain', ['call_authority_claim'], 1)), 1, 'score 1');
  assert.equal(rawLevel(v('uncertain', [], 0)), 0);
  assert.equal(rawLevel(v('legit', ['official_number'], -2)), 0);
  assert.equal(rawLevel(null), 0);
  assert.equal(rawLevel({}), 0);
});

test('the level latches: it never goes down during a call', () => {
  let s = initialState(1);
  let r = step(s, v('uncertain', ['call_authority_claim'], 1), 1000);
  assert.equal(r.level, 1);
  assert.equal(r.raised, true);
  assert.equal(r.whisperClass, null, 'a notice has no whisper');
  s = r.state;
  r = step(s, v('scam', ['fake_authority_money'], 3.75), 2000);
  assert.equal(r.level, 3);
  s = r.state;
  r = step(s, v('uncertain', [], 0), 3000);
  assert.equal(r.level, 3, 'a later calm verdict keeps the alarm');
  assert.equal(r.raised, false);
  assert.equal(r.whisperClass, null);
});

test('whisper class: pressure on warning, handover for money pick-up, alarm otherwise', () => {
  assert.equal(whisperClassFor(2, ['call_secrecy']), 'pressure');
  assert.equal(whisperClassFor(3, ['call_cash_handover']), 'handover');
  assert.equal(whisperClassFor(3, ['fake_authority_money']), 'handover');
  assert.equal(whisperClassFor(3, ['call_code_readout']), 'alarm');
  assert.equal(whisperClassFor(1, ['call_secrecy']), null);
  const s = initialState(1);
  assert.equal(step(s, v('uncertain', ['call_secrecy', 'call_stay_on_line'], 3.5), 0).whisperClass, 'pressure');
  assert.equal(step(s, v('scam', ['call_cash_handover', 'call_secrecy'], 5), 0).whisperClass, 'handover', 'a jump 0 → 3 whispers once, for the alarm');
  assert.equal(step(s, v('scam', ['remote_access_request'], 3), 0).whisperClass, 'alarm');
});

test('spoken level-2 whispers: at least 8 s apart, at most 3; the card still shows; the alarm always speaks', () => {
  let s = initialState(1);
  let r = step(s, v('uncertain', ['call_secrecy', 'call_stay_on_line'], 3), 10_000);
  assert.equal(r.speak, true);
  s = markSpoken(r.state, 10_000);
  r = step(s, v('scam', ['call_cash_handover'], 6), 15_000);
  assert.equal(r.whisperClass, 'handover');
  assert.equal(r.speak, true, 'the alarm is never held back by the spacing');

  const recent = { ...initialState(2), whispers: 1, lastWhisperMs: 10_000 };
  r = step(recent, v('uncertain', ['call_secrecy', 'call_stay_on_line'], 3), 15_000);
  assert.equal(r.whisperClass, 'pressure', 'the card shows the warning');
  assert.equal(r.speak, false, 'only 5 s after the last spoken whisper');
  assert.equal(step(recent, v('uncertain', ['call_secrecy', 'call_stay_on_line'], 3), 18_000).speak, true, '8 s later');

  let many = { ...initialState(3), whispers: 3, lastWhisperMs: 0 };
  assert.equal(step(many, v('uncertain', ['call_secrecy', 'call_stay_on_line'], 3), 60_000).speak, false, 'never more than 3 level-2 whispers');
  assert.equal(step(many, v('scam', ['call_cash_handover'], 6), 60_000).speak, true, 'the alarm still speaks');
  many = markSpoken(initialState(3), 1);
  assert.equal(many.whispers, 1);
  assert.equal(many.lastWhisperMs, 1);
});

test('a card-only warning does not block the spoken alarm (stage cut: 2 then 3 within 6 s)', () => {
  let s = initialState(1);
  const r2 = step(s, v('uncertain', ['call_secrecy', 'call_stay_on_line'], 3), 19_000);
  s = r2.state; // not spoken: outside a whisper slot
  const r3 = step(s, v('scam', ['fake_authority_money', 'call_cash_handover'], 9), 24_500);
  assert.equal(r3.whisperClass, 'handover');
  assert.equal(r3.speak, true);
});

test('stale results are ignored: older turns and earlier playbacks', () => {
  let s = initialState(5);
  assert.equal(accepts(s, { playId: 5, turn: 2 }), true);
  s = step(s, v('uncertain', [], 0), 0, 3).state;
  assert.equal(s.lastTurn, 3);
  assert.equal(accepts(s, { playId: 5, turn: 2 }), false, 'answer for an older turn');
  assert.equal(accepts(s, { playId: 5, turn: 3 }), false, 'same turn twice');
  assert.equal(accepts(s, { playId: 5, turn: 4 }), true);
  assert.equal(accepts(s, { playId: 4, turn: 9 }), false, 'answer from before a restart');
  assert.equal(accepts(s, undefined as never), false);
});

test('reasons: only risk reasons, new ones once, wording kept up to date', () => {
  let s = initialState(1);
  let r = step(s, v('uncertain', ['call_authority_claim', 'official_sender'], 1, [
    { signal: 'call_authority_claim', weight: 1 }, { signal: 'official_sender', weight: -2 }, { signal: 'urgency', weight: 1, decisive: false },
  ]), 0);
  assert.deepEqual(r.newReasons.map((x) => x.signal), ['call_authority_claim']);
  s = r.state;
  r = step(s, v('uncertain', ['call_authority_claim', 'call_secrecy'], 3, [
    { signal: 'call_authority_claim', weight: 1 }, { signal: 'call_secrecy', weight: 2 },
  ]), 1);
  assert.deepEqual(r.newReasons.map((x) => x.signal), ['call_secrecy']);
  assert.deepEqual(r.state.reasons.map((x: { signal: string }) => x.signal), ['call_authority_claim', 'call_secrecy']);
  assert.deepEqual(riskReasons(null).length, 0);
});

test('caller text: only caller turns, cumulative, joined by newlines', () => {
  assert.equal(callerTextUpTo(fixture, 1), '');
  const t3 = callerTextUpTo(fixture, 3);
  assert.equal(t3.split('\n').length, 2);
  assert.ok(t3.startsWith('Grüezi Frau Huber'));
  assert.ok(!t3.includes('Dieser Anruf'), 'the guard announcement is never sent');
  assert.ok(!callerTextUpTo(fixture, 99).includes('Ich lege auf'), 'the member is never sent');
  assert.equal(lastCallerTurn(fixture), 4);
  assert.equal(callDuration(fixture), 31000);
  assert.equal(slotAfter(fixture, 4)?.start_ms, 24500);
  assert.equal(slotAfter(fixture, 3), null);
});

test('the offered call follows the page language, English when there is none', () => {
  const all = ['fake-police.en.stage', 'fake-police.en.full', 'fake-police.de.stage', 'fake-police.fr.stage'];
  assert.equal(defaultCall('en', all), 'fake-police.en.stage');
  assert.equal(defaultCall('de', all), 'fake-police.de.stage');
  assert.equal(defaultCall('fr', all), 'fake-police.fr.stage');
  assert.equal(defaultCall('it', all), 'fake-police.en.stage');
});

test('request bodies: private per turn, shared only for the report', () => {
  const b = checkBody(fixture, 3, false);
  assert.deepEqual(Object.keys(b).sort(), ['channel', 'sender', 'share_with_tcs', 'text']);
  assert.equal(b.channel, 'call');
  assert.equal(b.share_with_tcs, false);
  assert.deepEqual(b.sender, { name: 'Kantonspolizei Zürich', handle_or_number: '+41 58 000 00 17' });
  assert.equal(checkBody(fixture, 4, true).share_with_tcs, true);
  assert.equal(checkBody(fixture, 4, true).text.split('\n').length, 3);
});

test('word-by-word reveal follows the clock', () => {
  const text = 'Ein Kollege in Zivil holt heute noch Ihr Bargeld ab.';
  assert.equal(revealText(text, 1000, 2000, 500), '');
  assert.equal(revealText(text, 1000, 2000, 2000), text);
  let prev = 0;
  for (let t = 1000; t <= 2000; t += 50) {
    const shown = revealText(text, 1000, 2000, t);
    assert.ok(text.startsWith(shown));
    assert.ok(shown.length >= prev, 'never goes backwards');
    assert.ok(shown === '' || /\S$/.test(shown), 'cut at a word end');
    prev = shown.length;
  }
  const mid = revealText(text, 1000, 2000, 1500);
  assert.ok(mid.length > 10 && mid.length < text.length - 10, `about half: "${mid}"`);
});
