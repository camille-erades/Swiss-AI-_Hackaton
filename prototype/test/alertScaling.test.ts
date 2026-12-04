// A lone "can't tell" is watched, not alerted; the analyst is alerted once a similar report arrives.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createService } from '../src/service.ts';
import { Store } from '../src/store.ts';

const msg = (n: string) => ({
  channel: 'sms' as const,
  text: `Hallo, hier ist Ihr TCS Team. Bitte rufen Sie uns kurz zurueck, es geht um Ihre Mitgliedschaft. Danke.${n}`,
  sender: { handle_or_number: '+1 202 555 0147' },
});

test('lone "can\'t tell" → watching, no alert; a similar second report → one new_type alert', async () => {
  const svc = createService({ store: new Store(), engine: { useLlm: false } });
  const a = await svc.submitReport(msg(''));
  assert.equal(a.verdict.verdict, 'uncertain');
  assert.equal(a.status, 'watching');
  assert.equal(a.handled_by, 'automatic');
  assert.equal(svc.listAlerts('open').length, 0);
  assert.equal(svc.counters().needed_human, 0);

  const b = await svc.submitReport(msg(' Freundliche Grüsse'));
  assert.equal(b.verdict.campaign_id, a.verdict.campaign_id, 'grouped');
  const alerts = svc.listAlerts('open');
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].kind, 'new_type');
  assert.equal(svc.getReport(a.id).status, 'needs_review');
  assert.equal(svc.getReport(b.id).status, 'needs_review');
  assert.equal(svc.counters().needed_human, 2);
});

test('junk like "Hallo wie gehts" opens no alert on its own', async () => {
  const svc = createService({ store: new Store(), engine: { useLlm: false } });
  const r = await svc.submitReport({ channel: 'sms', text: 'Hallo wie gehts' });
  assert.equal(r.verdict.verdict, 'uncertain');
  assert.ok(r.verdict.signals.includes('insufficient_context'));
  assert.equal(svc.listAlerts('open').length, 0);
});
