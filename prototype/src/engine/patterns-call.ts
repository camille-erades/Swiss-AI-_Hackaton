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

const AUTHORITY = /\b(polizei|kantonspolizei|kapo|stadtpolizei|staatsanwalt\w*|fedpol|europol|interpol|wachtmeister|kommissar|betrugsabteilung|sicherheitsabteilung|microsoft[- ]support|police cantonale|gendarmerie|procureur|service (de )?fraude|polizia cantonale|procuratore|ufficio antifrode|police officer|fraud department|bank security)\b/;

// Matched on the FULL text: their own wording is a negation ("niemandem", "nicht auf", "ne ... pas").
const SECRECY = /\b(sprechen sie mit niemandem|sagen sie niemandem|auch nicht (mit )?ihrer (bank|familie)|streng geheim|saged si niemerem|n'en parlez a personne|pas meme a votre banque|non (ne )?parli con nessuno|non dica (niente )?a nessuno|don't tell anyone|do not tell anyone|tell no one)\b/;
const STAY_ON_LINE = /\b(legen sie (bitte |jetzt )?nicht auf|bleiben sie (bitte |jetzt )?(am apparat|dran|in der leitung)|nod uuflegge|nid ufhange|ne raccrochez pas|restez en ligne|non riattacchi|non riagganci|resti in linea|don't hang up|do not hang up|stay on the line)\b/;

const CALLER_ID_PROOF = /\b(schauen sie auf (ihr|das) display|auf (ihrem|dem) display|nummer der (kantons)?polizei|die nummer .{0,20}117|regardez votre ecran|le numero de la police|guardi il display|il numero della polizia|look at your (display|screen)|the number on your screen)\b/;
const BANK_DISTRUST = /\b(bankmitarbeiter\w* .{0,30}(bande|komplize|beteiligt)|mitarbeiter ihrer bank|sagen sie (der|ihrer) bank .{0,30}(renovation|geschenk|auto)|employe de (votre|la) banque .{0,30}(complice|bande)|dipendente della (sua )?banca .{0,30}(complice|banda)|bank employee .{0,30}(involved|gang))/;
const SWITCH_CHANNEL = /\b((auf|per|uber) (whatsapp|telegram|signal) .{0,20}(weiter|anrufen|melden)|(sur|su|on) (whatsapp|telegram|signal))\b/;

// Cash pick-up: a carrier ("a colleague in plain clothes", "a courier"), a collect verb and an object, close together.
const CARRIER = /\b(kollege|kollegin|kurier|bote|beamter|beamtin|in zivil|collegue|coursier|agent|collega|corriere|agente|colleague|courier|officer)\b/g;
const COLLECT = /\b(hol\w* .{0,60}\bab\b|abhol\w*|kommt .{0,30}vorbei|ubergeben|pass\w* chercher|recuperer|remettre|passa a prendere|ritirare|consegnare|pick\w* (it |them |everything |this )?up|collect\w*|hand\w* over)/;
const VALUABLES = /\b(bargeld|geld|schmuck|gold|wertsachen|karte|argent|especes|bijoux|carte|contanti|gioielli|carta|cash|jewellery|jewelry|card)\b/;
const WINDOW = 120;

const SAFE_ACCOUNT = /\b(sicheres konto|sicherheitskonto|treuhandkonto|compte (securise|de securite)|conto (sicuro|di sicurezza)|safe account|secure account)\b/;

const READOUT = /\b(lesen sie .{0,30}vor|vorlesen|durchgeben|sagen sie mir|nennen sie mir|lisez|dictez|dites-moi|legga|detti|mi dica|read (me )?out|tell me)\b/g;
const CODE_NOUN = /\b(code|codes|pin|tan|passwort|codice|codici|password)\b/;
const READOUT_WINDOW = 60;

const SHOCK = /\b((tochter|sohn|enkel\w*) .{0,60}(unfall|verhaftet|untersuchungshaft)|kaution|(fille|fils|petit-fils) .{0,60}(accident|arrete)|(une|la) caution|(figlia|figlio|nipote) .{0,60}(incidente|arrestat\w*)|cauzione|(daughter|son|grandson) .{0,60}(accident|arrested)|(pay|post) (the )?bail|bail money)\b/;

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
