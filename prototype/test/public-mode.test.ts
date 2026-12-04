// Public-hosting protections (src/publicMode.ts): DEMO_CONTROLS=off, ANALYST_PASSWORD, RATE_LIMIT_PER_MIN.
// All off by default. No network beyond localhost.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { Store } from '../src/store.ts';
import { createService } from '../src/service.ts';
import { createApp } from '../src/server.ts';
import { basicAuthMatches, createRateLimiter } from '../src/publicMode.ts';
import { startTestServer, api } from './helpers.ts';

async function startWithEnv(env: NodeJS.ProcessEnv) {
  const svc = createService({ store: new Store(), engine: { useLlm: false } });
  const server = createApp(svc, { env });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const { port } = server.address() as AddressInfo;
  return { base: `http://127.0.0.1:${port}`, close: () => new Promise<void>((r) => server.close(() => r())) };
}

const basic = (user: string, pw: string) => 'Basic ' + Buffer.from(`${user}:${pw}`).toString('base64');

async function post(base: string, path: string, body: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  return { status: res.status, headers: res.headers, json: await res.json() };
}

const SCAM = { channel: 'sms', text: 'Ihr Paket wartet. Zahlen Sie 2 CHF Zollgebuehr: https://bit.ly/abc', share_with_tcs: false };

test('defaults: nothing is protected, health reports the protections off', async () => {
  const srv = await startTestServer();
  try {
    const h = await api(srv.base, 'GET', '/api/health');
    assert.equal(h.json.analyst_password, false);
    assert.equal(h.json.rate_limit_per_min, null);
    assert.equal((await fetch(srv.base + '/analyst.html')).status, 200);
    for (let i = 0; i < 25; i++) assert.equal((await post(srv.base, '/api/reports', SCAM)).status, 201);
    assert.equal((await post(srv.base, '/api/types', { name: 'x', warning_text: 'y' })).status, 201);
  } finally {
    await srv.close();
  }
});

test('DEMO_CONTROLS=off blocks simulate and reset; status stays readable', async () => {
  const srv = await startWithEnv({ DEMO_CONTROLS: 'off' });
  try {
    const sim = await post(srv.base, '/api/simulate', { mode: 'offline', scenario: 'unseen-sms-code', phase: 'first' });
    assert.equal(sim.status, 403);
    assert.match(sim.json.error, /disabled/);
    assert.equal((await post(srv.base, '/api/demo/reset', {})).status, 403);
    assert.equal((await api(srv.base, 'GET', '/api/simulate/status')).status, 200);
    assert.equal((await api(srv.base, 'GET', '/api/stats')).json.reports, 0);
    assert.equal((await api(srv.base, 'GET', '/api/health')).json.demo_controls, false);
    const page = await (await fetch(srv.base + '/demo-control.html')).text();
    assert.match(page, /Demo controls are disabled on the public demo/);
  } finally {
    await srv.close();
  }
});

test('NODE_ENV=production without DEMO_CONTROLS keeps simulate as before (only reset is off)', async () => {
  const srv = await startWithEnv({ NODE_ENV: 'production' });
  try {
    assert.equal((await post(srv.base, '/api/simulate', { mode: 'offline', scenario: 'unseen-sms-code', phase: 'first' })).status, 200);
    assert.equal((await post(srv.base, '/api/demo/reset', {})).status, 403);
  } finally {
    await srv.close();
  }
});

