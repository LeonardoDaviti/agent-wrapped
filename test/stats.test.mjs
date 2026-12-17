import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { buildWrapped, longestStreak, mergedMedian, pickTheme } from '../src/stats/index.mjs';
import { tierFor, TIERS } from '../src/stats/tiers.mjs';
import { agenticAge } from '../src/stats/age.mjs';
import { agentTwin } from '../src/stats/twin.mjs';
import { spendings, normalizeModel, modelLabel, isLocal } from '../src/stats/spendings.mjs';
import { AWARD_IDS, compact } from '../src/stats/awards.mjs';
import { agentsInBody, ghSlug, collectExtras } from '../src/stats/git.mjs';

const NOW = new Date('2026-12-04T18:00:00+04:00');
const GOLDEN = new URL('../local/golden/owner-2026.json', import.meta.url);
const hasGolden = existsSync(GOLDEN);

// ---------- synthetic HarnessFacts ----------
const zeros = n => Array(n).fill(0);
function facts(o = {}) {
  return {
    harness: 'claude-code', label: 'Claude Code', version: null,
    coverage: { from: '2026-01-01', to: '2026-12-04', sources: [], notes: [] },
    days: {}, hours: zeros(24), weekdays: zeros(7), months: zeros(12),
    sessions: { count: 0, longest: null, mostResumed: null, maxConcurrent: null },
    prompts: { count: 0, medianWords: null, short: null, please: null, thanks: null, caps: null, images: null, swears: null, undoAsks: null, oneWord: {}, words: {}, phrases: {} },
    models: {}, tools: {}, skills: {}, mcp: {}, slash: {},
    subagents: null, interrupts: null, compactions: null, rateLimits: null, lines: null, gitUndos: null, rewinds: null, assistant: null,
    theme: { name: 'dark', builtin: true, colors: null },
    ...o,
  };
}
const day = (prompts, extra = {}) => ({ prompts, sessions: prompts ? 1 : 0, tokens: 0, ...extra });
function dates(from, n) { const out = [], t = Date.parse(from + 'T00:00:00Z'); for (let i = 0; i < n; i++) out.push(new Date(t + i * 864e5).toISOString().slice(0, 10)); return out; }

// ---------- CONTRACT §4 shape ----------
function assertWrappedShape(w) {
  const isN = v => typeof v === 'number' && Number.isFinite(v);
  const nullOr = (v, f) => v === null || f(v);
  assert.equal(w.schema, 1); assert.ok(isN(w.year)); assert.ok(!isNaN(Date.parse(w.generatedAt)));
  assert.deepEqual(Object.keys(w.handle).sort(), ['avatar', 'display', 'github']);
  for (const c of w.coverage) { assert.ok(c.harness && c.label); assert.ok(Array.isArray(c.notes)); assert.ok('from' in c && 'to' in c); }
  assert.ok(typeof w.theme.skin === 'string'); assert.ok(w.theme.yours === null || typeof w.theme.yours === 'object');
  const t = w.totals;
  for (const k of ['prompts', 'activeDays']) assert.ok(isN(t[k]), k);
  for (const k of ['sessions', 'tokens', 'cacheShare', 'toolCalls', 'subagents']) assert.ok(nullOr(t[k], isN), k);
  assert.ok(isN(t.streak.days)); assert.ok('from' in t.streak && 'to' in t.streak);
  for (const h of w.harnesses) { assert.ok(h.id && h.label); assert.ok(isN(h.prompts) && isN(h.share)); }
  for (const m of w.models) { assert.ok(m.id && m.label); assert.ok(isN(m.tokens) && isN(m.share)); assert.ok(nullOr(m.usd, isN)); }
  assert.equal(w.series.months.length, 12); assert.equal(w.series.hours.length, 24); assert.equal(w.series.weekdays.length, 7);
  assert.equal(typeof w.series.days, 'object');
  assert.ok(Array.isArray(w.series.race.months)); for (const r of w.series.race.models) { assert.ok(r.label); assert.equal(r.values.length, w.series.race.months.length); }
  const s = w.spendings;
  assert.ok(nullOr(s.usd, isN) && nullOr(s.perDay, isN) && nullOr(s.priceDate, v => /^\d{4}-\d{2}-\d{2}$/.test(v)));
  assert.ok(Array.isArray(s.unpriced) && Array.isArray(s.local) && Array.isArray(s.byModel));
  for (const b of s.byModel) { assert.ok(b.label); assert.ok(nullOr(b.usd, isN)); assert.ok(isN(b.tokens)); }
  assert.deepEqual(Object.keys(w.tier).sort(), ['label', 'power', 'score', 'top']);
  assert.ok(w.age === null || (isN(w.age.years) && Array.isArray(w.age.why)));
  assert.ok(w.twin === null || (typeof w.twin.name === 'string' && isN(w.twin.match) && typeof w.twin.why === 'string'));
  const ids = new Set();
  for (const a of w.awards) {
    assert.deepEqual(Object.keys(a).sort(), ['detail', 'id', 'label', 'source', 'value']);
    assert.ok(AWARD_IDS.includes(a.id), a.id); assert.ok(!ids.has(a.id), 'dup ' + a.id); ids.add(a.id);
    for (const k of ['label', 'value', 'detail', 'source']) assert.equal(typeof a[k], 'string');
    assert.ok(a.value.length > 0); assert.ok(!/undefined|NaN|null/.test(a.value + a.detail), `${a.id}: ${a.value} ${a.detail}`);
  }
  assert.ok(w.roast === null || typeof w.roast === 'string');
  assert.equal(w.privacy.projectsHidden, true);
}

