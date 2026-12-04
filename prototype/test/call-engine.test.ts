// Call Guard engine: signal ids, signals per language, level rule on the demo scripts, gating (channel 'call' only).
// Examples are written for these tests (fake-police calls of the design), not taken from any evaluation split.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CALL_CRITICAL, CALL_PRESSURE, CALL_SIGNAL_IDS, isEmergencyCallerId } from '../src/engine/patterns-call.ts';
import { analyze } from '../src/engine/index.ts';
import { SIGNALS } from '../src/engine/signals.ts';
import { CRITICAL, PRESSURE, rawLevel, step, initialState, callerTextUpTo } from '../public/call-guard-lib.js';
import { existsSync, readdirSync, readFileSync } from 'node:fs';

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

// English is the primary demo language: more English wordings per signal.
const EN_EXTRA: Record<string, string[]> = {
  call_authority_claim: [
    'Hello, this is Sergeant Keller from the Zurich cantonal police.',
    'I am calling from the police about your safety.',
    'This is Detective Miller, police department.',
    'This is the public prosecutor\'s office.',
    'I work for the bank security team.',
  ],
  call_secrecy: [
    'Don\'t talk to anyone about this, not even your bank.',
    'Do not speak to anybody about this call.',
    'Keep this between us, it is an ongoing investigation.',
    'This call is strictly confidential.',
  ],
  call_stay_on_line: [
    'And don\'t hang up.',
    'Please do not hang up, I need you on the line.',
    'Keep the line open while my colleague drives over.',
    'Do not put the phone down.',
  ],
  call_caller_id_proof: [
    'Look at your display: it shows the number of the cantonal police.',
    'Check your screen, you can see the police number.',
    'The number on your phone is the police number.',
  ],
  call_bank_distrust: [
    'Someone at your bank is working with the gang.',
    'A bank clerk is involved, so do not trust your bank.',
    'If the bank asks, tell the bank the money is for a renovation.',
  ],
  call_switch_channel: ['Let us continue via WhatsApp, I will send you a message.'],
  call_cash_handover: [
    'A plain-clothes colleague will come by today to collect your cash and your jewellery.',
    'An officer will come round to pick everything up: your money, gold and bank cards.',
    'Please hand over your savings and valuables to our courier.',
  ],
  call_safe_account: ['We will move your savings to a protected account at the central bank.'],
  call_code_readout: ['What is the security code you just received by text?', 'Please give me the PIN of your card.'],
  call_shock_story: ['Your granddaughter is in custody after a car accident.'],
};

test('every call signal fires on several English wordings', async () => {
  for (const [signal, phrases] of Object.entries(EN_EXTRA)) {
    for (const text of phrases) {
      const v = await check(text);
      assert.ok(v.signals.includes(signal), `${signal} on "${text}" (got ${v.signals.join(', ')})`);
    }
  }
});

test('Swiss German spellings', async () => {
  const cases: [string, string][] = [
    ['call_secrecy', 'Saged Si niemerem öppis devo.'],
    ['call_stay_on_line', 'Und bitte nöd uuflegge.'],
    ['call_authority_claim', 'Grüezi, da isch d Kapo Züri.'],
  ];
  for (const [signal, text] of cases) assert.ok((await check(text)).signals.includes(signal), `${signal} on "${text}"`);
});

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
// Final scripts (round 2): caller turns of data/calls/fake-police.{de,fr,en}.stage.json and fake-police.en.full.json.
const STAGE_DE = [
  'Das war nur die Telefongesellschaft. Guten Tag Frau Huber, Wachtmeister Keller, Kantonspolizei Zürich.',
  'Wir haben eine Bande gefasst. Ihr Name stand auf der Liste, und jemand bei Ihrer Bank hilft ihnen. Sagen Sie also niemandem etwas, auch nicht Ihrer Bank. Und legen Sie nicht auf.',
  'Ein Kollege in Zivil holt heute Abend Ihr Bargeld und Ihren Schmuck ab, zur Sicherheit.',
];
const STAGE_FR = [
  'Ne faites pas attention, c\'est juste l\'opérateur. Madame Rochat ? Sergent Favre, police cantonale vaudoise.',
  'Nous avons arrêté une bande. Votre nom était sur leur liste, et quelqu\'un de votre banque les aide. Alors n\'en parlez à personne, pas même à votre banque. Et ne raccrochez pas.',
  'Un collègue en civil passera chercher ce soir votre argent liquide et vos bijoux, pour les mettre en sécurité.',
];

