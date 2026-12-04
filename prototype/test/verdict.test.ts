import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze, decide, SCAM_THRESHOLD, LEGIT_THRESHOLD } from '../src/engine/index.ts';

const NOW = new Date('2026-12-04T12:00:00Z');

test('decide(): thresholds and the uncertain band', () => {
  assert.equal(decide(SCAM_THRESHOLD, false, false).verdict, 'scam');
  assert.equal(decide(SCAM_THRESHOLD - 0.01, false, false).verdict, 'uncertain');
  assert.equal(decide(LEGIT_THRESHOLD, true, false).verdict, 'legit');
  assert.equal(decide(LEGIT_THRESHOLD, false, false).verdict, 'uncertain', 'legit needs a verified official sender');
  assert.equal(decide(-5, false, true).verdict, 'scam', 'a known type always wins');
  const c = decide(8, false, false).confidence;
  assert.ok(c > 0.9 && c <= 0.99);
});

test('phishing e-mail → scam with reasons', async () => {
  const { verdict } = await analyze(
    {
      channel: 'email',
      subject: 'Last reminder: membership payment failed',
      text: 'Dear member,\n\nyour TCS membership renewal failed. Update your card details within 24 hours or your breakdown cover will be deactivated. Pay only CHF 4.95:\n[Renew now]',
      sender: { name: 'TCS Member Service', address: 'service@tcs-member-renewal.test' },
      links: [{ text: 'Renew now', href: 'https://tcs-member-renewal.test/pay' }],
      auth: { spf: 'pass', dkim: 'pass', dmarc: 'pass' },
    },
    { types: [], useLlm: false, now: NOW },
  );
  assert.equal(verdict.verdict, 'scam');
  assert.ok(verdict.confidence >= 0.6);
  assert.ok(verdict.reasons.length >= 3);
  assert.ok(verdict.reasons.every((r) => typeof r.text_en === 'string' && r.text_en.length > 10));
  assert.ok(verdict.reasons[0].weight >= verdict.reasons[verdict.reasons.length - 1].weight, 'risk reasons first');
});

test('genuine official e-mail with deadline wording → legit', async () => {
  const { verdict } = await analyze(
    {
      channel: 'email',
      subject: 'Ihre TCS-Rechnung 2027',
      text: 'Guten Tag Urs Muster\n\nIhre Mitgliedschaft verlängert sich per 1. Januar. Die Rechnung ist bis 03.01.2027 zahlbar. Sie können auch in der TCS-App bezahlen. Der TCS fragt nie per E-Mail nach Ihren Kartendaten.\n\nFreundliche Grüsse',
      sender: { name: 'TCS Rechnungsdienst', address: 'billing@tcs.ch' },
      links: [{ text: 'Rechnung ansehen', href: 'https://www.tcs.ch/de/rechnung.php' }],
      auth: { spf: 'pass', dkim: 'pass', dmarc: 'pass' },
    },
    { types: [], useLlm: false, now: NOW },
  );
  assert.equal(verdict.verdict, 'legit');
});

test('short message from an unknown number → uncertain ("can\'t tell")', async () => {
  const { verdict } = await analyze({ channel: 'whatsapp', text: 'Hallo, ist das noch die Nummer von Reto?', sender: { handle_or_number: '+44 7700 900691' } }, { types: [], useLlm: false, now: NOW });
  assert.equal(verdict.verdict, 'uncertain');
  assert.ok(verdict.signals.includes('insufficient_context'));
});

test('official SMS sender that links to a non-official site loses its trust', async () => {
  const { verdict } = await analyze({ channel: 'sms', text: 'Helvaria: Ihr Konto wurde gesperrt. Entsperren heute: https://helvaria-unlock.test/a', sender: { handle_or_number: 'Helvaria' } }, { types: [], useLlm: false, now: NOW });
  assert.ok(verdict.signals.includes('official_sender_unofficial_link'));
  assert.ok(!verdict.signals.includes('official_number'));
  assert.equal(verdict.verdict, 'scam');
});

test('known type match → scam with type id and warning', async () => {
  const types = [{ id: 'type-0001', name: 'Fake e-charging refund', signals: ['refund_lure'], keywords: ['charging card', 'Ladekarte'], warning_text: 'TCS never refunds via SMS links.', examples: [], created_at: NOW.toISOString() }];
  const { verdict } = await analyze({ channel: 'sms', text: 'Ihre Ladekarte: wir erstatten CHF 12.40. Jetzt anfordern.', sender: { handle_or_number: '+41 79 000 00 55' } }, { types, useLlm: false, now: NOW });
  assert.equal(verdict.verdict, 'scam');
  assert.equal(verdict.type_id, 'type-0001');
  assert.equal(verdict.warning_text, 'TCS never refunds via SMS links.');
  assert.equal(verdict.reasons[0].signal, 'known_type_match');
});