// ---------- merging ----------
test('merges harnesses: sums, shares by prompts, models by tokens with friendly labels', () => {
  const a = facts({
    days: { '2026-03-01': day(6), '2026-03-02': day(4) }, hours: Object.assign(zeros(24), { 10: 10 }), weekdays: Object.assign(zeros(7), { 0: 10 }),
    sessions: { count: 3, longest: { activeHours: 5, wallHours: 9 }, mostResumed: { days: 4 }, maxConcurrent: 2 },
    prompts: { ...facts().prompts, count: 10, medianWords: 12, short: 2, please: 3, words: { run: 5, add: 2 }, phrases: { 'status update': 2 } },
    models: { 'claude-opus-5-5': { input: 100, output: 100, cacheRead: 700, cacheWrite: 100, byMonth: { '2026-03': 1000 } } },
    tools: { Bash: 7 }, subagents: 4,
  });
  const b = facts({
    harness: 'codex', label: 'Codex',
    days: { '2026-03-02': day(20), '2026-03-03': day(10) }, hours: Object.assign(zeros(24), { 23: 30 }), weekdays: Object.assign(zeros(7), { 6: 30 }),
    sessions: { count: 2, longest: { activeHours: 9, wallHours: 10 }, mostResumed: null, maxConcurrent: 5 },
    prompts: { ...facts().prompts, count: 30, medianWords: 20, short: 6, please: 0, words: { run: 1, fix: 3 } },
    models: { 'gpt-6-astra': { input: 1000, output: 1000, cacheRead: 1000, cacheWrite: 0, byMonth: { '2026-03': 3000 } }, 'claude-opus-5-5-20261101': { input: 0, output: 0, cacheRead: 0, cacheWrite: 1000, byMonth: { '2026-03': 1000 } } },
    tools: { exec: 3 }, subagents: 6,
  });
  const w = buildWrapped([a, b], { year: 2026, now: NOW, handle: 'someone' });
  assertWrappedShape(w);
  assert.equal(w.totals.prompts, 40);
  assert.equal(w.totals.sessions, 5);
  assert.equal(w.totals.activeDays, 3);
  assert.equal(w.totals.tokens, 5000);
  assert.equal(w.totals.cacheShare, r2(1700 / 5000));
  assert.equal(w.totals.toolCalls, 10);
  assert.equal(w.totals.subagents, 10);
  assert.deepEqual(w.harnesses.map(h => [h.id, h.share]), [['codex', 0.75], ['claude-code', 0.25]]);
  assert.deepEqual(w.models.map(m => [m.id, m.label, m.tokens]), [['gpt-6-astra', 'GPT-6 Astra', 3000], ['claude-opus-5-5', 'Opus 5.5', 2000]]);
  assert.equal(w.series.hours[10], 10); assert.equal(w.series.hours[23], 30);
  assert.deepEqual(w.series.days, { '2026-03-01': 6, '2026-03-02': 24, '2026-03-03': 10 });
  assert.equal(w.handle.github, 'someone');
  assert.equal(w.theme.skin, 'codex');
  const aw = Object.fromEntries(w.awards.map(x => [x.id, x]));
  assert.equal(aw.harness.value, 'Codex'); assert.equal(aw.harness.detail, '75% of prompts');
  assert.equal(aw.model.value, 'GPT-6 Astra');
  assert.equal(aw.wordOfYear.value, '“run”');
  assert.equal(aw.marathon.value, '9 h');
  assert.equal(aw.sessions.detail, 'up to 5 at once');
});
const r2 = x => Math.round(x * 100) / 100;

