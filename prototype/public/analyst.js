// TCS analyst console. Plain ES module, no build step, no external resources.
// All message data is rendered with textContent (never innerHTML) and links are shown defanged, never as <a>.
import {
  LANGS, LANG_NAMES, defang, redactParts, suggestName, draftWarning, preselectSignals, buildTypeBody,
  keywordsByLanguage, topReasons, fmtTime, verdictLabel, channelLabel, callerNumberLines, claimedIdentitiesText,
} from './analyst-lib.js';

const POLL_MS = 2000;
const $ = (id) => document.getElementById(id);

/** Tiny DOM builder: h('div', {class: 'x'}, 'text', child, ...). Strings become text nodes. */
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'checked' || k === 'disabled' || k === 'value' || k === 'hidden') el[k] = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid === undefined || kid === null || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

async function api(method, path, body) {
  const res = await fetch(path, {
    method,
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store',
  });
  let json = null;
  try {
    json = await res.json();
  } catch {
    // empty
  }
  if (!res.ok) throw new Error(json?.error ?? `HTTP ${res.status}`);
  return json;
}

const state = {
  vocab: [],
  alerts: [],
  campaigns: [],
  types: [],
  seenAlerts: new Set(),
  pulseUntil: new Map(),
  firstLoad: true,
  insight: new Map(), // campaign id -> {key, data}
  selected: null, // campaign id
  selectedKey: '',
  campaign: null,
  campaignInsight: null,
  formDirty: false,
  result: null, // {campaign_id, kind, ...}
  sigs: {},
  counters: null,
  freshTypes: new Set(),
  knownTypeIds: null,
  suggestion: null,
};

// ---------- counters + health ----------

function renderCounters(c) {
  const prev = state.counters;
  state.counters = c;
  const set = (id, v, box) => {
    if ($(id).textContent !== String(v)) {
      $(id).textContent = String(v);
      if (prev) {
        const el = $(id).parentElement;
        el.classList.remove('bump');
        void el.offsetWidth;
        el.classList.add('bump');
      }
    }
  };
  set('c-reports', c.reports);
  set('c-auto', c.automatic);
  set('c-human', c.needed_human);
  $('c-rate').textContent = c.reports ? `${Math.round((c.automatic / c.reports) * 100)} %` : '';
}

async function pollHealth() {
  try {
    const hl = await api('GET', '/api/health');
    const on = hl.llm === 'online';
    $('ai').textContent = `AI check: ${on ? 'on' : 'off'}`;
    $('ai').className = `pill ${on ? 'on' : 'off'}`;
    $('ai').title = on ? 'The AI wording check and cross-language grouping are active.' : 'Offline: rules and word-based grouping only.';
  } catch {
    $('ai').textContent = 'AI check: ?';
  }
}

// ---------- alerts ----------

async function insightFor(c) {
  const key = `${c.id}:${c.report_ids?.length ?? 0}`;
  const cached = state.insight.get(c.id);
  if (cached && cached.key === key) return cached.data;
  try {
    const data = await api('GET', `/api/campaigns/${encodeURIComponent(c.id)}/insight`);
    state.insight.set(c.id, { key, data });
    return data;
  } catch {
    return cached?.data ?? null;
  }
}

function langChips(insight) {
  if (!insight) return [];
  return Object.entries(insight.languages ?? {})
    .sort((a, b) => b[1] - a[1])
    .map(([l, n]) => h('span', { class: 'chip lang', title: `${n} report(s) in ${LANG_NAMES[l] ?? l}` }, `${l}${n > 1 ? ' ×' + n : ''}`));
}

function channelChips(insight) {
  if (!insight) return [];
  return Object.entries(insight.channels ?? {}).map(([ch, n]) =>
    h('span', { class: ch === 'call' ? 'chip call' : 'chip', title: ch === 'call' ? `${n} phone call(s) reported through TCS Call Guard` : undefined }, `${channelLabel(ch)}${n > 1 ? ' ×' + n : ''}`));
}

/** "Displayed number … · reported 3× · can be faked" lines (phone calls only). */
function callerLines(insight) {
  return callerNumberLines(insight).map((l) =>
    h('div', { class: 'callnum', title: 'Caller ID can be faked: the number groups the calls and warns members; it is never blocked automatically.' }, '☎ ', l.text));
}

