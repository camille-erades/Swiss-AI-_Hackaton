import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { startTestServer } from './helpers.ts';

const PUBLIC = new URL('../public/', import.meta.url);
const read = (name: string) => readFileSync(new URL(name, PUBLIC), 'utf8');

type CallI18n = { LANGS: string[]; ui: Record<string, Record<string, string>>; WHISPER_KEYS: Record<string, string> };

function load(): CallI18n {
  const ctx: { globalThis?: unknown; CALL_I18N?: CallI18n } = {};
  ctx.globalThis = ctx;
  runInNewContext(read('call-i18n.js'), ctx);
  assert.ok(ctx.CALL_I18N, 'call-i18n.js defines CALL_I18N');
  return ctx.CALL_I18N;
}

/** The keys the Call Guard spec requires (docs/SPEC.md, member panel). */
const REQUIRED = `launchTitle launchText answerGuard answerPlain pickStage pickFull pickFrench ringing unknownNumber
  claimedAs shieldActive callerTold nothingRecorded simLabel staysOnPhone level0 level1 level2 level3 heardTitle noSignsYet
  onlyYouHear whisperPressure whisperHandover whisperAlarm tipCallBack endCall callEnded wellDone shareQuestion
  sharePreviewNumber sharePreviewClaimed sharePreviewWords shareNothingOfYours reportBtn dontReportBtn reported playSilent
  mute restart close audioUnavailable glossLabel`.split(/\s+/);

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');

test('every Call Guard string exists in DE, FR, IT and EN with the same placeholders', () => {
  const { LANGS, ui, WHISPER_KEYS } = load();
  assert.deepEqual([...LANGS].sort(), ['de', 'en', 'fr', 'it']);
  for (const k of REQUIRED) assert.ok(k in ui.en, `missing key ${k}`);
  const keys = Object.keys(ui.en).sort();
  for (const lang of LANGS) {
    assert.deepEqual(Object.keys(ui[lang]).sort(), keys, `${lang}: same keys as en`);
    for (const k of keys) {
      assert.ok(typeof ui[lang][k] === 'string' && ui[lang][k].trim(), `${lang}.${k} is empty`);
      assert.equal(placeholders(ui[lang][k]), placeholders(ui.en[k]), `${lang}.${k} placeholders`);
    }
  }
  assert.deepEqual(Object.values(WHISPER_KEYS).sort(), ['whisperAlarm', 'whisperHandover', 'whisperPressure']);
  // Fixed wording: German levels, tip and label; the whisper cards match the spoken short whispers
  // (data/calls/whispers.json), and only the first whisper (pressure) says "only you can hear me".
  assert.deepEqual(['level0', 'level1', 'level2', 'level3'].map((k) => ui.de[k]), ['Hört zu', 'Hinweis', 'Warnung', 'Alarm']);
  assert.equal(ui.de.tipCallBack, 'Legen Sie auf und rufen Sie selbst die 117 an.');
  assert.equal(ui.de.simLabel, 'Simulierter Anruf · synthetische Stimmen · Transkript abgespielt');
  const spoken = JSON.parse(readFileSync(new URL('../data/calls/whispers.json', import.meta.url), 'utf8')).classes;
  for (const lang of LANGS) for (const [cls, k] of Object.entries(WHISPER_KEYS)) {
    assert.equal(ui[lang][k].replace(/’/g, '\''), spoken[cls][lang], `${lang}.${k} matches the spoken whisper`);
  }
  const opener: Record<string, RegExp> = { de: /^Nur Sie hören mich\./, fr: /^Vous seul·e m’entendez\./, it: /^Solo lei mi sente\./, en: /^Only you can hear me\./ };
  for (const lang of LANGS) assert.match(ui[lang].whisperPressure, opener[lang], `${lang}.whisperPressure`);
  // The guard never calls the caller a scammer and never says a call is safe.
  for (const lang of LANGS) for (const s of Object.values(ui[lang])) assert.doesNotMatch(s, /\b(safe call|sicherer Anruf|appel sûr|chiamata sicura)\b/i);
});

