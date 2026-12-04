// Rehearsal findings in the online simulator: the model's type name was a person's name, keywords
// included links / wildcards / "24h", and a jury message was never sent as typed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Store } from '../src/store.ts';
import { createService } from '../src/service.ts';
import { createSimulator, validateGenerated } from '../src/simulator/index.ts';
import { usableKeyword } from '../src/simulator/online.ts';

const MESSAGES = [
  { language: 'de', text: 'TCS: Ihre Mitgliedschaft läuft heute ab. Verlängern Sie jetzt für CHF 1.00 unter https://tcs-renew.example/a' },
  { language: 'fr', text: 'TCS : votre adhésion expire aujourd’hui. Prolongez pour CHF 1.00 ici : https://tcs-renew.example/b' },
  { language: 'it', text: 'TCS: la sua adesione scade oggi. Rinnovi ora per CHF 1.00 qui: https://tcs-renew.example/c' },
  { language: 'en', text: 'TCS: your membership expires today. Renew now for CHF 1.00 here: https://tcs-renew.example/d' },
];
const OUTPUT = {
  label: 'Fake TCS membership renewal for CHF 1',
  channel: 'sms',
  sender_name: 'TCS',
  sender: '+44 7700 900111',
  messages: MESSAGES,
  analyst: {
    name: 'Marco Tessler',
    keywords: ['CHF 1', '24h', 'https://*.invalid', 'tcs-renew.example', 'Mitgliedschaft läuft', 'adhésion expire', 'membership expires'],
    warning_text: 'TCS never asks for renewal payments by SMS link.',
  },
};

test('validateGenerated: type name is never the model\'s "name" field (a person); keywords are words', () => {
  const g = validateGenerated(JSON.stringify(OUTPUT), { minMessages: 3, languages: ['de', 'fr', 'it', 'en'] });
  assert.equal(g.analyst.name, 'Fake TCS membership renewal for CHF 1');
  assert.deepEqual(g.analyst.keywords, ['Mitgliedschaft läuft', 'adhésion expire', 'membership expires']);
  const g2 = validateGenerated(JSON.stringify({ ...OUTPUT, analyst: { ...OUTPUT.analyst, type_name: 'Fake renewal paid by link' } }), { minMessages: 3, languages: ['de', 'fr', 'it', 'en'] });
  assert.equal(g2.analyst.name, 'Fake renewal paid by link');
});

test('usableKeyword', () => {
  for (const k of ['Bestätigungscode', 'code à 6 chiffres', 'e-Charging', 'QR-Code scannen']) assert.ok(usableKeyword(k), k);
  for (const k of ['24h', 'CHF 1', 'https://*.test', 'tcs-renew.example', 'www.tcs', 'info@x', '*.invalid']) assert.ok(!usableKeyword(k), k);
});

test('online jury message: the typed text is sent first, the generated variants follow', async () => {
  const server = createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(OUTPUT) } }] }));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const { port } = server.address() as AddressInfo;
  try {
    const svc = createService({ store: new Store(), engine: { useLlm: false } });
    const sim = createSimulator({ submit: svc.submitReport, counters: svc.counters, llm: { baseUrl: `http://127.0.0.1:${port}/v1`, apiKey: 'k', model: 'm' }, sleep: async () => {} });
    const typed = 'Hallo, hier ist die TCS Kundenbetreuung. Ihr Ausweis ist abgelaufen, bitte Kreditkarte bestätigen.';
    const s = await sim.simulate({ mode: 'online', text: typed, channel: 'sms', variants: 2, phase: 'all', wait: true });
    const plan = sim.currentPlan()!;
    assert.equal(plan.generated_by, 'llm');
    assert.equal(plan.first.input.text, typed);
    assert.equal(plan.first.seq, 1);
    assert.equal(plan.wave[0].input.text, MESSAGES[0].text.replace('tcs-renew.example', plan.wave[0].input.text!.match(/https:\/\/([^/]+)/)![1]));
    const seqs = [plan.first, ...plan.wave, ...plan.next].map((m) => m.seq);
    assert.deepEqual(seqs, seqs.map((_, i) => i + 1));
    assert.equal(s.sent[0].role, 'first');
    assert.ok(s.sent[0].preview.startsWith('Hallo, hier ist die TCS Kundenbetreuung'));
  } finally {
    server.close();
  }
});
