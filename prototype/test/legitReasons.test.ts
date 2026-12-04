// Reasons on "legit" verdicts: positive evidence first; a risk point that did not decide the verdict is
// shown as "not decisive" with neutral wording; harmless safety / arrival / satisfaction wording that the
// language model mislabels does not become a reason. Examples written for this test (not dataset text).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../src/engine/index.ts';
import { benignLlmHit, llmHits } from '../src/engine/llmCombine.ts';
import type { ReportInput } from '../src/types.ts';
import type { WordingAnalyzer } from '../src/engine/llm.ts';
import { PATROL_SMS, patrolInput, SURVEY_LANGS, surveyInput } from './legitReasons.examples.ts';

const NOW = new Date('2026-12-04T12:00:00Z');

function llm(hits: Array<{ signal: string; detail?: string }>, opinion = 'legit'): WordingAnalyzer {
  return {
    async analyze() {
      return { engine: 'test-llm', opinion, confidence: 0.9, hits, scam_type: 'none', rationale: 'test' } as never;
    },
  };
}

async function run(input: ReportInput, wording?: WordingAnalyzer) {
  return (await analyze(input, wording ? { types: [], wording, now: NOW } : { types: [], useLlm: false, now: NOW })).verdict;
}

const WARNING_TEXT = /pressure to act|asks for personal data|asks you to|threatens/i;

for (const [lang, text] of PATROL_SMS) {
  test(`genuine patrol SMS (${lang}): legit, no "pressure to act" reason even when the model reads safety advice as urgency`, async () => {
    for (const reason of ['asks to stay in a safe place', 'patrol arrives in about 25 minutes', 'tells you to stay safe while waiting']) {
      const v = await run(patrolInput(text), llm([{ signal: 'urgency', detail: reason }]));
      assert.equal(v.verdict, 'legit', reason);
      assert.ok(!v.signals.includes('urgency'), reason);
      for (const r of v.reasons) assert.doesNotMatch(r.text_en, WARNING_TEXT, reason);
      assert.ok(v.reasons[0].weight < 0, 'positive evidence first');
    }
  });
}

for (const lang of SURVEY_LANGS) {
  test(`genuine satisfaction survey e-mail (${lang}): legit, no "asks for personal data" reason`, async () => {
    const offline = await run(surveyInput(lang));
    assert.equal(offline.verdict, 'legit', JSON.stringify(offline.signals));
    assert.ok(!offline.signals.includes('personal_data_request'));
    const v = await run(surveyInput(lang), llm([{ signal: 'personal_data_request', detail: 'asks how satisfied the member was with the assistance' }]));
    assert.equal(v.verdict, 'legit', JSON.stringify(v.signals));
    assert.ok(!v.signals.includes('personal_data_request'));
    for (const r of v.reasons) assert.doesNotMatch(r.text_en, WARNING_TEXT);
    assert.ok(v.reasons[0].weight < 0, 'positive evidence first');
  });
}

test('benignLlmHit keeps every reason that names a real demand', () => {
  for (const r of ['asks to stay in a safe place', 'patrol is on the way', 'expected arrival in 20 minutes', 'stay safe and drive carefully']) assert.ok(benignLlmHit('urgency', r), r);
  for (const r of ['pay within 24 hours to stay safe', 'confirm now or the account is blocked', 'send the code before your patrol arrives', 'arrival depends on paying the fee today', 'deadline tonight']) assert.ok(!benignLlmHit('urgency', r), r);
  for (const r of ['asks how satisfied you were', 'satisfaction survey about the service', 'asks for your feedback and a rating']) assert.ok(benignLlmHit('personal_data_request', r), r);
  for (const r of ['survey asks for your address and date of birth', 'feedback form wants your IBAN', 'survey asks for personal data', 'asks for your phone number to rate the service', 'questionnaire requires an ID copy']) assert.ok(!benignLlmHit('personal_data_request', r), r);
  // Other signals are never dropped this way; an empty reason is never benign.
  assert.ok(!benignLlmHit('verification_code_request', 'asks how satisfied you were'));
  assert.ok(!benignLlmHit('urgency', undefined));
});

test('a real code request with "stay safe" wording is still caught and never legit', async () => {
  const text = 'TCS: Ihr Patrouilleur ist unterwegs. Bleiben Sie an einem sicheren Ort und senden Sie uns bitte den 6-stelligen Code zurück, den Sie soeben per SMS erhalten haben.';
  const v = await run(patrolInput(text), llm([{ signal: 'urgency', detail: 'stay in a safe place' }]));
  assert.ok(v.signals.includes('verification_code_request'));
  assert.notEqual(v.verdict, 'legit');
});

test('a survey that asks for personal data is not made legit by the filter', async () => {
  const v = await run(surveyInput('en'), llm([{ signal: 'personal_data_request', detail: 'survey asks for your address and date of birth' }]));
  assert.ok(v.signals.includes('personal_data_request'));
  assert.notEqual(v.verdict, 'legit');
});

test('llmHits: a harmless satisfaction-question hit is dropped and no longer blocks the benign-wording opinion', () => {
  const add = llmHits([], { engine: 't', opinion: 'legit', confidence: 0.9, hits: [{ signal: 'personal_data_request', detail: 'asks how satisfied you were' }] } as never);
  assert.deepEqual(add.map((h) => h.signal), ['llm_benign_wording']);
});

test('on a legit verdict a remaining risk point is marked not decisive, with neutral wording, after the positive evidence', async () => {
  const text = 'TCS: Ihr Patrouilleur ist unterwegs und trifft in etwa 25 Minuten ein. Bitte bleiben Sie an einem sicheren Ort.';
  const v = await run(patrolInput(text), llm([{ signal: 'urgency', detail: 'says the patrol arrives soon, wait within the next hour' }]));
  assert.equal(v.verdict, 'legit');
  const u = v.reasons.find((r) => r.signal === 'urgency');
  assert.ok(u, JSON.stringify(v.reasons));
  assert.equal(u.decisive, false);
  assert.doesNotMatch(u.text_en, /pressure/i);
  assert.ok(v.reasons.indexOf(u) > v.reasons.findIndex((r) => r.weight < 0));
  for (const r of v.reasons) if (r.weight < 0) assert.equal(r.decisive, undefined);
});

test('scam and "can\'t tell" verdicts keep the warning wording (nothing marked not decisive)', async () => {
  const text = 'TCS: Ihre Mitgliedschaft läuft heute ab. Zahlen Sie innerhalb von 24 Stunden CHF 4.90 unter https://tcs-renew.example/pay, sonst wird Ihr Schutz gesperrt.';
  const v = await run({ channel: 'sms', text, sender: { handle_or_number: '+41 79 000 00 00' } });
  assert.notEqual(v.verdict, 'legit');
  assert.ok(v.reasons.every((r) => r.decisive === undefined));
  assert.ok(v.reasons.some((r) => /pressure to act/i.test(r.text_en)));
});
