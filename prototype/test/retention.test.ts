// Retention: shared reports older than RETENTION_DAYS are deleted, with campaigns and alerts left empty.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createService } from '../src/service.ts';
import { Store } from '../src/store.ts';

test('purgeExpired deletes old reports, empty campaigns and their alerts; keeps recent ones and types', async () => {
  let clock = new Date('2026-10-01T10:00:00Z');
  const store = new Store();
  const svc = createService({ store, engine: { useLlm: false }, now: () => clock });
  const old = await svc.submitReport({ channel: 'sms', text: 'Hallo wie gehts, alles gut bei dir? Lange nichts gehört.' });
  clock = new Date('2026-11-25T10:00:00Z');
  const recent = await svc.submitReport({ channel: 'sms', text: 'Ihr Paket konnte nicht zugestellt werden. Zahlen Sie 1.99 CHF: https://post-ch.example.top/pay' });
  clock = new Date('2026-12-04T10:00:00Z');

  const n = svc.purgeExpired(30);
  assert.equal(n.reports, 1);
  assert.equal(store.data.reports[old.id], undefined);
  assert.ok(store.data.reports[recent.id]);
  for (const c of Object.values(store.data.campaigns)) assert.ok(!c.report_ids.includes(old.id));
  for (const a of Object.values(store.data.alerts)) assert.ok(store.data.reports[a.report_id], 'no alert points to a deleted report');
  assert.equal(svc.counters().reports, 1);
});

test('purgeExpired(0) keeps everything', async () => {
  const store = new Store();
  const svc = createService({ store, engine: { useLlm: false }, now: () => new Date('2020-01-01T00:00:00Z') });
  await svc.submitReport({ channel: 'sms', text: 'Test message with some words in it for the check.' });
  assert.equal(svc.purgeExpired(0).reports, 0);
  assert.equal(Object.keys(store.data.reports).length, 1);
});
