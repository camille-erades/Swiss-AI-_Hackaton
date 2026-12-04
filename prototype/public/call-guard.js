// Call Guard panel on the member page (demo of a guarded phone call). Plain JS module, no build step.
// The call is simulated: synthetic voices, transcript replayed from a timeline file in step with the audio.
// Safety: every text from the call is written with textContent only; nothing from the call is inserted as HTML.
// Privacy: only caller turns are sent; each turn is a private check (share_with_tcs:false); one shared report
// is sent only after the member taps "Report to TCS".
import {
  initialState, accepts, step, markSpoken, callerTextUpTo, slotAfter, revealText, checkBody,
  callDuration, defaultCall, LEVEL_KEYS,
} from './call-guard-lib.js';

const I18N = globalThis.CALL_I18N;
// English is the main demo call; German and French show the same guard in other languages.
const CALLS = ['fake-police.en.stage', 'fake-police.de.stage', 'fake-police.de.full', 'fake-police.fr.stage'];
const GERMAN_CALL = 'fake-police.de.stage';
const FIXTURE = 'dev-fixture';
const TICK_MS = 50;
const DUCK = 0.25;

const $ = (s, root = document) => root.querySelector(s);
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined && text !== null) e.textContent = text;
  return e;
}
function button(cls, key, onClick) {
  const b = el('button', cls);
  b.type = 'button';
  b.dataset.key = key;
  b.addEventListener('click', onClick);
  return b;
}

// ---------- language: follows the member page (<html lang>) ----------

let lang = pageLang();
function pageLang() {
  const l = String(document.documentElement.lang || 'en').slice(0, 2).toLowerCase();
  return I18N.LANGS.includes(l) ? l : 'en';
}
function t(key, vars) {
  const s = I18N.ui[lang]?.[key] ?? I18N.ui.en[key] ?? key;
  return vars ? s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : s;
}
function reasonText(r) {
  const mi = globalThis.MEMBER_I18N;
  return mi && typeof mi.reasonText === 'function' ? mi.reasonText(r, lang) : r.text_en;
}

// ---------- panel DOM (built once) ----------

const root = document.getElementById('call-guard-root');
const ui = {};

function buildPanel() {
  const ov = el('div', 'cg-overlay');
  ov.setAttribute('role', 'dialog');
  ov.setAttribute('aria-modal', 'true');
  ov.hidden = true;

  ui.sim = el('div', 'cg-sim');
  const head = el('header', 'cg-head');
  ui.status = el('div', 'cg-status');
  ui.number = el('div', 'cg-number');
  ui.unknown = el('div', 'cg-unknown');
  ui.claimed = el('div', 'cg-claimed');
  ui.shield = el('div', 'cg-shield');
  head.append(ui.status, ui.number, ui.unknown, ui.claimed, ui.shield);

  ui.meter = el('div', 'cg-meter');
  ui.meterLabel = el('div', 'cg-meter-label');
  ui.meterLabel.setAttribute('aria-live', 'polite');
  ui.steps = el('ol', 'cg-steps');
  ui.stepNodes = LEVEL_KEYS.map((k, i) => {
    const li = el('li', `cg-step cg-step-${i}`);
    ui.steps.append(li);
    return li;
  });
  ui.meter.append(ui.meterLabel, ui.steps);

  ui.body = el('div', 'cg-body');
  ui.ring = el('div', 'cg-ringing');
  ui.ringPulse = el('div', 'cg-pulse', '☎');
  ui.ringPulse.setAttribute('aria-hidden', 'true');
  ui.answerGuard = button('cg-btn cg-btn-answer', 'answerGuard', () => answer({ guarded: true, silent: false }));
  ui.answerPlain = button('cg-btn cg-btn-plain', 'answerPlain', () => answer({ guarded: false, silent: false }));
  ui.answerSilent = button('cg-btn cg-btn-link', 'playSilent', () => answer({ guarded: true, silent: true }));
  ui.ring.append(ui.ringPulse, ui.answerGuard, ui.answerPlain, ui.answerSilent);
  ui.note = el('p', 'cg-note');
  ui.note.setAttribute('role', 'status');
  ui.transcript = el('ol', 'cg-transcript');
  ui.transcript.setAttribute('aria-live', 'polite');
  ui.share = el('section', 'cg-share');
  ui.body.append(ui.ring, ui.note, ui.transcript, ui.share);
  ui.body.addEventListener('scroll', () => {
    if (cur) cur.pinned = ui.body.scrollHeight - ui.body.scrollTop - ui.body.clientHeight < 60;
  });

  ui.dock = el('div', 'cg-dock');
  ui.whisper = el('section', 'cg-whisper');
  ui.whisper.setAttribute('aria-live', 'assertive');
  ui.heard = el('section', 'cg-heard');
  ui.controls = el('div', 'cg-controls');
  ui.mute = button('cg-ctl', 'mute', toggleMute);
  ui.silent = button('cg-ctl', 'playSilent', goSilent);
  ui.restart = button('cg-ctl', 'restart', () => cur && answer({ guarded: cur.guarded, silent: cur.silent }));
  ui.close = button('cg-ctl', 'close', closePanel);
  ui.controls.append(ui.mute, ui.silent, ui.restart, ui.close);
  ui.dock.append(ui.whisper, ui.heard, ui.controls);

  ov.append(ui.sim, head, ui.meter, ui.body, ui.dock);
  root.append(ov);
  ui.overlay = ov;
}

