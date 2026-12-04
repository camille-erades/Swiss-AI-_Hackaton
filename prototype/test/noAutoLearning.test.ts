// Types learn only from analyst decisions: a single member report never becomes a type example on its own
// (poisoning: one report mixing scam text with a genuine TCS message must not teach the type to flag it).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, api } from './helpers.ts';

const variants = [
  'Hallo, hier ist der Kundendienst der Solarpark Genossenschaft. Ihre Dividende von CHF 38.20 ist bereit. Antworten Sie mit Ihrer IBAN, damit wir die Dividende überweisen können.',
  'Grüezi, Kundendienst Solarpark Genossenschaft: Ihre Dividende von CHF 41.70 liegt bereit. Bitte antworten Sie mit Ihrer IBAN für die Überweisung der Dividende.',
  'Guten Tag, der Kundendienst der Solarpark Genossenschaft meldet: Dividende CHF 29.90 bereit. Senden Sie uns Ihre IBAN, wir überweisen die Dividende sofort.',
];

test('a recognised report is not added to its type\'s examples; the type keeps only the analyst\'s campaign examples', async () => {
  const srv = await startTestServer();
  try {
    const sender = (i: number) => ({ handle_or_number: `+41 79 000 00 ${String(70 + i)}` });
    for (const [i, text] of variants.entries()) await api(srv.base, 'POST', '/api/reports', { channel: 'sms', text, sender: sender(i) });
    const alerts = await api(srv.base, 'GET', '/api/alerts');
    const type = await api(srv.base, 'POST', '/api/types', {
      name: 'Fake solar dividend',
      keywords: ['Dividende', 'IBAN', 'Solarpark'],
      warning_text: 'Never send your IBAN to unknown numbers.',
      campaign_id: alerts.json[0].campaign_id,
    });
    const before = type.json.examples.length;

    // A poisoning attempt: the scam wording plus a genuine TCS invoice text, sent anonymously.
    const poison = `${variants[0]} Ihre TCS-Mitgliederrechnung 2027 ist im Kundenkonto verfügbar. Zahlung per eBill wie gewohnt.`;
    const rep = await api(srv.base, 'POST', '/api/reports', { channel: 'sms', text: poison, sender: sender(9) });
    assert.equal(rep.json.verdict.type_id, type.json.id, 'the report itself is still recognised');

    const types = await api(srv.base, 'GET', '/api/types');
    const t = types.json.find((x: { id: string }) => x.id === type.json.id);
    assert.equal(t.examples.length, before, 'no example was learned from the single report');
    assert.ok(!t.examples.some((e: string) => e.includes('Mitgliederrechnung')));
  } finally {
    await srv.close();
  }
});
