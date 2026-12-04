import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, api } from './helpers.ts';

test('API happy path: report → verdict → campaign → feed', async () => {
  const srv = await startTestServer();
  try {
    const health = await api(srv.base, 'GET', '/api/health');
    assert.equal(health.status, 200);

    const created = await api(srv.base, 'POST', '/api/reports', {
      channel: 'sms',
      text: 'Your parcel could not be delivered. Pay the customs fee of CHF 1.50 today: https://bit.ly/abc123',
      sender: { handle_or_number: '+1 202 555 0199' },
      share_with_tcs: true,
      reporter: { name: 'Jane Member', phone: '+41 79 000 00 01' },
    });
    assert.equal(created.status, 201);
    const rep = created.json;
    assert.match(rep.id, /^rep-/);
    assert.ok(['scam', 'legit', 'uncertain'].includes(rep.verdict.verdict));
    assert.ok(Array.isArray(rep.verdict.reasons));
    assert.ok(rep.verdict.campaign_id);
    assert.equal(rep.reporter, undefined, 'reporter identity must be stripped');
    assert.ok(!JSON.stringify(rep).includes('Jane Member'));

    const got = await api(srv.base, 'GET', `/api/reports/${rep.id}`);
    assert.equal(got.status, 200);
    assert.equal(got.json.id, rep.id);

    const missing = await api(srv.base, 'GET', '/api/reports/rep-9999');
    assert.equal(missing.status, 404);

    const bad = await api(srv.base, 'POST', '/api/reports', {});
    assert.equal(bad.status, 400);

    const alerts = await api(srv.base, 'GET', '/api/alerts');
    assert.equal(alerts.status, 200);
    assert.ok(Array.isArray(alerts.json));

    const cert = await api(srv.base, 'POST', `/api/campaigns/${rep.verdict.campaign_id}/certify`, { verdict: 'scam' });
    assert.equal(cert.status, 200);
    assert.equal(cert.json.status, 'certified_scam');

    const type = await api(srv.base, 'POST', '/api/types', { name: 'Parcel fee', signals: ['small_fee_request'], keywords: ['parcel', 'customs fee'], warning_text: 'Fake parcel fee SMS.' });
    assert.equal(type.status, 201);
    assert.match(type.json.id, /^type-/);

    const feed = await api(srv.base, 'GET', '/api/feed');
    assert.equal(feed.status, 200);
    assert.equal(feed.json.counters.reports, 1);
    assert.ok(feed.json.items.length >= 2);
  } finally {
    await srv.close();
  }
});

test('screenshot upload (multipart) returns an OCR-not-connected reason', async () => {
  const srv = await startTestServer();
  try {
    const fd = new FormData();
    fd.append('channel', 'whatsapp');
    fd.append('screenshot', new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], { type: 'image/png' }), 'shot.png');
    const res = await fetch(`${srv.base}/api/reports`, { method: 'POST', body: fd });
    assert.equal(res.status, 201);
    const rep = await res.json();
    assert.equal(rep.screenshot.filename, undefined, 'the file name is not stored');
    assert.equal(rep.screenshot.mime, 'image/png');
    assert.equal(rep.verdict.verdict, 'uncertain');
    assert.ok(rep.verdict.reasons.some((r: { signal: string }) => r.signal === 'ocr_not_connected'));
    assert.equal(rep.screenshot.data_base64, undefined, 'image bytes are not stored in the report');
  } finally {
    await srv.close();
  }
});
