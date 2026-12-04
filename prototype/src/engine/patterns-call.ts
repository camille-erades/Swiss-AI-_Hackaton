// TCS Call Guard: phone-call scam signals (fake police, secrecy, "don't hang up", cash pick-up, ...).
// They run ONLY for channel 'call' (engine/content.ts), so text and e-mail checks are untouched.
// Text is matched after the engine's normalisation (lower case, accents removed).
import type { Hit } from './signals.ts';

/** Signal ids of the call channel (contract with the member page and the campaigns, see call-guard-lib.js). */
export const CALL_SIGNAL_IDS = [
  'call_authority_claim',
  'call_secrecy',
  'call_stay_on_line',
  'call_caller_id_proof',
  'call_bank_distrust',
  'call_switch_channel',
  'call_cash_handover',
  'call_safe_account',
  'call_code_readout',
  'call_shock_story',
  'call_emergency_caller_id',
] as const;
export type CallSignalId = (typeof CALL_SIGNAL_IDS)[number];

/** Signals that mean "the caller asks for money, valuables, codes or control": level 3 (alarm) on a scam verdict. */
export const CALL_CRITICAL = new Set<string>([
  'fake_authority_money',
  'call_cash_handover',
  'call_safe_account',
  'call_code_readout',
  'remote_access_request',
  'gift_card_payment',
  'verification_code_request',
  'family_new_number_money',
  'advance_fee',
  'money_transfer_request',
]);

/** Pressure tactics of a call: two of them make a warning (level 2). */
export const CALL_PRESSURE = new Set<string>([
  'call_secrecy',
  'call_stay_on_line',
  'call_caller_id_proof',
  'call_bank_distrust',
  'call_switch_channel',
  'call_shock_story',
  'call_emergency_caller_id',
]);

/** Signals that a caller ID could only "prove" and that are removed for calls (caller ID can be faked). */
export const CALL_DROPPED_OFFICIAL = new Set<string>(['official_number', 'official_handle', 'official_sender_domain']);

// --- cues (DE incl. a few Swiss German spellings · FR · IT · EN), matched on normalised text ---

const AUTHORITY = new RegExp('\\b(' + [
  // DE / Swiss German
  '\\w*polizei', 'polizist\\w*', 'kapo', 'staatsanwalt\\w*', 'fedpol', 'europol', 'interpol', 'wachtmeister', 'kommissar\\w*', 'betrugsabteilung', 'sicherheitsabteilung', 'microsoft[- ]support',
  // FR / IT
  'police cantonale', 'police federale', 'police municipale', 'gendarmerie', 'procureur', 'ministere public', 'service (de )?fraude', 'polizia cantonale', 'polizia', 'procuratore', 'procura', 'ufficio antifrode', 'carabinieri',
  // EN
  '(cantonal|city|federal|swiss|zurich|bern|geneva|vaud|basel) police', 'police (officer|department|station|headquarters|inspector|sergeant)', '(this is|from|with|calling from) the police',
  'sergeant', 'detective', 'constable', '(public )?prosecutor(\'s office)?', 'fraud (department|team|unit|prevention)', 'bank security', 'security department', 'microsoft support',
].join('|') + ')\\b');

// Matched on the FULL text: their own wording is a negation ("niemandem", "nicht auf", "ne ... pas", "don't").
const SECRECY = new RegExp('\\b(' + [
  'sprechen sie mit niemandem', 'sagen sie niemandem', 'reden sie mit niemandem', 'erzahlen sie niemandem', 'auch nicht (mit )?ihrer (bank|familie|tochter|sohn)', 'streng geheim', 'saged si niemerem', 'redet si mit niemerem',
  'n\'en parlez a personne', 'ne dites rien a personne', 'pas meme a votre (banque|famille)', 'non (ne )?parli con nessuno', 'non dica (niente )?a nessuno', 'nemmeno (alla sua|con la sua) (banca|famiglia)',
  '(don\'t|do not) (tell|talk to|speak to|speak with|talk with|mention (this|it) to) (anyone|anybody)', 'tell no one', 'not even (to |with )?your (bank|family|children|son|daughter)',
  'keep (this|it|the call) (secret|confidential|between us|to yourself)', 'this (call )?is (strictly )?confidential',
].join('|') + ')\\b');
const STAY_ON_LINE = new RegExp('\\b(' + [
  'legen sie (bitte |jetzt |auf keinen fall )?nicht auf', 'bleiben sie (bitte |jetzt )?(am apparat|dran|in der leitung)', 'nod uuflegge', 'nid ufhange', 'nod ufhange',
  'ne raccrochez (surtout )?pas', 'restez en ligne', 'non riattacchi', 'non riagganci', 'resti in linea',
  '(please )?(don\'t|do not) hang up', 'stay on the line', 'keep the line open', '(don\'t|do not) (end|close) the call', '(don\'t|do not) put the phone down',
].join('|') + ')\\b');

