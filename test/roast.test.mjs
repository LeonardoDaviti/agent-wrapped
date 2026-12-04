import test from 'node:test';
import assert from 'node:assert/strict';
import { builtInRoast, roastOk, roastNumbersOk, agentPrompt } from '../src/stats/roast.mjs';

const W = { totals: { prompts: 10139 }, awards: [
  { id: 'politeness', value: '1,941× please' }, { id: 'ctrlZ', value: '359 undos' },
  { id: 'prompts', value: '10,139' }, { id: 'wordOfYear', value: '“secretproject”' } ] };

test('built-in roast cites real numbers and stays short', () => {
  const r = builtInRoast(W);
  assert.equal(r, '1,941 pleases and 359 undos. Polite, but never quite sure.');
  assert.ok(roastOk(W, r));
});
test('falls back to simpler templates, null when empty', () => {
  assert.equal(builtInRoast({ awards: [{ id: 'prompts', value: '42' }] }), '42 prompts. Somebody had a busy year.');
  assert.equal(builtInRoast({ awards: [] }), null);
});
test('number guard rejects numbers not in the wrap', () => {
  assert.equal(roastNumbersOk(W, '2,019 pleases and 364 undos.'), false);
  assert.equal(roastOk(W, 'no numbers here at all'), false);
  assert.equal(roastOk(W, 'one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen 359'), false);
});
test('agent prompt carries totals only, never words or projects', () => {
  const p = agentPrompt(W);
  assert.ok(p.includes('1,941× please'));
  assert.ok(!p.includes('secretproject'));
});