test('streak = longest run of consecutive active days across harnesses', () => {
  // claude: Jan 1–3 and Jan 7–8; pi: Jan 4–6 → one 8-day run only when merged
  const a = facts({ days: Object.fromEntries([...dates('2026-01-01', 3), ...dates('2026-01-07', 2)].map(d => [d, day(1)])), prompts: { ...facts().prompts, count: 5 } });
  const b = facts({ harness: 'pi', label: 'Pi', days: Object.fromEntries(dates('2026-01-04', 3).map(d => [d, day(0, { tokens: 10 })])), prompts: { ...facts().prompts, count: 0 } });
  const w = buildWrapped([a, b], { year: 2026, now: NOW });
  assert.deepEqual(w.totals.streak, { days: 8, from: '2026-01-01', to: '2026-01-08' });
  assert.equal(w.totals.activeDays, 8);
  assert.equal(buildWrapped([a], { year: 2026, now: NOW }).totals.streak.days, 3);
  // month boundary + other-year dates ignored
  assert.deepEqual(longestStreak(['2026-02-28', '2026-03-01', '2026-03-02']), { days: 3, from: '2026-02-28', to: '2026-03-02' });
  const c = facts({ days: { '2025-12-31': day(5), '2026-01-01': day(1) }, prompts: { ...facts().prompts, count: 6 } });
  assert.equal(buildWrapped([c], { year: 2026, now: NOW }).totals.streak.days, 1);
});

// ---------- tiers ----------
test('tier boundaries', () => {
  const cases = [[1_000_000, 1], [999_999, 5], [300_000, 5], [299_999, 10], [100_000, 10], [99_999, 25], [20_000, 25], [19_999, 50], [3_000, 50], [2_999, 80], [0, 80]];
  for (const [score, top] of cases) { const t = tierFor(score, 1); assert.equal(t.top, top, String(score)); assert.equal(t.label, `Top ${top}%`); }
  assert.equal(tierFor(9946, 219).score, 2178174);
  assert.equal(tierFor(9946, 219).power, 'Tokenmaxxer');
  assert.equal(tierFor(10, 1, 2e11).power, 'Unlimited Tokens'); assert.equal(tierFor(10, 1, 2e11).top, 80);
  assert.equal(new Set(TIERS.map(t => t.power)).size, TIERS.length);
});

// ---------- golden: age, twin, spendings ----------
function goldenFacts() {
  const g = JSON.parse(readFileSync(GOLDEN, 'utf8'));
  const tok = h => Object.fromEntries(g[h].top_models_by_tokens.map(x => [x.model, { input: x.input, output: x.output, cacheRead: x.cache_read, cacheWrite: x.cache_write, byMonth: {}, estimated: false }]));
  const wd = h => ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => g[h].prompts_by_weekday[d]);
  // text stats from owner-2026-extra.json §10 (per harness): median words, % under 5 words, please prompts
  const text = { claude_code: [16, 0.258, 1186], codex: [18, 0.146, 5], pi: [21, 0.064, 715] };
  // 219 active days with the 35-day streak Aug 31 – Oct 4 (spread over two harnesses to exercise the merge)
  const streak = dates('2026-08-31', 35);
  const other = [...dates('2026-01-01', 241), ...dates('2026-10-06', 60)].filter((_, i) => i % 4 !== 3).slice(0, 184);   // 3 on, 1 off: no run beyond 3
  const mk = (h, id, label, extra) => facts({
    harness: id, label,
    hours: g[h].prompts_by_hour, weekdays: wd(h),
    sessions: { count: g[h].sessions, longest: { activeHours: g[h].longest_session?.active_hours ?? g[h].longest_session_active_time_transcripts?.active_hours, wallHours: 0 }, mostResumed: null, maxConcurrent: null },
    prompts: { ...facts().prompts, count: g[h].user_prompts, medianWords: text[h][0], short: Math.round(text[h][1] * g[h].user_prompts), please: text[h][2] },
    models: tok(h), ...extra,
  });
  return [
    mk('claude_code', 'claude-code', 'Claude Code', { subagents: 1926, days: Object.fromEntries([...other, ...streak.slice(0, 20)].map(d => [d, day(1)])) }),
    mk('codex', 'codex', 'Codex', { subagents: 2806, days: Object.fromEntries(streak.slice(20).map(d => [d, day(1)])) }),
    mk('pi', 'pi', 'Pi', { subagents: 0, days: {} }),
  ];
}

