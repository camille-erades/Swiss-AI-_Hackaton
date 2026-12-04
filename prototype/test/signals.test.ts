// One test block per signal family. Messages here are written for the tests (not from the dataset).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../src/engine/index.ts';
import type { ReportInput } from '../src/types.ts';

async function signalsOf(input: ReportInput): Promise<string[]> {
  const { verdict } = await analyze(input, { types: [], useLlm: false, now: new Date('2026-12-04T12:00:00Z') });
  return verdict.signals;
}

test('sender: brand in display name vs domain, free mailbox, reply-to, spoofed official domain', async () => {
  let s = await signalsOf({ channel: 'email', text: 'Ihre Mitgliedschaft', sender: { name: 'TCS Mitgliederservice', address: 'service@tcs-mitglied-portal.test' } });
  assert.ok(s.includes('brand_domain_mismatch'));
  assert.ok(s.includes('lookalike_domain'));

  s = await signalsOf({ channel: 'email', text: 'Hello', sender: { name: 'TCS Support', address: 'tcs.support@gmail.com' } });
  assert.ok(s.includes('freemail_sender_brand'));

  s = await signalsOf({ channel: 'email', text: 'Reply to me', sender: { name: 'Mr X', address: 'x@company.test', reply_to: 'x.private@gmail.com' } });
  assert.ok(s.includes('reply_to_mismatch'));
  assert.ok(s.includes('freemail_reply_to'));

  s = await signalsOf({ channel: 'email', text: 'Konto', sender: { name: 'TCS', address: 'info@tcs.ch' }, auth: { spf: 'fail', dkim: 'none', dmarc: 'fail' } });
  assert.ok(s.includes('spoofed_official_domain'));

  s = await signalsOf({ channel: 'email', text: 'Newsletter', sender: { name: 'TCS', address: 'news@tcs.ch' }, auth: { spf: 'pass', dkim: 'pass', dmarc: 'pass' } });
  assert.ok(s.includes('official_sender_domain'));
});

test('sender: numbers, handles, WhatsApp business name', async () => {
  let s = await signalsOf({ channel: 'sms', text: 'TCS: Ihr Pattrouilleur ist unterwegs.', sender: { handle_or_number: '+41 58 000 00 10' } });
  assert.ok(s.includes('official_number'));

  s = await signalsOf({ channel: 'sms', text: 'TCS: Ihr Konto ist gesperrt.', sender: { handle_or_number: '+1 202 555 0199' } });
  assert.ok(s.includes('unofficial_number'));
  assert.ok(s.includes('foreign_number'));

  s = await signalsOf({ channel: 'instagram', text: 'You won!', sender: { name: 'TCS Official', handle_or_number: '@tcs_winner_2026', meta: { followers: 120, posts: 3, verified: false } } });
  assert.ok(s.includes('lookalike_handle'));
  assert.ok(s.includes('low_follower_account'));

  s = await signalsOf({ channel: 'whatsapp', text: 'This is the TCS camping team.', sender: { handle_or_number: '+44 7700 900111', meta: { business_account: true, business_name: 'Holiday Desk' } } });
  assert.ok(s.includes('whatsapp_name_mismatch'));
});

test('sender: look-alike letters and zero-width characters', async () => {
  const s = await signalsOf({ channel: 'email', text: 'Your pa​ge will be restricted', sender: { name: 'Mеta Support', address: 'x@unrelated.test' } });
  assert.ok(s.includes('homoglyph_in_name'));
  assert.ok(s.includes('zero_width_chars'));
});

test('links: shortener, free hosting, IP, punycode, look-alike, text vs target, suspicious TLD, random domain', async () => {
  const s = await signalsOf({
    channel: 'email',
    text: 'Bitte prüfen',
    sender: { name: 'Helvaria Bank', address: 'no-reply@helvaria-alerts.test' },
    links: [
      'https://bit.ly/abc',
      'https://my-login.pages.dev/x',
      'http://192.168.10.20/login',
      'https://xn--tcs-pla.ch/',
      { text: 'https://www.helvaria-bank.ch/login', href: 'https://helvaria-secure.top/v' },
      'https://qxkzjtrw.test/p',
    ],
  });
  for (const sig of ['url_shortener', 'free_hosting', 'ip_host', 'punycode_domain', 'lookalike_domain', 'link_text_mismatch', 'suspicious_tld', 'random_string_domain']) {
    assert.ok(s.includes(sig), `expected ${sig} in ${s.join(',')}`);
  }
});

