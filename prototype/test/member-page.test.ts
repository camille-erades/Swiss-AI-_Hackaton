import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers.ts';

test('member screen is served with its CSS and JS', async () => {
  const srv = await startTestServer();
  try {
    const html = await fetch(srv.base + '/member.html');
    assert.equal(html.status, 200);
    assert.match(html.headers.get('content-type') ?? '', /text\/html/);
    const page = await html.text();
    assert.match(page, /TCS Scam Check/);
    assert.match(page, /Share with TCS \(anonymous\)/);

    const js = await fetch(srv.base + '/member.js');
    assert.equal(js.status, 200);
    assert.match(js.headers.get('content-type') ?? '', /javascript/);
    const code = await js.text();
    // Message content is only ever written with textContent; links are defanged, never made clickable.
    assert.doesNotMatch(code, /innerHTML|insertAdjacentHTML|document\.write/);
    assert.doesNotMatch(code, /createElement\(['"]a['"]\)/);

    const css = await fetch(srv.base + '/member.css');
    assert.equal(css.status, 200);
    assert.match(css.headers.get('content-type') ?? '', /text\/css/);
  } finally {
    await srv.close();
  }
});