let alertsSig = '';
function renderAlerts() {
  const now = Date.now();
  const list = [...state.alerts].sort((a, b) => (b.campaign?.report_ids?.length ?? 0) - (a.campaign?.report_ids?.length ?? 0) || b.created_at.localeCompare(a.created_at));
  const sig = JSON.stringify([list.map((a) => [a.id, a.campaign?.report_ids?.length, a.campaign?.last_seen, state.insight.get(a.campaign_id)?.key]), state.selected, [...state.pulseUntil.entries()].filter(([, t]) => t > now).map(([id]) => id)]);
  const count = list.length;
  $('alert-count').textContent = String(count);
  $('alert-count').className = count ? 'badge' : 'badge zero';
  document.title = count ? `(${count}) TCS Analyst console` : 'TCS Analyst console';
  if (sig === alertsSig) return;
  alertsSig = sig;
  const box = $('alerts');
  box.replaceChildren();
  if (!list.length) {
    box.append(h('p', { class: 'empty' }, 'No open alerts. Everything is handled automatically.'));
    return;
  }
  for (const a of list) {
    const c = a.campaign;
    const ins = state.insight.get(a.campaign_id)?.data;
    const size = c?.report_ids?.length ?? 0;
    const pulse = (state.pulseUntil.get(a.id) ?? 0) > now;
    box.append(
      h(
        'div',
        { class: `alert ${a.kind}${pulse ? ' pulse' : ''}${state.selected === a.campaign_id ? ' selected' : ''}`, onclick: () => selectCampaign(a.campaign_id), role: 'button', tabindex: 0 },
        h('div', { class: 'size' }, String(size), h('small', {}, size === 1 ? 'report' : 'reports')),
        h('div', { class: 'kind' }, a.kind === 'new_type' ? '● New type' : '● Burst'),
        h('div', { class: 'lbl' }, c?.label ?? a.campaign_id),
        h('div', { class: 'why' }, a.reason_en),
        h('div', { class: 'meta' }, ...langChips(ins), ...channelChips(ins)),
        ...callerLines(ins),
        h('div', { class: 'why' }, `First ${fmtTime(c?.first_seen)} · last ${fmtTime(c?.last_seen)}`),
      ),
    );
  }
}

// ---------- campaign view ----------

function selectCampaign(id) {
  if (state.selected !== id) {
    state.selected = id;
    state.formDirty = false;
    state.selectedKey = '';
    state.suggestion = null;
    if (state.result && state.result.campaign_id !== id) state.result = null;
    try {
      history.replaceState(null, '', `#${id}`);
    } catch {
      // ignore
    }
  }
  showTab('campaign');
  alertsSig = '';
  renderAlerts();
  loadCampaign(true);
}

async function loadCampaign(force) {
  const id = state.selected;
  if (!id) return;
  try {
    const c = await api('GET', `/api/campaigns/${encodeURIComponent(id)}`);
    if (state.selected !== id) return;
    const key = `${c.report_ids.length}:${c.status}:${c.type_id ?? ''}:${c.last_seen}`;
    if (!force && key === state.selectedKey) return;
    state.selectedKey = key;
    state.campaign = c;
    state.campaignInsight = await insightFor(c);
    if (!state.suggestion) {
      try {
        const st = await api('GET', '/api/simulate/status');
        state.suggestion = st?.plan?.analyst ? st.plan : null;
      } catch {
        state.suggestion = null;
      }
    }
    renderCampaign();
  } catch (e) {
    $('campaign').replaceChildren(h('p', { class: 'err' }, `Could not load campaign: ${e.message}`));
  }
}

