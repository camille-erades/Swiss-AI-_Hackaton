// "/" opens the member page, also in public mode with an analyst password (before, "/" served the
// engine dev page and skipped the password that protects /dev.html). No network beyond localhost.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { Store } from '../src/store.ts';
import { createService } from '../src/service.ts';
import { createApp } from '../src/server.ts';

async function start(env: NodeJS.ProcessEnv = {}) {
  const svc = createService({ store: new Store(), engine: { useLlm: false } });
  const server = createApp(svc, { env });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const { port } = server.address() as AddressInfo;
  return { base: `http://127.0.0.1:${port}`, close: () => new Promise<void>((r) => server.close(() => r())) };
}

for (const [name, env] of [['local', {}], ['public mode with analyst password', { ANALYST_PASSWORD: 'pw-for-test' }]] as const) {
  test(`"/" serves the member page (${name})`, async () => {
    const srv = await start(env);
    try {
      const res = await fetch(srv.base + '/');
      assert.equal(res.status, 200);
      assert.match(res.headers.get('content-type') ?? '', /text\/html/);
      const page = await res.text();
      assert.match(page, /<title>TCS Scam Check<\/title>/);
      assert.doesNotMatch(page, /Engine dev page/);
    } finally {
      await srv.close();
    }
  });
}

test('the dev page itself stays behind the analyst password in public mode', async () => {
  const srv = await start({ ANALYST_PASSWORD: 'pw-for-test' });
  try {
    assert.equal((await fetch(srv.base + '/dev.html')).status, 401);
    // Same check whatever the OS the server runs on (Windows file paths use backslashes).
    assert.equal((await fetch(srv.base + '/%5Cdev.html')).status, 401);
    assert.equal((await fetch(srv.base + '/%5Canalyst.html')).status, 401);
  } finally {
    await srv.close();
  }
});
