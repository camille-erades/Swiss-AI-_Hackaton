// Screenshot → OCR → engine → verdict, end to end. Fake readers only, no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { analyze } from '../src/engine/index.ts';
import { createCrossCheckReader, OcrUnavailable } from '../src/engine/ocr.ts';
import type { OcrReader, OcrReading } from '../src/engine/ocr.ts';
import { Store } from '../src/store.ts';
import { createService } from '../src/service.ts';
import { createApp } from '../src/server.ts';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const shot = { filename: 'shot.png', mime: 'image/png', data_base64: PNG.toString('base64') };

const SMS_FINE: OcrReading = {
  text: '+41 79 000 00 80\nText message\nOrdnungsbusse: Ihr Fahrzeug LU 712151 wurde am 19.11.2026 falsch parkiert erfasst. Bitte CHF 57.00 heute begleichen: https://t.ly/QMLG2D',
  message_text: 'Ordnungsbusse: Ihr Fahrzeug LU 712151 wurde am 19.11.2026 falsch parkiert erfasst. Bitte CHF 57.00 heute begleichen: https://t.ly/QMLG2D',
  confidence: 0.9,
  engine: 'vision-model',
  app: 'sms',
  sender_phone: '+41 79 000 00 80',
  urls: ['https://t.ly/QMLG2D'],
  handles: [],
  phones: ['+41 79 000 00 80'],
  emails: [],
  qr_code: false,
};

function fake(r: OcrReading | Error, name = 'fake'): OcrReader {
  return {
    name,
    async extract() {
      if (r instanceof Error) throw r;
      return structuredClone(r);
    },
  };
}

test('screenshot only: read text and link decide the verdict; reasons say "read from the screenshot"', async () => {
  const { verdict, parsed } = await analyze({ screenshot: shot }, { types: [], useLlm: false, ocr: fake(SMS_FINE) });
  assert.equal(parsed.channel, 'sms');
  assert.ok(parsed.links.some((l) => l.host === 't.ly'));
  assert.equal(verdict.verdict, 'scam');
  assert.ok(verdict.signals.includes('url_shortener'));
  const last = verdict.reasons[verdict.reasons.length - 1];
  assert.equal(last.signal, 'ocr_read');
  assert.match(last.text_en, /read from the screenshot.*90 %/);
  assert.ok(!verdict.signals.includes('ocr_not_connected'));
});

test('readers disagree on the link → "uncertain reading" reason is shown first', async () => {
  const other: OcrReading = { ...SMS_FINE, text: SMS_FINE.text.replace('t.ly/QMLG2D', 'tly-pay.example.net/QMLG2D'), urls: ['https://tly-pay.example.net/QMLG2D'] };
  const { verdict } = await analyze({ screenshot: shot }, { types: [], useLlm: false, ocr: createCrossCheckReader(fake(SMS_FINE, 'a'), fake(other, 'b')) });
  assert.equal(verdict.reasons[0].signal, 'ocr_uncertain_reading');
  assert.ok(verdict.reasons.some((r) => r.signal === 'ocr_read' && /two independent readers/.test(r.text_en)));
});

test('reader unavailable and nothing else given → "can\'t tell" with a plain reason, not a guess', async () => {
  const { verdict } = await analyze({ screenshot: shot }, { types: [], useLlm: false, ocr: fake(new OcrUnavailable('the screenshot reader is out of credit (HTTP 402)')) });
  assert.equal(verdict.verdict, 'uncertain');
  assert.equal(verdict.reasons[0].signal, 'ocr_unavailable');
  assert.match(verdict.reasons[0].text_en, /out of credit.*paste the message text/);
});

test('API: multipart screenshot upload is read and stored without the image bytes', async () => {
  const svc = createService({ store: new Store(), engine: { useLlm: false, ocr: fake(SMS_FINE) } });
  const server = createApp(svc);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const { port } = server.address() as AddressInfo;
  try {
    const fd = new FormData();
    fd.append('screenshot', new Blob([PNG], { type: 'image/png' }), 'shot.png');
    const res = await fetch(`http://127.0.0.1:${port}/api/reports`, { method: 'POST', body: fd });
    assert.equal(res.status, 201);
    const rep = await res.json();
    assert.equal(rep.verdict.verdict, 'scam');
    assert.match(rep.text, /Ordnungsbusse/);
    assert.equal(rep.sender.handle_or_number, '+41 79 000 00 80');
    assert.equal(rep.screenshot.data_base64, undefined);
    assert.ok(!JSON.stringify(rep).includes(PNG.toString('base64')));
    const health = await (await fetch(`http://127.0.0.1:${port}/api/health`)).json();
    assert.ok(typeof health.ocr === 'string');
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
  }
});
