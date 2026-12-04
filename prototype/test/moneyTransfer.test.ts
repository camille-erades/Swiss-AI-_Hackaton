// "Schick mir bitte 1500 Franken": a money-transfer request has its own reason (not "card or payment
// details"), and the model's English note is not shown on DE/FR/IT pages. Hand-written examples only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { analyze } from '../src/engine/index.ts';
import { llmHits } from '../src/engine/llmCombine.ts';
import { textOf } from '../src/engine/signals.ts';
import type { ReportInput } from '../src/types.ts';

const offline = (text: string, channel: ReportInput['channel'] = 'whatsapp') => analyze({ channel, text, sender: { handle_or_number: '+41 76 000 00 00' } }, { types: [], useLlm: false });

test('money-transfer request: DE/FR/IT/EN informal asks with an amount', async () => {
  for (const text of [
    'Hoi Mami, ich bins. Ich brauche dringend Hilfe. Schick mir bitte 1500 Franken, ich erkläre es dir später.',
    'Salut maman, c’est moi. Peux-tu me virer 800 francs aujourd’hui ? Je t’explique plus tard.',
    'Ciao mamma, sono io. Mandami per favore 600 franchi, ti spiego dopo.',
    'Hi mum, it is me. Can you send me 900 CHF today? I will explain later.',
  ]) {
    const r = await offline(text);
    assert.ok(r.verdict.signals.includes('money_transfer_request'), text);
    assert.ok(!r.verdict.signals.includes('payment_card_request'), text);
    assert.ok(!r.verdict.signals.includes('no_sensitive_request'), text);
    assert.notEqual(r.verdict.verdict, 'legit');
  }
});

test('no money-transfer request without a personal ask or without an amount', async () => {
  for (const text of [
    'Bitte überweisen Sie den Betrag von CHF 85.00 bis zum 30. Juni auf das angegebene Konto. Ihr TCS.',
    'Schick mir bitte das Foto vom Ausflug, Mami!',
    'Merci pour les 50 francs, maman, c’était gentil.',
  ]) {
    const r = await offline(text, 'sms');
    assert.ok(!r.verdict.signals.includes('money_transfer_request'), text);
  }
});

test('an LLM-only card request is dropped when the rules saw a money-transfer ask', () => {
  const rules = [{ signal: 'money_transfer_request', detail: '"schick mir" + "1500 franken"' }];
  // The model echoes the prompt's definition as its reason, so the reason cannot tell the two apart.
  const wrong = llmHits(rules, { engine: 'llm', hits: [{ signal: 'payment_card_request', detail: 'asks to enter or confirm card or payment details via a link' }] });
  assert.ok(!wrong.some((h) => h.signal === 'payment_card_request'));
  const both = llmHits([...rules, { signal: 'payment_card_request' }], { engine: 'llm', hits: [{ signal: 'payment_card_request' }] });
  assert.equal(both.length, 0, 'a card request the rules found stays (as a rule hit)');
  const alone = llmHits([], { engine: 'llm', hits: [{ signal: 'payment_card_request', detail: 'asks to send 1500 francs' }] });
  assert.ok(alone.some((h) => h.signal === 'payment_card_request'), 'unchanged without a rule money ask');
});

type I18n = { reasonText: (r: { signal: string; text_en: string; decisive?: boolean }, lang: string) => string };
function loadI18n(): I18n {
  const ctx: { globalThis?: unknown; MEMBER_I18N?: I18n } = {};
  ctx.globalThis = ctx;
  runInNewContext(readFileSync(new URL('../public/member-i18n.js', import.meta.url), 'utf8'), ctx);
  return ctx.MEMBER_I18N as I18n;
}

test("member page: the model's English note is dropped on DE/FR/IT pages; quoted message text is kept", () => {
  const { reasonText } = loadI18n();
  const note = { signal: 'llm_suspicious_wording', text_en: textOf({ signal: 'llm_suspicious_wording', detail: 'small fee request' }) };
  for (const lang of ['de', 'fr', 'it']) {
    const out = reasonText(note, lang);
    assert.doesNotMatch(out, /small fee request|\(/, `${lang}: ${out}`);
    assert.notEqual(out, note.text_en);
  }
  assert.equal(reasonText(note, 'en'), note.text_en, 'English page unchanged');
  const llmOnly = { signal: 'urgency', text_en: textOf({ signal: 'urgency', detail: 'language model: demands payment within 24 hours' }) };
  assert.equal(reasonText(llmOnly, 'de'), 'Druck, schnell zu handeln.');
  const quoted = { signal: 'urgency', text_en: textOf({ signal: 'urgency', detail: 'language model: says "heute noch" twice' }) };
  assert.equal(reasonText(quoted, 'de'), 'Druck, schnell zu handeln ("heute noch").');
  const rule = { signal: 'money_transfer_request', text_en: textOf({ signal: 'money_transfer_request', detail: '"schick mir" + "1500 franken"' }) };
  const de = reasonText(rule, 'de');
  assert.match(de, /^Fordert Sie auf, Geld zu schicken oder zu überweisen \("schick mir" \+ "1500 franken"\)\./);
});