function msgCard(r, lang) {
  const parts = redactParts(r.text).map((p) => (p.redacted ? h('span', { class: 'redacted' }, p.text) : p.text));
  const call = r.channel === 'call';
  const sender = r.sender?.handle_or_number || r.sender?.address || r.sender?.name || 'unknown sender';
  // Calls: the displayed number (can be faked) and the identity the caller claimed; the text is the caller's
  // words only (the member's side of the call is never sent), masked like every report.
  const from = call
    ? `☎ ${r.sender?.handle_or_number || 'number withheld'}${r.sender?.name ? ` · claims to be ${r.sender.name}` : ''}`
    : `from ${sender}`;
  return h(
    'div',
    { class: call ? 'msg call' : 'msg' },
    h('div', { class: 'mh' },
      h('span', { class: `v v-${r.verdict.verdict}` }, `${verdictLabel(r.verdict.verdict)} ${Math.round(r.verdict.confidence * 100)} %`),
      lang ? h('span', { class: 'chip lang' }, lang) : null,
      h('span', { class: call ? 'chip call' : 'chip' }, channelLabel(r.channel)),
      h('span', { class: 'from', title: call ? 'Displayed caller number: it can be faked.' : undefined }, from),
    ),
    call ? h('div', { class: 'small muted' }, "Caller's words, masked (the member's words are never shared)") : null,
    r.subject ? h('div', { class: 'subj' }, r.subject) : null,
    h('div', { class: 'body' }, ...parts),
    r.links?.length ? h('div', { class: 'links', title: 'Links are shown as text only and never opened.' }, '⚠ ', r.links.map((l) => defang(l.href_safe || l.host)).join('  ·  ')) : null,
    r.verdict.investigation?.steps?.length
      ? h('details', { class: 'investigation' },
        h('summary', {}, `How we checked (investigator: ${r.verdict.investigation.outcome === 'scam' ? 'upgraded to scam' : "still can't tell"}, ${r.verdict.investigation.steps.length} steps)`),
        h('ol', {}, r.verdict.investigation.steps.map((s) => h('li', {}, h('b', {}, s.tool), ` — ${s.input_summary}: ${s.finding}`))))
      : null,
  );
}

function renderCampaign() {
  const c = state.campaign;
  const ins = state.campaignInsight;
  if (!c) return;
  const box = $('campaign');
  const vc = c.verdict_counts ?? { scam: 0, uncertain: 0, legit: 0 };
  const total = c.report_ids.length || 1;
  const langOf = new Map((ins?.reports ?? []).map((r) => [r.id, r.language]));
  const reasons = topReasons(c.reports);
  const descr = new Map(state.vocab.map((s) => [s.id, s.description]));
  const alert = state.alerts.find((a) => a.campaign_id === c.id);
  const statusText = { open: alert ? 'Waiting for your decision' : 'Open', certified_scam: 'Confirmed scam', certified_safe: 'Confirmed safe' }[c.status] ?? c.status;
  const typeName = c.type_id ? state.types.find((t) => t.id === c.type_id)?.name : undefined;

  const examples = c.reports.filter((r) => r.verdict.verdict !== 'legit').concat(c.reports.filter((r) => r.verdict.verdict === 'legit'));
  // one example per language first, then the rest
  const byLang = [];
  const seenLang = new Set();
  for (const r of examples) if (!seenLang.has(langOf.get(r.id))) { seenLang.add(langOf.get(r.id)); byLang.push(r); }
  for (const r of examples) if (!byLang.includes(r)) byLang.push(r);

  const kids = [
    h('div', { class: 'cmp-head' },
      h('div', {},
        h('div', { class: 'muted small' }, `Campaign ${c.id}${alert ? ` · ${alert.kind === 'new_type' ? 'new-type alert' : 'burst alert'}` : ''}`),
        h('h2', {}, c.label),
      ),
      h('span', { class: `status-tag st-${c.status}` }, statusText),
    ),
    h('div', { class: 'facts' },
      h('div', { class: 'fact' }, h('span', {}, 'Reports'), h('b', {}, String(c.report_ids.length))),
      h('div', { class: 'fact' }, h('span', {}, 'Languages'), h('div', { class: 'meta' }, ...(langChips(ins).length ? langChips(ins) : ['–']))),
      h('div', { class: 'fact' }, h('span', {}, 'Channels'), h('div', { class: 'meta' }, ...(channelChips(ins).length ? channelChips(ins) : ['–']))),
      h('div', { class: 'fact' }, h('span', {}, 'First / last seen'), h('b', {}, `${fmtTime(c.first_seen)} – ${fmtTime(c.last_seen)}`)),
    ),
    callerNumberLines(ins).length
      ? h('div', { class: 'callers' },
        ...callerLines(ins),
        claimedIdentitiesText(ins) ? h('div', { class: 'claimed' }, 'Claimed identities: ', h('b', {}, claimedIdentitiesText(ins))) : null,
        h('div', { class: 'small muted' }, 'Caller ID can be faked: the number groups the calls and warns members, it is never blocked automatically.'))
      : null,
    h('div', {},
      h('div', { class: 'vbar', title: 'Automatic verdicts' },
        h('div', { class: 'scam', style: `width:${(vc.scam / total) * 100}%` }),
        h('div', { class: 'uncertain', style: `width:${(vc.uncertain / total) * 100}%` }),
        h('div', { class: 'legit', style: `width:${(vc.legit / total) * 100}%` }),
      ),
      h('div', { class: 'legend' }, 'Automatic verdicts:', h('span', {}, h('b', {}, String(vc.scam)), ' scam'), h('span', {}, h('b', {}, String(vc.uncertain)), " can't tell"), h('span', {}, h('b', {}, String(vc.legit)), ' legit')),
    ),
    h('div', { class: 'two' },
      h('div', {},
        h('h3', {}, 'Most frequent reasons'),
        reasons.length
          ? h('ul', { class: 'reasons' }, reasons.map((r) => h('li', {}, h('span', { class: 'n' }, `${r.count}×`), h('span', {}, r.text))))
          : h('p', { class: 'empty' }, 'No risk reasons: the engine could not tell why.'),
      ),
      h('div', {},
        h('h3', {}, 'Top signals'),
        h('div', { class: 'meta' }, ...(c.top_signals?.length ? c.top_signals.filter((s) => s !== 'known_type_match').map((s) => h('span', { class: 'chip sig', title: descr.get(s) ?? '' }, s)) : [h('span', { class: 'empty' }, 'none')])),
        ins?.fingerprints?.length ? h('div', {}, h('h3', {}, 'AI fingerprint'), ins.fingerprints.map((f) => h('div', { class: 'fp' }, f))) : null,
      ),
    ),
    h('h3', {}, `Example messages (${Math.min(6, byLang.length)} of ${c.reports.length}, redacted; links shown as text only)`),
    h('div', { class: 'examples' }, byLang.slice(0, 6).map((r) => msgCard(r, langOf.get(r.id)))),
  ];

  if (state.result && state.result.campaign_id === c.id) kids.push(resultBox(state.result, c));
  else if (c.status === 'open') kids.push(decisionForm(c, ins));
  else {
    const n = c.report_ids.length;
    kids.push(h('div', { class: 'result' },
      h('div', { class: 'big' }, c.status === 'certified_safe' ? '✓ Decided: confirmed safe' : `✓ Decided: confirmed scam${typeName ? ` · type "${typeName}"` : ''}`),
      h('ul', {},
        h('li', {}, `${n} report${n === 1 ? '' : 's'} answered "Confirmed by TCS"`),
        h('li', {}, c.type_id ? 'Future variants are recognised automatically' : 'New reports of this campaign are handled automatically'),
      ),
    ));
  }

  box.replaceChildren(...kids);
}

