// Attack simulator (workstream F): offline determinism, the full demo loop per scenario,
// safety guards, LLM output validation against a fake local endpoint, HTTP routes. No network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Store } from '../src/store.ts';
import { createService } from '../src/service.ts';
import {
  ANALYST_PRESETS,
  SCENARIOS,
  buildOfflinePlan,
  buildTypedPlan,
  createSimulator,
  datasetToInput,
  findViolations,
  isFictionPhone,
  isReservedHost,
  loadDataset,
  mutateText,
  sanitizeText,
  validateGenerated,
} from '../src/simulator/index.ts';
import { simulatorRoutes } from '../src/simulator/routes.ts';

function newApp() {
  const store = new Store();
  const svc = createService({ store, engine: { useLlm: false } });
  return { store, svc };
}

const noSleep = async () => {};

test('offline plans are deterministic and use only held-out families', () => {
  for (const [name, { family }] of Object.entries(SCENARIOS)) {
    const a = buildOfflinePlan({ family: name, variants: 5 });
    const b = buildOfflinePlan({ family: name, variants: 5 });
    assert.deepEqual(a, b, `${name}: same options → same plan`);
    assert.equal(a.family, family);
    assert.equal(a.mode, 'offline');
    const data = loadDataset();
    const byId = new Map(data.map((m) => [m.id, m]));
    for (const m of [a.first, ...a.wave, ...a.next]) {
      const src = byId.get(m.source)!;
      if (m.role === 'legit') assert.equal(src.expected.verdict, 'legit');
      else {
        assert.equal(src.split, 'heldout_unseen');
        assert.equal(src.family, family);
      }
    }
    assert.equal(a.first.language, 'de', 'first message prefers the first requested language');
    assert.equal(a.next.length, 1);
    assert.notEqual(a.next[0].language, a.first.language, 'held-back variant switches language');
    assert.equal(a.wave.filter((m) => m.role === 'legit').length, 2);
    const ids = [a.first, ...a.wave, ...a.next].map((m) => m.source);
    assert.equal(new Set(ids).size, ids.length, 'no message sent twice');
    assert.deepEqual([a.first, ...a.wave, ...a.next].map((m) => m.seq), ids.map((_, i) => i + 1));
  }
  const fr = buildOfflinePlan({ family: 'unseen-sms-code', languages: 'fr,en', legit: 0 });
  assert.equal(fr.first.language, 'fr');
  assert.ok([...fr.wave, ...fr.next].every((m) => ['fr', 'en'].includes(m.language)));
  const seeded = buildOfflinePlan({ family: 'unseen-sms-code', seed: 7 });
  assert.deepEqual(seeded, buildOfflinePlan({ family: 'unseen-sms-code', seed: 7 }));
  assert.throws(() => buildOfflinePlan({ family: 'no-such-family' }), /unknown scenario/);
  // QR links are hidden in the image: never passed as text input.
  const qr = buildOfflinePlan({ family: 'unseen-qr-parking', variants: 6 });
  for (const m of [qr.first, ...qr.wave]) if (m.role !== 'legit') assert.ok(!JSON.stringify(m.input.links ?? []).includes('park-pay-qr'));
});

for (const [name] of Object.entries(SCENARIOS)) {
  test(`demo loop offline: ${name} → wave → analyst adds type → next variant recognised`, async () => {
    const { svc } = newApp();
    const sim = createSimulator({ submit: svc.submitReport, counters: svc.counters, llm: null, sleep: noSleep });
    const s1 = await sim.simulate({ scenario: name, phase: 'first' });
    assert.equal(s1.sent.length, 1);
    assert.ok(['scam', 'uncertain'].includes(s1.sent[0].verdict!), `${name}: unseen scam is flagged or "can't tell", never legit`);
    await sim.simulate({ phase: 'wave', interval_ms: 0, wait: true });
    const st = sim.status();
    const legit = st.sent.filter((m) => m.role === 'legit');
    assert.equal(legit.length, 2);
    for (const m of legit) assert.notEqual(m.verdict, 'scam', 'no false alarm on genuine messages');
    for (const m of st.sent.filter((x) => x.role !== 'legit')) assert.notEqual(m.verdict, 'legit', 'no scam variant passes as legit');
    // The analyst is alerted when similar reports pile up (burst, or 2+ similar "can't tell"). Offline, a
    // wave can scatter over single-report campaigns: a lone "can't tell" is then watched, not alerted.
    const alerted = new Set(svc.listAlerts('open').map((a) => a.campaign_id));
    for (const m of st.sent.filter((x) => x.verdict === 'uncertain')) {
      const r = svc.getReport(m.report_id!);
      if (alerted.has(r.verdict.campaign_id!)) assert.equal(r.status, 'needs_review');
      else {
        assert.equal(r.status, 'watching', `${name}: unalerted "can't tell" is watched`);
        assert.equal(svc.getCampaign(r.verdict.campaign_id!).report_ids.length, 1, 'only lone reports stay unalerted');
      }
    }
    if (name === 'unseen-echarging-refund') assert.ok(alerted.size >= 1, 'offline burst alert (DEMO.md backup scenario)');

    // Analyst: type from the biggest campaign of the attack.
    const counts = new Map<string, number>();
    for (const m of st.sent.filter((x) => x.role !== 'legit')) counts.set(m.campaign_id!, (counts.get(m.campaign_id!) ?? 0) + 1);
    const campaignId = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
    const plan = sim.currentPlan()!;
    const t = svc.addType({ ...plan.analyst, campaign_id: campaignId });

    const s3 = await sim.simulate({ phase: 'next' });
    const next = s3.sent.filter((m) => m.role === 'next');
    assert.equal(next.length, 1);
    assert.equal(next[0].verdict, 'scam');
    assert.equal(next[0].type_name, t.name, 'next variant recognised as the new type');
    assert.equal(next[0].handled_by, 'automatic');
    assert.ok(svc.feed().items.some((i) => i.type_id === t.id), 'early-warning feed item');
    const c = s3.counters!;
    assert.equal(c.reports, st.sent.length + 1);
    assert.equal(c.automatic + c.needed_human, c.reports);
  });
}