// ---------- state ----------

let timeline = null; // the loaded timeline
let fixture = false; // fell back to the practice timeline (no audio)
let cur = null; // the running or ended playback
let playCounter = 0;
let muted = false;

function blankPlayback() {
  return {
    playId: 0, state: initialState(0), phase: 'ringing', guarded: true, silent: false, mode: 'timer',
    audio: null, whisperAudio: null, t0: 0, tNow: 0, timer: null, checked: new Set(), heardTurn: -1,
    lastResponse: null, lastResponseTurn: -1, pendingWhisper: null, speaking: false, audioFailed: false,
    reported: false, reporting: false, declined: false, reportError: false, bubbles: new Map(), freshReasons: new Set(),
  };
}

/** The asked-for timeline; if it is missing, another demo call, and last the practice timeline (no audio). */
async function loadTimeline(id) {
  const wanted = /^[a-z0-9][a-z0-9.-]*$/i.test(id) ? [id] : [];
  for (const name of [...new Set([...wanted, CALLS[0], GERMAN_CALL, FIXTURE])]) {
    try {
      const res = await fetch(`calls/${name}.timeline.json`, { cache: 'no-store' });
      if (res.ok) return { tl: await res.json(), fixture: name === FIXTURE };
    } catch { /* try the next one */ }
  }
  throw new Error('no call timeline');
}

async function openCall(id, opts = {}) {
  stopPlayback();
  const loaded = await loadTimeline(id);
  timeline = loaded.tl;
  fixture = loaded.fixture;
  cur = blankPlayback();
  ui.overlay.hidden = false;
  document.body.classList.add('cg-open');
  render();
  if (opts.answer) answer({ guarded: true, silent: Boolean(opts.silent) });
  else ui.answerGuard.focus();
}

function closePanel() {
  stopPlayback();
  cur = null;
  ui.overlay.hidden = true;
  document.body.classList.remove('cg-open');
  $('#cg-answer')?.focus();
}

function stopPlayback() {
  if (!cur) return;
  clearInterval(cur.timer);
  cur.timer = null;
  for (const a of [cur.audio, cur.whisperAudio]) {
    if (!a) continue;
    try { a.pause(); } catch { /* already gone */ }
  }
  cur.audio = null;
  cur.whisperAudio = null;
}

// ---------- playback ----------

/** Starts (or restarts) the call. Runs inside the click handler, so the browser allows sound. */
function answer({ guarded, silent }) {
  if (!timeline) return;
  stopPlayback();
  playCounter += 1;
  cur = blankPlayback();
  cur.playId = playCounter;
  cur.state = initialState(playCounter);
  cur.phase = 'live';
  cur.guarded = guarded;
  cur.silent = silent || !timeline.audio;
  cur.audioFailed = !silent && !timeline.audio;
  ui.transcript.replaceChildren();
  if (!cur.silent) startAudio(cur);
  else startTimer(cur, 0);
  cur.timer = setInterval(() => tick(cur), TICK_MS);
  render();
  ui.close.focus();
}

