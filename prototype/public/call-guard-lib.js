// Pure helpers of the Call Guard panel (no DOM). Imported by call-guard.js and the tests.
// Level rule: four latching levels per call (0 listening, 1 notice, 2 warning, 3 alarm); never goes down in a call.
// Keep CRITICAL / PRESSURE in step with src/engine/patterns-call.ts (CALL_CRITICAL / CALL_PRESSURE).

export const CRITICAL = new Set([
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

export const PRESSURE = new Set([
  'call_secrecy',
  'call_stay_on_line',
  'call_caller_id_proof',
  'call_bank_distrust',
  'call_switch_channel',
  'call_shock_story',
  'call_emergency_caller_id',
]);

/** Signals that pick the "police never collect money" whisper instead of the general alarm. */
export const HANDOVER = new Set(['fake_authority_money', 'call_cash_handover']);

/** UI string keys of the four levels (call-i18n.js). */
export const LEVEL_KEYS = ['level0', 'level1', 'level2', 'level3'];

/**
 * Spoken level-2 whispers: at most 3 per call, at least 8 s after the last spoken one. A whisper shown as a card
 * only does not count, and reaching the alarm (level 3) is never held back.
 */
export const MAX_WHISPERS = 3;
export const WHISPER_GAP_MS = 8000;

const signalsOf = (v) => (Array.isArray(v?.signals) ? v.signals : []);

/** Level of one verdict on its own (0..3), before the latch. */
export function rawLevel(v) {
  const signals = signalsOf(v);
  const score = Number(v?.score) || 0;
  const scam = v?.verdict === 'scam';
  if (scam && signals.some((s) => CRITICAL.has(s) || s === 'known_type_match')) return 3;
  const pressure = signals.filter((s) => PRESSURE.has(s)).length;
  if (scam || pressure >= 2) return 2;
  if (score >= 1 || pressure >= 1) return 1;
  return 0;
}

/** Whisper class when the level rises to `level` (null below 2). */
export function whisperClassFor(level, signals) {
  if (level >= 3) return (signals || []).some((s) => HANDOVER.has(s)) ? 'handover' : 'alarm';
  if (level === 2) return 'pressure';
  return null;
}

/**
 * Fresh state for one call (one playback). `playId` grows with every (re)start of the panel, so late answers
 * of an earlier playback are dropped (see accepts()).
 */
export function initialState(playId = 0) {
  return { playId, level: 0, lastTurn: -1, seenReasons: [], reasons: [], whispers: 0, lastWhisperMs: -Infinity, whisperClass: null };
}

/** True if an answer tagged {playId, turn} belongs to this playback and is newer than the last one applied. */
export function accepts(state, tag) {
  return Boolean(state && tag) && tag.playId === state.playId && tag.turn > state.lastTurn;
}

/** Risk reasons worth showing under "What we heard": positive weight, not marked as not decisive. */
export function riskReasons(v) {
  const reasons = Array.isArray(v?.reasons) ? v.reasons : [];
  return reasons.filter((r) => r && r.signal && (Number(r.weight) || 0) > 0 && r.decisive !== false);
}

/**
 * Feed one verdict (the check after a caller turn) into the call state. The old state is not changed.
 * Returns:
 * - state: the new state
 * - level: latched level (max of before and this verdict); raised: it went up
 * - newReasons: risk reasons whose signal was not shown before in this call
 * - whisperClass: on a rise to 2 or 3, the whisper for the card ('pressure' | 'handover' | 'alarm'), else null
 * - speak: the whisper may also be spoken now. Reaching the alarm (level 3) always may; a level-2 whisper only
 *   while fewer than 3 were spoken and the last one is at least 8 s ago (stage cut: level 2 at 14 s, level 3 at
 *   19.5 s). The page speaks only inside a whisper slot of the timeline and then calls markSpoken().
 * `turn` (optional) records which caller turn this answer belongs to.
 */
export function step(state, verdict, nowMs, turn) {
  const prev = state ?? initialState();
  const level = Math.max(prev.level, rawLevel(verdict));
  const raised = level > prev.level;
  const risk = riskReasons(verdict);
  const newReasons = risk.filter((r) => !prev.seenReasons.includes(r.signal));
  const whisperClass = raised ? whisperClassFor(level, signalsOf(verdict)) : null;
  const spaced = prev.whispers < MAX_WHISPERS && nowMs - prev.lastWhisperMs >= WHISPER_GAP_MS;
  const speak = Boolean(whisperClass) && (level === 3 || spaced);
  const next = {
    ...prev,
    level,
    lastTurn: turn === undefined ? prev.lastTurn : Math.max(prev.lastTurn, turn),
    seenReasons: [...prev.seenReasons, ...newReasons.map((r) => r.signal)],
    reasons: mergeReasons(prev.reasons, risk),
    whisperClass: whisperClass ?? prev.whisperClass,
  };
  return { state: next, level, raised, newReasons, whisperClass, speak };
}

/** Reasons seen so far in this call, in order of first appearance, each with its newest wording. */
function mergeReasons(old, fresh) {
  const out = old.map((r) => fresh.find((f) => f.signal === r.signal) ?? r);
  for (const f of fresh) if (!out.some((r) => r.signal === f.signal)) out.push(f);
  return out;
}

/** Records a whisper spoken at nowMs (counts towards the maximum and the spacing). */
export function markSpoken(state, nowMs) {
  return { ...state, whispers: state.whispers + 1, lastWhisperMs: nowMs };
}

/** All caller turns up to and including turn `i` (timeline index), joined by "\n": the text sent to the check. */
export function callerTextUpTo(timeline, turnIndex) {
  const turns = Array.isArray(timeline?.turns) ? timeline.turns : [];
  return turns
    .filter((t) => t.speaker === 'caller' && t.i <= turnIndex && String(t.text ?? '').trim())
    .map((t) => String(t.text).trim())
    .join('\n');
}

/**
 * The part of `text` revealed at time `tMs` of a turn that runs from `startMs` to `endMs`, word by word.
 * Progress is by characters (long words take longer); a word appears once speech reaches its middle.
 */
export function revealText(text, startMs, endMs, tMs) {
  const s = String(text ?? '');
  if (tMs <= startMs) return '';
  if (tMs >= endMs || endMs <= startMs) return s;
  const target = ((tMs - startMs) / (endMs - startMs)) * s.length;
  let cut = 0;
  for (const m of s.matchAll(/\S+/g)) {
    if (m.index + m[0].length / 2 <= target) cut = m.index + m[0].length;
    else break;
  }
  return s.slice(0, cut);
}

/** The whisper slot right after turn `turnIndex`, if the timeline has one. */
export function slotAfter(timeline, turnIndex) {
  return (Array.isArray(timeline?.whisper_slots) ? timeline.whisper_slots : []).find((s) => s.after_turn === turnIndex) || null;
}

/** Body of POST /api/reports: a private check per caller turn, or (share = true) the one shared report. */
export function checkBody(timeline, turnIndex, share) {
  return {
    channel: 'call',
    text: callerTextUpTo(timeline, turnIndex),
    sender: { name: timeline?.caller?.claimed || '', handle_or_number: timeline?.caller?.number || '' },
    share_with_tcs: share === true,
  };
}

/** Index (`i`) of the last caller turn, or -1. */
export function lastCallerTurn(timeline) {
  let last = -1;
  for (const t of timeline?.turns || []) if (t.speaker === 'caller' && t.i > last) last = t.i;
  return last;
}

/** Call length in ms: the declared duration, else the end of the last turn. */
export function callDuration(timeline) {
  const ends = (timeline?.turns || []).map((t) => Number(t.end_ms) || 0);
  return Math.max(Number(timeline?.duration_ms) || 0, ...ends, 0);
}

/** Which call the entry card offers first: the call in the page language if there is one, else English. */
export function defaultCall(lang, available) {
  const want = `fake-police.${lang}.stage`;
  if (available.includes(want)) return want;
  return available.includes('fake-police.en.stage') ? 'fake-police.en.stage' : available[0];
}