const CALLER_ID_PROOF = new RegExp('\\b(' + [
  'schauen sie auf (ihr|das) (display|telefon|handy)', 'auf (ihrem|dem) display', 'nummer der (kantons|stadt)?polizei', 'die nummer .{0,20}117', 'lueged si uf (ihres|s) display',
  'regardez (votre|l\') ecran', 'le numero de la police', 'guardi il (display|telefono)', 'il numero della polizia',
  '(look at|check) (your|the) (display|screen|phone)', 'the number on your (display|screen|phone)', '(number|it) (of|from) the (cantonal |city )?police', '(shows|showing|displays) (the |our )?(police|117)',
].join('|') + ')\\b');
const BANK_DISTRUST = new RegExp('\\b(' + [
  'bankmitarbeiter\\w* .{0,30}(bande|komplize|beteiligt)', 'mitarbeiter ihrer bank', 'sagen sie (der|ihrer) bank .{0,30}(renovation|geschenk|auto)', 'trauen sie ihrer bank nicht',
  'employe de (votre|la) banque .{0,30}(complice|bande)', 'dipendente della (sua )?banca .{0,30}(complice|banda)',
  '(bank employee|bank clerk|someone at your bank|staff at your bank|your bank adviser) .{0,30}(involved|gang|accomplice|working with)', '(don\'t|do not) trust (your|the) bank',
  'tell (the|your) bank .{0,30}(renovation|gift|car)',
].join('|') + ')');
const SWITCH_CHANNEL = /\b((auf|per|uber) (whatsapp|telegram|signal) .{0,20}(weiter|anrufen|melden)|(sur|su|on|via) (whatsapp|telegram|signal))\b/;

// Cash pick-up: a carrier ("a colleague in plain clothes", "a courier"), a collect verb and an object, close together.
const CARRIER = /\b(kollege|kollegin|kolleg|kurier|bote|beamter|beamtin|polizist\w*|in zivil|collegue|coursier|agent|collega|corriere|agente|colleague|courier|officer|plain-?\s?clothes)\b/g;
const COLLECT = /\b(hol\w* .{0,60}\bab\b|abhol\w*|kommt .{0,30}vorbei|chunnt .{0,30}verbi\w*|ubergeben|pass\w* chercher|recuperer|remettre|passa a prendere|ritirare|consegnare|pick\w* (it |them |everything |this |all )?up|collect\w*|come (by|round|over|and get)|hand\w* (it |them |everything )?over)/;
const VALUABLES = /\b(bargeld|geld|schmuck|gold|wertsachen|karte\w*|erspartes|argent|especes|bijoux|cartes?|contanti|gioielli|carta|carte|cash|money|jewellery|jewelry|gold|valuables|cards?|savings)\b/;
const WINDOW = 120;

const SAFE_ACCOUNT = /\b(sicheres konto|sicherheitskonto|treuhandkonto|compte (securise|de securite)|conto (sicuro|di sicurezza)|(safe|secure|protected|holding) account)\b/;

const READOUT = /\b(lesen sie .{0,30}vor|vorlesen|durchgeben|sagen sie mir|nennen sie mir|lisez|dictez|dites-moi|legga|detti|mi dica|read (me )?(out|back)|read it (out|to me)|tell me|give me|what is|what's)\b/g;
const CODE_NOUN = /\b(code|codes|pin|tan|passwort|codice|codici|password|one-time code|security code)\b/;
const READOUT_WINDOW = 60;

const SHOCK = /\b((tochter|sohn|enkel\w*) .{0,60}(unfall|verhaftet|untersuchungshaft)|kaution|(fille|fils|petit-fils|petite-fille) .{0,60}(accident|arrete)|(une|la) caution|(figlia|figlio|nipote) .{0,60}(incidente|arrestat\w*)|cauzione|(daughter|son|grandson|granddaughter|grandchild) .{0,60}(accident|arrested|in custody|in jail)|(pay|post) (the )?bail|bail money)\b/;

/** True if `near` matches within `window` characters around any match of the global regex `anchor`. */
function near(text: string, anchor: RegExp, window: number, ...needs: RegExp[]): boolean {
  for (const m of text.matchAll(anchor)) {
    const from = Math.max(0, (m.index ?? 0) - window);
    const slice = text.slice(from, (m.index ?? 0) + m[0].length + window);
    if (needs.every((re) => re.test(slice))) return true;
  }
  return false;
}

/**
 * Call wording checks. `full` = whole normalised text (negations kept: "legen Sie nicht auf" is the signal),
 * `posText` = the sentences/clauses not switched off by a negation ("Die Polizei holt nie Geld ab" stays out).
 * No evidence detail: nothing the caller said is repeated in the reasons.
 */
export function callPatternChecks(full: string, posText: string): Hit[] {
  const hits: Hit[] = [];
  const add = (signal: CallSignalId) => hits.push({ signal });
  if (AUTHORITY.test(posText)) add('call_authority_claim');
  if (SECRECY.test(full)) add('call_secrecy');
  if (STAY_ON_LINE.test(full)) add('call_stay_on_line');
  if (CALLER_ID_PROOF.test(posText)) add('call_caller_id_proof');
  if (BANK_DISTRUST.test(posText)) add('call_bank_distrust');
  if (SWITCH_CHANNEL.test(posText)) add('call_switch_channel');
  if (near(posText, CARRIER, WINDOW, COLLECT, VALUABLES)) add('call_cash_handover');
  if (SAFE_ACCOUNT.test(posText)) add('call_safe_account');
  if (near(posText, READOUT, READOUT_WINDOW, CODE_NOUN)) add('call_code_readout');
  if (SHOCK.test(posText)) add('call_shock_story');
  return hits;
}

/** Emergency short numbers that never appear as a genuine caller ID. */
const EMERGENCY = new Set(['117', '112', '118', '144', '1414']);

/** True if a displayed number is an emergency short number (117, 112, 118, 144, 1414), also with +41 / 0041. */
export function isEmergencyCallerId(displayed: string): boolean {
  const digits = (displayed ?? '').replace(/\D/g, '').replace(/^(0041|41)(?=\d{3,4}$)/, '');
  return EMERGENCY.has(digits);
}
