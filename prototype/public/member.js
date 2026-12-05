// Member screen logic. Plain JS, no build step.
// Safety: everything from the message (text, links, sender) is shown with textContent only.
// Links are defanged ("example[.]invalid") and never rendered as clickable or loaded.
'use strict';

const $ = (s, root = document) => root.querySelector(s);
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined && text !== null) e.textContent = text;
  return e;
}

// ---------- language (DE / FR / IT / EN, strings in member-i18n.js) ----------

const I18N = globalThis.MEMBER_I18N;
const LANG_KEY = 'tcsScamCheck.lang';
let lang = pickLang();

/** ?lang=xx wins, then the remembered choice, then the browser language, else English. */
function pickLang() {
  const ok = (l) => (I18N.LANGS.includes(l) ? l : '');
  let fromUrl = '';
  try { fromUrl = ok(new URLSearchParams(location.search).get('lang') || ''); } catch { /* no URL */ }
  if (fromUrl) return fromUrl;
  let stored = '';
  try { stored = ok(localStorage.getItem(LANG_KEY) || ''); } catch { /* storage blocked */ }
  if (stored) return stored;
  for (const l of navigator.languages || [navigator.language || '']) {
    const base = ok(String(l).slice(0, 2).toLowerCase());
    if (base) return base;
  }
  return 'en';
}

/** UI string in the active language; "{name}" placeholders filled from vars. Falls back to English. */
function t(key, vars) {
  const s = (I18N.ui[lang] && I18N.ui[lang][key]) ?? I18N.ui.en[key] ?? key;
  return vars ? s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : s;
}

const reasonText = (x) => I18N.reasonText(x, lang);

function applyStaticText() {
  document.documentElement.lang = lang;
  for (const n of document.querySelectorAll('[data-i18n]')) n.textContent = t(n.dataset.i18n);
  for (const n of document.querySelectorAll('[data-i18n-ph]')) n.placeholder = t(n.dataset.i18nPh);
  for (const n of document.querySelectorAll('[data-i18n-aria]')) n.setAttribute('aria-label', t(n.dataset.i18nAria));
  for (const n of document.querySelectorAll('[data-i18n-title]')) n.title = t(n.dataset.i18nTitle);
  for (const n of document.querySelectorAll('[data-i18n-alt]')) n.alt = t(n.dataset.i18nAlt);
  for (const b of document.querySelectorAll('.lang-btn')) b.setAttribute('aria-pressed', String(b.dataset.lang === lang));
}

function setLang(l) {
  if (!I18N.LANGS.includes(l)) return;
  lang = l;
  try { localStorage.setItem(LANG_KEY, l); } catch { /* storage blocked: choice lasts for this page only */ }
  applyStaticText();
  updateSubmitLabel();
  updateDropText();
  showFormError('');
  renderHealth();
  if (current) renderResult(current, false);
  renderBanners();
  renderFeed();
}

for (const b of document.querySelectorAll('.lang-btn')) b.addEventListener('click', () => setLang(b.dataset.lang));

// ---------- helpers ----------

/** "https://x.example/a" → "hxxps://x[.]example/a" (never resolvable, never clickable). */
function defang(url) {
  return String(url ?? '')
    .replace(/^http/i, 'hxxp')
    .replace(/\./g, '[.]');
}

/** Defang any URL or domain-looking token inside free text (reasons may quote domains). */
/** Collapsible "How we checked" trace of the investigator agent (only on "can't tell" / upgraded verdicts). */
const TOOL_LABELS = { // UI string keys in member-i18n.js
  sender_check: 'toolSender',
  link_check: 'toolLinks',
  ask_wording_model: 'toolWording',
  known_type_lookup: 'toolKnownTypes',
  similar_campaign_lookup: 'toolSimilar',
};
function investigationTrace(inv) {
  const d = el('details', 'v-section investigation');
  d.append(el('summary', '', t(inv.outcome === 'scam' ? 'howCheckedUpgraded' : 'howChecked')));
  const ol = el('ol', 'reasons');
  for (const s of inv.steps) {
    const li = el('li', 'neutral');
    li.append(el('b', '', `${TOOL_LABELS[s.tool] ? t(TOOL_LABELS[s.tool]) : s.tool}: `), document.createTextNode(defangText(s.finding)));
    ol.append(li);
  }
  d.append(ol);
  return d;
}

