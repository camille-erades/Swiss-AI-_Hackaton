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

// ---------- helpers ----------

/** "https://x.example/a" → "hxxps://x[.]example/a" (never resolvable, never clickable). */
function defang(url) {
  return String(url ?? '')
    .replace(/^http/i, 'hxxp')
    .replace(/\./g, '[.]');
}

/** Defang any URL or domain-looking token inside free text (reasons may quote domains). */
/** Collapsible "How we checked" trace of the investigator agent (only on "can't tell" / upgraded verdicts). */
const TOOL_LABELS = {
  sender_check: 'Sender',
  link_check: 'Links',
  ask_wording_model: 'Wording',
  known_type_lookup: 'Known scam types',
  similar_campaign_lookup: 'Similar reports',
};
function investigationTrace(inv) {
  const d = el('details', 'v-section investigation');
  d.append(el('summary', '', inv.outcome === 'scam' ? 'How we checked (this upgraded the result to scam)' : 'How we checked'));
  const ol = el('ol', 'reasons');
  for (const s of inv.steps) {
    const li = el('li', 'neutral');
    li.append(el('b', '', `${TOOL_LABELS[s.tool] || s.tool}: `), document.createTextNode(defangText(s.finding)));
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
  if (c >= 0.85) return 'high confidence';
  if (c >= 0.65) return 'medium confidence';
  return 'low confidence';
}

function timeAgo(iso) {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString();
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
  const pill = $('#health');
  try {
    const h = await getJson('/api/health');
    health.reachable = true;
    health.ai = h.llm === 'online';
    health.ocr = h.ocr || 'off';
    pill.className = 'status-pill ok';
    $('#health-text').textContent = `Connected · AI check: ${health.ai ? 'on' : 'off'}`;
  } catch {
    health.reachable = false;
    pill.className = 'status-pill down';
    $('#health-text').textContent = 'No connection';
  }
  $('#ocr-hint').textContent = health.ocr === 'off'
    ? 'Screenshot reading is switched off in this demo. For the best result, also paste the text.'
    : 'We read the text in the picture. QR codes are never opened.';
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
    $('#submit').textContent = activeTab === 'screenshot' ? 'Check screenshot' : activeTab === 'email' ? 'Check e-mail' : 'Check message';
    showFormError('');
  });
}

let previewUrl = '';
$('#s-file').addEventListener('change', () => {
  const f = $('#s-file').files[0];
  const img = $('#s-preview');
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = '';
  if (!f) { img.hidden = true; $('#drop-text').textContent = 'Choose a screenshot (PNG or JPEG)'; return; }
  if (!/^image\/(png|jpeg)$/.test(f.type)) {
    showFormError('Please choose a PNG or JPEG image.');
    $('#s-file').value = '';
    img.hidden = true;
    return;
  }
  showFormError('');
  previewUrl = URL.createObjectURL(f); // local file chosen by the member, not a URL from a message
  img.src = previewUrl;
  img.hidden = false;
  $('#drop-text').textContent = `${f.name} · tap to change`;
});

function showFormError(msg) {
  const p = $('#form-error');
  p.textContent = msg;
  p.hidden = !msg;
}

// ---------- submit ----------

/** Builds {body, headers} in the format POST /api/reports expects (JSON or multipart). */
function buildRequest() {
  const share = $('#share').checked;
  if (activeTab === 'message') {
    const text = $('#m-text').value.trim();
    if (!text) return { error: 'Please paste the message text.' };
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
    if (!raw) return { error: 'Please paste the e-mail including its headers.' };
    return { json: { channel: 'email', raw_email: raw, share_with_tcs: share } };
  }
  const f = $('#s-file').files[0];
  if (!f) return { error: 'Please choose a screenshot first.' };
  const fd = new FormData();
  fd.append('channel', $('#s-channel').value);
  fd.append('share_with_tcs', share ? 'true' : 'false');
  fd.append('screenshot', f, f.name);
  return { form: fd };
}

let progressTimer = null;
function showProgress(isScreenshot) {
  const steps = isScreenshot
    ? ['Reading screenshot…', 'Checking sender and links…', 'Checking the wording…']
    : ['Checking…', 'Checking sender and links…', 'Checking the wording…'];
  const box = $('#result');
  box.replaceChildren();
  const card = el('div', 'card progress');
  card.append(el('div', 'spinner'));
  const label = el('span', '', steps[0]);
  card.append(label);
  box.append(card);
  let i = 0;
  clearInterval(progressTimer);
  progressTimer = setInterval(() => { i = Math.min(i + 1, steps.length - 1); label.textContent = steps[i]; }, 1400);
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
  const label = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Checking…';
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
    btn.textContent = label;
  }
});

