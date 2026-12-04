// "Share with TCS" switch: an explicit false is a private check for the member only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, api } from './helpers.ts';

const SCAM = {
  channel: 'sms',
  text: 'TCS: Ihre Mitgliedschaft läuft heute ab. Zahlen Sie CHF 1.50 jetzt hier: https://bit.ly/tcs-abo',
  sender: { handle_or_number: '+44 7700 900123' },
};

test('share_with_tcs=false: verdict for the member, nothing stored, grouped, alerted or counted', async () => {
  const srv = await startTestServer();
  try {
    const priv = await api(srv.base, 'POST', '/api/reports', { ...SCAM, share_with_tcs: false });
    assert.equal(priv.status, 201);
    assert.equal(priv.json.verdict.verdict, 'scam');
    assert.ok(priv.json.verdict.reasons.length > 0);
    assert.equal(priv.json.share_with_tcs, false);
    assert.equal(priv.json.verdict.campaign_id, undefined);
    assert.match(priv.json.id, /^private-/);

    assert.equal((await api(srv.base, 'GET', `/api/reports/${priv.json.id}`)).status, 404);
    assert.equal((await api(srv.base, 'GET', '/api/reports')).json.length, 0);
    assert.equal((await api(srv.base, 'GET', '/api/campaigns')).json.length, 0);
    assert.equal((await api(srv.base, 'GET', '/api/alerts?status=all')).json.length, 0);
    assert.deepEqual((await api(srv.base, 'GET', '/api/stats')).json, { reports: 0, automatic: 0, needed_human: 0 });

    // Multipart form (member page screenshot path) honours "false" too.
    const fd = new FormData();
    fd.append('channel', 'sms');
    fd.append('text', SCAM.text);
    fd.append('share_with_tcs', 'false');
    const res = await fetch(srv.base + '/api/reports', { method: 'POST', body: fd });
    assert.equal(res.status, 201);
    assert.equal((await res.json()).share_with_tcs, false);
    assert.equal((await api(srv.base, 'GET', '/api/stats')).json.reports, 0);
  } finally {
    await srv.close();
  }
});

test('private checks still recognise known types; shared and omitted flags are grouped as before', async () => {
  const srv = await startTestServer();
  try {
    const shared = await api(srv.base, 'POST', '/api/reports', { ...SCAM, share_with_tcs: true });
    assert.match(shared.json.id, /^rep-/);
    assert.ok(shared.json.verdict.campaign_id);
    const omitted = await api(srv.base, 'POST', '/api/reports', SCAM);
    assert.equal(omitted.json.share_with_tcs, true, 'omitted flag = shared (API clients, simulator, eval)');
    assert.ok(omitted.json.verdict.campaign_id);

    const t = await api(srv.base, 'POST', '/api/types', {
      name: 'Fake TCS renewal for CHF 1.50',
      warning_text: 'TCS never asks for renewal payments by SMS link.',
      keywords: ['Mitgliedschaft läuft heute ab'],
      campaign_id: shared.json.verdict.campaign_id,
    });
    assert.equal(t.status, 201);
    const feedBefore = (await api(srv.base, 'GET', '/api/feed')).json.items.length;
    const statsBefore = (await api(srv.base, 'GET', '/api/stats')).json;

    const priv = await api(srv.base, 'POST', '/api/reports', { ...SCAM, sender: { handle_or_number: '+44 7700 900456' }, share_with_tcs: false });
    assert.equal(priv.json.verdict.type_id, t.json.id);
    assert.equal(priv.json.verdict.warning_text, 'TCS never asks for renewal payments by SMS link.');
    assert.deepEqual((await api(srv.base, 'GET', '/api/stats')).json, statsBefore);
    assert.equal((await api(srv.base, 'GET', '/api/feed')).json.items.length, feedBefore);
    const type = (await api(srv.base, 'GET', '/api/types')).json.find((x: { id: string }) => x.id === t.json.id);
    assert.ok(!type.examples.some((e: string) => e.includes('900456')), 'private text is not learned as an example');
  } finally {
    await srv.close();
  }
});
