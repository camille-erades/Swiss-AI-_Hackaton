// Screenshot reading (OCR). No network: the vision model is a fake fetch; the on-device
// reader runs only on macOS with the Swift tools (skipped elsewhere).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createCrossCheckReader,
  createLocalMacosReader,
  createVisionModelReader,
  localOcrSupported,
  ocrFromEnv,
  ocrMode,
  parseVisionAnswer,
  readScreenshot,
  cer,
  OcrUnavailable,
} from '../src/engine/ocr.ts';
import type { OcrReader, OcrReading } from '../src/engine/ocr.ts';
import { findUrls, findHandles, findPhones, sniffMime } from '../src/engine/ocr/common.ts';
import { joinWrappedUrls, readingFromLines } from '../src/engine/ocr/local-macos.ts';
import { noOcr } from '../src/engine/providers.ts';
import { parseInput } from '../src/engine/parse.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const SHOTS = join(HERE, '..', 'data', 'synthetic', 'screenshots');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const shot = (b: Buffer = PNG) => ({ filename: 'shot.png', mime: 'image/png', data_base64: b.toString('base64') });

function reading(over: Partial<OcrReading> = {}): OcrReading {
  return { text: '', confidence: 0.9, engine: 'fake', urls: [], handles: [], phones: [], emails: [], qr_code: false, ...over };
}
function fakeReader(r: OcrReading | Error, name = 'fake'): OcrReader {
  return {
    name,
    async extract() {
      if (r instanceof Error) throw r;
      return structuredClone(r);
    },
  };
}

const VISION_JSON = JSON.stringify({
  app: 'sms',
  full_text: '+41 79 000 00 80\nText message\nOrdnungsbusse: Bitte CHF 57.00 heute begleichen: https://t.ly/QMLG2D',
  message_text: 'Ordnungsbusse: Bitte CHF 57.00 heute begleichen: https://t.ly/QMLG2D',
  subject: '',
  sender_name: '',
  sender_handle: '',
  sender_phone: '+41 79 000 00 80',
  sender_email: '',
  followers: null,
  posts: null,
  verified_badge: null,
  business_account: null,
  urls: ['https://t.ly/QMLG2D'],
  handles: [],
  phone_numbers: ['+41 79 000 00 80'],
  email_addresses: [],
  qr_code: false,
  legibility: 'good',
});

function fakeFetch(content: string, status = 200, seen: { body?: any; calls: number } = { calls: 0 }): typeof fetch {
  return (async (url: string | URL | Request, init?: RequestInit) => {
    seen.calls++;
    assert.match(String(url), /\/chat\/completions$/, 'only the chat endpoint is called (no URL from the image is fetched)');
    seen.body = JSON.parse(String(init?.body));
    return new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status });
  }) as typeof fetch;
}

test('vision model: image goes inline as a data: URI, answer is parsed, provider stays generic', async () => {
  const seen: { body?: any; calls: number } = { calls: 0 };
  const r = createVisionModelReader({ baseUrl: 'http://vision.invalid/v1/', apiKey: 'k', model: 'some-vision-model', fetchImpl: fakeFetch('```json\n' + VISION_JSON + '\n```', 200, seen), extraBody: { switch: true } });
  assert.equal(r.name, 'vision-model');
  const out = await r.extract(shot());
  const user = seen.body.messages[1].content;
  assert.equal(seen.body.model, 'some-vision-model');
  assert.equal(seen.body.temperature, 0);
  assert.equal(seen.body.switch, true, 'extra body from local config is merged');
  assert.match(user[1].image_url.url, /^data:image\/png;base64,/);
  assert.match(seen.body.messages[0].content, /Do not interpret/);
  assert.equal(out.app, 'sms');
  assert.deepEqual(out.urls, ['https://t.ly/QMLG2D']);
  assert.equal(out.sender_phone, '+41 79 000 00 80');
  assert.equal(out.confidence, 0.9);
  assert.equal(out.engine, 'vision-model');
  assert.ok(!JSON.stringify(out).includes('some-vision-model'));
  // Same image again: answered from the in-memory cache, no second paid call.
  await r.extract(shot());
  assert.equal(seen.calls, 1);
});

