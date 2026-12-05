// Member page layout (public/member.html): message box first, e-mail and screenshot behind buttons,
// the call demo at the bottom. Static checks on the HTML; no DOM, no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../public/member.html', import.meta.url), 'utf8');
const at = (s: string) => {
  const i = html.indexOf(s);
  assert.ok(i >= 0, `member.html has ${s}`);
  return i;
};

test('the call demo sits at the bottom of the page, after the form, the result and the feed', () => {
  assert.ok(at('id="cg-entry"') > at('id="form"'));
  assert.ok(at('id="cg-entry"') > at('id="result"'));
  assert.ok(at('id="cg-entry"') > at('class="card feed"'));
  assert.ok(at('id="cg-entry"') < at('<footer'));
});

test('the tab bar is hidden; buttons open the e-mail and screenshot panes and lead back', () => {
  assert.match(html, /<div class="tabs" role="tablist" hidden>/);
  for (const tab of ['email', 'screenshot', 'message']) assert.match(html, new RegExp(`data-switch-tab="${tab}"`));
  assert.ok(at('id="m-text"') < at('id="m-channel"'), 'the message box comes before the options');
  assert.ok(at('<details class="more">') < at('id="m-channel"'), 'channel and sender are folded under "More options"');
});

test('the share switch stays before the check button (consent before sending)', () => {
  assert.ok(at('id="share"') < at('id="submit"'));
});
