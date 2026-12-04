// Cross-language grouping and type matching with a fake LLM + fake embeddings (no network).
// Variants of one made-up scam in DE/FR/IT/EN share a "meaning" vector; a genuine message and an
// unrelated scam get other vectors. Messages written for this test (not dataset text).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/store.ts';
import { createService } from '../src/service.ts';
import { createDefaultCampaignEngine } from '../src/campaigns/index.ts';
import { SemanticIndex, createOpenAiCompatibleEmbedder, profileSimilarity, fingerprintSimilarity, SAME_SCORE } from '../src/engine/llmSemantic.ts';
import type { Embedder } from '../src/engine/llmSemantic.ts';
import type { WordingAnalyzer } from '../src/engine/llm.ts';
import { memoryCache } from '../src/engine/llm.ts';

const SOLAR = [
  { channel: 'sms' as const, text: 'Solarpark Genossenschaft: Ihre Dividende von CHF 38.20 ist bereit. Antworten Sie mit Ihrer IBAN, damit wir die Dividende überweisen können.' },
  { channel: 'sms' as const, text: 'Coopérative Solarpark : votre dividende de CHF 41.70 est prêt. Répondez avec votre IBAN pour que nous puissions le verser.' },
  { channel: 'sms' as const, text: 'Cooperativa Solarpark: il suo dividendo di CHF 29.90 è pronto. Risponda con il suo IBAN per ricevere il versamento.' },
  { channel: 'sms' as const, text: 'Solarpark cooperative: your dividend of CHF 52.10 is ready. Reply with your IBAN so we can transfer the dividend.' },
];
const OTHER_SCAM = { channel: 'sms' as const, text: 'Ihr Paket wartet am Zoll. Zahlen Sie CHF 2.95 Gebühr hier: https://parcel-fee.example/x' };

const isSolar = (t: string) => /solarpark/i.test(t);

/** Fake embedder: one direction for the solar scam (any language), another for the rest. */
function fakeEmbedder(calls: string[][]): Embedder {
  return {
    name: 'embeddings',
    async embed(texts) {
      calls.push(texts);
      return texts.map((t) => (isSolar(t) || /dividend/i.test(t) ? [1, 0.05 * (t.length % 3), 0] : /parcel|paket|customs/i.test(t) ? [0, 1, 0] : [0, 0, 1]));
    },
  };
}

const fakeWording: WordingAnalyzer = {
  name: 'llm',
  async analyze(p) {
    const solar = isSolar(p.body_clean);
    return {
      engine: 'llm',
      hits: solar ? [{ signal: 'personal_data_request' }] : [],
      opinion: 'uncertain',
      confidence: 0.6,
      language: 'de',
      fingerprint: solar ? 'solar cooperative | dividend payout ready | reply with IBAN' : 'parcel service | customs fee | pay small fee via link',
    };
  },
};

function makeService(online: boolean) {
  const semantic = new SemanticIndex();
  const calls: string[][] = [];
  const svc = createService({
    store: new Store(),
    engine: online ? { wording: fakeWording, embedder: fakeEmbedder(calls), semantic } : { useLlm: false, semantic },
    campaigns: createDefaultCampaignEngine({ semantic }),
  });
  return { svc, calls };
}

test('offline: DE/FR/IT/EN variants are NOT grouped (no shared words) — the fallback stays text similarity', async () => {
  const { svc } = makeService(false);
  const ids = new Set<string>();
  for (const m of SOLAR) ids.add((await svc.submitReport(m)).verdict.campaign_id!);
  assert.ok(ids.size > 1);
});

