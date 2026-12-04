// Country calling code shown in the "foreign phone number" reason (was "+12" for a +1 number).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countryCallingCode } from '../src/engine/brands.ts';
import { analyze } from '../src/engine/index.ts';

test('countryCallingCode: 1, 2 and 3 digit codes', () => {
  assert.equal(countryCallingCode('+1 202 555 0147'), '+1');
  assert.equal(countryCallingCode('+7 912 000 00 00'), '+7');
  assert.equal(countryCallingCode('+44 7700 900123'), '+44');
  assert.equal(countryCallingCode('0049 151 0000000'), '+49');
  assert.equal(countryCallingCode('+33 6 00 00 00 00'), '+33');
  assert.equal(countryCallingCode('+352 621 000 000'), '+352');
  assert.equal(countryCallingCode('+234 800 000 0000'), '+234');
  assert.equal(countryCallingCode('+41 79 000 00 20'), '+41');
  assert.equal(countryCallingCode('079 000 00 20'), undefined);
});

test('foreign_number reason names the right country code', async () => {
  const { verdict } = await analyze(
    { channel: 'sms', text: 'TCS: Bitte rufen Sie uns zurück.', sender: { handle_or_number: '+1 202 555 0147' } },
    { types: [], useLlm: false, now: new Date('2026-12-04T12:00:00Z') },
  );
  const r = verdict.reasons.find((x) => x.signal === 'foreign_number');
  assert.ok(r, 'foreign_number reason expected');
  assert.match(r.text_en, /\(\+1\)/);
  assert.doesNotMatch(r.text_en, /\+12/);
});
