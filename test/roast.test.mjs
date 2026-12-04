import test from 'node:test';
import assert from 'node:assert/strict';
import { roastNumbersOk } from '../src/stats/roast.mjs';
const W = { totals: { prompts: 10139 }, awards: [{ id: 'politeness', value: '1,941× please' }, { id: 'ctrlZ', value: '359 undos' }] };
test('roast numbers must exist in the wrap', () => {
  assert.equal(roastNumbersOk(W, '1,941 pleases and 359 undos.'), true);
  assert.equal(roastNumbersOk(W, '2,019 pleases and 364 undos.'), false);
});