test('vision model: errors become plain reasons (402 = out of credit), non-images are rejected', async () => {
  const r402 = createVisionModelReader({ baseUrl: 'http://vision.invalid/v1', apiKey: 'k', model: 'm', fetchImpl: fakeFetch('', 402) });
  await assert.rejects(r402.extract(shot()), (e: Error) => e instanceof OcrUnavailable && /out of credit/.test(e.message) && !/vision\.invalid/.test(e.message));
  const r = createVisionModelReader({ baseUrl: 'http://vision.invalid/v1', apiKey: 'k', model: 'm', fetchImpl: fakeFetch(VISION_JSON) });
  await assert.rejects(r.extract({ data_base64: Buffer.from('hello, not an image').toString('base64') }), /not a supported image/);
  await assert.rejects(r.extract({}), /missing/);
});

test('parseVisionAnswer: tolerates <think> blocks and plain-text answers', () => {
  const a = parseVisionAnswer('<think>hmm</think>{"app":"email","full_text":"Hi","message_text":"Hi","urls":["evil-tcs.ch.example.com/x"],"qr_code":true,"legibility":"poor"}');
  assert.equal(a.app, 'email');
  assert.equal(a.qr_code, true);
  assert.equal(a.confidence, 0.35);
  assert.deepEqual(a.urls, ['evil-tcs.ch.example.com/x']);
  const b = parseVisionAnswer('Bitte zahlen: https://pay.example.net/a');
  assert.equal(b.confidence, 0.5);
  assert.deepEqual(b.urls, ['https://pay.example.net/a']);
  assert.throws(() => parseVisionAnswer('   '), OcrUnavailable);
});

test('text helpers: URLs (also bare domains), handles, phones; dates and handles are not URLs', () => {
  assert.deepEqual(findUrls('Pay: pitchverify-desk.net/r/yv, date 11.06.2027, see www.tcs.ch. Follow @tcs_gewinnspiel.ch'), ['pitchverify-desk.net/r/yv', 'www.tcs.ch']);
  assert.deepEqual(findUrls('mail kundenaktion@gartenbau-quellmatt.ch'), []);
  assert.deepEqual(findHandles('from @touring.club_ch__ · Instagram'), ['@touring.club_ch__']);
  assert.deepEqual(findPhones('+1 202 555 0101 is not in your contacts'), ['+1 202 555 0101']);
  assert.deepEqual(joinWrappedUrls(['zahlen: https://t.l', 'y/QMLG2D', 'Danke']), ['zahlen: https://t.ly/QMLG2D', 'Danke']);
  assert.deepEqual(joinWrappedUrls(['anmelden: h', 'ttps://x-app.example.net/u']), ['anmelden: https://x-app.example.net/u']);
  assert.deepEqual(joinWrappedUrls(['https://a.example.net/x', 'Danke']), ['https://a.example.net/x', 'Danke']);
  assert.equal(sniffMime(PNG), 'image/png');
  assert.ok(cer('abc', 'abd') > 0.3 && cer('a  b', 'a b') === 0);
});

test('on-device line layout: header, sender, body, chrome', () => {
  const L = (text: string, y: number, x = 0.05) => ({ text, y, x, h: 0.015, confidence: 1 });
  const r = readingFromLines([L('<', 0.03, 0.02), L('MG', 0.03, 0.06), L('Mobilhome Guest Desk', 0.023, 0.15), L('Business account', 0.048, 0.15), L('+1 202 555 0101 is not in your contacts', 0.107), L('2026-11-05', 0.157, 0.43), L('Please verify your booking: https://t.l', 0.2), L('y/AbC', 0.225), L('12:01', 0.26, 0.6)], false);
  assert.equal(r.app, 'whatsapp');
  assert.equal(r.sender_name, 'Mobilhome Guest Desk');
  assert.equal(r.sender_phone, '+1 202 555 0101');
  assert.equal(r.message_text, 'Please verify your booking: https://t.ly/AbC');
  assert.deepEqual(r.urls, ['https://t.ly/AbC']);
  assert.equal(r.sender_meta?.business_account, true);
});

