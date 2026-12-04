#!/usr/bin/env node
// Renders chat / email screenshots of selected synthetic messages for the OCR
// input path. Text only, generic styling, no real logos. Uses headless Chrome.
//
//   node prototype/data/synthetic/scripts/render-screenshots.mjs
//        [--chrome "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"]
//        [--profile <tmp dir for the Chrome profile>]  [--html-only]
//
// Writes screenshots/html/*.html, screenshots/*.png and screenshots.jsonl.
// QR images are random block patterns that only LOOK like a QR code; they do
// not decode. The QR target is in the message's links[] (source: qr-image).

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { makeRng } from './lib/rng.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const dataDir = join(here, '..');
const shotDir = join(dataDir, 'screenshots');
const htmlDir = join(shotDir, 'html');
mkdirSync(htmlDir, { recursive: true });
const args = process.argv.slice(2);
const opt = (n, d) => (args.includes(n) ? args[args.indexOf(n) + 1] : d);
const chrome = opt('--chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
const profile = opt('--profile', join(tmpdir(), 'tcs-synth-chrome-profile'));
const htmlOnly = args.includes('--html-only');

const msgs = readFileSync(join(dataDir, 'messages.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));

// [family, channel, style, nth match]
const PICKS = [
  ['prize-giveaway', 'instagram', 'dark', 0],
  ['prize-giveaway', 'instagram', 'light', 1],
  ['camping-booking', 'whatsapp', 'light', 0],
  ['survey-gift', 'email', 'light', 0],
  ['tcs-membership-renewal', 'email', 'light', 0],
  ['meta-verification', 'email', 'light', 0],
  ['parcel-fee', 'sms', 'light', 0],
  ['parking-fine', 'sms', 'dark', 0],
  ['investment', 'whatsapp', 'light', 0],
  ['legit-camping-confirmation', 'whatsapp', 'light', 0],
  ['legit-patrol-sms', 'sms', 'light', 0],
  ['legit-renewal-reminder', 'email', 'light', 0],
  ['ambiguous-callback-request', 'sms', 'light', 0],
  ['breakdown-verification-code', 'whatsapp', 'light', 0],
  ['qr-parking-payment', 'whatsapp', 'light', 0],
];

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const hhmm = (iso) => iso.slice(11, 16);
const initials = (s) => (s.replace(/[^\p{L}\s]/gu, '').trim().split(/\s+/).map((w) => w[0]).join('').slice(0, 2) || '#').toUpperCase();
const para = (t) => esc(t).replace(/\n/g, '<br>');

function qrSvg(seed) {
  const rng = makeRng(seed);
  const N = 25;
  const cell = 6;
  let rects = '';
  const finder = (x, y) => (x < 7 && y < 7) || (x >= N - 7 && y < 7) || (x < 7 && y >= N - 7);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      let on;
      if (finder(x, y)) {
        const fx = x >= N - 7 ? x - (N - 7) : x;
        const fy = y >= N - 7 ? y - (N - 7) : y;
        on = fx === 0 || fy === 0 || fx === 6 || fy === 6 || (fx >= 2 && fx <= 4 && fy >= 2 && fy <= 4);
      } else on = rng.chance(0.48);
      if (on) rects += `<rect x="${x * cell}" y="${y * cell}" width="${cell}" height="${cell}"/>`;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${N * cell + 24}" height="${N * cell + 24}" viewBox="-12 -12 ${N * cell + 24} ${N * cell + 24}"><rect x="-12" y="-12" width="${N * cell + 24}" height="${N * cell + 24}" fill="#fff"/><g fill="#111">${rects}</g></svg>`;
}

const BASE_CSS = `*{box-sizing:border-box;margin:0;padding:0}body{font-family:-apple-system,"Helvetica Neue",Arial,sans-serif;font-size:15px;line-height:1.38}`;

function chatPage(m, style) {
  const dark = style === 'dark';
  const ch = m.channel;
  const theme = {
    whatsapp: { bar: '#1f5c52', barText: '#fff', bg: '#ece5dd', bubble: '#ffffff', text: '#111' },
    instagram: dark ? { bar: '#000', barText: '#f5f5f5', bg: '#000', bubble: '#262626', text: '#f5f5f5' } : { bar: '#fff', barText: '#111', bg: '#fff', bubble: '#efefef', text: '#111' },
    sms: dark ? { bar: '#1c1c1e', barText: '#f2f2f2', bg: '#000', bubble: '#2c2c2e', text: '#f2f2f2' } : { bar: '#f6f6f6', barText: '#111', bg: '#fff', bubble: '#e9e9eb', text: '#111' },
  }[ch];
  const meta = m.sender_meta || {};
  let sub = '';
  if (ch === 'whatsapp') sub = meta.business_account ? (meta.verified_business ? 'Business account · verified' : 'Business account') : m.sender_handle_or_number;
  if (ch === 'instagram') sub = m.sender_handle_or_number;
  if (ch === 'sms') sub = 'Text message';
  let profileCard = '';
  if (ch === 'instagram') {
    profileCard = `<div class="card"><div class="av big">${esc(initials(m.sender_name))}</div><div class="nm">${esc(m.sender_name)}${meta.verified ? ' <span class="tick">✔</span>' : ''}</div><div class="hd">${esc(m.sender_handle_or_number)} · Instagram</div><div class="hd">${meta.followers ?? '?'} followers · ${meta.posts ?? '?'} posts</div></div>`;
  }
  let banner = '';
  if (ch === 'whatsapp' && !(meta.verified_business)) banner = `<div class="banner">${esc(m.sender_handle_or_number)} is not in your contacts${meta.joined ? ` · account created ${esc(meta.joined)}` : ''}</div>`;
  const qr = /\[(Bild|Image|Immagine): /.test(m.body) ? `<div class="qr">${qrSvg(m.id)}</div>` : '';
  const body = m.body.replace(/^\[(Bild|Image|Immagine)[^\]]*\]\n?/, '');
  const linkify = (h) => h.replace(/(https?:\/\/[^\s<]+)/g, '<span class="lnk">$1</span>');
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>${BASE_CSS}
html,body{background:${theme.bg};color:${theme.text};width:100%;min-height:100%;overflow:hidden}
.top{background:${theme.bar};color:${theme.barText};padding:14px 14px 12px;display:flex;align-items:center;gap:10px;border-bottom:1px solid rgba(127,127,127,.25)}
.back{font-size:26px;line-height:1;opacity:.85}.av{width:38px;height:38px;border-radius:50%;background:#8a9ba8;color:#fff;display:flex;align-items:center;justify-content:center;font-weight:600;font-size:14px}
.av.big{width:76px;height:76px;font-size:26px;margin:0 auto 8px}.t1{font-weight:600}.t2{font-size:12px;opacity:.75}
.card{text-align:center;padding:22px 10px 14px}.nm{font-weight:600}.hd{font-size:13px;opacity:.7}.tick{color:#3897f0}
.banner{margin:12px 18px;background:#fff6c2;color:#4a4000;border-radius:8px;padding:8px 10px;font-size:12.5px;text-align:center}
.day{text-align:center;font-size:12px;opacity:.6;margin:14px 0 6px}
.msg{margin:6px 14px;max-width:330px;background:${theme.bubble};border-radius:16px;padding:9px 12px 6px;box-shadow:0 1px 1px rgba(0,0,0,.08)}
.time{font-size:11px;opacity:.55;text-align:right;margin-top:4px}.lnk{color:${dark ? '#6fb3ff' : '#0b62c9'};text-decoration:underline;word-break:break-all}
.qr{margin:6px 14px;display:inline-block;border-radius:10px;overflow:hidden;box-shadow:0 1px 2px rgba(0,0,0,.2)}
.input{position:fixed;bottom:0;left:0;right:0;padding:10px 14px;background:${theme.bar};border-top:1px solid rgba(127,127,127,.25)}.input div{border-radius:18px;border:1px solid rgba(127,127,127,.4);padding:8px 12px;font-size:13px;opacity:.6}
</style></head><body>
<div class="top"><span class="back">‹</span><div class="av">${esc(initials(m.sender_name))}</div><div><div class="t1">${esc(m.sender_name)}</div><div class="t2">${esc(sub)}</div></div></div>
${profileCard}${banner}
<div class="day">${esc(m.received_at.slice(0, 10))}</div>
${qr}
<div class="msg">${linkify(para(body))}<div class="time">${hhmm(m.received_at)}</div></div>
<div class="input"><div>${ch === 'sms' ? 'Text message' : 'Message…'}</div></div>
</body></html>`;
  // headless Chrome lays out at >= 500 px wide; narrower windows clip the page
  return { html, size: [500, 820], visible: [m.sender_name, sub, body].join('\n') };
}

function emailPage(m) {
  const linkTexts = new Set(m.links.map((l) => l.text));
  const bodyHtml = para(m.body).replace(/\[([^\]]+)\]/g, (all, t) => (linkTexts.has(t) ? `<span class="btn">${t}</span>` : all));
  const att = (m.attachments || []).map((a) => `<span class="att">📎 ${esc(a.name)}</span>`).join('');
  const decoys = m.links.filter((l) => l.kind === 'official-decoy').map((l) => `<span class="foot">${esc(l.text)}</span>`).join(' · ');
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>${BASE_CSS}
html,body{background:#f2f3f5;color:#1d1d1f;width:100%;overflow:hidden}body{padding:22px}
.win{background:#fff;border-radius:10px;box-shadow:0 1px 4px rgba(0,0,0,.12);overflow:hidden}
.bar{background:#e9ebee;padding:8px 14px;font-size:12px;color:#555}.hdr{padding:18px 24px 12px;border-bottom:1px solid #e5e5e5}
.subj{font-size:20px;font-weight:600;margin-bottom:10px}.row{display:flex;gap:12px;align-items:center}
.av{width:40px;height:40px;border-radius:50%;background:#7d8fa3;color:#fff;display:flex;align-items:center;justify-content:center;font-weight:600}
.from b{font-weight:600}.from span{color:#666;font-size:13px}.meta{font-size:12px;color:#777;margin-top:2px}
.body{padding:22px 24px 26px;font-size:15px}.btn{display:inline-block;background:#2b5fb4;color:#fff;border-radius:6px;padding:9px 16px;margin:6px 0;font-weight:600}
.atts{padding:0 24px 18px}.att{display:inline-block;border:1px solid #ddd;border-radius:6px;padding:6px 10px;margin-right:8px;font-size:13px;background:#fafafa}
.foot{font-size:12px;color:#2b5fb4;text-decoration:underline}.fwrap{padding:0 24px 20px}
</style></head><body><div class="win">
<div class="bar">Inbox</div>
<div class="hdr"><div class="subj">${esc(m.subject)}</div>
<div class="row"><div class="av">${esc(initials(m.from_name || m.from_address))}</div><div class="from"><b>${esc(m.from_name)}</b> <span>&lt;${esc(m.from_address)}&gt;</span>
<div class="meta">to me · ${esc(m.received_at.slice(0, 10))} ${hhmm(m.received_at)}${m.reply_to ? ` · reply-to ${esc(m.reply_to)}` : ''}</div></div></div></div>
<div class="body">${bodyHtml}</div>
${att ? `<div class="atts">${att}</div>` : ''}${decoys ? `<div class="fwrap">${decoys}</div>` : ''}
</div></body></html>`;
  return { html, size: [860, 760], visible: [m.subject, `${m.from_name} <${m.from_address}>`, m.body].join('\n') };
}

const sidecar = [];
PICKS.forEach(([family, channel, style, nth], i) => {
  const matches = msgs.filter((m) => m.family === family && m.channel === channel);
  const m = matches[nth] || matches[0];
  if (!m) throw new Error(`no message for ${family}/${channel}`);
  const page = channel === 'email' ? emailPage(m) : chatPage(m, style);
  const base = `shot-${String(i + 1).padStart(2, '0')}-${channel}-${family}`;
  const htmlPath = join(htmlDir, `${base}.html`);
  const pngPath = join(shotDir, `${base}.png`);
  writeFileSync(htmlPath, page.html);
  if (!htmlOnly) {
    const r = spawnSync(chrome, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', `--user-data-dir=${profile}`, '--force-device-scale-factor=2', `--window-size=${page.size[0]},${page.size[1]}`, `--screenshot=${pngPath}`, `file://${htmlPath}`], { encoding: 'utf8', timeout: 60000 });
    if (r.status !== 0 || !existsSync(pngPath)) throw new Error(`chrome failed for ${base}: ${r.stderr?.slice(0, 400)}`);
  }
  sidecar.push({
    file: `screenshots/${base}.png`,
    html: `screenshots/html/${base}.html`,
    message_id: m.id,
    channel,
    view: `${channel}-${style}`,
    language: m.language,
    family: m.family,
    campaign_id: m.campaign_id,
    split: m.split,
    label: m.label,
    expected: m.expected,
    visible_text: page.visible,
    qr_image: channel !== 'email' && /\[(Bild|Image|Immagine): /.test(m.body) ? { decodable: false, intended_target: m.links.find((l) => l.source === 'qr-image')?.href_safe } : undefined,
  });
  console.log(`${base}.png <- ${m.id} (${m.family}, ${m.split})`);
});
writeFileSync(join(dataDir, 'screenshots.jsonl'), sidecar.map((s) => JSON.stringify(s)).join('\n') + '\n');
console.log(`wrote ${sidecar.length} screenshots`);