function renderError(err) {
  const box = $('#result');
  box.replaceChildren();
  const card = el('div', 'card error-card');
  card.append(el('h2', '', 'We could not check this message'));
  let msg;
  if (err && err.status === 400) msg = 'Please paste a message, an e-mail or add a screenshot, then try again.';
  else if (err && err.status === 413) msg = 'The screenshot is too large (max 12 MB). Try a smaller one.';
  else if (err && err.status === 429) msg = 'Too many checks from your connection in the last minute. Please wait a minute and try again.';
  else if (!health.reachable || (err && !err.status)) msg = 'No connection to TCS right now. Check your internet connection and try again.';
  else msg = 'Something went wrong on our side. Please try again in a moment.';
  card.append(el('p', '', msg));
  card.append(el('p', 'hint', 'Until then: do not click links, do not reply and never share codes.'));
  box.append(card);
  refreshHealth();
}

// ---------- verdict card ----------

let current = null;

function verdictView(r) {
  const v = r.verdict;
  if (r.status === 'confirmed_safe') return { cls: 'legit', icon: '✓', title: 'Genuine — confirmed by TCS' };
  if (v.verdict === 'scam') return { cls: 'scam', icon: '!', title: r.status === 'confirmed_scam' ? 'Scam — confirmed by TCS' : 'Likely scam' };
  if (v.verdict === 'legit') return { cls: 'legit', icon: '✓', title: 'Looks legitimate' };
  if (tooShort(r)) return { cls: 'uncertain', icon: '?', title: 'Too little to judge — paste the whole message' };
  return { cls: 'uncertain', icon: '?', title: 'Can’t tell yet' };
}

/** "Can't tell" because the message is too short to judge (engine signal insufficient_context). */
function tooShort(r) {
  return r.verdict.verdict === 'uncertain' && (r.verdict.signals || []).includes('insufficient_context');
}

function statusLine(r) {
  if (r.status === 'confirmed_scam') return 'A TCS analyst confirmed this type of scam.';
  if (r.status === 'confirmed_safe') return 'A TCS analyst checked this message: it is genuine.';
  if (r.status === 'needs_review' && r.share_with_tcs) return 'A TCS analyst is looking at messages like this one. We will update this screen.';
  if (tooShort(r)) return 'Paste the whole message, with the sender, and check again.';
  if (r.verdict.verdict === 'uncertain' && !r.share_with_tcs) return 'Turn on "Share with TCS" so an analyst can check it.';
  if (r.verdict.verdict === 'uncertain') return 'We’ll let you know if TCS confirms it.';
  return '';
}

function nextSteps(r) {
  const label = r.status === 'confirmed_safe' ? 'legit' : r.verdict.verdict;
  if (label === 'legit') {
    return [
      'TCS never asks for SMS codes, passwords or card details by message.',
      'If in doubt, open the TCS app or call TCS on the number on your membership card — not the one in the message.',
    ];
  }
  const steps = [
    'Don’t click any link and don’t scan QR codes in the message.',
    'Don’t reply and don’t call back the number in the message.',
    'Never share codes, passwords or card details.',
    'Delete the message and block the sender.',
    'Already paid or shared details? Call your bank now to block your card.',
  ];
  if (label === 'uncertain') steps.unshift('Until TCS confirms, treat it as suspicious.');
  return steps;
}

