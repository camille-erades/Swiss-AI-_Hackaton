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

export const MAX_WHISPERS = 3;
export const WHISPER_GAP_MS = 8000;

/** Level of one verdict on its own (0..3), before the latch. */
export function rawLevel(v) {
  const signals = Array.isArray(v?.signals) ? v.signals : [];
  const score = Number(v?.score) || 0;
  const scam = v?.verdict === 'scam';
  if (scam && signals.some((s) => CRITICAL.has(s) || s === 'known_type_match')) return 3;
  const pressure = signals.filter((s) => PRESSURE.has(s)).length;
  if (scam || pressure >= 2) return 2;
  if (score >= 1 || pressure >= 1) return 1;
  return 0;
}

/** Fresh state for one call (one playback). */
export function initialState() {
  return { level: 0, seenReasons: [], whispers: 0, lastWhisperMs: -Infinity };
}

/**
 * Feed one verdict (the check after a caller turn) into the call state.
 * Returns the new state, the latched level, whether it rose, the reasons not seen before in this call
 * and the whisper class to play now ('pressure' | 'handover' | 'alarm' | null).
 */
export function step(state, verdict, nowMs) {
  const prev = state ?? initialState();
  const raw = rawLevel(verdict);
  const level = Math.max(prev.level, raw);
  const raised = level > prev.level;
  const reasons = Array.isArray(verdict?.reasons) ? verdict.reasons : [];
  const seen = new Set(prev.seenReasons);
  const newReasons = reasons.filter((r) => r && r.signal && (Number(r.weight) || 0) > 0 && !seen.has(r.signal));
  for (const r of newReasons) seen.add(r.signal);

  let whisperClass = null;
  // Spacing (8 s) and the cap (3) hold back level-2 whispers only: reaching the alarm (level 3) always whispers,
  // even a few seconds after the level-2 card (stage cut: level 2 at 14 s, level 3 at 19.5 s).
  const spaced = prev.whispers < MAX_WHISPERS && nowMs - prev.lastWhisperMs >= WHISPER_GAP_MS;
  if (raised && (level === 3 || (level === 2 && spaced))) {
    if (level === 2) whisperClass = 'pressure';
    else {
      const signals = Array.isArray(verdict?.signals) ? verdict.signals : [];
      whisperClass = signals.includes('fake_authority_money') || signals.includes('call_cash_handover') ? 'handover' : 'alarm';
    }
  }
  const next = {
    level,
    seenReasons: [...seen],
    whispers: prev.whispers + (whisperClass ? 1 : 0),
    lastWhisperMs: whisperClass ? nowMs : prev.lastWhisperMs,
  };
  return { state: next, level, raised, newReasons, whisperClass };
}

/** All caller turns up to and including turn `i` (timeline index), joined by "\n": the text sent to the check. */
export function callerTextUpTo(timeline, turnIndex) {
  const turns = Array.isArray(timeline?.turns) ? timeline.turns : [];
  return turns
    .filter((t) => t.speaker === 'caller' && t.i <= turnIndex && String(t.text ?? '').trim())
    .map((t) => String(t.text).trim())
    .join('\n');
}

/** The part of `text` revealed at time `tMs` of a turn that runs from `startMs` to `endMs` (word by word). */
export function revealText(text, startMs, endMs, tMs) {
  const s = String(text ?? '');
  if (tMs <= startMs) return '';
  if (tMs >= endMs || endMs <= startMs) return s;
  const words = s.split(/(\s+)/);
  const count = words.filter((w) => w.trim()).length;
  const show = Math.ceil(((tMs - startMs) / (endMs - startMs)) * count);
  let n = 0;
  let out = '';
  for (const w of words) {
    if (w.trim()) {
      if (n >= show) break;
      n++;
    }
    out += w;
  }
  return out.trimEnd();
}