test('golden: Agentic Age 35 (rule table on owner inputs)', () => {
  const a = agenticAge({ lateShare: 2012 / 9946, medianWords: 17, shortShare: 0.213, weekendShare: 0.219, streakDays: 35, pleaseShare: 1906 / 9946 });
  assert.equal(a.years, 35);
  assert.ok(Math.abs(a.raw - 34.55) < 0.05, String(a.raw));
  assert.equal(a.why.length, 4);
  assert.ok(a.why.includes('17-word prompts') && a.why.includes('35-day streak'));
  assert.equal(agenticAge({ lateShare: 0.9, medianWords: 2, shortShare: 0.9, weekendShare: 0.9, streakDays: 0, pleaseShare: 0 }).years, 18);
  assert.equal(agenticAge({ lateShare: 0, medianWords: 60, shortShare: 0, weekendShare: 0, streakDays: 400, pleaseShare: 1 }).years, 80);
});

test('golden: Agent Twin = The Marathoner, 91%', () => {
  const t = agentTwin({ agentClass: 'Swarm Commander', subagentsPerSession: 4732 / 1282, lateShare: 0.202, pleaseShare: 0.192, medianWords: 17, shortShare: 0.213, longestActiveHours: 197.85, harnessShares: [0.76, 0.22, 0.02], coAuthoredCommits: 4968 });
  assert.deepEqual(t, { name: 'The Marathoner', match: 91, why: '198 h in one session' });
  // without the Swarm class, 3.7 subagents/session wins first
  assert.equal(agentTwin({ agentClass: 'Prompt Smith', subagentsPerSession: 3.7 }).name, 'The Swarm Conductor');
  assert.deepEqual(agentTwin({ agentClass: 'Side Quester' }), { name: 'The Tinkerer', match: 60, why: 'a bit of everything' });
  assert.equal(agentTwin({ longestActiveHours: 4800 }).match, 99);
});

test('golden: full build on owner facts → 35, Marathoner 91, Top 1%', { skip: !hasGolden && 'local/golden missing' }, () => {
  const w = buildWrapped(goldenFacts(), { year: 2026, now: NOW, handle: 'LeonardoDaviti' });
  assertWrappedShape(w);
  assert.equal(w.totals.prompts, 9946);
  assert.equal(w.totals.sessions, 1282);
  assert.equal(w.totals.activeDays, 219);
  assert.deepEqual(w.totals.streak, { days: 35, from: '2026-08-31', to: '2026-10-04' });
  assert.equal(w.totals.subagents, 4732);
  assert.deepEqual(w.tier, { score: 2178174, top: 1, label: 'Top 1%', power: 'Tokenmaxxer' });
  assert.equal(w.age.years, 35);
  assert.deepEqual(w.twin, { name: 'The Marathoner', match: 91, why: '198 h in one session' });
  assert.deepEqual(w.harnesses.map(h => [h.label, h.share]), [['Claude Code', 0.76], ['Pi', 0.22], ['Codex', 0.02]]);
  assert.equal(w.models[0].label, 'Opus 5.5'); assert.equal(w.models[0].share, 0.691);
  assert.equal(w.totals.cacheShare, 0.97);
  assert.equal(w.theme.skin, 'claude-code');
  assert.ok(w.spendings.unpriced.includes('codex-auto-review'));
  assert.ok(w.spendings.local.includes('qwen3.6-35b'));
  const aw = Object.fromEntries(w.awards.map(a => [a.id, a]));
  assert.equal(aw.agentClass.value, 'Tokenmaxxer');
  assert.equal(aw.peakHour.value, '18:00'); assert.equal(aw.peakHour.detail, '11% after midnight');
  assert.equal(aw.tokens.value, '67.2B');
});

test('golden: Claude Code spendings ≈ $29.4K (±1%) at 2026-11-03 list prices', { skip: !hasGolden && 'local/golden missing' }, () => {
  const [cc] = goldenFacts();
  const s = spendings(cc.models, { days: 365 });
  assert.ok(Math.abs(s.usd - 29429) / 29429 < 0.01, String(s.usd));
  assert.equal(s.priceDate, '2026-11-03');
  assert.equal(s.perDay, 81);
  assert.deepEqual(s.local, ['qwen3.5-27b']);
  assert.deepEqual(s.unpriced, []);
  const opus = s.byModel.find(b => b.label === 'Opus 5.5');
  assert.equal(opus.usd, 17140);
});

