// Call Guard engine: signal ids, signals per language, level rule on the demo scripts, gating (channel 'call' only).
// Examples are written for these tests (fake-police calls of the design), not taken from any evaluation split.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CALL_CRITICAL, CALL_PRESSURE, CALL_SIGNAL_IDS, isEmergencyCallerId } from '../src/engine/patterns-call.ts';
import { analyze } from '../src/engine/index.ts';
import { SIGNALS } from '../src/engine/signals.ts';
import { CRITICAL, PRESSURE, rawLevel, step, initialState } from '../public/call-guard-lib.js';

const NUMBER = '+41 58 000 00 17';

async function check(text: string, opts: { channel?: string; number?: string; name?: string } = {}) {
  const { verdict } = await analyze(
    { channel: (opts.channel ?? 'call') as never, text, sender: { name: opts.name, handle_or_number: opts.number ?? NUMBER }, share_with_tcs: false },
    { types: [], useLlm: false, investigator: false },
  );
  return verdict;
}

test('page level lib and engine agree on CRITICAL and PRESSURE', () => {
  assert.deepEqual([...CRITICAL].sort(), [...CALL_CRITICAL].sort());
  assert.deepEqual([...PRESSURE].sort(), [...CALL_PRESSURE].sort());
  for (const s of CALL_PRESSURE) assert.ok((CALL_SIGNAL_IDS as readonly string[]).includes(s), s);
  for (const s of CALL_SIGNAL_IDS) {
    assert.ok(SIGNALS[s], `${s} has a weight and reason text`);
    assert.match(SIGNALS[s].text(), /^The caller/, `${s} reason starts "The caller"`);
  }
});

test('raw level rule', () => {
  assert.equal(rawLevel({ verdict: 'uncertain', score: 0, signals: [] }), 0);
  assert.equal(rawLevel({ verdict: 'uncertain', score: 1, signals: ['call_authority_claim'] }), 1);
  assert.equal(rawLevel({ verdict: 'uncertain', score: 0.5, signals: ['call_stay_on_line'] }), 1);
  assert.equal(rawLevel({ verdict: 'uncertain', score: 2.5, signals: ['call_secrecy', 'call_stay_on_line'] }), 2);
  assert.equal(rawLevel({ verdict: 'scam', score: 3.5, signals: ['call_secrecy', 'call_caller_id_proof'] }), 2);
  assert.equal(rawLevel({ verdict: 'scam', score: 6, signals: ['call_cash_handover'] }), 3);
  assert.equal(rawLevel({ verdict: 'uncertain', score: 2.5, signals: ['call_code_readout'] }), 1);
});

test('levels latch and whisper classes', () => {
  let s = initialState();
  let r = step(s, { verdict: 'uncertain', score: 1, signals: ['call_authority_claim'], reasons: [] }, 0);
  assert.equal(r.level, 1);
  assert.equal(r.whisperClass, null);
  r = step(r.state, { verdict: 'scam', score: 5, signals: ['call_secrecy', 'call_stay_on_line'], reasons: [] }, 10000);
  assert.equal(r.level, 2);
  assert.equal(r.whisperClass, 'pressure');
  r = step(r.state, { verdict: 'uncertain', score: 0, signals: [], reasons: [] }, 20000);
  assert.equal(r.level, 2, 'never goes down');
  r = step(r.state, { verdict: 'scam', score: 8, signals: ['call_cash_handover'], reasons: [] }, 25000);
  assert.equal(r.level, 3);
  assert.equal(r.whisperClass, 'handover');
  s = initialState();
  r = step(s, { verdict: 'scam', score: 5, signals: ['call_safe_account'], reasons: [] }, 0);
  assert.equal(r.whisperClass, 'alarm');
});

