import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseInput, looksLikeRawEmail, safeHref, htmlToTextAndLinks } from '../src/engine/parse.ts';

const RAW = [
  'Return-Path: <bounce@mailer.example-relay.test>',
  'Authentication-Results: mx.receiver.test; spf=fail smtp.mailfrom=example-relay.test; dkim=none; dmarc=fail header.from=bank.test',
  'From: "Example Bank" <security@bank.test>',
  'Reply-To: helpdesk.private@gmail.com',
  'To: member@example.test',
  'Subject: =?UTF-8?B?S29udG8gZ2VzcGVycnQ=?=',
  'Content-Type: text/html; charset=utf-8',
  '',
  '<p>Hello,</p><p>please <a href="https://bank-secure-login.test/x">https://www.bank.test/login</a> today.</p>',
].join('\r\n');

test('raw e-mail: headers, auth results, decoded subject, html links', () => {
  assert.ok(looksLikeRawEmail(RAW));
  const p = parseInput({ raw_email: RAW });
  assert.equal(p.channel, 'email');
  assert.equal(p.from_name, 'Example Bank');
  assert.equal(p.from_address, 'security@bank.test');
  assert.equal(p.from_domain, 'bank.test');
  assert.equal(p.reply_to, 'helpdesk.private@gmail.com');
  assert.equal(p.return_path, 'bounce@mailer.example-relay.test');
  assert.deepEqual(p.auth, { spf: 'fail', dkim: 'none', dmarc: 'fail' });
  assert.equal(p.subject, 'Konto gesperrt');
  assert.equal(p.links.length, 1, 'visible URL text is not counted as a second link');
  assert.equal(p.links[0].host, 'bank-secure-login.test');
  assert.equal(p.links[0].text, 'https://www.bank.test/login');
  assert.ok(!JSON.stringify(p).includes('member@example.test'), 'recipient address is dropped');
});

test('pasted text that looks like a raw e-mail is parsed as one', () => {
  const p = parseInput({ text: RAW });
  assert.equal(p.from_address, 'security@bank.test');
  assert.ok(p.notes.some((n) => n.includes('raw e-mail')));
});

test('multipart e-mail: text part, attachment names', () => {
  const raw = [
    'From: Accounts <office@logistics.test>',
    'Subject: Invoice 123',
    'Content-Type: multipart/mixed; boundary="XX"',
    '',
    '--XX',
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: quoted-printable',
    '',
    'Please find attached the invoice for CHF 2=E2=80=99300.',
    '--XX',
    'Content-Type: text/html; name="Invoice.pdf.html"',
    'Content-Disposition: attachment; filename="Invoice.pdf.html"',
    '',
    '<html></html>',
    '--XX--',
  ].join('\n');
  const p = parseInput({ raw_email: raw });
  assert.match(p.body, /Please find attached/);
  assert.match(p.body, /2’300/);
  assert.deepEqual(p.attachments.map((a) => a.name), ['Invoice.pdf.html']);
});

test('plain chat text: URLs extracted, href_safe never resolvable', () => {
  const p = parseInput({ channel: 'whatsapp', text: 'Pay here: https://pay-now.test/abc. Thanks', sender: { handle_or_number: '+44 7700 900123' } });
  assert.equal(p.links.length, 1);
  assert.equal(p.links[0].href, 'https://pay-now.test/abc');
  assert.equal(p.links[0].href_safe, 'hxxp://pay-now.test.invalid/abc');
  assert.equal(safeHref('www.example.test/x'), 'hxxp://www.example.test.invalid/x');
});

test('html: link text vs target', () => {
  const { text, links } = htmlToTextAndLinks('<a href="https://evil.test/a">Open my account</a>');
  assert.match(text, /\[Open my account\]/);
  assert.equal(links[0].text, 'Open my account');
  assert.equal(links[0].host, 'evil.test');
});

test('input links: strings and {text, href}', () => {
  const p = parseInput({ text: 'see button', links: ['https://a.test/1', { text: 'Click', href: 'https://b.test/2' }] });
  assert.deepEqual(p.links.map((l) => l.host).sort(), ['a.test', 'b.test']);
});

test('zero-width characters and look-alike letters are cleaned for matching', () => {
  const p = parseInput({ text: 'Pa​ssword Сlub' });
  assert.equal(p.body_clean, 'Password Club');
});