function resultBox(res, c) {
  const n = c.report_ids.length;
  const lines =
    res.kind === 'type'
      ? [
          `${n} reporter${n === 1 ? '' : 's'} notified: "Confirmed by TCS"`,
          'Early warning sent to members (feed on the right)',
          'Future variants will be recognised automatically – no analyst needed',
        ]
      : res.kind === 'scam'
        ? [`${n} reporter${n === 1 ? '' : 's'} notified: "Confirmed by TCS"`, 'Early warning sent to members']
        : [`${n} report${n === 1 ? '' : 's'} confirmed safe`, 'Members who reported it are told the message is genuine'];
  return h('div', { class: 'result' },
    h('div', { class: 'big' }, res.kind === 'type' ? `✓ New scam type added: ${res.name}` : res.kind === 'scam' ? '✓ Campaign certified as scam' : '✓ Campaign marked safe'),
    h('ul', {}, h('li', {}, 'Alert resolved'), lines.map((l) => h('li', {}, l))),
    res.kind === 'type' ? h('p', { class: 'small muted' }, `Keywords: ${res.keywords.join(' · ')}`) : null,
  );
}

function decisionForm(c, ins) {
  const name = h('input', { type: 'text', id: 'f-name', value: suggestName(c, ins), oninput: dirty });
  const pre = new Set(preselectSignals(c, state.vocab));
  const risk = state.vocab.filter((s) => s.polarity === 'risk');
  const ordered = [...risk.filter((s) => c.top_signals?.includes(s.id)), ...risk.filter((s) => !c.top_signals?.includes(s.id))];
  // Signals the campaign has but the vocabulary lacks (engine-only)
  for (const s of c.top_signals ?? []) if (!ordered.some((o) => o.id === s) && pre.has(s)) ordered.unshift({ id: s, polarity: 'risk', description: '' });
  const sigBox = h('div', { class: 'sigs', id: 'f-sigs' },
    ordered.map((s) => h('label', { class: c.top_signals?.includes(s.id) ? 'top' : '', title: s.description },
      h('input', { type: 'checkbox', value: s.id, checked: pre.has(s.id), onchange: dirty }),
      h('span', {}, h('code', {}, s.id), s.description ? h('span', { class: 'd' }, ` – ${s.description}`) : null),
    )),
  );
  const kwFields = [...LANGS, ...Object.keys(ins?.keywords_by_language ?? {}).filter((l) => !LANGS.includes(l))];
  const kw = h('div', { class: 'kw' },
    kwFields.map((l) => {
      const words = ins?.keywords_by_language?.[l] ?? [];
      return [
        h('span', { class: 'chip lang' }, l),
        h('input', { type: 'text', 'data-lang': l, class: words.length ? '' : 'empty-lang', value: words.join(', '), placeholder: `Add ${LANG_NAMES[l] ?? l} words (no reports in ${LANG_NAMES[l] ?? l} yet – the next variant may be)`, oninput: dirty }),
      ];
    }),
  );
  const warning = h('textarea', { id: 'f-warning', rows: 3, value: draftWarning(c, ins), oninput: dirty });
  const msg = h('span', { id: 'f-msg', class: 'small' });

  const safeBtn = h('button', { class: 'safe', type: 'button' }, 'Mark campaign safe');
  safeBtn.addEventListener('click', async () => {
    if (!safeBtn.classList.contains('confirm')) {
      safeBtn.classList.add('confirm');
      safeBtn.textContent = 'Click again: confirm safe';
      setTimeout(() => { safeBtn.classList.remove('confirm'); safeBtn.textContent = 'Mark campaign safe'; }, 4000);
      return;
    }
    await certify(c, 'safe', msg);
  });

  const sugg = state.suggestion?.analyst;
  return h('form', { class: 'decide', onsubmit: (e) => { e.preventDefault(); addType(c, msg); } },
    h('h2', {}, 'Add new scam type'),
    h('div', { class: 'muted small' }, 'Pre-filled from the campaign. Edit, then add: reporters get "Confirmed by TCS", members get the warning, and later variants are recognised automatically.'),
    sugg ? h('div', { class: 'small' }, h('button', { type: 'button', class: 'link', onclick: () => fillSuggestion(sugg) }, `Use the suggestion from Demo control ("${sugg.name}")`)) : null,
    h('div', { class: 'field' }, h('label', { for: 'f-name' }, 'Name'), name),
    h('div', { class: 'field' }, h('div', { class: 'lab' }, 'Typical signals ', h('span', { class: 'hint' }, '(bold = seen in this campaign; preselected: its top signals)')), sigBox),
    h('div', { class: 'field' }, h('div', { class: 'lab' }, 'Keywords per language ', h('span', { class: 'hint' }, '(comma-separated; add DE / FR / IT / EN so variants in other languages are recognised)')), kw),
    h('div', { class: 'field' }, h('label', { for: 'f-warning' }, 'Warning text for members'), warning),
    h('div', { class: 'actions' },
      h('button', { class: 'primary', type: 'submit' }, 'Add new scam type'),
      h('button', { type: 'button', onclick: () => certify(c, 'scam', msg) }, 'Certify scam (no new type)'),
      safeBtn,
      msg,
    ),
  );
}