test('links: official links only', async () => {
  const s = await signalsOf({ channel: 'email', text: 'Mehr lesen', sender: { name: 'TCS', address: 'news@tcs.ch' }, links: ['https://www.tcs.ch/de/x.php'] });
  assert.ok(s.includes('official_links_only'));
});

test('wording in four languages: urgency, threat, card, credentials, verification code, payment', async () => {
  const cases: Array<[string, string[]]> = [
    ['Please confirm your card details within 24 hours or your account will be closed.', ['urgency', 'payment_card_request', 'threat_of_loss']],
    ['Bitte bestätigen Sie Ihre Kartendaten heute, sonst wird Ihr Konto gesperrt.', ['urgency', 'payment_card_request', 'threat_of_loss']],
    ['Veuillez confirmer votre identité sous 48 heures, sinon votre compte sera supprimé.', ['urgency', 'credential_request', 'threat_of_loss']],
    ['Aggiorni i dati della carta entro 24 ore, altrimenti il servizio sarà disattivato.', ['urgency', 'payment_card_request', 'threat_of_loss']],
    ['Please send us the 6-digit code you received by SMS.', ['verification_code_request']],
    ['Bitte senden Sie uns den Code, den Sie per SMS erhalten haben.', ['verification_code_request']],
    ['Merci de nous envoyer le code de vérification reçu par SMS.', ['verification_code_request']],
    ['Ci invii il codice di verifica ricevuto via SMS.', ['verification_code_request']],
  ];
  for (const [text, expected] of cases) {
    const s = await signalsOf({ channel: 'sms', text });
    for (const e of expected) assert.ok(s.includes(e), `"${text}" should give ${e}, got ${s.join(',')}`);
  }
});

test('wording: prize, survey gift, refund, advance fee, investment, invoice, fine, placeholder, expired offer', async () => {
  const cases: Array<[string, string]> = [
    ['Herzlichen Glückwunsch! Sie haben ein E-Bike gewonnen.', 'prize_unexpected'],
    ['Answer 5 quick questions in our survey and get a free gift worth CHF 100.', 'survey_for_gift'],
    ['Nous vous remboursons CHF 64.80, débité deux fois.', 'refund_lure'],
    ['I want to donate CHF 1,500,000 to you. Reply with your name, address, phone number and a copy of your passport.', 'advance_fee_reply'],
    ['Unsere Mitglieder erzielen 12 % Rendite pro Woche, garantiert.', 'guaranteed_return'],
    ['Please find attached invoice 2026-1 for CHF 2320.95.', 'unexpected_invoice'],
    ['Multa non pagata: senza pagamento entro il 22.11.2026 verrà aggiunta una maggiorazione.', 'fine_threat'],
    ['TCS Kundendienst, Musterstrasse 1, 0000 Musterstadt', 'placeholder_footer'],
    ['Offer valid until 31.12.2025', 'expired_offer'],
    ['Pay only CHF 2.80 shipping fee to receive it.', 'small_fee_request'],
  ];
  for (const [text, sig] of cases) {
    const s = await signalsOf({ channel: 'email', text, sender: { name: 'X', address: 'x@x.test' } });
    assert.ok(s.includes(sig), `"${text}" should give ${sig}, got ${s.join(',')}`);
  }
});

test('wording: "we never ask for your card" is not a card request', async () => {
  const s = await signalsOf({ channel: 'email', text: 'Der TCS fragt nie per E-Mail nach Ihren Kartendaten oder Passwörtern.', sender: { name: 'TCS', address: 'news@tcs.ch' }, auth: { spf: 'pass', dkim: 'pass', dmarc: 'pass' } });
  assert.ok(!s.includes('payment_card_request'));
  assert.ok(!s.includes('credential_request'));
  assert.ok(s.includes('points_to_official_app'));
});

test('attachments: html, archive, double extension', async () => {
  const s = await signalsOf({ channel: 'email', text: 'see attachment', sender: { name: 'A', address: 'a@b.test' }, attachments: [{ name: 'Invoice.pdf.html', mime: 'text/html' }, { name: 'order.zip' }] });
  assert.ok(s.includes('risky_attachment_html'));
  assert.ok(s.includes('double_extension'));
  assert.ok(s.includes('risky_attachment_archive'));
});
