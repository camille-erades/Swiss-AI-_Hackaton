// Verification-code requests in DE/FR/IT/EN. Examples written for this test (not dataset text).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../src/engine/index.ts';

const NOW = new Date('2026-12-04T12:00:00Z');

async function signals(text: string): Promise<string[]> {
  const { verdict } = await analyze({ channel: 'sms', text, sender: { handle_or_number: '+41 79 000 00 99' } }, { types: [], useLlm: false, now: NOW });
  return verdict.signals;
}

const REQUESTS: Array<[string, string]> = [
  ['de, context in the previous sentence', 'Grüezi, wir haben Ihnen soeben einen Bestätigungscode per SMS geschickt. Bitte schreiben Sie den Code hier zurück, damit wir den Auftrag abschliessen können.'],
  ['de, Verifizierungscode zurücksenden', 'Für die Freischaltung Ihres Kontos senden Sie uns bitte den 6-stelligen Verifizierungscode zurück, den Sie gerade erhalten haben.'],
  ['de, SMS-Code', 'Hallo, ich habe aus Versehen meinen SMS-Code an deine Nummer geschickt. Kannst du ihn mir schnell weiterleiten?'],
  ['fr, code de vérification', 'Bonjour, vous venez de recevoir un code de vérification. Merci de nous le renvoyer en réponse à ce message.'],
  ['fr, code de confirmation', 'Pour valider la demande, communiquez-nous le code de confirmation à 6 chiffres reçu par SMS.'],
  ['it, codice di verifica', 'Buongiorno, le abbiamo appena inviato un codice di verifica. Ce lo rimandi qui per completare la pratica.'],
  ['it, codice a 6 cifre', 'Per sbloccare il servizio ci scriva il codice a 6 cifre che ha ricevuto via SMS.'],
  ['en, verification code', 'Hi, a verification code was just sent to your phone. Please reply with that code so we can confirm your request.'],
  ['en, confirmation code back', 'We texted you a confirmation code. Send the code back here to keep your account active.'],
];

for (const [name, text] of REQUESTS) {
  test(`code request detected: ${name}`, async () => {
    assert.ok((await signals(text)).includes('verification_code_request'));
  });
}

const NOT_REQUESTS: Array<[string, string]> = [
  ['de, genuine 2FA', 'Ihr Bestätigungscode lautet 482913. Geben Sie ihn in der App ein. Teilen Sie diesen Code niemals mit anderen.'],
  ['fr, warning', 'Attention : nous ne vous demanderons jamais de nous renvoyer un code reçu par SMS.'],
  ['it, warning', 'Non comunichi mai a nessuno il codice di verifica ricevuto via SMS.'],
  ['en, genuine 2FA', 'Your verification code is 719204. Enter it in the app to sign in. It expires in 10 minutes.'],
];

for (const [name, text] of NOT_REQUESTS) {
  test(`not a code request: ${name}`, async () => {
    assert.ok(!(await signals(text)).includes('verification_code_request'));
  });
}