function dirty() {
  state.formDirty = true;
}

function fillSuggestion(s) {
  $('f-name').value = s.name;
  $('f-warning').value = s.warning_text;
  const want = new Set(s.signals ?? []);
  for (const cb of document.querySelectorAll('#f-sigs input[type=checkbox]')) cb.checked = want.has(cb.value);
  const box = $('f-sigs');
  for (const id of want) {
    if (!box.querySelector(`input[value="${CSS.escape(id)}"]`)) box.prepend(h('label', { class: 'top' }, h('input', { type: 'checkbox', value: id, checked: true }), h('span', {}, h('code', {}, id))));
  }
  const by = keywordsByLanguage(s.keywords);
  for (const inp of document.querySelectorAll('.kw input[data-lang]')) {
    const l = inp.getAttribute('data-lang');
    inp.value = (by[l] ?? []).join(', ');
    inp.classList.toggle('empty-lang', !inp.value);
  }
  state.formDirty = true;
}

function readForm(c) {
  const keywordsByLang = {};
  for (const inp of document.querySelectorAll('.kw input[data-lang]')) keywordsByLang[inp.getAttribute('data-lang')] = inp.value;
  const signals = [...document.querySelectorAll('#f-sigs input[type=checkbox]:checked')].map((x) => x.value);
  return buildTypeBody({ name: $('f-name').value, signals, keywordsByLang, warning_text: $('f-warning').value, campaign_id: c.id });
}

