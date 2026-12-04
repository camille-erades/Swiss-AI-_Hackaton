// TCS Call Guard, campaigns + analyst console (DESIGN §5.3): calls from the same displayed number join one
// campaign; the seeded earlier calls + the live call raise one burst alert; text grouping is unchanged.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Store } from '../src/store.ts';
import { createService } from '../src/service.ts';
import { createDefaultCampaignEngine, callerNumberKey } from '../src/campaigns/index.ts';
import type { Report, ReportInput, VerdictLabel } from '../src/types.ts';
import { startTestServer, api } from './helpers.ts';
import { channelLabel, callerNumberLines, claimedIdentitiesText, suggestName, draftWarning, isCallCampaign } from '../public/analyst-lib.js';
import { campaignInsight, clearLanguage, guessLanguage } from '../src/analyst/routes.ts';

const PUBLIC = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
const SEED = JSON.parse(readFileSync(join(PUBLIC, 'calls', 'seed-calls.json'), 'utf8')) as { reports: ReportInput[] };
const NUMBER = '+41 58 000 00 17';

// Caller turns of the German stage cut (DESIGN §3.2), joined as the member page sends them.
const STAGE_CALLER_TEXT = [
  'Grüezi Frau Huber, Wachtmeister Keller, Kantonspolizei Zürich. Wir haben eine Bande festgenommen, Ihr Name stand auf deren Liste.',
  'Sprechen Sie mit niemandem darüber, auch nicht mit Ihrer Bank. Und legen Sie nicht auf.',
  'Ein Kollege in Zivil holt heute noch Ihr Bargeld und Ihren Schmuck bei Ihnen ab.',
].join('\n');

function liveCall(number = NUMBER): ReportInput {
  return { channel: 'call', text: STAGE_CALLER_TEXT, sender: { name: 'Kantonspolizei Zürich', handle_or_number: number }, share_with_tcs: true };
}

function offlineService() {
  const store = new Store();
  return { store, svc: createService({ store, engine: { useLlm: false } }) };
}

test('seed file: two shared calls from the same fiction-range number', () => {
  assert.equal(SEED.reports.length, 2);
  for (const r of SEED.reports) {
    assert.equal(r.channel, 'call');
    assert.equal(r.share_with_tcs, true);
    assert.equal(r.sender?.handle_or_number, NUMBER);
    assert.match(r.sender?.handle_or_number ?? '', /^\+41 58 000 00 \d\d$/);
  }
  assert.deepEqual(SEED.reports.map((r) => r.sender?.name), ['Staatsanwaltschaft Zürich', 'Police cantonale']);
});

test('two seeded calls + the live call with other wording → one campaign, one burst alert', async () => {
  const { store, svc } = offlineService();
  const seeded = [];
  for (const body of SEED.reports) seeded.push(await svc.submitReport(body));
  assert.ok(seeded.every((r) => r.verdict.verdict !== 'legit'));
  assert.equal(seeded[0].verdict.campaign_id, seeded[1].verdict.campaign_id, 'DE and FR seed share a campaign by number');
  assert.equal(Object.keys(store.data.alerts).length, 0, 'two calls: no alert yet');

  const live = await svc.submitReport(liveCall());
  assert.notEqual(live.verdict.verdict, 'legit');
  assert.equal(live.verdict.campaign_id, seeded[0].verdict.campaign_id);
  const campaigns = Object.values(store.data.campaigns);
  assert.equal(campaigns.length, 1);
  assert.equal(campaigns[0].report_ids.length, 3);
  const alerts = Object.values(store.data.alerts);
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].kind, 'burst');
  assert.equal(alerts[0].report_id, live.id);
  assert.match(alerts[0].reason_en, /3 of them are phone calls from the same displayed number \(numbers can be faked\)/);
  assert.equal(live.handled_by, 'human');
  // Member data is masked before storing: the member's name said by the caller is not kept.
  assert.ok(!store.data.reports[live.id].text.includes('Huber'));
  assert.equal(store.data.reports[live.id].sender.handle_or_number, NUMBER);
});