function defangText(text) {
  return String(text ?? '').replace(
    /\b(?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s"'<>)]*)?/gi,
    (m) => defang(m),
  );
}

function confidenceWords(c) {
  if (c >= 0.85) return t('confHigh');
  if (c >= 0.65) return t('confMed');
  return t('confLow');
}

function timeAgo(iso) {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return t('justNow');
  if (s < 3600) return t('minAgo', { n: Math.round(s / 60) });
  if (s < 86400) return t('hAgo', { n: Math.round(s / 3600) });
  return new Date(iso).toLocaleDateString(lang + '-CH');
}

async function getJson(path, opts) {
  const res = await fetch(path, { cache: 'no-store', ...opts });
  let body = null;
  try { body = await res.json(); } catch { /* not JSON */ }
  if (!res.ok) {
    const err = new Error((body && body.error) || `HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return body;
}

// ---------- health / online indicator ----------

const health = { reachable: false, ai: false, ocr: 'off' };

async function refreshHealth() {
  try {
    const h = await getJson('/api/health');
    health.reachable = true;
    health.ai = h.llm === 'online';
    health.ocr = h.ocr || 'off';
  } catch {
    health.reachable = false;
  }
  health.checked = true;
  renderHealth();
}

function renderHealth() {
  if (!health.checked) return; // still "Connecting…"
  $('#health').className = `status-pill ${health.reachable ? 'ok' : 'down'}`;
  $('#health-text').textContent = health.reachable
    ? t('connected', { state: t(health.ai ? 'aiOn' : 'aiOff') })
    : t('noConnection');
  $('#ocr-hint').textContent = health.ocr === 'off' ? t('ocrOff') : t('ocrOn');
}

// ---------- tabs + screenshot preview ----------

let activeTab = 'message';
for (const btn of document.querySelectorAll('.tab')) {
  btn.addEventListener('click', () => {
    activeTab = btn.dataset.tab;
    for (const b of document.querySelectorAll('.tab')) {
      b.classList.toggle('active', b === btn);
      b.setAttribute('aria-selected', String(b === btn));
    }
    for (const p of document.querySelectorAll('.pane')) p.hidden = p.dataset.pane !== activeTab;
    updateSubmitLabel();
    showFormError('');
  });
}

// The tab bar stays in the page but is hidden: the message box comes first, and the e-mail and
// screenshot panes open from buttons (data-switch-tab) that click the hidden tabs.
for (const b of document.querySelectorAll('[data-switch-tab]')) {
  b.addEventListener('click', () => {
    const tab = document.querySelector(`.tab[data-tab="${b.dataset.switchTab}"]`);
    if (tab) tab.click();
  });
}
for (const b of document.querySelectorAll('.tab')) b.addEventListener('click', () => { $('#form').dataset.tab = activeTab; });
$('#form').dataset.tab = activeTab;

let checking = false;
function updateSubmitLabel() {
  $('#submit').textContent = checking ? t('checking')
    : t(activeTab === 'screenshot' ? 'checkScreenshot' : activeTab === 'email' ? 'checkEmail' : 'checkMessage');
}

function updateDropText() {
  const f = $('#s-file').files[0];
  $('#drop-text').textContent = f && !$('#s-preview').hidden ? t('shotChange', { name: f.name }) : t('chooseShot');
}

let previewUrl = '';
$('#s-file').addEventListener('change', () => {
  const f = $('#s-file').files[0];
  const img = $('#s-preview');
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = '';
  if (!f) { img.hidden = true; updateDropText(); return; }
  if (!/^image\/(png|jpeg)$/.test(f.type)) {
    showFormError('errImageType');
    $('#s-file').value = '';
    img.hidden = true;
    return;
  }
  showFormError('');
  previewUrl = URL.createObjectURL(f); // local file chosen by the member, not a URL from a message
  img.src = previewUrl;
  img.hidden = false;
  updateDropText();
});

/** Shows the form error for a UI string key ('' hides it). */
function showFormError(key) {
  const p = $('#form-error');
  p.textContent = key ? t(key) : '';
  p.hidden = !key;
}

// ---------- submit ----------

/** Builds {body, headers} in the format POST /api/reports expects (JSON or multipart). */
function buildRequest() {
  const share = $('#share').checked;
  if (activeTab === 'message') {
    const text = $('#m-text').value.trim();
    if (!text) return { error: 'errNoText' };
    const channel = $('#m-channel').value;
    const s = $('#m-sender').value.trim();
    const body = { channel, text, share_with_tcs: share };
    if (s) {
      // Phone numbers, @handles and SMS sender ids ("TCS") go to handle_or_number; e-mail addresses to address.
      if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) body.sender = { address: s };
      else if (/^[+\d][\d\s()./-]{3,}$/.test(s) || /^@\S+$/.test(s)) body.sender = { handle_or_number: s };
      else if (channel === 'sms' || channel === 'whatsapp') body.sender = { name: s, handle_or_number: s };
      else body.sender = { name: s };
    }
    return { json: body };
  }
  if (activeTab === 'email') {
    const raw = $('#e-raw').value.trim();
    if (!raw) return { error: 'errNoEmail' };
    return { json: { channel: 'email', raw_email: raw, share_with_tcs: share } };
  }
  const f = $('#s-file').files[0];
  if (!f) return { error: 'errNoShot' };
  const fd = new FormData();
  fd.append('channel', $('#s-channel').value);
  fd.append('share_with_tcs', share ? 'true' : 'false');
  fd.append('screenshot', f, f.name);
  return { form: fd };
}

let progressTimer = null;
function showProgress(isScreenshot) {
  const steps = isScreenshot
    ? ['progReading', 'progSenderLinks', 'progWording']
    : ['checking', 'progSenderLinks', 'progWording'];
  const box = $('#result');
  box.replaceChildren();
  const card = el('div', 'card progress');
  card.append(el('div', 'spinner'));
  const label = el('span', '', t(steps[0]));
  card.append(label);
  box.append(card);
  let i = 0;
  clearInterval(progressTimer);
  progressTimer = setInterval(() => { i = Math.min(i + 1, steps.length - 1); label.textContent = t(steps[i]); }, 1400);
  scrollToCard(card);
}

/** Scroll inside the phone screen only (scrollIntoView would also move the page around the phone). */
function scrollToCard(card) {
  const sc = $('#scroll');
  const top = card.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop - 8;
  sc.scrollTo({ top, behavior: 'smooth' });
}

$('#form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const req = buildRequest();
  if (req.error) { showFormError(req.error); return; }
  showFormError('');
  const btn = $('#submit');
  btn.disabled = true;
  checking = true;
  updateSubmitLabel();
  showProgress(Boolean(req.form));
  try {
    const opts = req.form
      ? { method: 'POST', body: req.form }
      : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(req.json) };
    const report = await getJson('/api/reports', opts);
    clearInterval(progressTimer);
    current = report;
    trackReport(report);
    renderResult(report);
  } catch (err) {
    clearInterval(progressTimer);
    renderError(err);
  } finally {
    btn.disabled = false;
    checking = false;
    updateSubmitLabel();
  }
});

function renderError(err) {
  current = null;
  setResultMode(false);
  const box = $('#result');
  box.replaceChildren();
  const card = el('div', 'card error-card');
  card.append(el('h2', '', t('errTitle')));
  let msg;
  if (err && err.status === 400) msg = 'err400';
  else if (err && err.status === 413) msg = 'err413';
  else if (err && err.status === 429) msg = 'err429';
  else if (!health.reachable || (err && !err.status)) msg = 'errOffline';
  else msg = 'errServer';
  card.append(el('p', '', t(msg)));
  card.append(el('p', 'hint', t('errUntil')));
  box.append(card);
  refreshHealth();
}

// ---------- verdict card ----------

let current = null;

function verdictView(r) {
  const v = r.verdict;
  if (r.status === 'confirmed_safe') return { cls: 'legit', icon: '✓', title: t('vConfirmedSafe') };
  if (v.verdict === 'scam') return { cls: 'scam', icon: '!', title: t(r.status === 'confirmed_scam' ? 'vConfirmedScam' : 'vScam') };
  if (v.verdict === 'legit') return { cls: 'legit', icon: '✓', title: t('vLegit') };
  if (tooShort(r)) return { cls: 'uncertain', icon: '?', title: t('vTooShort') };
  return { cls: 'uncertain', icon: '?', title: t('vUnsure') };
}

/** "Can't tell" because the message is too short to judge (engine signal insufficient_context). */
function tooShort(r) {
  return r.verdict.verdict === 'uncertain' && (r.verdict.signals || []).includes('insufficient_context');
}

function statusLine(r) {
  if (r.status === 'confirmed_scam') return t('stConfirmedScam');
  if (r.status === 'confirmed_safe') return t('stConfirmedSafe');
  if (r.status === 'needs_review' && r.share_with_tcs) return t('stReview');
  if (tooShort(r)) return t('stTooShort');
  if (r.verdict.verdict === 'uncertain' && !r.share_with_tcs) return t('stTurnOnShare');
  if (r.verdict.verdict === 'uncertain') return t('stWatching');
  return '';
}

// ---------- "already did it?" steps ----------

/** What the message asked for (engine request signals) and the step to take if the member already did it. */
const AFTER_STEPS = [
  ['remote_access_request', 'nsAfterRemote'],
  ['verification_code_request', 'nsAfterCode'],
  ['credential_request', 'nsAfterPassword'],
  ['payment_card_request', 'nsAfterPaid'],
  ['money_transfer_request', 'nsAfterPaid'],
  ['payment_request_link', 'nsAfterPaid'],
  ['small_fee_request', 'nsAfterPaid'],
  ['advance_fee', 'nsAfterPaid'],
  ['personal_data_request', 'nsAfterData'],
  ['advance_fee_reply', 'nsAfterData'],
];

/**
 * Steps for a member who already did what the message asked (paid, sent a code, logged in...).
 * Empty on a legitimate verdict, or when the message asked for nothing sensitive.
 * The general "already paid?" step (ns5) moves here unless the payment step already covers it.
 */
function afterSteps(r) {
  const keys = requestKeys(r);
  if (keys.length && !keys.includes('nsAfterPaid')) keys.push('ns5');
  return keys.map((k) => t(k));
}

/** The "already did it?" keys for what the message asked for, in AFTER_STEPS order; none on a legit verdict. */
function requestKeys(r) {
  const label = r.status === 'confirmed_safe' ? 'legit' : r.verdict.verdict;
  if (label === 'legit') return [];
  const signals = new Set(r.verdict.signals || []);
  const keys = [];
  for (const [id, key] of AFTER_STEPS) if (signals.has(id) && !keys.includes(key)) keys.push(key);
  return keys;
}

/** One plain sentence under the verdict: what the message asks you for (built from the request signals only). */
const SUMMARY_OF = { nsAfterRemote: 'sumRemote', nsAfterCode: 'sumCode', nsAfterPassword: 'sumPassword', nsAfterPaid: 'sumPay', nsAfterData: 'sumData' };
function summaryLine(r) {
  const items = requestKeys(r).map((k) => t(SUMMARY_OF[k]));
  return items.length ? t('sumAsks', { items: items.join(', ') }) : '';
}

function nextSteps(r) {
  const label = r.status === 'confirmed_safe' ? 'legit' : r.verdict.verdict;
  if (label === 'legit') return [t('nsLegit1'), t('nsLegit2')];
  const keys = ['ns1', 'ns2', 'ns3', 'ns4'];
  if (!afterSteps(r).length) keys.push('ns5');
  const steps = keys.map((k) => t(k));
  if (label === 'uncertain') steps.unshift(t('nsUnsure'));
  return steps;
}

/** Result screen: once a verdict is shown, the intro and the form step aside (B); "Check another" brings them back. */
function setResultMode(on) {
  $('#scroll').classList.toggle('result-mode', on);
}

// ---------- read aloud (browser speech, optional) ----------

const VOICE_LANG = { de: 'de-CH', fr: 'fr-CH', it: 'it-CH', en: 'en-GB' };
const canSpeak = () => typeof speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance === 'function';
function stopSpeaking() {
  if (canSpeak()) speechSynthesis.cancel();
}
function speak(text, btn) {
  if (speechSynthesis.speaking) { stopSpeaking(); btn.textContent = t('listen'); return; }
  const u = new SpeechSynthesisUtterance(text);
  u.lang = VOICE_LANG[lang] || 'en-GB';
  u.rate = 0.95;
  u.onend = () => { btn.textContent = t('listen'); };
  btn.textContent = t('stopListening');
  speechSynthesis.speak(u);
}

function renderResult(r, scroll = true) {
  const box = $('#result');
  box.replaceChildren();
  stopSpeaking();
  setResultMode(true);
  const v = r.verdict;
  const view = verdictView(r);
  const card = el('div', `verdict ${view.cls}`);
  card.dataset.verdict = view.cls;

  // 1. The answer in words: verdict, how sure (words, no percentage), what the message asks for.
  const head = el('div', 'v-head');
  head.append(el('div', 'v-icon', view.icon));
  const ht = el('div');
  ht.append(el('div', 'v-title', view.title));
  if (r.status !== 'confirmed_safe' && r.status !== 'confirmed_scam') ht.append(el('div', 'v-conf', confidenceWords(v.confidence)));
  head.append(ht);
  card.append(head);
  const summary = summaryLine(r);
  if (summary) card.append(el('p', 'v-summary', summary));

  if (v.type_name) {
    const vt = el('div', 'v-type');
    vt.append(el('b', '', t('knownScam', { name: v.type_name })));
    if (v.warning_text) vt.append(el('span', '', v.warning_text));
    card.append(vt);
  }

  const st = statusLine(r);
  if (st) card.append(el('div', 'v-status', st));

  // 2. What to do now.
  const steps = nextSteps(r);
  const ns = el('div', 'v-section');
  ns.append(el('h3', '', t('todoTitle')));
  const tu = el('ul', 'todo');
  for (const s of steps) tu.append(el('li', '', s));
  ns.append(tu);
  card.append(ns);

  // 3. "Already did what the message asked?" Yes opens a checklist, in order; No reassures.
  const after = afterSteps(r);
  if (after.length) {
    const as = el('div', 'v-section after');
    as.append(el('h3', '', t('nsAfterTitle')));
    const choice = el('div', 'after-choice');
    const yes = el('button', 'primary', t('nsAfterYes'));
    yes.type = 'button';
    const no = el('button', 'secondary', t('nsAfterNo'));
    no.type = 'button';
    choice.append(yes, no);
    const ok = el('p', 'after-ok', t('nsAfterNoText'));
    ok.hidden = true;
    const list = el('div', 'after-list');
    list.hidden = true;
    list.append(el('p', 'after-intro', t('nsAfterIntro')));
    const progress = el('p', 'after-progress');
    const ol = el('ol', 'checklist');
    const boxes = [];
    const updateProgress = () => {
      progress.textContent = t('nsAfterProgress', { n: boxes.filter((x) => x.checked).length, total: boxes.length });
    };
    for (const s of after) {
      const li = el('li');
      const label = el('label');
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.addEventListener('change', () => { li.classList.toggle('done', cb.checked); updateProgress(); });
      label.append(cb, el('span', '', s));
      li.append(label);
      ol.append(li);
      boxes.push(cb);
    }
    updateProgress();
    list.append(progress, ol);
    yes.addEventListener('click', () => { choice.hidden = true; ok.hidden = true; list.hidden = false; scrollToCard(as); });
    no.addEventListener('click', () => { ok.hidden = false; });
    as.append(choice, ok, list);
    card.append(as);
  }

  // 4. Why: the two strongest reasons stay visible; the rest, the links and the investigation fold away.
  const shown = (v.reasons || []).filter((x) => x.weight !== 0 || v.verdict === 'uncertain');
  const minor = shown.filter((x) => x.decisive === false).slice(0, 3);
  const reasons = shown.filter((x) => x.decisive !== false)
    .sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight)).slice(0, 6);
  const reasonLi = (x, cls) => el('li', cls ?? (x.weight < 0 ? 'good' : x.weight === 0 ? 'neutral' : ''), defangText(reasonText(x)));
  const rs = el('div', 'v-section');
  rs.append(el('h3', '', t('why')));
  const ul = el('ul', 'reasons');
  if (!reasons.length) ul.append(el('li', 'neutral', t('noSigns')));
  for (const x of reasons.slice(0, 2)) ul.append(reasonLi(x));
  rs.append(ul);
  const hasLinks = Boolean(r.links && r.links.length);
  const hasTrace = Boolean(v.investigation && v.investigation.steps && v.investigation.steps.length);
  if (reasons.length > 2 || minor.length || hasLinks || hasTrace) {
    const more = document.createElement('details');
    more.className = 'more-details';
    more.append(el('summary', '', t('whyMore')));
    if (reasons.length > 2) {
      const ru = el('ul', 'reasons');
      for (const x of reasons.slice(2)) ru.append(reasonLi(x));
      more.append(ru);
    }
    if (minor.length) {
      more.append(el('h3', 'minor', t('alsoNoticed')));
      const mu = el('ul', 'reasons minor');
      for (const x of minor) mu.append(reasonLi(x, 'neutral'));
      more.append(mu);
    }
    if (hasTrace) more.append(investigationTrace(v.investigation));
    // Links: plain text only, defanged, never clickable.
    if (hasLinks) {
      const ls = el('div', 'v-section');
      ls.append(el('h3', '', t('linksTitle')));
      const lu = el('ul', 'links');
      for (const l of r.links.slice(0, 5)) {
        const li = el('li', '', defang(l.href || l.text));
        if (l.source === 'qr-image') li.append(el('span', 'note', t('inQr')));
        lu.append(li);
      }
      ls.append(lu);
      more.append(ls);
    }
    rs.append(more);
  }
  card.append(rs);

  // Read the answer aloud (verdict, summary, steps), when the browser can.
  if (canSpeak()) {
    const listen = el('button', 'secondary listen', t('listen'));
    listen.type = 'button';
    const spoken = [view.title, summary, t('todoTitle'), ...steps].filter(Boolean).join('. ');
    listen.addEventListener('click', () => speak(spoken, listen));
    card.insertBefore(listen, ns);
  }

  const again = el('button', 'secondary', t('again'));
  again.type = 'button';
  again.addEventListener('click', () => {
    current = null;
    stopSpeaking();
    setResultMode(false);
    $('#m-text').value = '';
    $('#m-sender').value = '';
    $('#e-raw').value = '';
    $('#s-file').value = '';
    $('#s-file').dispatchEvent(new Event('change'));
    box.replaceChildren();
    $('#scroll').scrollTo({ top: 0, behavior: 'smooth' });
  });
  card.append(again);

  box.append(card);
  if (scroll) scrollToCard(card);
}

// ---------- status updates (poll my reports) ----------

const tracked = new Map(); // id -> last known status
let pollTimer = null;

// My reports survive a reload (so the "Confirmed by TCS" banner still appears). Only report ids,
// their creation time (to detect a demo reset that reuses ids) and whether the banner was dismissed
// are kept in this browser; never the message text.
const SAVED_KEY = 'tcsScamCheck.myReports';
const saved = new Map(); // id -> { id, created_at, dismissed }

function loadSaved() {
  try {
    const list = JSON.parse(localStorage.getItem(SAVED_KEY) || '[]');
    if (Array.isArray(list)) {
      for (const x of list.slice(-20)) {
        if (x && typeof x.id === 'string') saved.set(x.id, { id: x.id, created_at: String(x.created_at || ''), dismissed: Boolean(x.dismissed) });
      }
    }
  } catch { /* storage blocked or corrupt: start empty */ }
}

function storeSaved() {
  try {
    localStorage.setItem(SAVED_KEY, JSON.stringify([...saved.values()].slice(-20)));
  } catch { /* storage blocked: the banner then only shows in this tab */ }
}

function forget(id) {
  tracked.delete(id);
  if (saved.delete(id)) storeSaved();
}

function startPolling() {
  if (!pollTimer && tracked.size) pollTimer = setInterval(pollReports, 2500);
}

function trackReport(r) {
  if (!r.share_with_tcs) return; // private check: not kept by TCS, nothing to wait for
  tracked.set(r.id, { status: r.status, type_id: r.verdict.type_id || '' });
  saved.set(r.id, { id: r.id, created_at: r.created_at || '', dismissed: false });
  storeSaved();
  startPolling();
}

// A call reported from the Call Guard panel (call-guard.js) is followed like a shared message.
window.addEventListener('tcs:report-shared', (e) => {
  const r = e.detail;
  if (r && typeof r.id === 'string' && r.verdict) trackReport(r);
});

/** After a reload: show confirmations that arrived meanwhile and keep polling the others. */
async function restoreReports() {
  loadSaved();
  for (const entry of [...saved.values()]) {
    let r;
    try {
      r = await getJson(`/api/reports/${encodeURIComponent(entry.id)}`);
    } catch (err) {
      if (err.status === 404) forget(entry.id); // demo reset
      continue;
    }
    if (entry.created_at && r.created_at && entry.created_at !== r.created_at) { forget(entry.id); continue; } // id reused after a reset
    if (r.status === 'confirmed_scam' || r.status === 'confirmed_safe') {
      if (!entry.dismissed) await showConfirmation(r);
    } else {
      tracked.set(r.id, { status: r.status, type_id: r.verdict.type_id || '' });
    }
  }
  startPolling();
}

async function pollReports() {
  for (const [id, prev] of tracked) {
    let r;
    try {
      r = await getJson(`/api/reports/${encodeURIComponent(id)}`);
    } catch (err) {
      if (err.status === 404) forget(id); // demo reset
      continue;
    }
    const changed = r.status !== prev.status || (r.verdict.type_id || '') !== prev.type_id;
    if (!changed) continue;
    tracked.set(id, { status: r.status, type_id: r.verdict.type_id || '' });
    if (current && current.id === id) { current = r; renderResult(r); }
    if (r.status === 'confirmed_scam' || r.status === 'confirmed_safe') {
      await showConfirmation(r);
    }
  }
  if (!tracked.size) { clearInterval(pollTimer); pollTimer = null; }
}

/** How many shared reports are in this report's campaign (from GET /api/reports/:id; the campaign routes are analyst-only). */
async function campaignSize(r) {
  if (typeof r.campaign_report_count === 'number') return r.campaign_report_count;
  try {
    const fresh = await getJson(`/api/reports/${encodeURIComponent(r.id)}`);
    return fresh.campaign_report_count || 0;
  } catch {
    return 0;
  }
}

const confirmations = []; // { r, others }, newest first; re-rendered when the language changes

async function showConfirmation(r) {
  const n = await campaignSize(r);
  const others = Math.max(0, n - 1);
  const i = confirmations.findIndex((c) => c.r.id === r.id);
  if (i >= 0) confirmations.splice(i, 1);
  confirmations.unshift({ r, others });
  renderBanners();
  $('#scroll').scrollTo({ top: 0, behavior: 'smooth' });
  refreshFeed();
}

function renderBanners() {
  const banners = $('#banners');
  banners.replaceChildren();
  for (const c of confirmations) banners.append(bannerFor(c));
}

function bannerFor(c) {
  const { r, others } = c;
  const safe = r.status === 'confirmed_safe';
  const b = el('div', `banner ${safe ? 'safe' : 'confirmed'}`);
  const close = el('button', '', '×');
  close.type = 'button';
  close.setAttribute('aria-label', t('dismiss'));
  close.addEventListener('click', () => {
    b.remove();
    const i = confirmations.indexOf(c);
    if (i >= 0) confirmations.splice(i, 1);
    const entry = saved.get(r.id);
    if (entry) { entry.dismissed = true; storeSaved(); }
  });
  b.append(close);
  if (safe) {
    b.append(el('span', 'b-title', t('bSafe')));
  } else {
    const name = r.verdict.type_name || t('bScamDefault');
    b.append(el('span', 'b-title', t('bScam', { name })));
    b.append(el('span', '', r.verdict.warning_text || t('bDefaultWarn')));
  }
  if (others > 0) b.append(el('span', 'b-sub', others === 1 ? t('bOthersOne') : t('bOthersMany', { n: others })));
  return b;
}

// ---------- early-warning feed ----------

let feedData = null;

async function refreshFeed() {
  try {
    feedData = await getJson('/api/feed');
  } catch {
    return; // keep the last list; the health pill shows "No connection"
  }
  renderFeed();
}

function renderFeed() {
  const data = feedData;
  if (!data) return;
  const items = (data.items || []).slice(0, 6);
  const ul = $('#feed');
  ul.replaceChildren();
  if (!items.length) ul.append(el('li', 'muted', t('noWarnings')));
  for (const it of items) {
    const li = el('li');
    const safe = it.kind === 'certified_safe';
    li.append(el('span', `f-title ${safe ? 'safe' : 'scam'}`, it.title));
    if (it.warning_text) li.append(el('span', '', it.warning_text));
    let meta = timeAgo(it.created_at);
    const n = it.report_count || 0;
    if (n > 0) meta += n === 1 ? t('reportedOne') : t('reportedMany', { n });
    li.append(el('span', 'f-meta', meta));
    ul.append(li);
  }
  const c = data.counters;
  $('#feed-counter').textContent = c && c.reports
    ? t(c.reports === 1 ? 'counterOne' : 'counterMany', { n: c.reports, a: c.automatic })
    : '';
}

// ---------- start ----------

applyStaticText();
updateSubmitLabel();
updateDropText();
refreshHealth();
refreshFeed();
restoreReports();
setInterval(refreshHealth, 10000);
setInterval(refreshFeed, 5000);