async function addType(c, msg) {
  const body = readForm(c);
  if (!body.name) return void (msg.textContent = 'Please give the type a name.', (msg.className = 'err'));
  if (!body.warning_text) return void (msg.textContent = 'Please write the warning for members.', (msg.className = 'err'));
  if (!body.keywords.length) return void (msg.textContent = 'Please add at least one keyword.', (msg.className = 'err'));
  msg.className = 'small';
  msg.textContent = 'Adding…';
  try {
    const t = await api('POST', '/api/types', body);
    state.freshTypes.add(t.id);
    state.result = { campaign_id: c.id, kind: 'type', name: t.name, keywords: t.keywords, type_id: t.id };
    state.formDirty = false;
    await poll();
    await loadCampaign(true);
  } catch (e) {
    msg.className = 'err';
    msg.textContent = `Could not add the type: ${e.message}`;
  }
}

async function certify(c, verdict, msg) {
  msg.className = 'small';
  msg.textContent = 'Saving…';
  try {
    await api('POST', `/api/campaigns/${encodeURIComponent(c.id)}/certify`, { verdict });
    state.result = { campaign_id: c.id, kind: verdict };
    await poll();
    await loadCampaign(true);
  } catch (e) {
    msg.className = 'err';
    msg.textContent = `Could not save: ${e.message}`;
  }
}

// ---------- right column ----------

let typesSig = '';
function renderTypes() {
  const sig = JSON.stringify(state.types.map((t) => [t.id, t.examples?.length]));
  $('type-count').textContent = String(state.types.length);
  if (sig === typesSig) return;
  typesSig = sig;
  const box = $('types');
  if (!state.types.length) return void box.replaceChildren(h('p', { class: 'empty' }, 'None yet.'));
  const list = [...state.types].sort((a, b) => b.created_at.localeCompare(a.created_at));
  box.replaceChildren(
    ...list.map((t) => h('div', { class: `type${state.freshTypes.has(t.id) ? ' fresh' : ''}` },
      h('b', {}, t.name),
      h('div', { class: 'meta' }, `added ${fmtTime(t.created_at)} · ${t.examples?.length ?? 0} examples learned · ${t.signals.length} signals`),
      h('div', { class: 'kwl' }, t.keywords.slice(0, 8).map((k) => h('span', { class: 'chip' }, k)), t.keywords.length > 8 ? h('span', { class: 'chip' }, `+${t.keywords.length - 8}`) : null),
    )),
  );
}

let feedSig = '';
function renderFeed(items) {
  const sig = JSON.stringify(items.map((i) => i.id));
  if (sig === feedSig) return;
  feedSig = sig;
  const box = $('feed');
  if (!items.length) return void box.replaceChildren(h('p', { class: 'empty' }, 'Nothing sent yet.'));
  box.replaceChildren(
    ...items.slice(0, 12).map((i) => h('div', { class: `feed-item ${i.kind}` }, h('time', {}, fmtTime(i.created_at)), h('b', {}, i.title), h('p', {}, i.warning_text))),
  );
}

