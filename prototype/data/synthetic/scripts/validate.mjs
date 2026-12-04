#!/usr/bin/env node
// Validates the synthetic dataset.
//
//   node prototype/data/synthetic/scripts/validate.mjs [--write-stats]
//        [--real-summary <path/to/summary.json>] [--real-report <path/to/REPORT.md>]
//
// Checks: schema, enums, signal vocabulary, unique ids, held-out isolation,
// size/ratio targets, fictional phone ranges, safe hrefs, screenshots sidecar,
// and (when the real-sample files are given) that no real sender/link domain,
// handle or subject leaked into the synthetic data. The real-sample files are
// NOT in this repo; pass their local path. Exit code 1 on any error.

import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const dataDir = join(here, '..');
const args = process.argv.slice(2);
const opt = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null);

const errors = [];
const warnings = [];
const err = (m) => errors.push(m);
const warn = (m) => warnings.push(m);

const msgs = readFileSync(join(dataDir, 'messages.jsonl'), 'utf8').trim().split('\n').map((l, i) => {
  try {
    return JSON.parse(l);
  } catch (e) {
    err(`line ${i + 1}: invalid JSON`);
    return null;
  }
}).filter(Boolean);
const signals = JSON.parse(readFileSync(join(dataDir, 'signals.json'), 'utf8'));
const brands = JSON.parse(readFileSync(join(dataDir, 'brands.json'), 'utf8')).brands;
const officialDomains = Object.values(brands).flatMap((b) => b.official_domains);

const CHANNELS = ['email', 'whatsapp', 'sms', 'instagram'];
const LANGS = ['de', 'fr', 'it', 'en'];
const LABELS = ['scam', 'legit'];
const SPLITS = ['train', 'dev', 'heldout_unseen'];
const VERDICTS = ['scam', 'legit', 'uncertain'];
const AUTHV = ['pass', 'fail', 'softfail', 'none', 'neutral', 'temperror', 'permerror', 'bestguesspass'];
const PHONE_OK = [/^\+41 79 000 00 \d\d$/, /^\+41 58 000 00 \d\d$/, /^\+44 7700 900\d{3}$/, /^\+1 202 555 01\d\d$/];

