// Analyst console (public/analyst.html): pure helpers + the page is served.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers.ts';
import { ANALYST_PRESETS } from '../src/simulator/plans.ts';
// @ts-ignore plain browser module without types
import { buildTypeBody, keywordsByLanguage, redact, defang, suggestName, preselectSignals, topReasons } from '../public/analyst-lib.js';

test('console form body equals the demo CLI analyst step ({...preset, campaign_id})', () => {
  const preset = ANALYST_PRESETS['breakdown-verification-code'];
  const byLang = keywordsByLanguage(preset.keywords);
  const keywordsByLang = Object.fromEntries(Object.entries(byLang).map(([l, ks]) => [l, (ks as string[]).join(', ')]));
  const body = buildTypeBody({ name: preset.name, signals: preset.signals, keywordsByLang, warning_text: preset.warning_text, campaign_id: 'cmp-0007' });
  const cli = { ...preset, campaign_id: 'cmp-0007' };
  assert.equal(body.name, cli.name);
  assert.equal(body.warning_text, cli.warning_text);
  assert.equal(body.campaign_id, cli.campaign_id);
  assert.deepEqual([...body.signals].sort(), [...cli.signals].sort());
  assert.deepEqual([...body.keywords].sort(), [...cli.keywords].sort());
});

test('redaction: links defanged, e-mails and phone numbers masked, short numbers kept', () => {
  const out = redact('Pay CHF 1.50 at https://tcs-pay.example/x or mail help@evil.example, call +41 79 123 45 67 by 12.12.2026');
  assert.ok(out.includes('hxxps://tcs-pay[.]example/x'));
  assert.ok(!out.includes('https://'));
  assert.ok(out.includes('[e-mail]') && !out.includes('help@'));
  assert.ok(out.includes('[phone]') && !out.includes('123 45 67'));
  assert.ok(out.includes('CHF 1.50') && out.includes('12.12.2026'));
  assert.equal(defang('evil.example.invalid'), 'evil[.]example[.]invalid');
});

test('form pre-fill helpers', () => {
  assert.equal(suggestName({ label: 'x' }, { fingerprints: ['TCS | breakdown follow-up | send SMS code'] }), 'TCS: breakdown follow-up – send SMS code');
  // offline: named after what the messages ask for, never after the member's text (the name is public in the feed)
  assert.equal(suggestName({ label: 'Hallo Beat, Ihr Patrouilleur', top_signals: ['urgency', 'verification_code_request'] }, null), 'New scam asking for an SMS code');
  assert.equal(suggestName({ label: 'Hallo Beat, Ihr Patrouilleur' }, null), 'New scam type');
  const vocab = [{ id: 'unofficial_number', polarity: 'risk' }, { id: 'official_sender', polarity: 'benign' }];
  assert.deepEqual(preselectSignals({ top_signals: ['known_type_match', 'unofficial_number', 'official_sender', 'insufficient_context'] }, vocab), ['unofficial_number']);
  const reasons = topReasons([
    { verdict: { reasons: [{ signal: 'a', text_en: 'A', weight: 1 }, { signal: 'b', text_en: 'B', weight: -1 }] } },
    { verdict: { reasons: [{ signal: 'a', text_en: 'A', weight: 1 }] } },
  ]);
  assert.deepEqual(reasons, [{ signal: 'a', text: 'A', count: 2 }]);
});

test('GET /analyst.html and its scripts are served', async () => {
  const srv = await startTestServer();
  try {
    for (const [path, type] of [['/analyst.html', 'text/html'], ['/analyst.js', 'text/javascript'], ['/analyst-lib.js', 'text/javascript'], ['/analyst.css', 'text/css']]) {
      const res = await fetch(srv.base + path);
      assert.equal(res.status, 200, path);
      assert.ok(res.headers.get('content-type')?.startsWith(type), path);
      const text = await res.text();
      assert.ok(!/https?:\/\/(?!localhost)[a-z]/i.test(text.replace(/hxxps?:\/\//g, '')), `${path} must not load external resources`);
    }
  } finally {
    await srv.close();
  }
});
