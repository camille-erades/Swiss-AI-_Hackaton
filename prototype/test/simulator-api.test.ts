// The simulator routes as registered in the real app (server.ts). No network beyond localhost.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, api } from './helpers.ts';

test('app serves /api/simulate, /api/simulate/status and /api/demo/reset', async () => {
  const srv = await startTestServer();
  try {
    const first = await api(srv.base, 'POST', '/api/simulate', { mode: 'offline', scenario: 'unseen-sms-code', phase: 'first' });
    assert.equal(first.status, 200);
    assert.equal(first.json.sent.length, 1);
    const wave = await api(srv.base, 'POST', '/api/simulate', { phase: 'wave', interval_ms: 0, wait: true });
    assert.equal(wave.status, 200);
    const status = await api(srv.base, 'GET', '/api/simulate/status');
    assert.equal(status.json.plan.family, 'breakdown-verification-code');
    assert.equal(status.json.counters.reports, status.json.sent.length);
    const stats = await api(srv.base, 'GET', '/api/stats');
    assert.equal(stats.json.reports, status.json.sent.length);

    const reset = await api(srv.base, 'POST', '/api/demo/reset');
    assert.equal(reset.status, 200);
    assert.equal((await api(srv.base, 'GET', '/api/stats')).json.reports, 0);
    assert.equal((await api(srv.base, 'GET', '/api/alerts')).json.length, 0);
    assert.equal((await api(srv.base, 'GET', '/api/simulate/status')).json.sent.length, 0);
  } finally {
    await srv.close();
  }
});