let allSig = '';
function renderAllCampaigns() {
  const list = state.campaigns;
  $('cmp-count').textContent = String(list.length);
  const sig = JSON.stringify(list.map((c) => [c.id, c.report_ids.length, c.status]));
  if (sig === allSig) return;
  allSig = sig;
  const box = $('all-campaigns');
  if (!list.length) return void box.replaceChildren(h('p', { class: 'empty' }, 'No campaigns yet.'));
  const st = { open: 'open', certified_scam: 'confirmed scam', certified_safe: 'confirmed safe' };
  box.replaceChildren(
    h('table', {},
      h('thead', {}, h('tr', {}, h('th', {}, 'Campaign'), h('th', {}, 'Reports'), h('th', {}, 'Verdicts (scam / ? / legit)'), h('th', {}, 'Status'), h('th', {}, 'Type'), h('th', {}, 'Last seen'))),
      h('tbody', {}, list.map((c) => h('tr', { class: 'click', onclick: () => selectCampaign(c.id) },
        h('td', { class: 'lbl' }, c.label),
        h('td', {}, String(c.report_ids.length)),
        h('td', {}, `${c.verdict_counts.scam} / ${c.verdict_counts.uncertain} / ${c.verdict_counts.legit}`),
        h('td', {}, st[c.status] ?? c.status),
        h('td', {}, c.type_id ? (state.types.find((t) => t.id === c.type_id)?.name ?? c.type_id) : '–'),
        h('td', {}, fmtTime(c.last_seen)),
      ))),
    ),
  );
}

function showTab(name) {
  for (const b of document.querySelectorAll('.tab')) b.classList.toggle('active', b.dataset.tab === name);
  $('tab-campaign').hidden = name !== 'campaign';
  $('tab-all').hidden = name !== 'all';
}

// ---------- polling ----------

let polling = false;
async function poll() {
  if (polling) return;
  polling = true;
  try {
    const [stats, alerts, feed, types, campaigns] = await Promise.all([
      api('GET', '/api/stats'),
      api('GET', '/api/alerts?status=open'),
      api('GET', '/api/feed'),
      api('GET', '/api/types'),
      api('GET', '/api/campaigns'),
    ]);
    $('conn').textContent = 'live';
    $('conn').className = 'pill on';
    renderCounters(stats);
    // a reset of the demo clears everything
    if (state.knownTypeIds && types.length < state.knownTypeIds) state.freshTypes.clear();
    state.knownTypeIds = types.length;
    state.types = types;
    state.campaigns = campaigns;
    const now = Date.now();
    for (const a of alerts) {
      if (!state.seenAlerts.has(a.id)) {
        state.seenAlerts.add(a.id);
        if (!state.firstLoad) state.pulseUntil.set(a.id, now + 5000);
      }
    }
    state.firstLoad = false;
    state.alerts = alerts;
    await Promise.all(alerts.filter((a) => a.campaign).map((a) => insightFor(a.campaign)));
    renderAlerts();
    renderTypes();
    renderFeed(feed.items ?? []);
    renderAllCampaigns();
    if (state.selected && !campaigns.some((c) => c.id === state.selected)) {
      // demo reset: the campaign is gone
      state.selected = null;
      state.campaign = null;
      state.result = null;
      state.suggestion = null;
      $('campaign').replaceChildren(h('div', { class: 'placeholder' }, h('b', {}, 'Select an alert'), h('span', {}, 'The campaign, its examples and the "add new scam type" form open here.')));
    }
    if (!state.selected && !state.result && alerts.length) {
      const top = [...alerts].sort((a, b) => (b.campaign?.report_ids?.length ?? 0) - (a.campaign?.report_ids?.length ?? 0))[0];
      selectCampaign(top.campaign_id);
    } else if (state.selected && !state.formDirty) {
      await loadCampaign(false);
    } else if (state.selected && state.campaign) {
      // the form is being edited: refresh nothing but keep the alert badge current
    }
  } catch (e) {
    $('conn').textContent = 'server not reachable';
    $('conn').className = 'pill err';
  } finally {
    polling = false;
  }
}

async function init() {
  for (const b of document.querySelectorAll('.tab')) b.addEventListener('click', () => showTab(b.dataset.tab));
  try {
    state.vocab = await api('GET', '/api/signals');
  } catch {
    state.vocab = [];
  }
  await pollHealth();
  // deep link: /analyst.html#cmp-0007 opens that campaign
  const fromHash = decodeURIComponent(location.hash.slice(1));
  if (/^[\w-]+$/.test(fromHash)) state.selected = fromHash;
  await poll();
  if (state.selected && !state.campaign) await loadCampaign(true);
  setInterval(poll, POLL_MS);
  setInterval(pollHealth, 10000);
  // pulses expire: re-render the queue so the animation class goes away
  setInterval(() => renderAlerts(), 1000);
}

init();
