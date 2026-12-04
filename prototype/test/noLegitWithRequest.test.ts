// A message that asks for something sensitive (code, card, credentials, fee, personal data) is never
// "legit", whoever the sender claims to be: SMS sender ids and pasted mail headers can be spoofed.
// Examples written for this test (not dataset text).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze, decide, LEGIT_THRESHOLD } from '../src/engine/index.ts';
import type { ReportInput } from '../src/types.ts';
import type { WordingAnalyzer } from '../src/engine/llm.ts';

const NOW = new Date('2026-12-04T12:00:00Z');

async function check(input: ReportInput, wording?: WordingAnalyzer) {
  return (await analyze(input, wording ? { types: [], wording, now: NOW } : { types: [], useLlm: false, now: NOW })).verdict;
}

test('decide(): a request signal turns legit into "can\'t tell", never into scam', () => {
  assert.equal(decide(LEGIT_THRESHOLD, true, false).verdict, 'legit');
  assert.equal(decide(-3, true, false, { hasRequest: true }).verdict, 'uncertain');
  assert.equal(decide(5, false, false, { hasRequest: true }).verdict, 'scam');
});

const SMS_CODE = 'Guten Tag, hier ist der TCS Pannendienst. Um Ihren Fall abzuschliessen, senden Sie uns bitte den 6-stelligen Code zurück, den Sie soeben per SMS erhalten haben.';

test('SMS from typed sender "TCS" asking for the SMS code is not legit (committee repro)', async () => {
  const v = await check({ channel: 'sms', text: SMS_CODE, sender: { handle_or_number: 'TCS' } });
  assert.notEqual(v.verdict, 'legit');
  assert.ok(v.signals.includes('verification_code_request'));
});

test('the demo attack (docs/DEMO.md) with typed sender "TCS" is not legit', async () => {
  const text = 'Guten Tag Urs, hier ist der TCS Pannendienst zu Ihrer Panne gestern mit VD 732921. Um den Fall abzuschliessen, haben wir Ihnen soeben einen 6-stelligen Bestätigungscode per SMS geschickt. Bitte senden Sie uns diesen Code hier zurück. Danke!';
  for (const channel of ['sms', 'whatsapp'] as const) {
    const v = await check({ channel, text, sender: { handle_or_number: 'TCS' } });
    assert.notEqual(v.verdict, 'legit', channel);
  }
});

test('an official-looking SMS asking to log in through a non-official link is not legit', async () => {
  const v = await check({ channel: 'sms', text: 'TCS: Bitte melden Sie sich an, um Ihre Mitgliedschaft zu bestätigen: https://tcs-login.example/de', sender: { handle_or_number: 'TCS' } });
  assert.notEqual(v.verdict, 'legit');
});

test('the same with a "never" sentence that also asks for the code is not legit', async () => {
  const text = 'TCS fragt nie nach Passwörtern, senden Sie uns bitte den 6-stelligen Code zurück, den Sie soeben per SMS erhalten haben.';
  const v = await check({ channel: 'sms', text, sender: { handle_or_number: 'TCS' } });
  assert.notEqual(v.verdict, 'legit');
  assert.ok(v.signals.includes('verification_code_request'));
});

test('a French "jamais … mais renvoyez le code" sentence still counts as a code request', async () => {
  const text = 'Le TCS ne vous demandera jamais votre mot de passe, mais renvoyez-nous le code de confirmation à 6 chiffres reçu par SMS.';
  const v = await check({ channel: 'sms', text, sender: { handle_or_number: 'TCS' } });
  assert.ok(v.signals.includes('verification_code_request'));
  assert.notEqual(v.verdict, 'legit');
});

test('e-mail from the official domain with pasted passing Authentication-Results asking for card details is not legit', async () => {
  const raw = [
    'From: TCS <info@tcs.ch>',
    'To: member@example.test',
    'Subject: Ihre Mitgliedschaft',
    'Authentication-Results: mx.example.test; spf=pass smtp.mailfrom=tcs.ch; dkim=pass header.d=tcs.ch; dmarc=pass header.from=tcs.ch',
    '',
    'Guten Tag, bitte bestätigen Sie Ihre Kreditkarte und die Kartennummer, damit Ihre Mitgliedschaft aktiv bleibt.',
  ].join('\n');
  const v = await check({ channel: 'email', raw_email: raw });
  assert.notEqual(v.verdict, 'legit');
});

test('the LLM cannot make a request message legit either', async () => {
  const wording: WordingAnalyzer = {
    async analyze() {
      return { engine: 'test-llm', opinion: 'legit', confidence: 0.95, hits: [], scam_type: '', rationale: 'looks fine' } as never;
    },
  };
  const v = await check({ channel: 'sms', text: SMS_CODE, sender: { handle_or_number: 'TCS' } }, wording);
  assert.notEqual(v.verdict, 'legit');
});

// Genuine messages stay legit.
test('genuine TCS patrol SMS from "TCS" (DEMO.md) stays legit', async () => {
  const text = 'TCS: Ihr Patrouilleur ist unterwegs. Voraussichtliche Ankunft in ca. 20 Min. Fall CH-895767. Bitte bleiben Sie an einem sicheren Ort.';
  const v = await check({ channel: 'sms', text, sender: { handle_or_number: 'TCS' } });
  assert.equal(v.verdict, 'legit');
});

const WARNINGS: Array<[string, string]> = [
  ['de', 'TCS: Achtung vor gefälschten SMS. Der TCS fragt nie nach Codes, Passwörtern oder Kartendaten. Löschen Sie solche Nachrichten.'],
  ['en', 'TCS: Beware of fake messages. TCS will never ask you for a code, your password or your card details by SMS.'],
  ['fr', 'TCS : attention aux faux SMS. Le TCS ne vous demandera jamais de code, de mot de passe ou de données de carte.'],
  ['it', 'TCS: attenzione agli SMS falsi. Il TCS non chiede mai codici, password o dati della carta.'],
];

for (const [lang, text] of WARNINGS) {
  test(`genuine "TCS never asks for…" warning stays legit and asks for nothing (${lang})`, async () => {
    const v = await check({ channel: 'sms', text, sender: { handle_or_number: 'TCS' } });
    assert.equal(v.verdict, 'legit', JSON.stringify(v.signals));
    for (const s of ['verification_code_request', 'credential_request', 'payment_card_request']) assert.ok(!v.signals.includes(s), s);
  });
}
