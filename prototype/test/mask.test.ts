// Privacy: the member's personal data is masked before storage and before any model call;
// scam evidence (sender, link domains, amounts, brands, the request itself) is kept.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { maskText } from '../src/privacy/mask.ts';
import { analyze } from '../src/engine/index.ts';
import { createService } from '../src/service.ts';
import { Store } from '../src/store.ts';
import type { ParsedMessage } from '../src/types.ts';
import type { WordingAnalyzer, WordingResult } from '../src/engine/llm.ts';

const cases: Array<[string, string, string[], string[]]> = [
  // [label, input, must NOT contain, must contain]
  ['DE greeting + IBAN + address', 'Sehr geehrte Frau Anna Müller, Ihre Mitgliedschaft läuft ab. Überweisen Sie CHF 49.00 von Ihrem Konto CH93 0076 2011 6238 5295 7. Adresse: Bahnhofstrasse 12, 8001 Zürich',
    ['Anna', 'Müller', 'CH93', '6238', 'Bahnhofstrasse', '8001 Zürich'], ['[NAME]', '[IBAN]', '[ADDRESS]', 'CHF 49.00', 'Überweisen Sie', 'Konto']],
  ['FR greeting + phone + plate', 'Bonjour Madame Dupont, votre véhicule VD 123456 est bloqué. Nous vous rappelons au 079 123 45 67. Payez 2.50 CHF ici: https://tcs-paiement.example.com/pay?tel=0791234567',
    ['Dupont', 'VD 123456', '079 123 45 67', '0791234567'], ['[NAME]', '[PLATE]', '[PHONE]', '2.50 CHF', 'tcs-paiement.example.com/pay']],
  ['IT member number + DOB', 'Gentile Signora Rossi, confermi il numero di socio 12345678 e la data di nascita 03.04.1975 inviando il codice ricevuto.',
    ['Rossi', '12345678', '03.04.1975'], ['[NAME]', '[MEMBER_NO]', '[DATE_OF_BIRTH]', 'numero di socio', 'data di nascita', 'codice']],
  ['EN email + card + name label', 'Dear Mr Smith, your card 4111 1111 1111 1111 was charged. Name: John Smith. Contact: john.smith@gmail.com',
    ['Smith', '4111', 'john.smith'], ['[NAME]', '[CARD]', '[EMAIL]@gmail.com', 'your card']],
  ['DE member number + plate label', 'Ihre Mitgliedsnummer: 9876543 und Kennzeichen ZH 12 bitte bestätigen. Geburtsdatum: 12. März 1980',
    ['9876543', 'ZH 12', '1980'], ['Mitgliedsnummer', '[MEMBER_NO]', 'Kennzeichen', '[PLATE]', 'Geburtsdatum', '[DATE_OF_BIRTH]', 'bestätigen']],
  ['call-to-action number is evidence, kept', 'Ihr Paket wartet. Rufen Sie sofort an: 0901 123 456 78. Hallo Peter!',
    ['Peter'], ['0901 123 456 78', '[NAME]']],
  ['AHV', 'Senden Sie uns Ihre AHV-Nummer 756.1234.5678.97 und Ihre IBAN.', ['756.1234'], ['[AHV]', 'Ihre IBAN', 'Senden Sie uns']],
];

for (const [label, input, gone, kept] of cases) {
  test(`mask: ${label}`, () => {
    const out = maskText(input);
    for (const g of gone) assert.ok(!out.includes(g), `"${g}" still in: ${out}`);
    for (const k of kept) assert.ok(out.includes(k), `"${k}" missing in: ${out}`);
  });
}

test('mask: generic greetings, brands, amounts, dates and codes are left alone', () => {
  const s = 'Liebes Mitglied, Hallo zusammen. Dear Customer, Bonjour Madame, Monsieur. Ihr TCS-Team. Sie haben 1000 Franken gewonnen! Frist: 12.12.2026. Code 482913. Hallo wie gehts';
  assert.equal(maskText(s), s);
});

test('mask: request wording survives (send us your IBAN / code / birth date)', () => {
  const s = 'Bitte senden Sie uns den 6-stelligen Code zurück und bestätigen Sie Ihre IBAN, Adresse und Ihr Geburtsdatum.';
  assert.equal(maskText(s), s);
});

test('engine: the AI check and the stored copy see the masked text; the sender is kept', async () => {
  let seen: ParsedMessage | undefined;
  const wording: WordingAnalyzer = {
    async analyze(p: ParsedMessage): Promise<WordingResult> {
      seen = p;
      return { engine: 'fake', hits: [], opinion: 'uncertain', confidence: 0.5 } as unknown as WordingResult;
    },
  };
  const text = 'Hallo Anna Muster, Ihr Fahrzeug ZH 445566 hat eine Panne gemeldet. Bestätigen Sie mit Ihrer IBAN CH93 0076 2011 6238 5295 7: https://tcs-hilfe.example.com/x';
  const { parsed } = await analyze({ channel: 'sms', text, sender: { handle_or_number: '+44 7700 900123' } } as never, { types: [], wording });
  assert.ok(seen, 'wording analyzer was called');
  for (const p of [seen!, parsed]) {
    assert.ok(!p.body.includes('Anna') && !p.body.includes('ZH 445566') && !p.body.includes('CH93'), p.body);
    assert.ok(p.body.includes('tcs-hilfe.example.com'), 'link kept');
    assert.equal(p.handle_or_number.replace(/\s/g, ''), '+447700900123', 'sender number kept');
  }
});

test('service: a shared report is stored masked; verdict unchanged vs. the same message without personal data', async () => {
  const svc = createService({ store: new Store(), engine: { useLlm: false } });
  const withPii = await svc.submitReport({ channel: 'sms', text: 'TCS: Sehr geehrter Herr Beat Keller, senden Sie uns bitte den 6-stelligen Code zurück. Mitgliedsnummer 4455667.', sender: { handle_or_number: 'TCS' } } as never);
  const without = await svc.submitReport({ channel: 'sms', text: 'TCS: Sehr geehrter Herr Kunde, senden Sie uns bitte den 6-stelligen Code zurück. Mitgliedsnummer.', sender: { handle_or_number: 'TCS' } } as never);
  const stored = svc.getReport(withPii.id);
  assert.ok(!JSON.stringify(stored).includes('Keller'));
  assert.ok(!JSON.stringify(stored).includes('4455667'));
  assert.equal(withPii.verdict.verdict, without.verdict.verdict);
  assert.ok(withPii.verdict.signals.includes('verification_code_request'));
});
