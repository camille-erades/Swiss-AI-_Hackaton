// Uncertain screenshot reading (two OCR readers disagree): "legit" drops to "can't tell", scam stays.
// Fake readers only — no network, no OCR binary.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze, decide } from '../src/engine/index.ts';
import type { OcrProvider } from '../src/engine/providers.ts';

const NOW = new Date('2026-12-04T12:00:00Z');

function reader(text: string, disagreement?: string): OcrProvider {
  return { name: 'fake', extract: async () => ({ text, confidence: 0.9, disagreement }) as never };
}

const GENUINE = 'Guten Tag\n\nIhre Mitgliedschaft verlängert sich per 1. Januar. Die Rechnung ist bis 03.01.2027 zahlbar. Sie können auch in der TCS-App bezahlen. Der TCS fragt nie per E-Mail nach Ihren Kartendaten.\n\nFreundliche Grüsse';
const SCAM = 'Ihre TCS-Mitgliedschaft wurde gesperrt. Bestätigen Sie heute Ihre Kartendaten und zahlen Sie CHF 2.90, sonst endet Ihre Pannenhilfe: https://tcs-renew.example/pay';

const official = { channel: 'email' as const, subject: 'Ihre TCS-Rechnung 2027', sender: { name: 'TCS Rechnungsdienst', address: 'billing@tcs.ch' }, auth: { spf: 'pass', dkim: 'pass', dmarc: 'pass' }, screenshot: { data_base64: 'iVBORw0KGgo=', mime: 'image/png' } };

test('decide(): an uncertain reading turns legit into "can\'t tell" but never into scam', () => {
  assert.equal(decide(-3, true, false, { uncertainReading: true }).verdict, 'uncertain');
  assert.equal(decide(-3, true, false).verdict, 'legit');
  assert.equal(decide(5, false, false, { uncertainReading: true }).verdict, 'scam');
  assert.equal(decide(1, false, false, { uncertainReading: true }).verdict, 'uncertain');
});

test('genuine screenshot read cleanly → legit; same screenshot with disagreeing readers → can\'t tell', async () => {
  const clean = await analyze(official, { types: [], useLlm: false, now: NOW, ocr: reader(GENUINE) });
  assert.equal(clean.verdict.verdict, 'legit');
  const unsure = await analyze(official, { types: [], useLlm: false, now: NOW, ocr: reader(GENUINE, 'links differ') });
  assert.equal(unsure.verdict.verdict, 'uncertain');
  assert.ok(unsure.verdict.reasons.some((r) => r.signal === 'ocr_uncertain_reading'));
});

test('scam screenshot stays scam even when readers disagree', async () => {
  const { verdict } = await analyze({ channel: 'sms', sender: { handle_or_number: '+44 7700 900123' }, screenshot: { data_base64: 'iVBORw0KGgo=', mime: 'image/png' } }, { types: [], useLlm: false, now: NOW, ocr: reader(SCAM, 'one word differs') });
  assert.equal(verdict.verdict, 'scam');
});