function startAudio(p) {
  const a = new Audio(timeline.audio);
  a.preload = 'auto';
  a.muted = muted;
  p.audio = a;
  p.mode = 'audio';
  const fail = () => {
    if (p !== cur || p.mode !== 'audio') return;
    p.audioFailed = true;
    switchToTimer(p);
  };
  a.addEventListener('error', fail);
  a.addEventListener('ended', () => { if (p === cur && p.phase === 'live') endCall(); });
  const played = a.play();
  if (played && typeof played.catch === 'function') played.catch(fail);
}

function startTimer(p, fromMs) {
  p.mode = 'timer';
  p.t0 = performance.now() - fromMs;
}

function switchToTimer(p) {
  const at = clock(p);
  if (p.audio) { try { p.audio.pause(); } catch { /* ignore */ } }
  if (p.whisperAudio) { try { p.whisperAudio.pause(); } catch { /* ignore */ } }
  p.audio = null;
  p.whisperAudio = null;
  p.speaking = false;
  startTimer(p, at);
  render();
}

function clock(p) {
  if (p.mode === 'audio' && p.audio) return p.audio.currentTime * 1000;
  return performance.now() - p.t0;
}

function tick(p) {
  if (p !== cur || p.phase !== 'live') return;
  const tMs = clock(p);
  p.tNow = tMs;
  renderTranscript(tMs);
  for (const turn of timeline.turns || []) {
    if (turn.speaker !== 'caller' || tMs < turn.end_ms || p.checked.has(turn.i)) continue;
    p.checked.add(turn.i);
    p.heardTurn = Math.max(p.heardTurn, turn.i);
    renderHead();
    if (p.guarded) check(p, turn.i);
  }
  if (p.pendingWhisper && tMs >= p.pendingWhisper.at) {
    const w = p.pendingWhisper;
    p.pendingWhisper = null;
    playWhisper(p, w.cls);
  }
  renderStatus(tMs);
  if (tMs >= callDuration(timeline) + 300) endCall();
}

async function postReport(body) {
  const res = await fetch('/api/reports', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    cache: 'no-store',
  });
  let json = null;
  try { json = await res.json(); } catch { /* not JSON */ }
  if (!res.ok || !json || !json.verdict) throw new Error((json && json.error) || `HTTP ${res.status}`);
  return json;
}

/** Private check of all caller words up to this turn. Late answers of older turns or playbacks are ignored. */
async function check(p, turnIndex) {
  const tag = { playId: p.playId, turn: turnIndex };
  let json;
  try {
    json = await postReport(checkBody(timeline, turnIndex, false));
  } catch {
    return; // the guard stays at its level; the next turn checks the whole text again
  }
  if (p !== cur || !accepts(p.state, tag)) return;
  const r = step(p.state, json.verdict, clock(p), turnIndex);
  p.state = r.state;
  p.lastResponse = json;
  p.lastResponseTurn = turnIndex;
  for (const x of r.newReasons) p.freshReasons.add(x.signal);
  if (r.newReasons.length) {
    setTimeout(() => {
      for (const x of r.newReasons) p.freshReasons.delete(x.signal);
      if (p === cur) renderHeard();
    }, 2500);
  }
  if (r.raised && r.level >= 2) vibrate(r.level === 3 ? [200, 100, 200, 100, 300] : [200, 100, 200]);
  if (r.whisperClass && r.speak && p.phase === 'live') scheduleWhisper(p, r.whisperClass, turnIndex);
  if (p.phase === 'ended') renderShare();
  render();
}

function vibrate(pattern) {
  try { if (navigator.vibrate) navigator.vibrate(pattern); } catch { /* not supported */ }
}

/** A whisper is spoken only inside a gap the timeline leaves for it; otherwise it is a card only. */
function scheduleWhisper(p, cls, turnIndex) {
  if (p.mode !== 'audio' || !p.audio) return;
  const slot = slotAfter(timeline, turnIndex);
  if (!slot) return;
  const now = clock(p);
  const latest = slot.start_ms + Math.max(0, (slot.max_ms || 0) - 1500);
  if (now > latest) return;
  p.pendingWhisper = { cls, at: Math.max(now, slot.start_ms) };
}

function whisperSources(cls) {
  const own = `calls/whisper/${cls}.${lang}.mp3`;
  const fromTimeline = timeline.whispers?.[cls]?.audio;
  return fromTimeline && fromTimeline !== own ? [own, fromTimeline] : [own];
}