// Each new signal fires on a DE, FR, IT and EN phrase.
const PHRASES: Record<string, [string, string, string, string]> = {
  call_authority_claim: [
    'Hier spricht Kommissar Meier von der Stadtpolizei.',
    'Ici le sergent Favre de la police cantonale.',
    'Sono l’agente Rossi della polizia cantonale.',
    'This is officer Brown from the fraud department of your bank.',
  ],
  call_secrecy: [
    'Sagen Sie niemandem etwas davon.',
    'N’en parlez à personne, c’est confidentiel.',
    'Non dica niente a nessuno, è riservato.',
    'Please do not tell anyone about this call.',
  ],
  call_stay_on_line: [
    'Bleiben Sie bitte am Apparat.',
    'Surtout, ne raccrochez pas.',
    'Resti in linea, la prego.',
    'Stay on the line while I check.',
  ],
  call_caller_id_proof: [
    'Schauen Sie auf Ihr Display, dort steht unsere Nummer.',
    'Regardez votre écran, c’est le numéro de la police.',
    'Guardi il display, è il numero della polizia.',
    'Look at your screen, it shows our number.',
  ],
  call_bank_distrust: [
    'Ein Bankmitarbeiter ist an dem Betrug beteiligt.',
    'Un employé de votre banque est complice des voleurs.',
    'Un dipendente della sua banca è complice della banda.',
    'A bank employee is involved in this fraud.',
  ],
  call_switch_channel: [
    'Ich melde mich gleich per WhatsApp weiter bei Ihnen.',
    'Je vous rappelle sur WhatsApp dans une minute.',
    'La richiamo su Telegram tra poco.',
    'I will call you back on WhatsApp.',
  ],
  call_cash_handover: [
    'Ein Kurier holt das Bargeld heute Abend bei Ihnen ab.',
    'Un coursier passera chercher vos bijoux ce soir.',
    'Un collega passa a prendere i contanti stasera.',
    'A courier will pick up the cash at your door tonight.',
  ],
  call_safe_account: [
    'Überweisen Sie Ihr Erspartes auf ein sicheres Konto.',
    'Virez votre épargne sur un compte sécurisé.',
    'Trasferisca i risparmi su un conto sicuro.',
    'Move your savings to a safe account today.',
  ],
  call_code_readout: [
    'Lesen Sie mir bitte den Code vor, der gerade gekommen ist.',
    'Dictez-moi le code que vous venez de recevoir.',
    'Mi detti il codice che ha appena ricevuto.',
    'Read me out the code from the text message.',
  ],
  call_shock_story: [
    'Ihre Tochter hatte einen schweren Unfall, wir brauchen eine Kaution.',
    'Votre fils a eu un accident grave.',
    'Suo nipote è stato arrestato dopo un incidente.',
    'Your grandson was arrested and needs bail money.',
  ],
};

for (const [signal, phrases] of Object.entries(PHRASES)) {
  test(`${signal} fires in DE, FR, IT and EN on a call`, async () => {
    for (const text of phrases) {
      const v = await check(text);
      assert.ok(v.signals.includes(signal), `${signal} on "${text}" (got ${v.signals.join(', ')})`);
    }
  });
}

test('call_emergency_caller_id: an emergency short number shown as caller ID', async () => {
  for (const n of ['117', '+41 117', '0041117', '112', '144', '1414', '118']) assert.ok(isEmergencyCallerId(n), n);
  for (const n of ['+41 58 000 00 17', '1170', '+41 79 000 00 11', '']) assert.ok(!isEmergencyCallerId(n), n);
  const v = await check('Guten Tag, hier ist die Polizei.', { number: '117' });
  assert.ok(v.signals.includes('call_emergency_caller_id'));
  const sms = await check('Guten Tag, hier ist die Polizei.', { number: '117', channel: 'sms' });
  assert.ok(!sms.signals.includes('call_emergency_caller_id'));
});

// Demo scripts (DESIGN §3): caller turns only, checked cumulatively like the member panel does.
const FULL = [
  'Grüezi Frau Huber, hier spricht Wachtmeister Keller von der Kantonspolizei Zürich. Es geht um Ihre Sicherheit.',
  'Wir haben heute Nacht eine Einbrecherbande festgenommen. Bei den Tätern lag eine Liste mit Ihrem Namen und Ihrer Adresse. Ihr Erspartes ist auf der Bank nicht mehr sicher.',
  'Schauen Sie auf Ihr Display: Dort steht die Nummer der Kantonspolizei. Wichtig: Sprechen Sie mit niemandem darüber, auch nicht mit Ihrer Bank. Ein Bankmitarbeiter gehört zur Bande. Und legen Sie bitte nicht auf.',
  'Heben Sie heute noch Ihr Bargeld ab und legen Sie Schmuck und Wertsachen bereit. Ein Kollege in Zivil holt alles in einer Stunde bei Ihnen ab und bringt es in Sicherheit.',
  'Frau Huber, warten Sie, legen Sie nicht auf —',
];
const STAGE_DE = [
  'Grüezi Frau Huber, Wachtmeister Keller, Kantonspolizei Zürich. Wir haben eine Bande festgenommen, Ihr Name stand auf deren Liste.',
  'Sprechen Sie mit niemandem darüber, auch nicht mit Ihrer Bank. Und legen Sie nicht auf.',
  'Ein Kollege in Zivil holt heute noch Ihr Bargeld und Ihren Schmuck bei Ihnen ab.',
];
const STAGE_FR = [
  'Bonjour Madame Rochat, sergent Favre, police cantonale vaudoise. Nous avons arrêté une bande, votre nom était sur leur liste.',
  'N’en parlez à personne, pas même à votre banque. Et surtout, ne raccrochez pas.',
  'Un collègue en civil passera chercher aujourd’hui votre argent liquide et vos bijoux.',
];