test('every Call Guard key used by member.html and call-guard.js exists', () => {
  const { ui } = load();
  const html = read('member.html');
  for (const m of html.matchAll(/data-call-i18n="([^"]+)"/g)) assert.ok(m[1] in ui.en, `member.html uses unknown key ${m[1]}`);
  const js = read('call-guard.js');
  for (const m of js.matchAll(/\bt\('([A-Za-z0-9]+)'/g)) assert.ok(m[1] in ui.en, `call-guard.js uses unknown key ${m[1]}`);
  for (const m of js.matchAll(/button\('[^']*', '([A-Za-z0-9]+)'/g)) assert.ok(m[1] in ui.en, `call-guard.js button key ${m[1]}`);
});

test('the Call Guard files never write HTML, never create links, guard storage', () => {
  for (const f of ['call-guard.js', 'call-guard-lib.js', 'call-i18n.js']) {
    const code = read(f);
    assert.doesNotMatch(code, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|DOMParser/, `${f} writes HTML`);
    assert.doesNotMatch(code, /createElement\(['"]a['"]\)|\.href\s*=/, `${f} creates links`);
    assert.doesNotMatch(code, /localStorage|sessionStorage|indexedDB/, `${f} stores data`);
  }
  assert.doesNotMatch(read('call-guard-lib.js'), /document\.|window\./, 'the lib has no DOM');
  const js = read('call-guard.js');
  // Only the member's tap on "Report to TCS" shares; every per-turn check is private.
  assert.match(js, /checkBody\(timeline, turnIndex, false\)/);
  assert.equal([...js.matchAll(/checkBody\([^)]*, true\)/g)].length, 1, 'exactly one shared request');
  assert.match(js, /p\.reported \|\| p\.reporting/, 'a second click does not send again');
});

test('the member page serves the Call Guard root, styles and scripts in order', async () => {
  const srv = await startTestServer();
  try {
    const page = await (await fetch(srv.base + '/member.html')).text();
    assert.match(page, /<div id="call-guard-root"><\/div>/);
    assert.match(page, /<link rel="stylesheet" href="call-guard\.css">/);
    assert.match(page, /<script src="member-i18n\.js"><\/script>\s*<script src="member\.js"><\/script>\s*<script src="call-i18n\.js"><\/script>\s*<script type="module" src="call-guard\.js"><\/script>/);
    assert.match(page, /id="cg-answer"/);
    for (const id of ['fake-police.en.stage', 'fake-police.en.full', 'fake-police.de.stage', 'fake-police.fr.stage']) assert.match(page, new RegExp(`value="${id.replace(/\./g, '\\.')}"`));
    for (const [path, type] of [['/call-guard.js', /javascript/], ['/call-guard-lib.js', /javascript/], ['/call-i18n.js', /javascript/], ['/call-guard.css', /text\/css/], ['/calls/dev-fixture.timeline.json', /json/]] as const) {
      const res = await fetch(srv.base + path);
      assert.equal(res.status, 200, path);
      assert.match(res.headers.get('content-type') ?? '', type, path);
      await res.arrayBuffer();
    }
  } finally {
    await srv.close();
  }
});

test('the practice timeline follows the timeline contract', () => {
  const tl = JSON.parse(read('calls/dev-fixture.timeline.json'));
  for (const k of ['id', 'lang', 'variant', 'duration_ms', 'transcript_source', 'caller', 'turns', 'whisper_slots', 'expect']) assert.ok(k in tl, k);
  assert.equal(tl.caller.number, '+41 58 000 00 17');
  let lastI = -1;
  let lastStart = -1;
  for (const turn of tl.turns) {
    assert.ok(['system', 'guard', 'caller', 'member'].includes(turn.speaker));
    assert.ok(turn.i > lastI && turn.start_ms >= lastStart && turn.end_ms >= turn.start_ms);
    if (turn.speaker === 'caller') assert.ok(turn.text.trim());
    lastI = turn.i;
    lastStart = turn.start_ms;
  }
  for (const s of tl.whisper_slots) assert.ok(tl.turns.some((x: { i: number }) => x.i === s.after_turn));
  for (const e of tl.expect) assert.ok(tl.turns.some((x: { i: number }) => x.i === e.after_turn));
  // No real emergency number as caller ID anywhere in the call files.
  for (const f of readdirSync(new URL('calls/', PUBLIC)).filter((n) => n.endsWith('.json'))) {
    assert.doesNotMatch(JSON.parse(read(`calls/${f}`)).caller?.number ?? '', /^\+?\s*(117|112|118|144)$/);
  }
});

test('a reported call is followed by the member page ("Confirmed by TCS" once the analyst decides)', () => {
  const guard = read('call-guard.js');
  const member = read('member.js');
  assert.match(guard, /dispatchEvent\(new CustomEvent\('tcs:report-shared', \{ detail: stored \}\)\)/);
  assert.match(member, /addEventListener\('tcs:report-shared'[\s\S]{0,160}trackReport\(r\)/);
  // The pickers name no fixed length: stage cuts may run up to 48 s.
  assert.doesNotMatch(read('call-i18n.js') + read('member.html'), /\(3\d s\)/);
});