function renderResult(r) {
  const box = $('#result');
  box.replaceChildren();
  const v = r.verdict;
  const view = verdictView(r);
  const card = el('div', `verdict ${view.cls}`);
  card.dataset.verdict = view.cls;

  const head = el('div', 'v-head');
  head.append(el('div', 'v-icon', view.icon));
  const ht = el('div');
  ht.append(el('div', 'v-title', view.title));
  if (r.status !== 'confirmed_safe' && r.status !== 'confirmed_scam') {
    const conf = el('div', 'v-conf', confidenceWords(v.confidence) + ' ');
    conf.append(el('small', '', `(${Math.round(v.confidence * 100)} %)`));
    ht.append(conf);
  }
  head.append(ht);
  card.append(head);

  if (v.type_name) {
    const t = el('div', 'v-type');
    t.append(el('b', '', `Known scam: ${v.type_name}`));
    if (v.warning_text) t.append(el('span', '', v.warning_text));
    card.append(t);
  }

  const st = statusLine(r);
  if (st) card.append(el('div', 'v-status', st));

  // Reasons (plain language). Biggest contributions first. Risk points that did not decide the verdict
  // (decisive: false, only on "legit") go under their own neutral heading, never as warnings.
  const shown = (v.reasons || []).filter((x) => x.weight !== 0 || v.verdict === 'uncertain');
  const minor = shown.filter((x) => x.decisive === false).slice(0, 3);
  const reasons = shown.filter((x) => x.decisive !== false)
    .sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight)).slice(0, 6);
  const rs = el('div', 'v-section');
  rs.append(el('h3', '', 'Why'));
  const ul = el('ul', 'reasons');
  if (!reasons.length) ul.append(el('li', 'neutral', 'No clear warning signs found.'));
  for (const x of reasons) ul.append(el('li', x.weight < 0 ? 'good' : x.weight === 0 ? 'neutral' : '', defangText(x.text_en)));
  rs.append(ul);
  if (minor.length) {
    rs.append(el('h3', 'minor', 'Also noticed (not decisive)'));
    const mu = el('ul', 'reasons minor');
    for (const x of minor) mu.append(el('li', 'neutral', defangText(x.text_en)));
    rs.append(mu);
  }
  card.append(rs);
  if (v.investigation && v.investigation.steps && v.investigation.steps.length) card.append(investigationTrace(v.investigation));

  // Links: plain text only, defanged, never clickable.
  if (r.links && r.links.length) {
    const ls = el('div', 'v-section');
    ls.append(el('h3', '', 'Links in the message (do not open)'));
    const lu = el('ul', 'links');
    for (const l of r.links.slice(0, 5)) {
      const li = el('li', '', defang(l.href || l.text));
      if (l.source === 'qr-image') li.append(el('span', 'note', ' · inside a QR code'));
      lu.append(li);
    }
    ls.append(lu);
    card.append(ls);
  }

  const ns = el('div', 'v-section');
  ns.append(el('h3', '', 'What to do now'));
  const tu = el('ul', 'todo');
  for (const s of nextSteps(r)) tu.append(el('li', '', s));
  ns.append(tu);
  card.append(ns);

  const again = el('button', 'secondary', 'Check another message');
  again.type = 'button';
  again.addEventListener('click', () => {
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
  scrollToCard(card);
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

async function showConfirmation(r) {
  const n = await campaignSize(r);
  const others = Math.max(0, n - 1);
  const safe = r.status === 'confirmed_safe';
  const b = el('div', `banner ${safe ? 'safe' : 'confirmed'}`);
  const close = el('button', '', '×');
  close.type = 'button';
  close.setAttribute('aria-label', 'Dismiss');
  close.addEventListener('click', () => {
    b.remove();
    const entry = saved.get(r.id);
    if (entry) { entry.dismissed = true; storeSaved(); }
  });
  b.append(close);
  if (safe) {
    b.append(el('span', 'b-title', 'Checked by TCS: this message is genuine'));
  } else {
    const name = r.verdict.type_name || 'scam';
    b.append(el('span', 'b-title', `Confirmed by TCS: ${name}`));
    b.append(el('span', '', r.verdict.warning_text || 'Do not click links, do not reply and never share codes.'));
  }
  if (others > 0) b.append(el('span', 'b-sub', `${others} other member${others === 1 ? '' : 's'} reported this too.`));
  const banners = $('#banners');
  banners.prepend(b);
  $('#scroll').scrollTo({ top: 0, behavior: 'smooth' });
  refreshFeed();
}

// ---------- early-warning feed ----------

async function refreshFeed() {
  let data;
  try {
    data = await getJson('/api/feed');
  } catch {
    return; // keep the last list; the health pill shows "No connection"
  }
  const items = (data.items || []).slice(0, 6);
  const ul = $('#feed');
  ul.replaceChildren();
  if (!items.length) ul.append(el('li', 'muted', 'No warnings yet.'));
  for (const it of items) {
    const li = el('li');
    const safe = it.kind === 'certified_safe';
    li.append(el('span', `f-title ${safe ? 'safe' : 'scam'}`, it.title));
    if (it.warning_text) li.append(el('span', '', it.warning_text));
    let meta = timeAgo(it.created_at);
    const n = it.report_count || 0;
    if (n > 0) meta += ` · reported by ${n} member${n === 1 ? '' : 's'}`;
    li.append(el('span', 'f-meta', meta));
    ul.append(li);
  }
  const c = data.counters;
  $('#feed-counter').textContent = c && c.reports
    ? `${c.reports} message${c.reports === 1 ? '' : 's'} checked · ${c.automatic} answered automatically`
    : '';
}

// ---------- start ----------

refreshHealth();
refreshFeed();
restoreReports();
setInterval(refreshHealth, 10000);
setInterval(refreshFeed, 5000);