test('ANALYST_PASSWORD protects the analyst console and analyst writes, not member endpoints', async () => {
  const pw = 'correct horse battery staple';
  const srv = await startWithEnv({ ANALYST_PASSWORD: pw });
  try {
    const page = await fetch(srv.base + '/analyst.html');
    assert.equal(page.status, 401);
    assert.match(page.headers.get('www-authenticate') ?? '', /^Basic realm=/);
    const body = await page.text();
    assert.ok(!body.includes(pw));
    assert.equal((await fetch(srv.base + '/ANALYST.HTML')).status, 401);
    assert.equal((await fetch(srv.base + '/analyst%2Ehtml')).status, 401);
    assert.equal((await fetch(srv.base + '/demo-control.html')).status, 401);
    assert.equal((await fetch(srv.base + '/analyst.html', { headers: { authorization: basic('any', 'wrong') } })).status, 401);
    assert.equal((await fetch(srv.base + '/analyst.html', { headers: { authorization: basic('anyone', pw) } })).status, 200);

    // member side stays open
    assert.equal((await fetch(srv.base + '/member.html')).status, 200);
    const rep = await post(srv.base, '/api/reports', { channel: 'sms', text: 'Ihr Paket wartet. Zahlen Sie 2 CHF: https://bit.ly/abc' });
    assert.equal(rep.status, 201);
    for (const p of ['/api/feed', '/api/stats', '/api/health', `/api/reports/${rep.json.id}`]) {
      assert.equal((await api(srv.base, 'GET', p)).status, 200, p);
    }
    // the member's own report: random id, campaign size included (no campaign route needed)
    assert.match(rep.json.id, /^rep-[0-9a-f]{24}$/);
    const own = await api(srv.base, 'GET', `/api/reports/${rep.json.id}`);
    assert.equal(own.json.campaign_report_count, 1);
    assert.equal((await api(srv.base, 'GET', '/api/reports/rep-0001')).status, 404);

    // read routes that list members' messages need the password
    const cidRead = rep.json.verdict.campaign_id;
    const reads = ['/api/reports', '/api/alerts', '/api/alerts?status=all', '/api/campaigns', `/api/campaigns/${cidRead}`, `/api/campaigns/${cidRead}/insight`, '/api/types', '/api/simulate/status'];
    for (const p of reads) {
      const denied = await fetch(srv.base + p);
      assert.equal(denied.status, 401, p);
      const body = await denied.text();
      assert.ok(!body.includes('Paket'), `${p} leaks message text`);
      assert.equal((await fetch(srv.base + p, { headers: { authorization: basic('any', pw) } })).status, 200, p);
    }
    assert.equal((await fetch(srv.base + '/dev.html')).status, 401);

    // analyst writes
    const type = { name: 'Fake parcel fee', warning_text: 'Do not pay.' };
    const denied = await post(srv.base, '/api/types', type);
    assert.equal(denied.status, 401);
    assert.ok(!JSON.stringify(denied.json).includes(pw));
    assert.equal((await post(srv.base, '/api/types', type, { authorization: basic('x', 'nope') })).status, 401);
    assert.equal((await post(srv.base, '/api/types', type, { authorization: basic('', pw) })).status, 201);
    const cid = rep.json.campaign_id;
    if (cid) {
      assert.equal((await post(srv.base, `/api/campaigns/${cid}/certify`, { verdict: 'scam' })).status, 401);
      assert.equal((await post(srv.base, `/api/campaigns/${cid}/certify`, { verdict: 'scam' }, { authorization: basic('a', pw) })).status, 200);
    }
    assert.equal((await post(srv.base, '/api/simulate', { phase: 'first' })).status, 401);
    assert.equal((await post(srv.base, '/api/demo/reset', {})).status, 401);
    assert.equal((await api(srv.base, 'GET', '/api/health')).json.analyst_password, true);
  } finally {
    await srv.close();
  }
});

test('basicAuthMatches: any user name, exact password, malformed headers rejected', () => {
  assert.equal(basicAuthMatches(basic('u', 'pw:with:colons'), 'pw:with:colons'), true);
  assert.equal(basicAuthMatches(basic('u', 'pw'), 'pw2'), false);
  assert.equal(basicAuthMatches(undefined, 'pw'), false);
  assert.equal(basicAuthMatches('Bearer pw', 'pw'), false);
  assert.equal(basicAuthMatches('Basic ' + Buffer.from('nocolon').toString('base64'), 'nocolon'), false);
});

test('RATE_LIMIT_PER_MIN limits POST /api/reports per client IP (last X-Forwarded-For hop)', async () => {
  const srv = await startWithEnv({ RATE_LIMIT_PER_MIN: '3' });
  try {
    const a = { 'x-forwarded-for': '203.0.113.7' };
    for (let i = 0; i < 3; i++) assert.equal((await post(srv.base, '/api/reports', SCAM, a)).status, 201);
    const limited = await post(srv.base, '/api/reports', SCAM, a);
    assert.equal(limited.status, 429);
    assert.match(limited.json.error, /Too many checks/);
    assert.ok(Number(limited.headers.get('retry-after')) >= 1);
    // a spoofed left-most entry does not help: the proxy-added (right-most) entry counts
    assert.equal((await post(srv.base, '/api/reports', SCAM, { 'x-forwarded-for': '198.51.100.1, 203.0.113.7' })).status, 429);
    // another client is not affected
    assert.equal((await post(srv.base, '/api/reports', SCAM, { 'x-forwarded-for': '203.0.113.8' })).status, 201);
    // other endpoints are not limited
    assert.equal((await api(srv.base, 'GET', '/api/stats')).status, 200);
    assert.equal((await api(srv.base, 'GET', '/api/health')).json.rate_limit_per_min, 3);
  } finally {
    await srv.close();
  }
});

test('rate limiter window slides', () => {
  const rl = createRateLimiter(2, 60_000);
  assert.equal(rl.hit('a', 0), 0);
  assert.equal(rl.hit('a', 1000), 0);
  assert.equal(rl.hit('a', 2000), 58);
  assert.equal(rl.hit('a', 60_001), 0);
  assert.equal(rl.hit('b', 2000), 0);
});

test('member page shows a friendly message on 429', async () => {
  const srv = await startTestServer();
  try {
    const js = await (await fetch(srv.base + '/member.js')).text();
    assert.match(js, /status === 429/);
  } finally {
    await srv.close();
  }
});