// ---------- spendings: unpriced / local / labels ----------
test('spendings: local = $0, unknown = unpriced (never guessed), ids normalised', () => {
  const s = spendings({
    'claude-haiku-4-5-20251001': { input: 1e6, output: 1e6, cacheRead: 0, cacheWrite: 0 },
    'qwen3.6-35b': { input: 5e6, output: 1e6, cacheRead: 0, cacheWrite: 0 },
    'my-company-model-x': { input: 5e6, output: 1e6, cacheRead: 0, cacheWrite: 0 },
    'mistral-medium-latest': { input: 1e6, output: 1e6, cacheRead: 0, cacheWrite: 0 },
    'served-thing': { input: 1e6, output: 0, cacheRead: 0, cacheWrite: 0, local: true },
  }, { days: 10 });
  assert.equal(s.usd, Math.round(1 + 5 + 1.5 + 7.5));
  assert.deepEqual(s.unpriced, ['my-company-model-x']);
  assert.deepEqual(s.local.sort(), ['qwen3.6-35b', 'served-thing']);
  assert.equal(s.byModel.find(b => b.label === 'My Company Model X').usd, null);
  assert.equal(spendings({ 'x-model': { input: 10, output: 0 } }).usd, null, 'nothing priced → usd null');
  assert.equal(spendings({ 'gemma-4-31b': { input: 10, output: 0 } }).usd, 0, 'only local → $0');
  assert.equal(normalizeModel('us.anthropic.claude-sonnet-4-6-v1:0'), 'claude-sonnet-4-6');
  assert.equal(normalizeModel('claude-opus-5-5[1m]'), 'claude-opus-5-5');
  assert.equal(normalizeModel('devstral-latest'), 'devstral-2');
  assert.equal(modelLabel('gpt-6-astra'), 'GPT-6 Astra');
  assert.equal(modelLabel('devstral-latest'), 'Devstral 2');
  assert.equal(modelLabel('claude-fable-5-2'), 'Fable 5.2');
  assert.ok(isLocal('qwen/qwen3-coder:free')); assert.ok(!isLocal('gpt-6-astra')); assert.ok(!isLocal('qwen-max', { provider: 'alibaba' }));
});

// ---------- awards omitted when null ----------
test('awards with unknown data are omitted, never invented', () => {
  const f = facts({ days: { '2026-05-05': day(3) }, prompts: { ...facts().prompts, count: 3 } });
  const w = buildWrapped([f], { year: 2026, now: NOW });
  assertWrappedShape(w);
  const ids = w.awards.map(a => a.id);
  for (const id of ['spendings', 'tokens', 'model', 'marathon', 'swarm', 'politeness', 'backseat', 'lines', 'mostResumed', 'wordOfYear', 'skill', 'rateLimits', 'youreRight', 'modelRace', 'caps', 'screenshots', 'compactions', 'prs', 'ctrlZ', 'roast', 'peakHour'])
    assert.ok(!ids.includes(id), id);
  for (const id of ['harness', 'prompts', 'streak', 'agentClass', 'tier', 'age', 'twin']) assert.ok(ids.includes(id), id);
  assert.equal(w.totals.tokens, 0);
  assert.equal(w.spendings.usd, null);
  // empty input still yields a valid wrapped
  const e = buildWrapped([], { year: 2026, now: NOW });
  assertWrappedShape(e);
  assert.equal(e.age, null); assert.equal(e.twin, null); assert.equal(e.totals.tokens, null);
});

test('every award id can appear when data exists; roast + extras wired', () => {
  const f = facts({
    days: { '2026-05-05': day(3) }, hours: Object.assign(zeros(24), { 1: 2, 14: 5 }), weekdays: Object.assign(zeros(7), { 2: 7 }),
    sessions: { count: 2, longest: { activeHours: 50, wallHours: 60 }, mostResumed: { days: 9 }, maxConcurrent: 3 },
    prompts: { ...facts().prompts, count: 7, medianWords: 14, short: 1, please: 2, thanks: 1, caps: 1, images: 4, undoAsks: 2, words: { ship: 3 }, phrases: { 'ship it': 2 } },
    models: { 'claude-opus-5': { input: 1e6, output: 1e6, cacheRead: 1e6, cacheWrite: 0, byMonth: { '2026-04': 1e6, '2026-05': 2e6 } }, 'claude-opus-5-5': { input: 0, output: 0, cacheRead: 4e6, cacheWrite: 0, byMonth: { '2026-06': 4e6 } } },
    tools: { Bash: 3 }, skills: { 'emil:animate': 2, animate: 1, tdd: 2 }, subagents: 5, interrupts: 4, compactions: 2,
    rateLimits: { hits: 3, days: 2 }, lines: { added: 1500, removed: 20 }, gitUndos: { reset: 1, stash: 2 }, rewinds: 1,
    assistant: { youreRight: 6, absolutelyRight: 1, perfect: 0, greatQuestion: 0 },
  });
  const extras = { commits: { total: 30, coAuthored: { claude: 20, codex: 2 } }, prs: { total: 9, byAgent: { claude: 4 } }, reverts: { count: 2, biggestLines: 120 } };
  const w = buildWrapped([f], { year: 2026, now: NOW, extras, roast: '7 prompts, 4 Escs.' });
  assertWrappedShape(w);
  assert.deepEqual(w.awards.map(a => a.id).sort(), [...AWARD_IDS].sort());
  const aw = Object.fromEntries(w.awards.map(a => [a.id, a]));
  assert.equal(aw.skill.value, 'animate'); assert.equal(aw.skill.detail, 'in 3 conversations');
  assert.equal(aw.modelRace.value, '5 → 5.5');
  assert.equal(aw.prs.value, '4 PRs'); assert.equal(aw.prs.detail, '22 co-authored commits');
  assert.equal(aw.ctrlZ.value, '6 undos'); assert.equal(aw.ctrlZ.detail, 'biggest cleanup 120 lines');
  assert.equal(aw.lines.value, '1.5K');
  assert.deepEqual(w.series.race.months, ['2026-04', '2026-05', '2026-06']);
  assert.equal(compact(29429), '29.4K'); assert.equal(compact(1071182), '1.07M'); assert.equal(compact(67186477338), '67.2B');
});