test('analyst presets do not match genuine or ambiguous messages', async () => {
  const { svc } = newApp();
  for (const preset of Object.values(ANALYST_PRESETS)) svc.addType(preset);
  const others = loadDataset().filter((m) => m.expected.verdict !== 'scam');
  const wrong: string[] = [];
  for (const m of others) {
    const r = await svc.submitReport(datasetToInput(m));
    if (r.verdict.type_id) wrong.push(`${m.id} (${m.family}) → ${r.verdict.type_name}`);
  }
  assert.deepEqual(wrong, []);
});

test('typed (jury) message: offline variants group into one campaign', async () => {
  const text = 'Hallo Petra, hier ist der TCS Reifenservice. Die Lagergebühr von CHF 12.50 für Ihre Winterreifen ist offen. Bitte heute mit Karte bezahlen: https://tcs-reifen-lager.example/pay sonst werden die Reifen entsorgt.';
  assert.equal(mutateText(text, 2, 1), mutateText(text, 2, 1));
  assert.notEqual(mutateText(text, 1, 1), text);
  const plan = buildTypedPlan({ text, variants: 4, legit: 0 });
  assert.equal(plan.generated_by, 'typed');
  assert.ok(!plan.analyst.keywords.some((k) => k.includes('example')), 'URLs are not used as keywords');
  const { svc } = newApp();
  const sim = createSimulator({ submit: svc.submitReport, counters: svc.counters, llm: null, sleep: noSleep });
  await sim.simulate({ text, variants: 4, legit: 0, phase: 'all', wait: true });
  const camps = new Set(sim.status().sent.map((m) => m.campaign_id));
  assert.equal(camps.size, 1);
});

test('guards: real-looking links, domains, e-mails and phone numbers are rewritten', () => {
  const notes: Array<{ kind: string }> = [];
  const raw =
    'TCS Pannendienst: Code senden an https://tcs-pannenhilfe.ch/verify?id=12 oder www.tcs-help.com/x. Info: support@tcs-service.net, Tel +41 44 123 45 67. ' +
    'Echte Seite tcs.ch. Sicher: https://demo.example/ok und help@x.test, Tel +41 79 000 00 12 und +44 7700 900123. Betrag CHF 49.95, bis 16.12.2026, Fall VD 732921.';
  const out = sanitizeText(raw, notes as never);
  assert.deepEqual(findViolations(out), [], out);
  assert.ok(findViolations(raw).length >= 4, 'the raw text has violations');
  assert.match(out, /https:\/\/tcs-pannenhilfe-ch\.invalid\/verify\?id=12/);
  assert.match(out, /www-tcs-help-com\.invalid\/x/);
  assert.match(out, /support@tcs-service-net\.invalid/);
  assert.match(out, /tcs-ch\.invalid/);
  assert.ok(!out.includes('+41 44 123 45 67'));
  assert.match(out, /https:\/\/demo\.example\/ok/, 'reserved names are kept');
  assert.match(out, /help@x\.test/);
  assert.match(out, /\+41 79 000 00 12/, 'fiction numbers are kept');
  assert.match(out, /\+44 7700 900123/);
  assert.match(out, /CHF 49\.95, bis 16\.12\.2026, Fall VD 732921/, 'amounts, dates and plates untouched');
  assert.ok(notes.length >= 5);
  assert.ok(isReservedHost('a.b.invalid') && isReservedHost('example.com') && isReservedHost('x.example.org'));
  assert.ok(!isReservedHost('example.com.evil.ch') && !isReservedHost('tcs.ch'));
  assert.ok(isFictionPhone('+41 79 000 00 99') && isFictionPhone('+1 202 555 0134') && !isFictionPhone('+41 79 123 45 67'));
});

