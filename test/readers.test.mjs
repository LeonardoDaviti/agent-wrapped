// Reader tests: synthetic fixtures (test/fixtures/<harness>/ is a fake home) + an optional golden check on the real home.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readers, claudeCode, codex, pi, mistralVibe } from '../src/readers/index.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const fx = h => path.join(here, 'fixtures', h);
const NOW = new Date('2026-12-04T12:00:00Z');
const env = home => ({ home, platform: process.platform, now: NOW, year: 2026 });
const read = (r, h) => r.read(env(fx(h)), { year: 2026 });
const tokens = f => Object.values(f.models).reduce((a, m) => a + m.input + m.output + m.cacheRead + m.cacheWrite, 0);
const ld = iso => { const d = new Date(iso); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const KEYS = ['harness', 'label', 'version', 'coverage', 'days', 'hours', 'weekdays', 'months', 'sessions', 'prompts', 'models', 'tools', 'skills', 'mcp', 'slash',
  'subagents', 'interrupts', 'compactions', 'rateLimits', 'lines', 'gitUndos', 'rewinds', 'assistant', 'theme'];

function noSecrets(f) {
  const s = JSON.stringify(f).toLowerCase();
  assert.ok(!s.includes('hunter2'), 'hunter2 leaked'); assert.ok(!s.includes('password'), 'password leaked');
}
function shape(f, r) {
  for (const k of KEYS) assert.ok(k in f, `missing ${k}`);
  assert.equal(f.harness, r.id); assert.equal(f.hours.length, 24); assert.equal(f.weekdays.length, 7); assert.equal(f.months.length, 12);
  assert.ok(!Object.keys(f.days).some(d => !d.startsWith('2026-')), 'days outside the year');
  const p = f.prompts; assert.equal(f.hours.reduce((a, b) => a + b, 0), p.count); assert.equal(f.months.reduce((a, b) => a + b, 0), p.count);
}

test('every reader: missing folders → detect found:false, read returns empty facts', async () => {
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-empty-'));
  try {
    for (const r of readers) {
      assert.deepEqual(await r.detect(env(empty)), { found: false, roots: [] }, r.id);
      const f = await r.read(env(empty), { year: 2026 });
      shape(f, r); assert.equal(f.prompts.count, 0); assert.equal(f.sessions.count, 0); assert.deepEqual(f.days, {});
    }
  } finally { fs.rmSync(empty, { recursive: true, force: true }); }
});

test('claude-code: history + stats-cache + transcripts, de-dup, fork copies, year filter, privacy', async () => {
  assert.equal((await claudeCode.detect(env(fx('claude-code')))).found, true);
  const f = await read(claudeCode, 'claude-code'); shape(f, claudeCode); noSecrets(f);
  const p = f.prompts;
  assert.equal(p.count, 4);                                   // 2025 line, the broken line and the built-in /resume skipped
  assert.deepEqual(f.slash, { '/resume': 1 });
  assert.equal(p.please, 2); assert.equal(p.undoAsks, 1); assert.equal(p.images, 1); assert.deepEqual(p.oneWord, { continue: 1 });
  assert.equal(Object.values(p.wordHist).reduce((a, b) => a + b, 0), 4);
  assert.deepEqual(Object.keys(f.days), ['2026-03-10', '2026-03-11', '2026-03-12'].map(d => ld(d + 'T12:00:00Z')));
  assert.equal(f.sessions.count, 2);                         // 1 from stats-cache before cutover + 1 transcript session
  // tokens: before cutover 2026-03-11 = (modelUsage − overlap) × measured de-dup factor 0.5 = 1160 (estimated);
  // the forked copy of m1 must neither be counted twice nor dilute the factor; after cutover m1+m2+m3+m4 = 1160+116+4+4
  const m = f.models['claude-test']; assert.equal(m.estimated, true);
  assert.equal(tokens(f), 1160 + 1284);
  assert.deepEqual([m.input, m.output, m.cacheRead, m.cacheWrite], [100 + 112, 50 + 57, 1000 + 1102, 10 + 13]);
  assert.equal(Object.values(m.byMonth).reduce((a, b) => a + b, 0), tokens(f));
  assert.deepEqual(f.tools, { Bash: 1, Edit: 1, Skill: 1, Agent: 1, Read: 1 }); // t1 copy de-duplicated, 2025 Bash dropped
  assert.equal(f.toolCalls, 4 + 5);                         // stats-cache before cutover + transcripts after
  assert.deepEqual(f.skills, { tdd: 1 }); assert.equal(f.subagents, 1);
  assert.equal(f.interrupts, 1); assert.equal(f.compactions, 1); assert.deepEqual(f.rateLimits, { hits: 1, days: 1 });
  assert.deepEqual(f.lines, { added: 2, removed: 1 }); assert.equal(f.gitUndos.reset, 1); assert.equal(f.rewinds, 1);
  assert.equal(f.assistant.youreRight, 1); assert.equal(f.assistant.absolutelyRight, 1);
  assert.deepEqual(f.theme, { name: 'light', builtin: true, colors: null });
  assert.equal(f.version, '2.1.300'); assert.equal(f.sessions.mostResumed.days, 1); // a bare /resume is a UI command, not a day of work
});

test('claude-code: year filter excludes other years', async () => {
  const f = await claudeCode.read({ ...env(fx('claude-code')), now: new Date('2025-12-31T23:00:00Z'), year: 2025 }, { year: 2025 });
  assert.equal(f.prompts.count, 1); assert.ok(Object.keys(f.days).every(d => d.startsWith('2025') || d === ld('2025-12-31T12:00:00Z')));
});

test('codex: first session_meta only, cumulative tokens, subagent threads, privacy', async () => {
  const f = await read(codex, 'codex'); shape(f, codex); noSecrets(f);
  assert.equal(f.sessions.count, 1);                          // the subagent file carries a copy of t1's meta: still a subagent
  assert.equal(f.prompts.count, 2);                           // injected context and 2025 prompt skipped; subagent prompts not counted
  const m = f.models['gpt-test'];
  assert.deepEqual([m.input, m.cacheRead, m.output], [700 + 200, 800, 150 + 20]);
  assert.equal(tokens(f), 1650 + 220); assert.equal(m.provider, 'openai');
  assert.deepEqual(f.tools, { exec: 3, spawn_agent: 1 }); assert.equal(f.subagents, 1);
  assert.deepEqual(f.lines, { added: 2, removed: 1 }); assert.equal(f.gitUndos.stash, 1);
  assert.deepEqual(f.rateLimits, { hits: 1, days: 1 }); assert.equal(f.compactions, 1); assert.equal(f.interrupts, 1);
  assert.equal(f.assistant.youreRight, 1); assert.equal(f.version, '0.1.0'); assert.equal(f.prompts.please, 1);
});

test('pi: sessions, tokens, markers, local provider, theme vars resolved to hex', async () => {
  const f = await read(pi, 'pi'); shape(f, pi); noSecrets(f);
  assert.equal(f.sessions.count, 1); assert.equal(f.prompts.count, 3); assert.equal(f.prompts.images, 1);
  assert.equal(tokens(f), 170); assert.equal(f.models['qwen-test'].local, true); assert.equal(f.models['qwen-test'].provider, 'local-llm');
  assert.deepEqual(f.tools, { bash: 1, write: 1 });
  assert.equal(f.interrupts, 1); assert.deepEqual(f.rateLimits, { hits: 1, days: 1 }); assert.equal(f.compactions, 1);
  assert.deepEqual(f.lines, { added: 3 + 1, removed: 1 }); assert.equal(f.gitUndos.restore, 1); assert.equal(f.rewinds, 1);
  assert.equal(f.assistant.perfect, 1); assert.equal(f.assistant.greatQuestion, 1); assert.equal(f.version, '0.9.9');
  assert.equal(f.theme.name, 'ember'); assert.equal(f.theme.builtin, false);
  assert.deepEqual(f.theme.colors, { background: '#101010', foreground: '#eeeeee', primary: '#ff5500', accent: '#ff5500', surface: '#202020', success: '#00aa44', muted: '#eeeeee' });
});

test('mistral-vibe: chunks + journal de-dup by entry id, index tokens, privacy', async () => {
  const f = await read(mistralVibe, 'mistral-vibe'); shape(f, mistralVibe); noSecrets(f);
  assert.equal(f.sessions.count, 1); assert.equal(f.prompts.count, 2); // chunk copies and context copies not double-counted
  const m = f.models['devstral-test']; assert.deepEqual([m.input, m.cacheRead, m.output], [600, 400, 100]);
  assert.deepEqual(f.tools, { 'file_system.write_file': 1, 'file_system.bash': 1 });
  assert.deepEqual(f.lines, { added: 2, removed: 0 }); assert.equal(f.gitUndos.revert, 1);
  assert.equal(f.compactions, 1); assert.equal(f.interrupts, 1); assert.equal(f.assistant.youreRight, 1);
  assert.equal(f.version, '3.0.0'); assert.deepEqual(f.theme, { name: 'mistral-dark', builtin: true, colors: null });
});

// ------------------------------------------------------------------ golden check on the owner's machine
const goldenFile = path.join(here, '..', 'local', 'golden', 'owner-2026.json');
const golden = fs.existsSync(goldenFile) ? JSON.parse(fs.readFileSync(goldenFile, 'utf8')) : null;

function streak(days) {
  let best = 0, cur = 0, prev = null;
  for (const d of [...days].sort()) { const t = Date.parse(d + 'T00:00:00Z'); cur = prev !== null && t - prev === 864e5 ? cur + 1 : 1; prev = t; if (cur > best) best = cur; }
  return best;
}

/** Golden Claude Code tokens, corrected for forked-subagent copies.
 * The golden script measured the stats-cache de-dup factor against raw transcript sums that included lines copied by
 * forked subagents created after stats-cache was computed (raw 46.40 B vs stats-cache's own 45.61 B on the same days),
 * which biased its pre-cutover estimate low. The reader normalises the overlap to stats-cache's own sum; this applies
 * the same correction using only numbers stored in the golden file. */
function ccGoldenTokensCorrected(g) {
  const m = g.method; const cal = g.calibration_overlap;
  const raw = m.pre_cutover_tokens_raw_stats_cache; const fac = m.dedup_factors_measured;
  const rawPre = raw.input + raw.output + raw.cache_read + raw.cache_write;
  const preEst = raw.input * fac.input + raw.output * fac.output + raw.cache_read * fac.cache_read + raw.cache_write * fac.cache_write;
  const post = g.tokens.total - preEst;
  const k = cal.transcripts_raw_not_deduplicated_sum / cal.stats_cache_dailyModelTokens_sum;
  const copies = cal.transcripts_raw_not_deduplicated_sum - cal.stats_cache_dailyModelTokens_sum;
  return post + (rawPre + copies) * (preEst / rawPre) * k;
}

test('golden: readers on the real home match local/golden/owner-2026.json within 1 %', { skip: !golden && 'no local/golden/owner-2026.json' }, async () => {
  const home = os.homedir(); const now = new Date(golden.generated_at);
  const e = { home, platform: process.platform, now, year: 2026 };
  const t0 = Date.now(); const got = {};
  for (const r of readers) if ((await r.detect(e)).found) got[r.id] = await r.read(e, { year: 2026 });
  const secs = (Date.now() - t0) / 1000;
  const rows = []; const fails = [];
  const check = (h, metric, exp, val, note = '') => {
    const ok = exp === 0 ? val === 0 : Math.abs(val - exp) / exp <= 0.01;
    rows.push({ harness: h, metric, expected: exp, got: val, diff: exp ? ((val - exp) / exp * 100).toFixed(2) + ' %' : '-', ok: ok ? 'yes' : 'NO', note });
    if (!ok) fails.push(`${h} ${metric}: expected ${exp}, got ${val}`);
  };
  for (const [h, key] of [['claude-code', 'claude_code'], ['codex', 'codex'], ['pi', 'pi']]) {
    const g = golden[key]; const f = got[h]; assert.ok(f, `${h} not found on this machine`);
    check(h, 'prompts', g.user_prompts, f.prompts.count);
    check(h, 'sessions', g.sessions, f.sessions.count);
    check(h, 'active days', g.active_days, Object.keys(f.days).length);
    check(h, 'longest streak', g.longest_streak.days, streak(Object.keys(f.days)));
    if (h === 'claude-code') {
      rows.push({ harness: h, metric: 'tokens (golden as stored)', expected: g.tokens.total, got: tokens(f), diff: ((tokens(f) - g.tokens.total) / g.tokens.total * 100).toFixed(2) + ' %', ok: 'info', note: 'fork-copy bias, see below' });
      check(h, 'tokens', Math.round(ccGoldenTokensCorrected(g)), tokens(f), 'golden corrected for fork copies');
    } else check(h, 'tokens', g.tokens.total, tokens(f));
  }
  console.table(rows);
  const v = got['mistral-vibe'];
  if (v) console.log('Mistral Vibe (no golden):', { prompts: v.prompts.count, sessions: v.sessions.count, activeDays: Object.keys(v.days).length, streak: streak(Object.keys(v.days)), tokens: tokens(v), toolCalls: v.toolCalls, from: v.coverage.from, to: v.coverage.to });
  console.log(`all readers on the real home: ${secs.toFixed(1)} s`);
  for (const f of Object.values(got)) noSecrets(f);
  assert.deepEqual(fails, []);
  assert.ok(secs < 60, `readers took ${secs} s (budget 60 s)`);
});

test('codex: zstd-compressed rollouts (.jsonl.zst) read the same as plain ones', { skip: typeof (await import('node:zlib')).default.zstdCompressSync !== 'function' && 'needs Node 22.15+' }, async () => {
  const zlib = (await import('node:zlib')).default;
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-zst-'));
  fs.cpSync(fx('codex'), home, { recursive: true });
  const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
  let n = 0;
  for (const p of walk(path.join(home, '.codex'))) if (/rollout-.*\.jsonl$/.test(p)) { fs.writeFileSync(p + '.zst', zlib.zstdCompressSync(fs.readFileSync(p))); fs.rmSync(p); n++; }
  assert.ok(n > 0);
  const plain = await read(codex, 'codex'), zst = await codex.read(env(home), { year: 2026 });
  assert.equal(zst.prompts.count, plain.prompts.count); assert.equal(tokens(zst), tokens(plain)); assert.deepEqual(zst.tools, plain.tools);
  fs.rmSync(home, { recursive: true, force: true });
});