test('online: DE/FR/IT/EN variants of one scam form ONE campaign; an unrelated scam stays apart', async () => {
  const { svc, calls } = makeService(true);
  const ids = new Set<string>();
  for (const m of SOLAR) ids.add((await svc.submitReport(m)).verdict.campaign_id!);
  assert.equal(ids.size, 1, 'one campaign across four languages');
  const other = await svc.submitReport(OTHER_SCAM);
  assert.ok(!ids.has(other.verdict.campaign_id!));
  assert.ok(calls.length >= 5, 'text + fingerprint embedded per report');
  // a single burst alert for the whole multilingual wave
  const alerts = svc.listAlerts('all').filter((a) => ids.has(a.campaign_id));
  assert.equal(alerts.length, 1);
});

test('online: a type added from German reports recognises the Italian variant', async () => {
  const { svc } = makeService(true);
  const first = await svc.submitReport(SOLAR[0]);
  await svc.submitReport(SOLAR[3]);
  const t = svc.addType({ name: 'Fake solar dividend', warning_text: 'Never send your IBAN by SMS.', campaign_id: first.verdict.campaign_id });
  const it = await svc.submitReport(SOLAR[2]);
  assert.equal(it.verdict.type_id, t.id);
  assert.equal(it.verdict.verdict, 'scam');
  assert.equal(it.handled_by, 'automatic');
});

test('semantic grouping never links a verified genuine message to a scam campaign', async () => {
  const { svc } = makeService(true);
  const scam = await svc.submitReport({ channel: 'email', subject: 'Dividende', text: SOLAR[0].text, sender: { name: 'Solarpark', address: 'info@solar-div.example' } });
  // Genuine message from the official TCS domain that the fake embedder maps onto the same meaning.
  const genuine = await svc.submitReport({
    channel: 'email',
    subject: 'Ihre TCS Mitgliedschaft',
    text: 'Guten Tag, Ihre Mitgliedschaft wurde verlängert. Die Rechnung finden Sie in Ihrem Konto auf tcs.ch. Dividend wording only for the test.',
    sender: { name: 'TCS', address: 'info@tcs.ch' },
    auth: { spf: 'pass', dkim: 'pass', dmarc: 'pass' },
  });
  assert.equal(genuine.verdict.verdict, 'legit');
  assert.notEqual(genuine.verdict.campaign_id, scam.verdict.campaign_id);
  assert.equal(genuine.verdict.type_id, undefined);
});

test('profile similarity: embeddings first, fingerprint words as fallback', () => {
  assert.ok(profileSimilarity({ embedding: [1, 0], fp_embedding: [1, 0] }, { embedding: [1, 0.01], fp_embedding: [1, 0] }) > SAME_SCORE);
  assert.equal(profileSimilarity({ embedding: [1, 0] }, { embedding: [0, 1] }), 0);
  assert.ok(fingerprintSimilarity('TCS | membership renewal failed | enter card details via link', 'TCS | renewal of membership failed | enter card details') > 0.5);
  assert.ok(profileSimilarity({ fingerprint: 'TCS | membership renewal failed | enter card details' }, { fingerprint: 'TCS | membership renewal failed | enter card details' }) >= SAME_SCORE);
  assert.equal(profileSimilarity(undefined, { fingerprint: 'x' }), 0);
});

test('embeddings client: batches, caches, keeps order, retries once', async () => {
  let n = 0;
  const fetchImpl = (async (_u: string | URL | Request, init?: RequestInit) => {
    n++;
    const body = JSON.parse(String(init?.body));
    if (n === 1) return new Response('{}', { status: 503 });
    const data = body.input.map((t: string, i: number) => ({ index: i, embedding: [t.length, i] })).reverse();
    return new Response(JSON.stringify({ data }), { status: 200 });
  }) as typeof fetch;
  const e = createOpenAiCompatibleEmbedder({ baseUrl: 'http://embed.invalid/v1', apiKey: 'k', model: 'm', fetchImpl, retryDelayMs: 1, cache: memoryCache() });
  const v = await e.embed(['aa', 'bbbb']);
  assert.deepEqual(v, [[2, 0], [4, 1]], 'order restored by index');
  assert.equal(n, 2, 'one retry after a 503');
  await e.embed(['bbbb']);
  assert.equal(n, 2, 'served from the cache');
});