test('readScreenshot: no reader keeps the existing "OCR not connected" reason', async () => {
  const step = await readScreenshot({ screenshot: shot() }, noOcr);
  assert.deepEqual(step.hits.map((h) => h.signal), ['ocr_not_connected']);
  assert.equal(step.input.text, undefined);
  const none = await readScreenshot({ text: 'hi' }, fakeReader(reading({ text: 'x' })));
  assert.deepEqual(none.hits, []);
});

test('readScreenshot: failing reader → plain reason, never throws', async () => {
  const step = await readScreenshot({ screenshot: shot() }, fakeReader(new OcrUnavailable('the screenshot reader took too long')));
  assert.equal(step.hits[0].signal, 'ocr_unavailable');
  assert.match(step.hits[0].detail ?? '', /took too long.*paste the message text/);
  const odd = await readScreenshot({ screenshot: shot() }, fakeReader(new Error('ECONNREFUSED 10.0.0.1:443')));
  assert.ok(!/10\.0\.0\.1/.test(odd.hits[0].detail ?? ''), 'internal error details are not shown');
});

test('readScreenshot: text, links and sender flow into the input; member fields win; QR noted, not decoded', async () => {
  const r = reading({
    text: 'TCS Pannendienst\nBitte QR-Code scannen und bezahlen: tcs-pay.example.net/q',
    message_text: 'Bitte QR-Code scannen und bezahlen: tcs-pay.example.net/q',
    app: 'whatsapp',
    sender_name: 'TCS Pannendienst',
    sender_phone: '+44 7700 900123',
    urls: ['tcs-pay.example.net/q'],
    qr_code: true,
    confidence: 0.5,
  });
  const step = await readScreenshot({ screenshot: shot(), sender: { name: 'Typed by member' } }, fakeReader(r));
  assert.equal(step.input.channel, 'whatsapp');
  assert.equal(step.input.sender?.name, 'Typed by member');
  assert.equal(step.input.sender?.handle_or_number, '+44 7700 900123');
  assert.match(step.input.text ?? '', /QR-Code scannen/);
  const parsed = parseInput(step.input);
  assert.ok(parsed.links.some((l) => l.host === 'tcs-pay.example.net'));
  assert.ok(parsed.has_screenshot);
  const ids = step.hits.map((h) => h.signal);
  assert.deepEqual(ids, ['ocr_read', 'ocr_low_confidence', 'ocr_qr_code']);
  assert.match(step.hits[0].detail ?? '', /read from the screenshot.*50 %/);
  assert.ok(step.hits.every((h) => h.weight === 0), 'OCR reasons explain, they do not score');
  assert.match(step.hits[2].detail ?? '', /do not scan or open QR codes/);
});

test('e-mail domains and handles listed as "URLs" are not passed on as links; SMS sender id becomes the sender', async () => {
  const r = reading({
    text: 'TCS\nText message\nTCS: il pattugliatore è in viaggio.',
    message_text: 'TCS: il pattugliatore è in viaggio.',
    app: 'sms',
    sender_name: 'TCS',
    sender_email: 'kundenaktion@gartenbau-quellmatt.example',
    urls: ['gartenbau-quellmatt.example', 'tcs_gewinnspiel.ch', 'https://real-link.example.net/x', 'a@b.example'],
    handles: ['@tcs_gewinnspiel.ch'],
  });
  const step = await readScreenshot({ screenshot: shot() }, fakeReader(r));
  assert.deepEqual(step.input.links, [{ text: 'https://real-link.example.net/x', href: 'https://real-link.example.net/x' }]);
  assert.equal(step.input.sender?.handle_or_number, 'TCS');
  const v = parseVisionAnswer('{"app":"email","full_text":"From x <a@shop.example>","sender_email":"a@shop.example","urls":["shop.example","https://shop.example/pay"],"legibility":"good"}');
  assert.deepEqual(v.urls, ['https://shop.example/pay']);
});