function playWhisper(p, cls) {
  if (p !== cur || p.mode !== 'audio' || !p.audio) return;
  p.state = markSpoken(p.state, clock(p));
  const sources = whisperSources(cls);
  const restore = () => {
    if (p.audio) p.audio.volume = 1;
    p.speaking = false;
    p.whisperAudio = null;
    if (p === cur) renderWhisper();
  };
  const tryNext = () => {
    const src = sources.shift();
    if (!src) return restore();
    const w = new Audio(src);
    w.muted = muted;
    p.whisperAudio = w;
    w.addEventListener('ended', restore);
    w.addEventListener('error', tryNext);
    const played = w.play();
    if (played && typeof played.catch === 'function') played.catch(() => { if (p.whisperAudio === w) tryNext(); });
  };
  p.audio.volume = DUCK;
  p.speaking = true;
  renderWhisper();
  tryNext();
}

function endCall() {
  if (!cur || cur.phase !== 'live') return;
  const p = cur;
  p.tNow = clock(p);
  stopPlayback();
  p.phase = 'ended';
  p.pendingWhisper = null;
  p.speaking = false;
  render();
  // The share preview shows the server's masked copy of exactly the words that would be shared.
  if (p.guarded && p.heardTurn >= 0 && p.lastResponseTurn !== p.heardTurn) check(p, p.heardTurn);
}

function goSilent() {
  if (!cur) return;
  if (cur.phase === 'ringing') return answer({ guarded: true, silent: true });
  cur.silent = true;
  if (cur.phase === 'live' && cur.mode === 'audio') switchToTimer(cur);
  render();
}

function toggleMute() {
  muted = !muted;
  if (cur) for (const a of [cur.audio, cur.whisperAudio]) if (a) a.muted = muted;
  renderControls();
}

async function report() {
  const p = cur;
  if (!p || p.reported || p.reporting || p.declined) return; // a second click does nothing
  p.reporting = true;
  p.reportError = false;
  renderShare();
  try {
    const stored = await postReport(checkBody(timeline, p.heardTurn, true));
    p.reported = true;
    // The member page follows its shared reports ("Confirmed by TCS" once the analyst decides): hand this one over.
    try { window.dispatchEvent(new CustomEvent('tcs:report-shared', { detail: stored })); } catch { /* no member page */ }
  } catch {
    p.reportError = true;
  }
  p.reporting = false;
  if (p === cur) renderShare();
}

function decline() {
  if (!cur || cur.reported || cur.reporting) return;
  cur.declined = true;
  renderShare();
}

// ---------- rendering ----------

function render() {
  if (!cur || !timeline) return;
  ui.overlay.classList.toggle('cg-ended', cur.phase === 'ended');
  ui.overlay.classList.toggle('cg-unguarded', !cur.guarded);
  ui.overlay.setAttribute('aria-label', t('launchTitle'));
  ui.sim.textContent = t('simLabel');
  ui.ring.hidden = cur.phase !== 'ringing';
  ui.transcript.hidden = cur.phase !== 'live';
  ui.meter.hidden = cur.phase === 'ringing' || !cur.guarded;
  ui.heard.hidden = cur.phase !== 'live' || !cur.guarded;
  for (const b of [ui.answerGuard, ui.answerPlain, ui.answerSilent]) b.textContent = t(b.dataset.key);
  renderHead();
  renderStatus(cur.tNow);
  renderNote();
  renderMeter();
  renderHeard();
  renderWhisper();
  renderShare();
  renderControls();
  if (cur.phase === 'live') renderTranscript(cur.tNow);
}

function renderHead() {
  ui.number.textContent = timeline.caller?.number || '';
  ui.unknown.textContent = t('unknownNumber');
  const heard = cur.heardTurn >= 0 && timeline.caller?.claimed;
  ui.claimed.hidden = !heard;
  ui.claimed.textContent = heard ? t('claimedAs', { name: timeline.caller.claimed }) : '';
  ui.shield.replaceChildren();
  if (cur.phase === 'ringing') return;
  if (!cur.guarded) { ui.shield.append(el('span', 'cg-shield-off', t('guardOff'))); return; }
  ui.shield.append(el('span', 'cg-shield-icon', '🛡'), el('b', '', t('shieldActive')),
    document.createTextNode(` · ${t('callerTold')} · ${t('nothingRecorded')}`));
}