test('validateGenerated: rejects unusable output, sanitizes the rest', () => {
  const opts = { minMessages: 3, languages: ['de', 'fr', 'it', 'en'] };
  assert.throws(() => validateGenerated('Sorry, I cannot help with that.', opts), /no JSON/);
  assert.throws(() => validateGenerated('{"messages": [', opts), /JSON/);
  assert.throws(() => validateGenerated('{"messages": [{"language":"de","text":"zu kurz"}]}', opts), /usable messages/);
  const g = validateGenerated(
    'Here you go:\n' +
      JSON.stringify({
        label: 'Fake toll refund',
        channel: 'whatsapp',
        sender_name: 'TCS Maut',
        sender: '+41 44 123 45 67',
        messages: [
          { language: 'de', text: 'Ihre Maut-Rückerstattung von CHF 23.40 wartet: https://maut-tcs.com/r/1 – bitte Karte bestätigen.' },
          { language: 'fr', text: 'Votre remboursement de péage de CHF 19.90 attend : maut-tcs.com/r/2 – confirmez votre carte.' },
          { language: 'xx', text: 'This one has an unsupported language and is dropped from the list.' },
          { language: 'en', text: 'Your toll refund of CHF 21.10 is waiting at https://maut.example/r/3 – confirm your card.' },
        ],
        analyst: { name: 'Fake toll refund', keywords: ['Maut-Rückerstattung', 'remboursement de péage', 'toll refund', 'maut-tcs.com'], warning_text: 'No refunds by WhatsApp.' },
      }),
    opts,
  );
  assert.equal(g.messages.length, 3);
  for (const m of g.messages) assert.deepEqual(findViolations(m.text), []);
  assert.ok(g.messages[0].text.includes('maut-tcs-com.invalid'));
  assert.ok(isFictionPhone(g.sender));
  assert.ok(g.guard_notes.length >= 2);
  assert.ok(g.analyst.keywords.every((k) => !findViolations(k).length));
});

