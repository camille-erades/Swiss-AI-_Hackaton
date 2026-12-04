// Investigator wording tool: the model's yes/no answer is accepted as JSON or as a plain "no, what: ..." reply.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { askWordingModel, parseYesNo } from '../src/engine/investigator/tools.ts';
import { parseInput } from '../src/engine/parse.ts';

test('parseYesNo: JSON and plain forms; anything else is no answer', () => {
  assert.deepEqual(parseYesNo('{"answer":"yes","what":"SMS code"}'), { answer: 'yes', what: 'SMS code' });
  assert.deepEqual(parseYesNo('Sure: {"answer":"no","what":""}'), { answer: 'no', what: '' });
  assert.deepEqual(parseYesNo('no, what: "The message does not ask for any sensitive information."'), { answer: 'no', what: 'The message does not ask for any sensitive information.' });
  assert.deepEqual(parseYesNo('Yes - card details'), { answer: 'yes', what: 'card details' });
  assert.deepEqual(parseYesNo('**yes**'), { answer: 'yes', what: '' });
  assert.equal(parseYesNo('I am not sure.'), undefined);
  assert.equal(parseYesNo('nothing to report'), undefined, '"no" must be a whole word');
  assert.equal(parseYesNo('{"answer":"maybe"}'), undefined);
});

test('askWordingModel uses a plain-form answer instead of "model not available"', async () => {
  const parsed = parseInput({ channel: 'sms', text: 'Hallo, hier ist Ihr TCS Team. Bitte rufen Sie uns kurz zurueck. Danke.', sender: { handle_or_number: '+1 202 555 0147' } });
  const no = await askWordingModel({ parsed, hits: [], types: [], ask: async () => 'no, what: "nothing sensitive"' });
  assert.equal(no.finding, 'Model: no.');
  assert.equal(no.strength, 'none');
  const yes = await askWordingModel({ parsed, hits: [], types: [], ask: async () => 'yes, what: "SMS code"' });
  assert.equal(yes.finding, 'Model: yes (SMS code).');
  assert.equal(yes.strength, 'request');
  const junk = await askWordingModel({ parsed, hits: [], types: [], ask: async () => 'I cannot help with that.' });
  assert.match(junk.finding, /^Model not available/);
});
