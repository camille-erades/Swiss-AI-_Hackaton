import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, api } from './helpers.ts';
import { guessLanguage, frequentWords } from '../src/analyst/routes.ts';

test('GET /api/signals lists the signal vocabulary', async () => {
  const srv = await startTestServer();
  try {
    const r = await api(srv.base, 'GET', '/api/signals');
    assert.equal(r.status, 200);
    assert.ok(Array.isArray(r.json) && r.json.length > 20);
    const ids = new Set(r.json.map((s: any) => s.id));
    assert.ok(ids.has('unofficial_number'));
    assert.ok(r.json.every((s: any) => typeof s.description === 'string' && typeof s.polarity === 'string'));
  } finally {
    await srv.close();
  }
});

test('GET /api/campaigns/:id/insight gives languages, channels and keyword suggestions', async () => {
  const srv = await startTestServer();
  try {
    const rep = await api(srv.base, 'POST', '/api/reports', {
      channel: 'whatsapp',
      text: 'TCS Pannendienst: Um Ihren Fall abzuschliessen, schicken Sie uns bitte den 6-stelligen Bestätigungscode, den Sie per SMS erhalten haben. Bitte hier eintippen.',
      sender: { handle_or_number: '+44 7700 900123' },
    });
    assert.equal(rep.status, 201);
    const id = rep.json.verdict.campaign_id;
    const r = await api(srv.base, 'GET', `/api/campaigns/${id}/insight`);
    assert.equal(r.status, 200);
    assert.equal(r.json.campaign_id, id);
    assert.deepEqual(r.json.languages, { de: 1 });
    assert.deepEqual(r.json.channels, { whatsapp: 1 });
    assert.ok(r.json.keywords_by_language.de.length > 0);
    const missing = await api(srv.base, 'GET', '/api/campaigns/cmp-9999/insight');
    assert.equal(missing.status, 404);
  } finally {
    await srv.close();
  }
});

test('language guess and frequent words', () => {
  assert.equal(guessLanguage('Bonjour, pour clôturer votre dossier, renvoyez-nous le code reçu par SMS.'), 'fr');
  assert.equal(guessLanguage('Per chiudere la pratica ci rimandi il codice di 6 cifre ricevuto via SMS.'), 'it');
  assert.equal(guessLanguage('Please send us the 6-digit code you received by SMS to close your case.'), 'en');
  assert.deepEqual(frequentWords(['send the verification code now', 'verification code needed today']).slice(0, 1), ['verification']);
});

test('keyword suggestions keep accents and the spelling used in the messages', () => {
  const de = frequentWords([
    'Bitte senden Sie uns den Bestätigungscode hier zurück.',
    'Den Bestätigungscode aus der SMS bitte hier eintippen.',
  ]);
  assert.ok(de.includes('Bestätigungscode'), de.join(', '));
  assert.ok(!de.includes('bestatigungscode'));
  const fr = frequentWords(['Pour clôturer le dossier, renvoyez le code.', 'Merci de clôturer le dossier aujourd’hui.']);
  assert.ok(fr.includes('clôturer'), fr.join(', '));
  assert.ok(fr.includes('dossier'));
});