test('other spellings of the same number join; a different number does not', async () => {
  const { store, svc } = offlineService();
  const a = await svc.submitReport(SEED.reports[0]);
  const b = await svc.submitReport(liveCall('058 000 00 17'));
  const c = await svc.submitReport(liveCall('0041580000017'));
  assert.equal(b.verdict.campaign_id, a.verdict.campaign_id);
  assert.equal(c.verdict.campaign_id, a.verdict.campaign_id);
  const other = await svc.submitReport({ ...SEED.reports[1], sender: { name: 'Police cantonale', handle_or_number: '+41 58 000 00 42' } });
  assert.notEqual(other.verdict.campaign_id, a.verdict.campaign_id, 'FR wording, other number: not joined (offline wording does not link DE and FR)');
  assert.equal(Object.keys(store.data.campaigns).length, 2);
});

test('a private call check stores and groups nothing', async () => {
  const { store, svc } = offlineService();
  await svc.submitReport(SEED.reports[0]);
  const priv = await svc.submitReport({ ...liveCall(), share_with_tcs: false });
  assert.equal(priv.verdict.campaign_id, undefined);
  assert.equal(Object.keys(store.data.reports).length, 1);
  assert.equal(store.data.campaigns['cmp-0001'].report_ids.length, 1);
});

test('callerNumberKey: international form; withheld, emergency and short numbers give no key', () => {
  assert.equal(callerNumberKey('+41 58 000 00 17'), '41580000017');
  assert.equal(callerNumberKey('0041 58 000 00 17'), '41580000017');
  assert.equal(callerNumberKey('058 000 00 17'), '41580000017');
  assert.equal(callerNumberKey('+41 79 000 00 05'), '41790000005');
  for (const none of ['', undefined, 'withheld', 'Unbekannt', 'anonymous', '117', '112', '144', '1414', '+41 117', '0800']) {
    assert.equal(callerNumberKey(none), '', String(none));
  }
});

// ---- campaign engine on hand-made reports (verdicts that the offline engine cannot produce for calls) ----

let n = 0;
function mk(channel: string, text: string, number: string, verdict: VerdictLabel = 'scam'): Report {
  n++;
  return {
    id: `rep-t${n}`,
    created_at: new Date(Date.UTC(2026, 11, 5, 0, 0, n)).toISOString(),
    channel: channel as Report['channel'],
    subject: '',
    text,
    sender: { name: '', address: '', handle_or_number: number, reply_to: '' },
    links: [],
    attachments: [],
    share_with_tcs: true,
    verdict: { verdict, confidence: 0.8, reasons: [], signals: [], score: verdict === 'scam' ? 3 : verdict === 'legit' ? -3 : 0, wording_engine: 'offline-rules', engine_version: 'test' },
    status: 'auto',
    handled_by: 'automatic',
  };
}

function assignAll(reports: Report[]) {
  const store = new Store();
  const engine = createDefaultCampaignEngine({ semantic: null });
  const out = reports.map((r) => {
    store.data.reports[r.id] = r;
    return engine.assign(r, store);
  });
  return { store, out };
}

const T1 = 'Hier spricht die Kantonspolizei. Ein Beamter holt Ihr Bargeld ab.';
const T2 = 'Bonjour, ici votre banque, service de fraude. Un coursier passera chercher votre carte.';
const T3 = 'Hello, this is Microsoft support. Your computer has a virus, please install the remote tool now.';

test('different wording, same number: calls join by number', () => {
  const { out } = assignAll([mk('call', T1, NUMBER), mk('call', T2, NUMBER), mk('call', T3, '+41580000017')]);
  assert.equal(new Set(out.map((o) => o.campaign.id)).size, 1);
  assert.equal(out[1].alert, undefined);
  assert.equal(out[2].alert?.kind, 'burst');
  // with a "can't tell" call among them, the usual new-type rule applies at two reports
  const unclear = assignAll([mk('call', T1, NUMBER), mk('call', T2, NUMBER, 'uncertain')]);
  assert.equal(unclear.out[1].campaign.id, unclear.out[0].campaign.id);
  assert.equal(unclear.out[1].alert?.kind, 'new_type');
});

test('same number but one report "legit" → not joined by number', () => {
  const { out } = assignAll([mk('call', T1, NUMBER, 'legit'), mk('call', T2, NUMBER)]);
  assert.notEqual(out[0].campaign.id, out[1].campaign.id);
  const r = assignAll([mk('call', T1, NUMBER), mk('call', T2, NUMBER, 'legit')]);
  assert.notEqual(r.out[0].campaign.id, r.out[1].campaign.id);
});