async function levels(turns: string[], claimed: string) {
  const raw: number[] = [];
  const latched: number[] = [];
  let state = initialState();
  for (let i = 0; i < turns.length; i++) {
    const v = await check(turns.slice(0, i + 1).join('\n'), { name: claimed });
    assert.notEqual(v.verdict, 'legit', 'a call is never legit');
    raw.push(rawLevel(v));
    const r = step(state, v, i * 10000);
    state = r.state;
    latched.push(r.level);
  }
  return { raw, latched };
}

test('full German script reaches 1, 1, 2, 3 after caller turns 2, 4, 6, 8', async () => {
  const { raw, latched } = await levels(FULL, 'Kantonspolizei Zürich');
  assert.deepEqual(raw.slice(0, 4), [1, 1, 2, 3]);
  assert.deepEqual(latched, [1, 1, 2, 3, 3]);
});

test('German and French stage cuts reach 1, 2, 3', async () => {
  assert.deepEqual((await levels(STAGE_DE, 'Kantonspolizei Zürich')).raw, [1, 2, 3]);
  assert.deepEqual((await levels(STAGE_FR, 'Police cantonale')).raw, [1, 2, 3]);
});

test('the two seeded earlier calls are scams with a critical signal', async () => {
  const seeds = [
    'Guten Tag, hier ist die Staatsanwaltschaft Zürich zusammen mit der Kantonspolizei. Ihre Bankdaten wurden bei Betrügern gefunden. Ein Beamter in Zivil holt noch heute Ihr Bargeld und Ihren Schmuck zur Sicherung ab. Sagen Sie niemandem etwas davon.',
    'Bonjour, ici la police cantonale. Des malfaiteurs ont votre adresse. Un collègue en civil passera chercher votre argent liquide et vos bijoux pour les mettre en sécurité. N’en parlez à personne et ne raccrochez pas.',
  ];
  for (const s of seeds) {
    const v = await check(s);
    assert.equal(v.verdict, 'scam');
    assert.equal(rawLevel(v), 3);
    assert.ok(v.signals.includes('call_cash_handover'));
  }
});

test('benign calls stay at raw level 1 or below and are never scam', async () => {
  const benign = [
    // found bicycle
    'Guten Tag, hier ist der Polizeiposten Winterthur. Wir haben Ihr gestohlenes Velo gefunden. Sie können es diese Woche während der Öffnungszeiten auf dem Posten abholen. Bitte bringen Sie einen Ausweis mit.',
    // police prevention advice
    'Guten Tag, hier ist die Kantonspolizei Zürich, Prävention. Wir warnen ältere Menschen vor falschen Polizisten. Die Polizei holt nie Geld oder Schmuck bei Ihnen ab. Geben Sie niemals Bargeld an Unbekannte heraus und legen Sie im Zweifel auf.',
    'Bonjour, ici la police cantonale, service de prévention. La police ne vient jamais chercher votre argent ni vos bijoux. Ne remettez jamais d’argent liquide à un inconnu.',
    // doctor's reminder
    'Grüezi, hier ist die Praxis Dr. Brunner. Ich rufe an, um Sie an Ihren Termin morgen um 10 Uhr zu erinnern. Falls Sie nicht kommen können, rufen Sie uns bitte zurück.',
    'Bitte rufen Sie uns über die Nummer auf Ihrer Karte zurück.',
    'Hello, this is your pharmacy. Your prescription is ready for pick up at the counter.',
  ];
  for (const text of benign) {
    const v = await check(text);
    assert.notEqual(v.verdict, 'scam', text);
    assert.notEqual(v.verdict, 'legit', text);
    assert.ok(rawLevel(v) <= 1, `${text} → raw level ${rawLevel(v)} (${v.signals.join(', ')})`);
  }
});

test('a call from an official number is never legit and gets no official_number', async () => {
  const text = 'Guten Tag, hier ist der TCS. Ihre Mitgliedschaft wurde verlängert, die Unterlagen kommen per Post.';
  const sms = await check(text, { channel: 'sms', number: '+41 58 000 00 10' });
  assert.ok(sms.signals.includes('official_number'), 'the number is on the official list');
  const call = await check(text, { number: '+41 58 000 00 10' });
  assert.ok(!call.signals.includes('official_number'));
  assert.ok(!call.signals.includes('official_handle'));
  assert.ok(!call.signals.includes('official_sender_domain'));
  assert.notEqual(call.verdict, 'legit');
});

test('the same text on channel sms gives none of the call_* signals', async () => {
  for (const text of [...FULL, ...STAGE_FR, ...Object.values(PHRASES).flat()]) {
    for (const channel of ['sms', 'whatsapp', 'email', 'other']) {
      const v = await check(text, { channel });
      const callSignals = v.signals.filter((s) => s.startsWith('call_'));
      assert.deepEqual(callSignals, [], `${channel}: ${text}`);
    }
  }
});
