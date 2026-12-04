// Hand-maintained blocks of eval/RESULTS.md survive regeneration.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HAND_END, HAND_START, handMaintainedBlocks } from '../eval/handMaintained.ts';

test('hand-maintained blocks are extracted with their markers', () => {
  const a = `${HAND_START}\n## A\nx\n${HAND_END}`;
  const b = `${HAND_START}\n## B\n${HAND_END}`;
  assert.equal(handMaintainedBlocks(`# R\n\n${a}\n\n## gen\n${b}\nrest`), `${a}\n\n${b}`);
  assert.equal(handMaintainedBlocks('# no blocks'), '');
  assert.equal(handMaintainedBlocks(`${HAND_START}\nunterminated`), '');
});