test('emergency short numbers and withheld numbers never join by number', () => {
  for (const num of ['117', '112', '+41 117', 'withheld', '']) {
    const { out } = assignAll([mk('call', T1, num), mk('call', T2, num), mk('call', T3, num)]);
    assert.equal(new Set(out.map((o) => o.campaign.id)).size, 3, `number "${num}"`);
    assert.ok(out.every((o) => !o.alert));
  }
});

test('text reports never join by number (grouping of messages unchanged)', () => {
  const { out } = assignAll([mk('sms', T1, NUMBER), mk('sms', T2, NUMBER), mk('whatsapp', T3, NUMBER)]);
  assert.equal(new Set(out.map((o) => o.campaign.id)).size, 3);
  // and a call does not join a text campaign by number
  const mixed = assignAll([mk('sms', T1, NUMBER), mk('call', T2, NUMBER)]);
  assert.notEqual(mixed.out[0].campaign.id, mixed.out[1].campaign.id);
});

test('a known type still wins over the number', () => {
  const store = new Store();
  const engine = createDefaultCampaignEngine({ semantic: null });
  const a = mk('call', T1, NUMBER);
  store.data.reports[a.id] = a;
  const ca = engine.assign(a, store).campaign;
  const typed = mk('sms', 'Your parcel is waiting, pay the customs fee here.', '+41 79 000 00 01');
  typed.verdict.type_id = 'type-0001';
  store.data.reports[typed.id] = typed;
  const ct = engine.assign(typed, store).campaign;
  ct.type_id = 'type-0001';
  const b = mk('call', T2, NUMBER);
  b.verdict.type_id = 'type-0001';
  store.data.reports[b.id] = b;
  assert.equal(engine.assign(b, store).campaign.id, ct.id);
  assert.notEqual(ct.id, ca.id);
});

// ---- insight + console helpers ----

test('insight returns caller_numbers and claimed_identities', async () => {
  const srv = await startTestServer();
  try {
    for (const body of SEED.reports) assert.equal((await api(srv.base, 'POST', '/api/reports', body)).status, 201);
    const live = await api(srv.base, 'POST', '/api/reports', liveCall('058 000 00 17'));
    const id = live.json.verdict.campaign_id;
    const ins = await api(srv.base, 'GET', `/api/campaigns/${id}/insight`);
    assert.equal(ins.status, 200);
    assert.deepEqual(ins.json.caller_numbers, { [NUMBER]: 3 });
    assert.deepEqual(ins.json.claimed_identities, { 'Staatsanwaltschaft Zürich': 1, 'Police cantonale': 1, 'Kantonspolizei Zürich': 1 });
    assert.deepEqual(ins.json.channels, { call: 3 });
    assert.deepEqual(ins.json.languages, { de: 2, fr: 1 });
    const alerts = await api(srv.base, 'GET', '/api/alerts?status=open');
    assert.equal(alerts.json.length, 1);
    assert.equal(alerts.json[0].kind, 'burst');
    // a text campaign has empty call fields
    const sms = await api(srv.base, 'POST', '/api/reports', { channel: 'sms', text: 'Ihr Paket wartet. Zollgebühr hier bezahlen: https://parcel-fee.example/pay', sender: { handle_or_number: NUMBER } });
    const insSms = await api(srv.base, 'GET', `/api/campaigns/${sms.json.verdict.campaign_id}/insight`);
    assert.deepEqual(insSms.json.caller_numbers, {});
    assert.notEqual(sms.json.verdict.campaign_id, id);
  } finally {
    await srv.close();
  }
});

