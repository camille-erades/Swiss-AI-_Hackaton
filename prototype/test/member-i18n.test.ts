import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { SIGNALS, textOf, softTextOf } from '../src/engine/signals.ts';

const PUBLIC = new URL('../public/', import.meta.url);
const read = (name: string) => readFileSync(new URL(name, PUBLIC), 'utf8');

type Entry = { en: string; de: string; fr: string; it: string };
type I18n = {
  LANGS: string[];
  ui: Record<string, Record<string, string>>;
  reasons: Record<string, Entry>;
  soft: Record<string, Entry>;
  reasonText: (r: { signal: string; text_en: string; decisive?: boolean }, lang: string) => string;
};

function load(): I18n {
  const ctx: { globalThis?: unknown; MEMBER_I18N?: I18n } = {};
  ctx.globalThis = ctx;
  runInNewContext(read('member-i18n.js'), ctx);
  assert.ok(ctx.MEMBER_I18N, 'member-i18n.js defines MEMBER_I18N');
  return ctx.MEMBER_I18N;
}

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');

test('every member UI key exists in DE, FR, IT and EN with the same placeholders', () => {
  const { LANGS, ui } = load();
  assert.deepEqual([...LANGS].sort(), ['de', 'en', 'fr', 'it']);
  const keys = Object.keys(ui.en).sort();
  assert.ok(keys.length > 50);
  for (const lang of LANGS) {
    assert.deepEqual(Object.keys(ui[lang]).sort(), keys, `${lang}: same keys as en`);
    for (const k of keys) {
      assert.equal(typeof ui[lang][k], 'string', `${lang}.${k}`);
      assert.ok(ui[lang][k].length > 0, `${lang}.${k} is empty`);
      assert.equal(placeholders(ui[lang][k]), placeholders(ui.en[k]), `${lang}.${k} placeholders`);
    }
  }
  // The honest wording for "legit".
  assert.equal(ui.en.vLegit, 'No warning signs found');
  assert.equal(ui.de.vLegit, 'Keine Warnzeichen gefunden');
  assert.equal(ui.fr.vLegit, 'Aucun signe d’alerte trouvé');
  assert.equal(ui.it.vLegit, 'Nessun segnale d’allarme trovato');
});

test('every key used by member.html and member.js exists', () => {
  const { ui } = load();
  const html = read('member.html');
  for (const m of html.matchAll(/data-i18n(?:-ph|-aria|-title|-alt)?="([^"]+)"/g)) {
    assert.ok(m[1] in ui.en, `member.html uses unknown key ${m[1]}`);
  }
  const js = read('member.js');
  for (const m of js.matchAll(/\bt\('([A-Za-z0-9]+)'/g)) assert.ok(m[1] in ui.en, `member.js uses unknown key ${m[1]}`);
  // Keys passed indirectly (investigation trace labels, form errors, error card, next steps).
  for (const m of js.matchAll(/'((?:tool|howChecked|err|ns)[A-Za-z0-9]*)'/g)) assert.ok(m[1] in ui.en, `member.js uses unknown key ${m[1]}`);
});

test('reason templates match the engine text for every signal and translate with the quoted evidence', () => {
  const { reasons, soft, reasonText } = load();
  for (const table of [reasons, soft]) {
    for (const [id, e] of Object.entries(table)) {
      for (const lang of ['de', 'fr', 'it']) {
        assert.equal(e[lang as 'de'].split('{q}').length, e.en.split('{q}').length, `${id}.${lang}: {q} count`);
      }
    }
  }
  const missing: string[] = [];
  for (const signal of Object.keys(SIGNALS)) {
    if (!reasons[signal]) { missing.push(signal); continue; }
    for (const detail of [undefined, 'evil.example']) {
      const text_en = textOf({ signal, detail } as never);
      for (const lang of ['de', 'fr', 'it']) {
        const out = reasonText({ signal, text_en }, lang);
        assert.notEqual(out, text_en, `${signal} (${lang}) did not match the engine text: ${text_en}`);
        // The model's own English note (llm_* signals) is dropped on DE/FR/IT pages (test/moneyTransfer.test.ts).
        if (detail && text_en.includes(detail) && !signal.startsWith('llm_')) assert.ok(out.includes(`(${detail})`), `${signal} (${lang}) keeps the evidence`);
      }
      assert.equal(reasonText({ signal, text_en }, 'en'), text_en);
    }
  }
  assert.deepEqual(missing, [], 'signals without a translation');
  for (const signal of Object.keys(soft)) {
    const text_en = softTextOf({ signal, detail: '"bis morgen"' } as never);
    const out = reasonText({ signal, text_en, decisive: false }, 'de');
    assert.notEqual(out, text_en, `soft ${signal} did not match: ${text_en}`);
  }
});

test('unknown or changed reason texts fall back to English unchanged', () => {
  const { reasonText } = load();
  const r = { signal: 'urgency', text_en: 'Some new engine wording (x).' };
  assert.equal(reasonText(r, 'de'), r.text_en);
  assert.equal(reasonText({ signal: 'no_such_signal', text_en: 'Hello.' }, 'fr'), 'Hello.');
  assert.equal(reasonText({ signal: 'known_type_match', text_en: 'Known scam type "X". Because.' }, 'it'), 'Known scam type "X". Because.');
  // Evidence containing parentheses and regex characters survives.
  assert.equal(
    reasonText({ signal: 'urgency', text_en: 'Pressure to act quickly ("within 24h (today!) $1.*").' }, 'fr'),
    'Pression pour agir vite ("within 24h (today!) $1.*").',
  );
});

test('the translation file never writes HTML', () => {
  const code = read('member-i18n.js');
  assert.doesNotMatch(code, /innerHTML|insertAdjacentHTML|document\.write|createElement/);
});