test('cross-check: readers that disagree on a link add an "uncertain reading" reason', async () => {
  const a = reading({ text: 'Rechnung bezahlen: https://tcs.ch/pay', message_text: 'Rechnung bezahlen: https://tcs.ch/pay', urls: ['https://tcs.ch/pay'], confidence: 0.9 });
  const b = reading({ text: 'Rechnung bezahlen: https://tcs-ch.pay-portal.example/pay', urls: ['https://tcs-ch.pay-portal.example/pay'], confidence: 1 });
  const both = createCrossCheckReader(fakeReader(a, 'one'), fakeReader(b, 'two'));
  const step = await readScreenshot({ screenshot: shot() }, both);
  const unc = step.hits.find((h) => h.signal === 'ocr_uncertain_reading');
  assert.ok(unc, 'uncertain reading reason added');
  assert.match(unc?.detail ?? '', /web address was read differently/);
  assert.match(step.hits[0].detail ?? '', /two independent readers/);

  const same = createCrossCheckReader(fakeReader(a, 'one'), fakeReader(reading({ text: 'Rechnung bezahlen: https://tcs.ch/pay' }), 'two'));
  const ok = await readScreenshot({ screenshot: shot() }, same);
  assert.ok(!ok.hits.some((h) => h.signal === 'ocr_uncertain_reading'));

  const fallback = createCrossCheckReader(fakeReader(new OcrUnavailable('down'), 'one'), fakeReader(b, 'two'));
  assert.deepEqual((await fallback.extract(shot())).urls, b.urls, 'second reader is used when the first fails');
});

test('ocrFromEnv / ocrMode: off by default, vision model from generic env, OCR=off wins', () => {
  assert.equal(ocrFromEnv({}), noOcr);
  assert.equal(ocrMode({}), 'off');
  const env = { LLM_BASE_URL: 'http://vision.invalid/v1', LLM_API_KEY_ENV: 'MY_KEY', MY_KEY: 'k', VISION_MODEL: 'vm' };
  assert.equal(ocrMode(env), 'vision-model');
  assert.equal(ocrFromEnv(env).name, 'vision-model');
  assert.equal(ocrFromEnv(env), ocrFromEnv({ ...env }), 'memoised per configuration');
  assert.equal(ocrMode({ ...env, OCR: 'off' }), 'off');
  assert.equal(ocrFromEnv({ ...env, OCR: 'off' }), noOcr);
  assert.equal(ocrMode({ ...env, VISION_MODEL: '' }), 'off');
});

test('on-device reader reads a synthetic screenshot (macOS only)', { skip: !localOcrSupported() && 'needs macOS with the Swift tools' }, async (t) => {
  const buf = readFileSync(join(SHOTS, 'shot-08-sms-parking-fine.png'));
  let r: OcrReading;
  try {
    r = await createLocalMacosReader().extract({ data_base64: buf.toString('base64') });
  } catch (err) {
    // Swift tools present but the helper cannot be built or run here (sandbox, missing SDK):
    // the reader degrades to a plain "unavailable" reason, so this is an environment skip.
    if (err instanceof OcrUnavailable) return t.skip(`on-device reader unavailable here: ${err.message}`);
    throw err;
  }
  assert.equal(r.engine, 'on-device');
  assert.equal(r.app, 'sms');
  assert.equal(r.sender_phone, '+41 79 000 00 80');
  assert.ok(r.urls.includes('https://t.ly/QMLG2D'));
  assert.match(r.message_text ?? '', /Ordnungsbusse/);
  assert.ok(r.confidence > 0.8);
});