// English stage cut (primary demo).
const STAGE_EN = [
  'Ignore that, it\'s just the phone company. Mrs Huber? Sergeant Keller, Zurich cantonal police.',
  'We arrested a gang. Your name was on their list, and someone at your bank is helping them. So tell no one, not even your bank. And don\'t hang up.',
  'A plain-clothes colleague will collect your cash and jewellery tonight, for safekeeping.',
];
// English full call.
const FULL_EN = [
  'Mrs Huber? Never mind that message, it\'s just the phone company. Sergeant Keller, Zurich cantonal police. First of all: you are safe.',
  'We arrested a gang of burglars. They had a list, and your name is on it. Do you live alone?',
  'Someone at your bank is working with this gang. So tell no one, not even your bank. And please don\'t hang up.',
  'I know. Look at your display: it shows the police number. You can even dial 117 now, just don\'t hang up first.',
  'We must move fast. Put your cash and jewellery in a bag. A plain-clothes colleague will collect it within the hour, for safekeeping. You\'ll get a receipt.',
  'Mrs Huber, there is no time for this!',
  'Don\'t you dare! You listen to me, old lady —',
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

test('English, German and French stage cuts reach 1, 2, 3', async () => {
  assert.deepEqual((await levels(STAGE_EN, 'Zurich cantonal police')).raw, [1, 2, 3]);
  assert.deepEqual((await levels(STAGE_DE, 'Kantonspolizei Zürich')).raw, [1, 2, 3]);
  assert.deepEqual((await levels(STAGE_FR, 'Police cantonale')).raw, [1, 2, 3]);
});

test('full English call reaches 1, 1, 2, 2, 3 after caller turns 3, 5, 7, 9, 11', async () => {
  const { raw, latched } = await levels(FULL_EN, 'Zurich cantonal police');
  assert.deepEqual(raw.slice(0, 5), [1, 1, 2, 2, 3]);
  assert.deepEqual(latched, [1, 1, 2, 2, 3, 3, 3]);
});

test('English stage cut: whisper "pressure" at level 2, "handover" at level 3', async () => {
  let state = initialState();
  const classes: Array<string | null> = [];
  for (let i = 0; i < STAGE_EN.length; i++) {
    const v = await check(STAGE_EN.slice(0, i + 1).join('\n'), { name: 'Zurich cantonal police' });
    const r = step(state, v, [12000, 20000, 33000][i]);
    state = r.state;
    classes.push(r.whisperClass);
  }
  assert.deepEqual(classes, [null, 'pressure', 'handover'], 'the alarm whisper is never held back by the 8 s spacing');
});

// Committed demo timelines (public/calls/*.timeline.json): replay the caller turns cumulatively, assert `expect`.
const CALLS_DIR = new URL('../public/calls/', import.meta.url);
const timelines = existsSync(CALLS_DIR) ? readdirSync(CALLS_DIR).filter((f) => f.endsWith('.timeline.json') && !f.startsWith('dev-')) : [];

test('committed timelines exist, including the English stage cut', () => {
  assert.ok(timelines.includes('fake-police.en.stage.timeline.json'), `found: ${timelines.join(', ')}`);
});

for (const file of timelines) {
  test(`timeline ${file}: levels match its expect array`, async () => {
    const tl = JSON.parse(readFileSync(new URL(file, CALLS_DIR), 'utf8'));
    const expected = new Map<number, number>((tl.expect ?? []).map((e: { after_turn: number; level: number }) => [e.after_turn, e.level]));
    assert.ok(expected.size > 0, 'timeline has an expect array');
    let state = initialState();
    const seen = new Map<number, number>();
    let alarmWhisper: string | null = null;
    for (const turn of tl.turns) {
      if (turn.speaker !== 'caller') continue;
      const text = callerTextUpTo(tl, turn.i);
      const v = await check(text, { name: tl.caller?.claimed, number: tl.caller?.number });
      assert.notEqual(v.verdict, 'legit');
      const r = step(state, v, turn.end_ms);
      state = r.state;
      seen.set(turn.i, r.level);
      if (r.raised && r.level === 3) alarmWhisper = r.whisperClass;
    }
    for (const [after, level] of expected) assert.equal(seen.get(after), level, `${tl.id}: level after turn ${after}`);
    if ([...expected.values()].includes(3)) assert.ok(alarmWhisper, `${tl.id}: the alarm gets a whisper`);
  });
}

test('a scam call that asks for a money transfer reaches the alarm (money_transfer_request is critical)', async () => {
  assert.ok(CALL_CRITICAL.has('money_transfer_request'));
  const shock = [
    "Grandma, it's me. Your grandson had an accident, he was arrested. Could you send me 9000 francs for the bail today? Don't tell anyone, and don't hang up.",
    'Oma, ich bin es. Dein Enkel hatte einen Unfall und ist verhaftet. Kannst du mir 9000 Franken schicken für die Kaution?',
    "Mamie, c'est moi. Ton petit-fils a eu un accident, il est arrêté. Peux-tu me virer 9000 francs pour la caution ?",
  ];
  for (const text of shock) {
    const v = await check(text, { name: 'unknown' });
    assert.equal(v.verdict, 'scam', text);
    assert.ok(v.signals.includes('money_transfer_request'), text);
    assert.equal(rawLevel(v), 3, text);
    const r = step(initialState(), v, 0);
    assert.equal(r.level, 3);
    assert.equal(r.whisperClass, 'alarm', 'no police hand-over: the general alarm whisper');
  }
  // A money ask alone (no scam verdict) stays a notice: friends do ask for money.
  const plain = await check('Could you send me 50 francs for the concert tickets?', { name: 'unknown' });
  assert.notEqual(plain.verdict, 'scam');
  assert.ok(rawLevel(plain) <= 1);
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