test('merged median: exact with wordHist, else prompt-weighted', () => {
  assert.equal(mergedMedian([{ prompts: { count: 7566, medianWords: 16 } }, { prompts: { count: 205, medianWords: 18 } }, { prompts: { count: 2182, medianWords: 21 } }]), 17);
  assert.equal(mergedMedian([{ prompts: { count: 3, wordHist: { 1: 2, 50: 1 } } }, { prompts: { count: 2, wordHist: { 40: 2 } } }]), 40);
  assert.equal(mergedMedian([{ prompts: { count: 0 } }]), null);
});

test('theme: built-in → brand skin, custom colours → yours', () => {
  assert.deepEqual(pickTheme(facts()), { skin: 'claude-code', yours: null });
  const y = pickTheme(facts({ harness: 'pi', theme: { name: 'x', builtin: false, colors: { background: '#000', foreground: '#fff', primary: '#f00', accent: '#0f0', surface: '#111', success: '#0a0' } } }));
  assert.equal(y.skin, 'yours'); assert.equal(y.yours.bg, '#000'); assert.equal(y.yours.li, '#f00'); assert.equal(y.yours.pk, '#0f0'); assert.equal(y.yours.gr, '#0a0');
  assert.equal(pickTheme(facts({ harness: 'unknown-harness' })).skin, 'wrapped');
});

// ---------- git extras ----------
test('git: trailer classification and slugs', () => {
  assert.deepEqual([...agentsInBody('fix\n\nCo-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>\nCo-authored-by: Codex <codex@openai.com>')].sort(), ['claude', 'codex']);
  assert.deepEqual([...agentsInBody('🤖 Generated with [Claude Code](https://claude.com/claude-code)')], ['claude']);
  assert.deepEqual([...agentsInBody('Co-Authored-By: Mistral Vibe <vibe@mistral.ai>')], ['vibe']);
  assert.deepEqual([...agentsInBody('Co-Authored-By: Jane <jane@x.dev>')], []);
  assert.equal(ghSlug('git@github.com:leonardodaviti/agent-wrapped.git'), 'leonardodaviti/agent-wrapped');
  assert.equal(ghSlug('https://github.com/a/b'), 'a/b');
  assert.equal(ghSlug('https://gitlab.com/a/b'), null);
});

test('git: collectExtras on a temp repo (own email only, reverts, no gh)', async () => {
  try { execFileSync('git', ['--version']); } catch { return; }
  const home = mkdtempSync(path.join(os.tmpdir(), 'aw-git-'));
  try {
    const repo = path.join(home, 'code', 'proj'); mkdirSync(repo, { recursive: true });
    mkdirSync(path.join(home, 'code', 'node_modules', 'dep', '.git'), { recursive: true });   // must be skipped
    const g = (...a) => execFileSync('git', ['-c', 'commit.gpgsign=false', ...a], { cwd: repo, env: { ...process.env, GIT_AUTHOR_DATE: '2026-03-01T12:00:00', GIT_COMMITTER_DATE: '2026-03-01T12:00:00' } });
    g('init', '-q');
    const commit = (email, msg, file, text) => { writeFileSync(path.join(repo, file), text); g('add', '.'); g('-c', `user.email=${email}`, '-c', 'user.name=T', 'commit', '-q', '-m', msg); };
    commit('me@x.dev', 'one\n\nCo-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>', 'a.txt', 'a\nb\nc\n');
    commit('me@x.dev', 'two\n\nCo-Authored-By: Codex <codex@openai.com>', 'b.txt', 'x\n');
    commit('other@x.dev', 'three\n\nCo-Authored-By: Claude <noreply@anthropic.com>', 'c.txt', 'y\n');
    g('-c', 'user.email=me@x.dev', '-c', 'user.name=T', 'revert', '--no-edit', 'HEAD~2');
    const t = Date.now();
    const x = await collectExtras({ home, year: 2026, email: 'me@x.dev', gh: false, timeoutMs: 10000 });
    assert.ok(Date.now() - t < 10000);
    assert.deepEqual(x, { commits: { total: 3, coAuthored: { claude: 1, codex: 1 } }, prs: null, reverts: { count: 1, biggestLines: 3 } });
  } finally { rmSync(home, { recursive: true, force: true }); }
});

