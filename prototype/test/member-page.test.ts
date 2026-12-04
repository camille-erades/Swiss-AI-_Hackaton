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
    // The pill says "Connected" (not "Online", which read as "AI on" in offline mode).
    assert.match(code, /Connected · AI check:/);
    assert.doesNotMatch(code, /`Online ·/);
    // My report ids survive a reload; storage access is always guarded.
    assert.match(code, /restoreReports\(\)/);
    for (const m of code.matchAll(/localStorage\.(getItem|setItem)/g)) {
      const before = code.slice(Math.max(0, (m.index ?? 0) - 200), m.index);
      assert.match(before, /try \{/, 'localStorage access must be inside try/catch');
    }

    const css = await fetch(srv.base + '/member.css');
    assert.equal(css.status, 200);
    assert.match(css.headers.get('content-type') ?? '', /text\/css/);
  } finally {
    await srv.close();
  }
});
