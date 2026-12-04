// The feedback loop through the API: unknown pattern → campaign + alert → analyst adds type → next variant recognised.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, api } from './helpers.ts';

// A made-up scam family, written for this test (not from the dataset).
const variants = [
  'Hallo, hier ist der Kundendienst der Solarpark Genossenschaft. Ihre Dividende von CHF 38.20 ist bereit. Antworten Sie mit Ihrer IBAN, damit wir die Dividende überweisen können.',
  'Grüezi, Kundendienst Solarpark Genossenschaft: Ihre Dividende von CHF 41.70 liegt bereit. Bitte antworten Sie mit Ihrer IBAN für die Überweisung der Dividende.',
  'Guten Tag, der Kundendienst der Solarpark Genossenschaft meldet: Dividende CHF 29.90 bereit. Senden Sie uns Ihre IBAN, wir überweisen die Dividende sofort.',
  'Hallo, Solarpark Genossenschaft Kundendienst hier. Ihre Dividende (CHF 52.10) wartet. Antworten Sie mit der IBAN, damit die Dividende überwiesen wird.',
];

test('type loop: unknown → alert → add type → same family recognised', async () => {
  const srv = await startTestServer();
  try {
    const sender = (i: number) => ({ handle_or_number: `+41 79 000 00 ${String(60 + i)}` });
    const first = await api(srv.base, 'POST', '/api/reports', { channel: 'sms', text: variants[0], sender: sender(0) });
    assert.equal(first.status, 201);
    assert.equal(first.json.verdict.type_id, undefined);
    const second = await api(srv.base, 'POST', '/api/reports', { channel: 'sms', text: variants[1], sender: sender(1) });
    assert.equal(second.json.verdict.campaign_id, first.json.verdict.campaign_id, 'variants are grouped into one campaign');
    await api(srv.base, 'POST', '/api/reports', { channel: 'sms', text: variants[2], sender: sender(2) });

    const alerts = await api(srv.base, 'GET', '/api/alerts');
    assert.ok(alerts.json.length >= 1, 'an alert fired for the unknown pattern');
    const alert = alerts.json[0];
    assert.equal(alert.campaign_id, first.json.verdict.campaign_id);

    const type = await api(srv.base, 'POST', '/api/types', {
      name: 'Fake solar dividend',
      signals: ['personal_data_request'],
      keywords: ['Dividende', 'IBAN'],
      warning_text: 'Nobody pays dividends by SMS. Never send your IBAN to unknown numbers.',
      campaign_id: alert.campaign_id,
    });
    assert.equal(type.status, 201);

    const after = await api(srv.base, 'GET', '/api/alerts');
    assert.equal(after.json.length, 0, 'alert resolved');

    const next = await api(srv.base, 'POST', '/api/reports', { channel: 'sms', text: variants[3], sender: sender(3) });
    assert.equal(next.json.verdict.verdict, 'scam');
    assert.equal(next.json.verdict.type_id, type.json.id);
    assert.equal(next.json.verdict.warning_text, 'Nobody pays dividends by SMS. Never send your IBAN to unknown numbers.');
    assert.equal(next.json.handled_by, 'automatic');

    const feed = await api(srv.base, 'GET', '/api/feed');
    assert.ok(feed.json.items.some((i: { type_id?: string }) => i.type_id === type.json.id), 'early warning in the feed');
    assert.ok(feed.json.counters.needed_human >= 1);
    assert.ok(feed.json.counters.automatic >= 1);

    const health = await api(srv.base, 'GET', '/api/health');
    assert.ok(['online', 'offline'].includes(health.json.llm));
  } finally {
    await srv.close();
  }
});