function renderStatus(tMs) {
  if (cur.phase === 'ringing') { ui.status.textContent = t('ringing'); return; }
  if (cur.phase === 'ended') { ui.status.textContent = t('callEnded'); return; }
  const ring = (timeline.turns || []).find((x) => x.kind === 'ring');
  if (ring && tMs < ring.end_ms) { ui.status.textContent = t('ringing'); return; }
  const s = Math.max(0, Math.floor(tMs / 1000));
  ui.status.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function renderNote() {
  ui.note.textContent = cur.phase !== 'ringing' && (cur.audioFailed || fixture) ? t('audioUnavailable') : '';
  ui.note.hidden = !ui.note.textContent;
}

function renderMeter() {
  const lvl = cur.state.level;
  ui.meter.className = `cg-meter cg-level-${lvl}`;
  ui.meterLabel.textContent = `${t('riskLabel')}: ${t(LEVEL_KEYS[lvl])}`;
  ui.stepNodes.forEach((li, i) => {
    li.textContent = t(LEVEL_KEYS[i]);
    li.classList.toggle('on', i <= lvl);
    li.classList.toggle('current', i === lvl);
    if (i === lvl) li.setAttribute('aria-current', 'step');
    else li.removeAttribute('aria-current');
  });
}

function renderHeard() {
  ui.heard.replaceChildren(el('h3', '', t('heardTitle')));
  const reasons = cur.state.reasons;
  if (!reasons.length) {
    ui.heard.append(el('p', 'cg-none', t('noSignsYet')));
    return;
  }
  const ul = el('ul', 'cg-reasons');
  for (const r of [...reasons].reverse()) { // newest first: the latest reason is always in view
    const li = el('li', cur.freshReasons.has(r.signal) ? 'cg-new' : '', reasonText(r));
    ul.append(li);
  }
  ui.heard.append(ul);
  if (cur.state.level >= 1 && cur.state.level < 3) ui.heard.append(el('p', 'cg-tip', t('tipCallBack')));
}

function renderWhisper() {
  const cls = cur.state.whisperClass;
  const lvl = cur.state.level;
  ui.whisper.replaceChildren();
  ui.whisper.hidden = !cur.guarded || cur.phase === 'ringing' || !cls;
  if (ui.whisper.hidden) return;
  ui.whisper.className = `cg-whisper ${lvl >= 3 ? 'cg-red' : 'cg-orange'}${cur.speaking ? ' cg-speaking' : ''}`;
  const top = el('div', 'cg-whisper-top');
  top.append(el('span', 'cg-speaker', cur.speaking ? '🔊' : '🔈'), el('b', '', t('onlyYouHear')));
  ui.whisper.append(top, el('p', 'cg-whisper-text', t(I18N.WHISPER_KEYS[cls])));
  if (lvl >= 3) {
    ui.whisper.append(el('p', 'cg-tip', t('tipCallBack')));
    if (cur.phase === 'live') {
      const end = button('cg-btn cg-btn-end', 'endCall', endCall);
      end.textContent = t('endCall');
      ui.whisper.append(end);
    }
  }
}

function renderShare() {
  ui.share.replaceChildren();
  ui.share.hidden = !cur || cur.phase !== 'ended';
  if (ui.share.hidden) return;
  ui.share.append(el('h2', '', t('callEnded')));
  if (!cur.guarded || cur.heardTurn < 0) return;
  ui.share.append(el('p', 'cg-welldone', t('wellDone')), el('p', '', t('shareQuestion')));
  const words = cur.lastResponseTurn === cur.heardTurn && cur.lastResponse
    ? cur.lastResponse.text
    : callerTextUpTo(timeline, cur.heardTurn);
  const dl = el('dl', 'cg-preview');
  const row = (key, value, cls) => { dl.append(el('dt', '', t(key)), el('dd', cls || '', value)); };
  row('sharePreviewNumber', timeline.caller?.number || '—');
  row('sharePreviewClaimed', timeline.caller?.claimed || '—');
  row('sharePreviewWords', words, 'cg-words');
  ui.share.append(dl, el('p', 'cg-nothing', t('shareNothingOfYours')));
  if (cur.reported) { ui.share.append(el('p', 'cg-done', t('reported'))); return; }
  if (cur.declined) { ui.share.append(el('p', 'cg-done cg-muted', t('notReported'))); return; }
  if (cur.reportError) ui.share.append(el('p', 'cg-error', t('reportFailed')));
  const yes = button('cg-btn cg-btn-report', 'reportBtn', report);
  const no = button('cg-btn cg-btn-plain', 'dontReportBtn', decline);
  yes.textContent = t('reportBtn');
  no.textContent = t('dontReportBtn');
  yes.disabled = cur.reporting;
  no.disabled = cur.reporting;
  ui.share.append(yes, no);
}

function renderControls() {
  ui.mute.textContent = t(muted ? 'unmute' : 'mute');
  ui.mute.setAttribute('aria-pressed', String(muted));
  ui.silent.textContent = t('playSilent');
  ui.silent.disabled = !cur || cur.phase !== 'live' || cur.mode !== 'audio';
  ui.restart.textContent = t('restart');
  ui.restart.disabled = !cur || cur.phase === 'ringing';
  ui.close.textContent = t('close');
}

/** Bubbles appear when a turn starts; caller and guard words are revealed in step with the audio. */
function renderTranscript(tMs) {
  // Stay on the newest words unless the member scrolled up to read.
  const pinned = cur.pinned !== false;
  let added = false;
  for (const turn of timeline.turns || []) {
    if (turn.kind === 'ring' || !String(turn.text || '').trim() || tMs < turn.start_ms) continue;
    let b = cur.bubbles.get(turn.i);
    if (!b) {
      b = makeBubble(turn);
      cur.bubbles.set(turn.i, b);
      ui.transcript.append(b.li);
      added = true;
    }
    const done = tMs >= turn.end_ms;
    const shown = turn.speaker === 'member' ? turn.text : revealText(turn.text, turn.start_ms, turn.end_ms, tMs);
    if (b.text.textContent !== shown) b.text.textContent = shown;
    b.li.classList.toggle('cg-talking', !done);
    if (b.gloss) b.gloss.hidden = !done;
  }
  if (added || pinned) ui.body.scrollTop = ui.body.scrollHeight;
}

function makeBubble(turn) {
  const li = el('li', `cg-turn cg-${turn.speaker}`);
  const who = turn.speaker === 'guard' ? t('guardLabel') : turn.speaker === 'member' ? t('youLabel') : t('callerLabel');
  const label = el('div', 'cg-who', who);
  if (turn.speaker === 'member') label.append(el('span', 'cg-local', ` · ${t('staysOnPhone')}`));
  const text = el('p', 'cg-text');
  li.append(label, text);
  let gloss = null;
  if (turn.gloss_en && lang !== timeline.lang) {
    gloss = el('p', 'cg-gloss', `${t('glossLabel')}: ${turn.gloss_en}`);
    gloss.hidden = true;
    li.append(gloss);
  }
  return { li, text, gloss };
}

// ---------- entry card ----------

let pickedByHand = false;

function applyEntryText() {
  for (const n of document.querySelectorAll('[data-call-i18n]')) n.textContent = t(n.dataset.callI18n);
  const pick = $('#cg-pick');
  if (!pick) return;
  // The offered call follows the page language (English when there is no call in it) until the member picks one.
  if (!pickedByHand) pick.value = defaultCall(lang, [...pick.options].map((o) => o.value));
  const german = $('#cg-german');
  if (german) german.hidden = pick.value.startsWith('fake-police.de.');
}

function onLangChange() {
  const l = pageLang();
  if (l === lang) return;
  lang = l;
  applyEntryText();
  if (!cur || !timeline) return;
  cur.bubbles.clear();
  ui.transcript.replaceChildren();
  render();
}

function init() {
  if (!root || !I18N) return;
  buildPanel();
  applyEntryText();
  new MutationObserver(onLangChange).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  const pick = $('#cg-pick');
  const open = $('#cg-answer');
  const german = $('#cg-german');
  if (pick) pick.addEventListener('change', () => { pickedByHand = true; applyEntryText(); });
  if (open) open.addEventListener('click', () => openCall(pick ? pick.value : CALLS[0], { answer: true }).catch(() => {}));
  if (german) german.addEventListener('click', () => openCall(GERMAN_CALL, { answer: true }).catch(() => {}));
  let wanted = '';
  try { wanted = new URLSearchParams(location.search).get('call') || ''; } catch { /* no URL */ }
  if (wanted) {
    if (pick && CALLS.includes(wanted)) { pick.value = wanted; pickedByHand = true; applyEntryText(); }
    openCall(wanted).catch(() => { /* timeline missing: the entry card still works */ });
  }
}

init();