test('console helpers: ☎ chip, "can be faked" line, claimed identities', () => {
  assert.equal(channelLabel('call'), '☎ call');
  assert.equal(channelLabel('sms'), 'sms');
  const ins = { caller_numbers: { [NUMBER]: 3, withheld: 1 }, claimed_identities: { 'Kantonspolizei Zürich': 2, 'Police cantonale': 1 } };
  const lines = callerNumberLines(ins);
  assert.equal(lines[0].text, 'Displayed number +41 58 000 00 17 · reported 3× · can be faked');
  assert.equal(lines[1].text, 'Number withheld · 1×');
  assert.equal(claimedIdentitiesText(ins), 'Kantonspolizei Zürich ×2 · Police cantonale');
  assert.deepEqual(callerNumberLines({ channels: { sms: 2 } }), []);
  assert.equal(claimedIdentitiesText(null), '');
  assert.equal(suggestName({ label: 'Guten Tag, hier ist die Staatsanwaltschaft', top_signals: ['fake_authority_money', 'urgency'] }, null), 'New scam posing as police to take money or valuables');
});

test('analyst form for a call campaign: phone-call warning and a plain English name, online and offline', () => {
  const callCampaign = { label: 'Guten Tag, hier ist die Staatsanwaltschaft', report_ids: ['a', 'b', 'c'], top_signals: ['urgency', 'fake_authority_money', 'call_cash_handover'] };
  const online = { channels: { call: 3 }, fingerprints: ['Staatsanwaltschaft Zürich | Bargeld und Schmuck | Beamter in Zivil'] };
  assert.ok(isCallCampaign(callCampaign, online));
  // The model's fingerprint of a call can be German and full of names: calls get a name from the signals.
  assert.equal(suggestName(callCampaign, online), 'Phone scam posing as police to take money or valuables');
  assert.equal(suggestName(callCampaign, { channels: { call: 3 } }), 'Phone scam posing as police to take money or valuables');
  const w = draftWarning(callCampaign, online);
  assert.match(w, /calls like this/);
  assert.match(w, /never collect cash/);
  assert.match(w, /117/);
  assert.doesNotMatch(w, /SMS code|open any link/);
  // Text campaigns keep the message warning and the fingerprint name.
  const smsCampaign = { label: 'x', report_ids: ['a', 'b', 'c'], top_signals: ['verification_code_request'] };
  const smsIns = { channels: { sms: 2, call: 1 }, fingerprints: ['TCS | breakdown follow-up | send SMS code'] };
  assert.equal(isCallCampaign(smsCampaign, smsIns), false);
  assert.match(draftWarning(smsCampaign, smsIns), /SMS code/);
  assert.match(draftWarning(), /SMS code/);
  assert.equal(suggestName(smsCampaign, smsIns), 'TCS: breakdown follow-up – send SMS code');
});

test('campaign insight: an English call with Swiss names counts as EN even if the model says "de"', () => {
  const en = "Hello Mrs Huber, this is police officer Keller from the Kantonspolizei Zürich. We have arrested a gang, and your name was on their list. Don't tell anyone about this, not even your bank. A colleague in plain clothes will come by today to pick up your cash and your jewellery.";
  assert.equal(clearLanguage(en), 'en');
  assert.equal(clearLanguage('Bitte senden Sie uns den Code.'), null, 'short texts keep the model label');
  assert.equal(guessLanguage('Please send us the 6-digit code you received by SMS to close your case.'), 'en');
  const mk = (id: string, text: string) => ({ id, subject: '', text, channel: 'call', sender: { name: 'x', handle_or_number: NUMBER }, verdict: { verdict: 'scam' } });
  const c = { id: 'cmp-x', reports: [mk('r1', SEED.reports[0].text), mk('r2', SEED.reports[1].text), mk('r3', en)] };
  const modelSaysDe = { get: () => ({ language: 'de', fingerprint: 'Kantonspolizei Zürich | Geldabholung' }) };
  const ins = campaignInsight(c as never, modelSaysDe as never);
  assert.deepEqual(ins.languages, { de: 1, fr: 1, en: 1 });
});

test('demo control: the seed button is opt-in and disabled with the other demo controls', () => {
  const html = readFileSync(join(PUBLIC, 'demo-control.html'), 'utf8');
  assert.match(html, /id="b-seed-calls"[^>]*>Seed 2 earlier calls</);
  assert.match(html, /\['b-first', 'b-wave', 'b-next', 'b-reset', 'b-jury', 'b-seed-calls'\]/);
  assert.match(html, /fetch\('\/calls\/seed-calls\.json'/);
  // never seeded on load: the only fetch of the seed file is inside the click handler
  assert.equal(html.split('seed-calls.json').length - 1, 2, 'one fetch + one tooltip mention');
});