const hostOf = (s) => (s.includes('@') ? s.split('@')[1] : s.replace(/^https?:\/\//, '').split(/[/?#]/)[0]).toLowerCase();
const isOfficial = (h) => officialDomains.some((d) => h === d || h.endsWith('.' + d));

// ---------------------------------------------------------------- schema
const ids = new Set();
const campaignFamily = new Map();
for (const m of msgs) {
  const where = m.id || '(no id)';
  if (!/^syn-\d{4}$/.test(m.id || '')) err(`${where}: bad id`);
  if (ids.has(m.id)) err(`${where}: duplicate id`);
  ids.add(m.id);
  if (!CHANNELS.includes(m.channel)) err(`${where}: bad channel ${m.channel}`);
  if (!LANGS.includes(m.language)) err(`${where}: bad language ${m.language}`);
  if (!LABELS.includes(m.label)) err(`${where}: bad label ${m.label}`);
  if (!SPLITS.includes(m.split)) err(`${where}: bad split ${m.split}`);
  if (!m.family || !m.campaign_id) err(`${where}: missing family/campaign_id`);
  if (campaignFamily.has(m.campaign_id) && campaignFamily.get(m.campaign_id) !== m.family) err(`${where}: campaign ${m.campaign_id} spans families`);
  campaignFamily.set(m.campaign_id, m.family);
  if (typeof m.body !== 'string' || m.body.length < 10) err(`${where}: body missing/short`);
  if (/\{\{|\}\}|\{[^{}]*\|[^{}]*\}/.test(m.body + (m.subject || ''))) err(`${where}: unfilled template syntax`);
  if (!Array.isArray(m.links)) err(`${where}: links must be an array`);
  for (const l of m.links || []) {
    if (!l.text || !l.href || !l.href_safe) err(`${where}: link needs text, href, href_safe`);
    const h = hostOf(l.href);
    const hs = hostOf(l.href_safe);
    if (!isOfficial(h) && !hs.endsWith('.invalid')) err(`${where}: href_safe for non-official host ${h} must end in .invalid`);
    if (isOfficial(h) && m.label === 'scam' && l.kind !== 'official-decoy') err(`${where}: scam links to official domain ${h} without decoy flag`);
  }
  if (m.channel === 'email') {
    for (const k of ['from_name', 'from_address', 'subject', 'attachments', 'auth']) if (!(k in m)) err(`${where}: email missing ${k}`);
    if (!('reply_to' in m)) err(`${where}: email missing reply_to (use null)`);
    if (!/^[^@\s]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(m.from_address || '')) err(`${where}: bad from_address`);
    for (const k of ['spf', 'dkim', 'dmarc']) if (!AUTHV.includes(m.auth?.[k])) err(`${where}: bad auth.${k}`);
    for (const a of m.attachments || []) if (!a.name || !a.mime) err(`${where}: attachment needs name+mime`);
  } else {
    for (const k of ['sender_name', 'sender_handle_or_number']) if (!m[k]) err(`${where}: chat missing ${k}`);
  }
  const ex = m.expected || {};
  if (!VERDICTS.includes(ex.verdict)) err(`${where}: bad expected.verdict`);
  if (!Array.isArray(ex.signals) || !ex.signals.length) err(`${where}: expected.signals empty`);
  for (const s of ex.signals || []) if (!signals[s]) err(`${where}: unknown signal ${s}`);
  if (!ex.explanation_en || ex.explanation_en.length > 230) err(`${where}: explanation_en missing or too long`);
  if (ex.verdict !== 'uncertain' && ex.verdict !== m.label) err(`${where}: verdict ${ex.verdict} contradicts label ${m.label}`);
  if (m.label === 'legit' && ex.verdict === 'legit') {
    const risk = (ex.signals || []).filter((s) => signals[s]?.polarity === 'risk');
    if (risk.length) err(`${where}: legit item carries risk signals ${risk.join(',')}`);
  }
  if (m.label === 'scam' && ex.verdict === 'scam' && !(ex.signals || []).some((s) => signals[s]?.polarity === 'risk')) err(`${where}: scam item has no risk signal`);
  // phone numbers: everything that looks like an international number must be in a fiction range
  const text = JSON.stringify(m);
  for (const p of text.match(/\+\d[\d ]{7,16}\d/g) || []) if (!PHONE_OK.some((r) => r.test(p))) err(`${where}: phone ${p} not in a fictional range`);
}

// ---------------------------------------------------------------- held-out isolation
const famSplits = new Map();
for (const m of msgs) {
  if (!famSplits.has(m.family)) famSplits.set(m.family, new Set());
  famSplits.get(m.family).add(m.split);
}
const heldoutFamilies = [...famSplits].filter(([, s]) => s.has('heldout_unseen')).map(([f]) => f);
for (const f of heldoutFamilies) {
  const s = famSplits.get(f);
  if (s.size !== 1) err(`held-out family ${f} also appears in ${[...s].filter((x) => x !== 'heldout_unseen').join(', ')}`);
}
// held-out-only signals are fine, but warn so nobody builds rules from them
const seenSignals = new Set(msgs.filter((m) => m.split !== 'heldout_unseen').flatMap((m) => m.expected.signals));
const onlyHeldout = [...new Set(msgs.filter((m) => m.split === 'heldout_unseen').flatMap((m) => m.expected.signals))].filter((s) => !seenSignals.has(s));
if (onlyHeldout.length) warn(`signals that occur only in heldout_unseen (expected for an unseen attack): ${onlyHeldout.join(', ')}`);

// ---------------------------------------------------------------- counts and targets
const count = (f) => msgs.reduce((acc, m) => ((acc[f(m)] = (acc[f(m)] || 0) + 1), acc), {});
const n = msgs.length;
const stats = {
  total: n,
  label: count((m) => m.label),
  verdict: count((m) => m.expected.verdict),
  split: count((m) => m.split),
  language: count((m) => m.language),
  channel: count((m) => m.channel),
  family: count((m) => m.family),
  campaigns: count((m) => m.campaign_id),
  family_split: count((m) => `${m.family}|${m.split}`),
  heldout_families: heldoutFamilies,
};
const pct = (x) => (100 * (x || 0)) / n;
if (n < 250 || n > 350) err(`total ${n} outside 250-350`);
if (pct(stats.verdict.legit) < 25 || pct(stats.label.legit) > 40) err(`legit share off: verdict legit ${pct(stats.verdict.legit).toFixed(1)}%, label legit ${pct(stats.label.legit).toFixed(1)}%`);
if (pct(stats.verdict.uncertain) < 7 || pct(stats.verdict.uncertain) > 13) err(`uncertain share ${pct(stats.verdict.uncertain).toFixed(1)}% not ~10%`);
const target = { de: 50, en: 20, fr: 20, it: 10 };
for (const [l, t] of Object.entries(target)) if (Math.abs(pct(stats.language[l]) - t) > 5) err(`language ${l} ${pct(stats.language[l]).toFixed(1)}% far from ${t}%`);
if (heldoutFamilies.length < 3 || heldoutFamilies.length > 4) err(`need 3-4 held-out families, have ${heldoutFamilies.length}`);
for (const [f, c] of Object.entries(stats.family)) {
  const isScamFamily = msgs.find((m) => m.family === f && m.label === 'scam' && m.expected.verdict === 'scam');
  if (isScamFamily && !heldoutFamilies.includes(f) && (c < 8 || c > 20)) warn(`scam family ${f} has ${c} variants (target 8-20)`);
}

// ---------------------------------------------------------------- screenshots sidecar
const shotsFile = join(dataDir, 'screenshots.jsonl');
if (existsSync(shotsFile)) {
  const shots = readFileSync(shotsFile, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  for (const s of shots) {
    if (!existsSync(join(dataDir, s.file))) err(`screenshot ${s.file} missing on disk`);
    const m = msgs.find((x) => x.id === s.message_id);
    if (!m) err(`screenshot ${s.file}: unknown message_id ${s.message_id}`);
    else if (s.expected?.verdict !== m.expected.verdict || s.label !== m.label) err(`screenshot ${s.file}: ground truth differs from message ${m.id}`);
  }
  stats.screenshots = shots.length;
  if (shots.length < 10 || shots.length > 15) warn(`screenshots: ${shots.length} (target 10-15)`);
} else warn('screenshots.jsonl not found (run render-screenshots.mjs)');

// ---------------------------------------------------------------- leak check vs the real samples
const ALLOWED_REAL = new Set(['tcs.ch', 'gmail.com', 'outlook.com']); // intentionally used generic/official domains
const realSummary = opt('--real-summary');
const realReport = opt('--real-report');
if (!realSummary && !realReport) warn('leak check skipped: pass --real-summary and/or --real-report (files are not in the repo)');
const realDomains = new Set();
const realSubjects = [];
const realTokens = new Set();
const addDomain = (d) => {
  if (!d || typeof d !== 'string' || d.includes('*') || d.includes('[name]')) return;
  const norm = d.replace(/\[\.\]/g, '.').replace(/^hxxps?:\/\//, '').toLowerCase().replace(/^\.+|\.+$/g, '');
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(norm)) realDomains.add(norm);
};
if (realSummary) {
  const sum = JSON.parse(readFileSync(realSummary, 'utf8'));
  const keys = new Set(['from_domain', 'reply_to_domain', 'return_path_domain', 'message_id_domain', 'link_domains', 'link_regdoms', 'recipient_domains', 'inline_forward_from_domains']);
  const walk = (o, k) => {
    if (Array.isArray(o)) o.forEach((x) => walk(x, k));
    else if (o && typeof o === 'object') for (const [kk, v] of Object.entries(o)) walk(v, kk);
    else if (typeof o === 'string') {
      if (keys.has(k)) addDomain(o);
      for (const t of o.match(/[a-z0-9.-]+(\[\.\][a-z0-9-]+)+/gi) || []) addDomain(t);
      if (k === 'subject') realSubjects.push(o);
    }
  };
  walk(sum, null);
}
if (realReport) {
  const rep = readFileSync(realReport, 'utf8');
  for (const t of rep.match(/[a-z0-9.-]+(\[\.\][a-z0-9-]+)+/gi) || []) addDomain(t);
  for (const t of rep.match(/`([a-z0-9_.]*__[a-z0-9_.]*)`/gi) || []) realTokens.add(t.replace(/`/g, '').toLowerCase());
}
if (realDomains.size || realSubjects.length || realTokens.size) {
  const datasetText = msgs.map((m) => JSON.stringify(m)).join('\n').toLowerCase();
  const datasetHosts = new Set();
  for (const m of msgs) {
    if (m.from_address) datasetHosts.add(hostOf(m.from_address));
    if (m.reply_to) datasetHosts.add(hostOf(m.reply_to));
    for (const l of m.links) datasetHosts.add(hostOf(l.href));
  }
  let checked = 0;
  for (const d of realDomains) {
    if (ALLOWED_REAL.has(d)) continue;
    checked++;
    for (const h of datasetHosts) if (h === d || h.endsWith('.' + d)) err(`LEAK: dataset host ${h} matches real-sample domain ${d}`);
    const re = new RegExp(`(^|[^a-z0-9-])${d.replace(/[.]/g, '\\.')}($|[^a-z0-9-])`);
    if (re.test(datasetText)) err(`LEAK: real-sample domain ${d} appears in dataset text`);
  }
  for (const t of realTokens) if (datasetText.includes(t)) err(`LEAK: real-sample handle ${t} appears in dataset`);
  // subjects: exact containment is an error, 5-word overlap a warning
  const words = (s) => s.toLowerCase().replace(/\[name\]/g, ' ').split(/[^\p{L}\p{N}%]+/u).filter(Boolean);
  const shingles = (w, k) => new Set(w.slice(0, Math.max(0, w.length - k + 1)).map((_, i) => w.slice(i, i + k).join(' ')));
  const dataShingles = new Map();
  for (const m of msgs) for (const s of shingles(words(`${m.subject || ''} ${m.body}`), 5)) dataShingles.set(s, m.id);
  for (const s of realSubjects) {
    const clean = s.replace(/\[name\]/g, '').trim().toLowerCase();
    if (clean.length >= 12 && datasetText.includes(clean)) err(`LEAK: real subject copied: "${s}"`);
    for (const sh of shingles(words(s), 5)) if (dataShingles.has(sh)) warn(`5-word overlap with a real subject in ${dataShingles.get(sh)}: "${sh}"`);
  }
  stats.leak_check = { real_domains_checked: checked, real_subjects_checked: realSubjects.length, real_handles_checked: realTokens.size };
}

// ---------------------------------------------------------------- output
console.log(`messages: ${n}`);
for (const k of ['label', 'verdict', 'split', 'language', 'channel']) console.log(`${k.padEnd(9)} ${JSON.stringify(stats[k])}`);
console.log(`held-out families: ${heldoutFamilies.join(', ')}`);
if (stats.leak_check) console.log(`leak check: ${JSON.stringify(stats.leak_check)}`);
for (const w of warnings) console.log(`WARN  ${w}`);
for (const e of errors) console.log(`ERROR ${e}`);
console.log(errors.length ? `FAILED with ${errors.length} error(s)` : 'OK');

if (args.includes('--write-stats')) {
  writeFileSync(join(dataDir, 'stats.json'), JSON.stringify(stats, null, 2) + '\n');
  const fams = Object.keys(stats.family).sort();
  const row = (f) => {
    const m = msgs.find((x) => x.family === f);
    const sp = SPLITS.map((s) => stats.family_split[`${f}|${s}`] || 0);
    return `| ${f} | ${m.expected.verdict === 'uncertain' ? 'uncertain' : m.label} | ${stats.family[f]} | ${sp.join(' | ')} |`;
  };
  const tbl = (obj) => Object.entries(obj).sort((a, b) => b[1] - a[1]).map(([k, v]) => `| ${k} | ${v} | ${pct(v).toFixed(1)} % |`).join('\n');
  const md = [
    '# Synthetic dataset statistics',
    '',
    'Generated by `scripts/validate.mjs --write-stats`. Do not edit by hand.',
    '',
    `Total messages: **${n}**`,
    '',
    '| Label | n | share |\n|---|---:|---:|\n' + tbl(stats.label),
    '',
    '| Expected verdict | n | share |\n|---|---:|---:|\n' + tbl(stats.verdict),
    '',
    '| Split | n | share |\n|---|---:|---:|\n' + tbl(stats.split),
    '',
    '| Language | n | share |\n|---|---:|---:|\n' + tbl(stats.language),
    '',
    '| Channel | n | share |\n|---|---:|---:|\n' + tbl(stats.channel),
    '',
    '| Family | kind | n | train | dev | heldout_unseen |\n|---|---|---:|---:|---:|---:|\n' + fams.map(row).join('\n'),
    '',
    `Campaigns: ${Object.keys(stats.campaigns).length}. Screenshots: ${stats.screenshots ?? 0}.`,
    '',
  ].join('\n');
  writeFileSync(join(dataDir, 'STATS.md'), md);
  console.log('wrote stats.json and STATS.md');
}
process.exit(errors.length ? 1 : 0);
