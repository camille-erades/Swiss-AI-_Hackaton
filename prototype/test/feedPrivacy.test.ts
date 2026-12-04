// The public early-warning feed and alerts never carry a member's message text.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, api } from './helpers.ts';

const SECRET = 'Grüezi Frau Muster-Beispiel';

test('certifying a campaign safe or scam without a type: feed titles are neutral, alerts carry no message text', async () => {
  const srv = await startTestServer();
  try {
    const a = await api(srv.base, 'POST', '/api/reports', { channel: 'sms', text: `${SECRET}, Ihr Termin ist bestätigt. Bitte rufen Sie uns zurück.`, sender: { handle_or_number: '+41 79 000 00 51' } });
    const b = await api(srv.base, 'POST', '/api/reports', { channel: 'sms', text: `${SECRET}, Ihr Paket wartet. Bitte rufen Sie uns morgen zurück wegen der Lieferung.`, sender: { handle_or_number: '+41 79 000 00 52' } });
    const alerts = await api(srv.base, 'GET', '/api/alerts?status=all');
    for (const al of alerts.json) {
      const { campaign: _c, report: _r, ...own } = al;
      assert.ok(!JSON.stringify(own).includes('Muster'), 'alert fields carry no message text');
    }
    await api(srv.base, 'POST', `/api/campaigns/${a.json.verdict.campaign_id}/certify`, { verdict: 'safe' });
    if (b.json.verdict.campaign_id !== a.json.verdict.campaign_id) {
      await api(srv.base, 'POST', `/api/campaigns/${b.json.verdict.campaign_id}/certify`, { verdict: 'scam' });
    }
    const feed = await api(srv.base, 'GET', '/api/feed');
    assert.ok(feed.json.items.length >= 1);
    assert.ok(!JSON.stringify(feed.json).includes('Muster'), JSON.stringify(feed.json.items.map((i: { title: string }) => i.title)));
  } finally {
    await srv.close();
  }
});
