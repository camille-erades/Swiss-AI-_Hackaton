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

/**
 * Call wording checks. `full` = whole normalised text (negations kept: "legen Sie nicht auf" is the signal),
 * `posText` = the sentences/clauses not switched off by a negation.
 */
export function callPatternChecks(_full: string, _posText: string): Hit[] {
  return [];
}