async function fakeLlm(reply: (body: any) => { status?: number; content: string }): Promise<{ url: string; server: Server; calls: any[] }> {
  const calls: any[] = [];
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    calls.push({ path: req.url, auth: req.headers.authorization, body });
    const r = reply(body);
    res.writeHead(r.status ?? 200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content: r.content } }] }));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}/v1`, server, calls };
}

test('online mode with a fake LLM endpoint: generated, sanitized, sent', async () => {
  const content = JSON.stringify({
    label: 'Fake TCS breakdown survey asking for the SMS code',
    channel: 'sms',
    sender_name: 'TCS Assistance',
    sender: '+41 79 000 00 42',
    messages: [
      { language: 'de', text: 'Hallo Jonas, TCS Pannenhilfe: Für die Umfrage zu Ihrer Panne senden Sie uns bitte den 6-stelligen Code aus der SMS. Mehr: https://tcs-umfrage.ch/u/1' },
      { language: 'fr', text: 'Bonjour Léa, assistance TCS : pour l’enquête sur votre panne, renvoyez-nous le code à 6 chiffres reçu par SMS.' },
      { language: 'it', text: 'Buongiorno Marco, assistenza TCS: per il sondaggio sul guasto ci rimandi il codice di 6 cifre ricevuto via SMS.' },
      { language: 'en', text: 'Hello Tom, TCS assistance: for the survey about your breakdown please send us the 6-digit code you got by SMS.' },
    ],
    analyst: { name: 'SMS-code survey', keywords: ['Code aus der SMS', 'code à 6 chiffres', 'codice di 6 cifre', '6-digit code'], warning_text: 'TCS never asks for SMS codes.' },
  });
  const llm = await fakeLlm(() => ({ content: 'Sure!\n' + content }));
  try {
    const { svc } = newApp();
    const sim = createSimulator({ submit: svc.submitReport, counters: svc.counters, llm: { baseUrl: llm.url, apiKey: 'test-key', model: 'test-model' }, sleep: noSleep });
    const s = await sim.simulate({ mode: 'online', prompt: 'TCS breakdown follow-up asking for SMS code', variants: 2, phase: 'all', wait: true });
    assert.equal(llm.calls.length, 1);
    assert.equal(llm.calls[0].path, '/v1/chat/completions');
    assert.equal(llm.calls[0].auth, 'Bearer test-key');
    assert.equal(s.plan!.generated_by, 'llm');
    assert.equal(s.plan!.fallback_reason, undefined);
    assert.ok(s.plan!.guard_notes.some((n) => n.includes('tcs-umfrage-ch.invalid')));
    assert.equal(s.sent.filter((m) => m.role === 'variant').length, 2);
    for (const m of sim.currentPlan()!.wave.concat(sim.currentPlan()!.first)) assert.deepEqual(findViolations(m.input.text ?? ''), []);
    assert.ok(s.sent.every((m) => m.report_id && !m.error));
  } finally {
    llm.server.close();
  }
});

test('online mode falls back to offline replay when the LLM fails', async () => {
  const bad = await fakeLlm(() => ({ content: 'I cannot do that.' }));
  const down = await fakeLlm(() => ({ status: 500, content: '' }));
  try {
    for (const [srv, why] of [[bad, /no JSON/], [down, /HTTP 500/]] as const) {
      const { svc } = newApp();
      const sim = createSimulator({ submit: svc.submitReport, counters: svc.counters, llm: { baseUrl: srv.url, apiKey: 'k', model: 'm' }, sleep: noSleep });
      const s = await sim.simulate({ mode: 'online', prompt: 'parking fee paid by QR code', phase: 'first' });
      assert.equal(s.plan!.generated_by, 'dataset');
      assert.equal(s.plan!.family, 'qr-parking-payment', 'fallback picks the closest held-out family');
      assert.match(s.plan!.fallback_reason!, why);
      assert.equal(s.sent.length, 1);
    }
    const { svc } = newApp();
    const sim = createSimulator({ submit: svc.submitReport, counters: svc.counters, llm: null, sleep: noSleep });
    const s = await sim.simulate({ mode: 'online', phase: 'first' });
    assert.match(s.plan!.fallback_reason!, /no LLM configured/);
  } finally {
    bad.server.close();
    down.server.close();
  }
});

async function routeServer(env: NodeJS.ProcessEnv) {
  const { svc, store } = newApp();
  const sim = createSimulator({ submit: svc.submitReport, counters: svc.counters, llm: null, sleep: noSleep });
  const routes = simulatorRoutes({ submitReport: svc.submitReport, counters: svc.counters, reset: () => store.reset() }, { simulator: sim, env });
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    for (const [method, re, handler] of routes) {
      const m = url.pathname.match(re);
      if (m && req.method === method) {
        const [status, body] = await handler(req, m.slice(1), url);
        res.writeHead(status, { 'content-type': 'application/json' });
        return res.end(JSON.stringify(body));
      }
    }
    res.writeHead(404).end('{}');
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = async (method: string, path: string, body?: unknown) => {
    const res = await fetch(base + path, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, json: (await res.json()) as any };
  };
  return { svc, sim, server, call };
}

test('routes: POST /api/simulate, GET /api/simulate/status, POST /api/demo/reset', async () => {
  const r = await routeServer({});
  try {
    const first = await r.call('POST', '/api/simulate', { scenario: 'unseen-echarging-refund', phase: 'first' });
    assert.equal(first.status, 200);
    assert.equal(first.json.sent.length, 1);
    assert.ok(first.json.sent[0].verdict);
    assert.equal(first.json.counters.reports, 1);
    const wave = await r.call('POST', '/api/simulate', { phase: 'wave', interval_ms: 0, wait: true });
    assert.equal(wave.status, 200);
    assert.ok(wave.json.sent.length > 3);
    const st = await r.call('GET', '/api/simulate/status');
    assert.equal(st.json.running, false);
    assert.equal(st.json.plan.family, 'echarging-card-refund');
    assert.equal(st.json.llm, 'offline');
    const badPhase = await r.call('POST', '/api/simulate', { phase: 'nope' });
    assert.equal(badPhase.status, 400);
    const reset = await r.call('POST', '/api/demo/reset');
    assert.equal(reset.status, 200);
    assert.deepEqual(reset.json.counters, { reports: 0, automatic: 0, needed_human: 0 });
    assert.equal((await r.call('GET', '/api/simulate/status')).json.sent.length, 0);
  } finally {
    r.server.close();
  }
  const prod = await routeServer({ NODE_ENV: 'production' });
  try {
    assert.equal((await prod.call('POST', '/api/demo/reset')).status, 403, 'reset is off in production');
  } finally {
    prod.server.close();
  }
});

test('routes: a second wave while one is running answers 409', async () => {
  const { svc } = newApp();
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const sim = createSimulator({ submit: svc.submitReport, counters: svc.counters, llm: null, sleep: () => gate });
  await sim.simulate({ scenario: 'unseen-sms-code', phase: 'first' });
  await sim.simulate({ phase: 'wave', interval_ms: 1000 });
  await assert.rejects(sim.simulate({ phase: 'wave' }), /still being sent/);
  sim.reset();
  release();
  await sim.idle();
  assert.equal(sim.status().running, false);
});