test('git: missing git binary → null, quickly', async () => {
  const x = await collectExtras({ git: 'definitely-not-git-xyz', gh: false, timeoutMs: 2000 });
  assert.equal(x, null);
});

import { tokenComparison, WORKS } from '../src/stats/compare.mjs';
test('token comparison: facts only (input+output), random options, plain default line', () => {
  const c = tokenComparison(457_000_000);
  assert.ok(c.options.length >= 3 && c.options.length <= 6);
  for (const o of c.options) { const w = WORKS.find(x => x.name === o.work); const x = 457e6 / w.tokens; assert.ok(x >= 3 && x <= 200000); }
  assert.equal(c.text, `That’s ${c.options[0].work}, ${c.options[0].times} times.`);
  const seen = new Set(); for (let i = 0; i < 30; i++) seen.add(tokenComparison(457e6).options[0].work);
  assert.ok(seen.size > 3, 'varies between runs');
  assert.equal(tokenComparison(0), null);
});

test('running harness: env markers and process ancestry; it wears the wrap', async () => {
  const { currentHarness } = await import('../src/whoami.mjs');
  assert.equal(currentHarness({ CLAUDECODE: '1' }, []), 'claude-code');
  assert.equal(currentHarness({ GEMINI_CLI: '1' }, []), 'gemini-cli');
  assert.equal(currentHarness({}, [['bash'], ['codex'], ['zsh']]), 'codex');
  assert.equal(currentHarness({}, [['node', 'pi'], ['kitty']]), 'pi');
  assert.equal(currentHarness({}, [['python3', 'vibe']]), 'mistral-vibe');
  assert.equal(currentHarness({}, [['bash'], ['node', 'npx-cli.js'], ['kitty']]), null);
  const f = (harness, n) => facts({ harness, label: harness, days: { '2026-11-02': day(n) }, prompts: { ...facts().prompts, count: n }, sessions: { ...facts().sessions, count: 1 } });
  const fx = [f('claude-code', 900), f('codex', 100)];
  assert.equal(buildWrapped(fx, { year: 2026, now: new Date('2026-12-05') }).theme.skin, 'claude-code');
  assert.equal(buildWrapped(fx, { year: 2026, now: new Date('2026-12-05'), current: 'codex' }).theme.skin, 'codex');
  assert.equal(buildWrapped(fx, { year: 2026, now: new Date('2026-12-05'), current: 'pi' }).theme.skin, 'claude-code'); // no Pi data → most used
});

test('habits: please leads by default, every habit has a word and a count', () => {
  const f = facts({ days: { '2026-11-02': day(100) }, prompts: { ...facts().prompts, count: 100, please: 0, caps: 7, oneWord: { continue: 12 } } });
  const w = buildWrapped([f], { year: 2026, now: new Date('2026-12-05') });
  assert.ok(w.habits.every(h => h.word && h.count > 0));
  assert.equal(w.habit, 'oneWord'); // no please → the biggest count leads
  assert.equal(w.habits.find(h => h.id === 'oneWord').word, '“continue”');
});

test('leaderboard bot: issue form → entry; identity = issue author; sanity checks; update and leave', async () => {
  const { apply, parseBody } = await import('../scripts/leaderboard.mjs');
  const now = new Date('2026-12-10T12:00:00Z');
  const pay = o => Buffer.from(JSON.stringify({ v: 1, y: 2026, h: 'someone-else', s: 'codex', t: [5000, 300, 200, 30, 74433, 97, 4000], H: [['claude-code', 76], ['pi', 20]], T: ['Top 1%', 'Tokenmaxxer'], ...o })).toString('base64url');
  const body = (w, rm = false) => `### Your wrap\n\n${w}\n\n### Leave\n\n- [${rm ? 'x' : ' '}] Remove me from the leaderboard`;
  assert.equal(parseBody(body(pay())).wrap, pay());
  let b = { year: 2026, players: [] };
  let r = apply(b, { user: { login: 'LeonardoDaviti' }, body: body(pay()) }, now);
  assert.equal(r.verdict.action, 'joined'); assert.equal(r.board.players[0].github, 'LeonardoDaviti'); // author, not the payload's handle
  assert.equal(r.board.players[0].tokens, 74433e6); assert.equal(r.board.players[0].harness, 'claude-code');
  r = apply(r.board, { user: { login: 'leonardodaviti' }, body: body(pay({ t: [1, 1, 200, 1, 80000, 0, 0] })) }, now);
  assert.equal(r.verdict.action, 'updated'); assert.equal(r.board.players.length, 1);
  assert.match(apply(r.board, { user: { login: 'x' }, body: body(pay({ t: [1, 1, 1, 1, 6e6, 0, 0] })) }, now).verdict.message, /not believable/);
  assert.match(apply(r.board, { user: { login: 'x' }, body: body('') }, now).verdict.message, /No wrap/);
  r = apply(r.board, { user: { login: 'LeonardoDaviti' }, body: body('', true) }, now);
  assert.equal(r.verdict.action, 'removed'); assert.equal(r.board.players.length, 0);
});

test('peakThreads: overlapping threads count, idle gaps end a stretch', async () => {
  const { peakThreads } = await import('../src/readers/_util.mjs');
  const m = 60e3;
  assert.equal(peakThreads([[0, 2 * m, 4 * m], [1 * m, 3 * m], [2.5 * m]]), 3);
  assert.equal(peakThreads([[0, 1 * m], [30 * m, 31 * m]]), 1);           // one after the other
  assert.equal(peakThreads([[0, 60 * m], [30 * m]]), 1);                  // a 60-min silence is not "working"
  assert.equal(peakThreads([]), null);
});

test('--play names land on the right sides, whatever order the axes are stored in', async () => {
  const { execFileSync } = await import('node:child_process'); const fs2 = await import('node:fs'); const os2 = await import('node:os'); const p2 = await import('node:path');
  const dir = fs2.mkdtempSync(p2.join(os2.tmpdir(), 'aw-play-'));
  const w = JSON.parse(fs2.readFileSync(new URL('./fixtures/sample-wrapped.json', import.meta.url)));
  w.playstyle = { top: 'run', title: 'x', axes: ['life', 'delegate', 'research', 'build', 'explore', 'run'].map(id => ({ id, label: id, count: 1, share: .1 })) };
  fs2.writeFileSync(p2.join(dir, 'w.json'), JSON.stringify(w));
  execFileSync(process.execPath, [(await import('node:url')).fileURLToPath(new URL('../src/cli.mjs', import.meta.url)), '--from', p2.join(dir, 'w.json'), '--json', '--no-open', '--out', dir, '--play', 'T | B | E | R | W | D | L'], { stdio: 'ignore' });
  const out = JSON.parse(fs2.readFileSync(p2.join(dir, `wrapped-${w.year}.json`)));
  assert.deepEqual(Object.fromEntries(out.playstyle.axes.map(a => [a.id, a.label])), { life: 'L', delegate: 'D', research: 'W', build: 'B', explore: 'E', run: 'R' });
  assert.equal(out.playstyle.title, 'T');
});

test('--join payload = the page share payload; issue body parses back in the leaderboard bot', async () => {
  const { payloadOf, issueBody, issueURL } = await import('../src/join.mjs');
  const { parseBody, toEntry } = await import('../scripts/leaderboard.mjs');
  const fs2 = await import('node:fs');
  const w = JSON.parse(fs2.readFileSync(new URL('./fixtures/sample-wrapped.json', import.meta.url)));
  const p = payloadOf(w);
  assert.equal(parseBody(issueBody(p)).wrap, p);
  const e = toEntry('LeonardoDaviti', p, new Date(`${w.year}-12-10T12:00:00Z`));
  assert.ok(e.tokens > 0); assert.equal(e.github, 'LeonardoDaviti');
  assert.ok(issueURL(w, p).includes('&wrap=' + p));
});

test('leaderboard moderation: remove a player, ban blocks re-joining', async () => {
  const { removePlayer, apply } = await import('../scripts/leaderboard.mjs');
  const pay = Buffer.from(JSON.stringify({ v: 1, y: 2026, t: [1, 1, 10, 1, 5000, 0, 0], H: [['codex', 100]] })).toString('base64url');
  const body = `### Your wrap\n\n${pay}\n\n### Leave\n\n- [ ] Remove me from the leaderboard`;
  const board = { year: 2026, players: [{ github: 'Cheater', tokens: 9e12 }, { github: 'ok', tokens: 1e9 }] };
  const r = removePlayer(board, '@cheater', { ban: true, banned: [] });
  assert.equal(r.removed, 1); assert.deepEqual(r.banned, ['cheater']); assert.deepEqual(r.board.players.map(p => p.github), ['ok']);
  const again = apply(r.board, { user: { login: 'Cheater' }, body }, new Date('2026-12-10'), r.banned);
  assert.equal(again.verdict.ok, false); assert.equal(again.board.players.length, 1);
});
