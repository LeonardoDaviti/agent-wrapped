// Live leaderboard: daily sync (issue edits), movement, history, seasons, Leaderboard Wrapped.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { apply } from '../scripts/leaderboard.mjs';
import { leaderboardHTML, season } from '../src/leaderboard-page.mjs';
import { boardFacts, boardWrappedHTML } from '../src/board-wrapped.mjs';
import { jobFiles, saveLines, applyLines } from '../src/daily.mjs';

const pay = (tokM, extra = {}) => Buffer.from(JSON.stringify({ v: 1, y: 2026, t: [10, 2, 200, 3, tokM, 90, 0], H: [['codex', 100]], ...extra })).toString('base64url');
const body = w => `### Your wrap\n\n${w}\n\n### Leave\n\n- [ ] Remove me from the leaderboard`;
const months = (dec, nov = 0) => [...Array(10).fill(0), nov, dec];

test('sync edits: movement (tokens gained, places climbed), one history point per day, months → seasons', () => {
  let b = { year: 2026, players: [] };
  b = apply(b, { user: { login: 'a' }, body: body(pay(5000, { m: months(3000, 2000) })) }, new Date('2026-12-10T10:00Z')).board;
  b = apply(b, { user: { login: 'b' }, body: body(pay(6000)) }, new Date('2026-12-10T11:00Z')).board;
  assert.deepEqual(b.players.map(p => p.github), ['b', 'a']);
  assert.deepEqual(b.players.find(p => p.github === 'a').months.slice(10), [2e9, 3e9]);
  // a's daily job edits the join issue: no comment, moved up one place
  let r = apply(b, { user: { login: 'a' }, body: body(pay(7000, { m: months(5000, 2000) })) }, new Date('2026-12-11T09:00Z'), [], { action: 'edited', sender: { login: 'a' } });
  assert.equal(r.verdict.ok, true); assert.equal(r.verdict.quiet, true); assert.equal(r.verdict.rank, 1);
  const a = r.board.players[0];
  assert.deepEqual(a.move, { tokens: 2e9, rank: 1, since: '2026-12-10' });
  assert.deepEqual(a.hist, [['2026-12-10', 5e9], ['2026-12-11', 7e9]]);
  // same day again: the day's point is replaced, not added
  r = apply(r.board, { user: { login: 'a' }, body: body(pay(7500)) }, new Date('2026-12-11T20:00Z'), [], { action: 'edited', sender: { login: 'a' } });
  assert.deepEqual(r.board.players[0].hist, [['2026-12-10', 5e9], ['2026-12-11', 7.5e9]]);
  // months that add up to more than the year are dropped
  r = apply(r.board, { user: { login: 'c' }, body: body(pay(100, { m: months(900) })) }, new Date('2026-12-11T20:00Z'));
  assert.equal(r.board.players.find(p => p.github === 'c').months, undefined);
});

test('an edit by someone other than the author is ignored, quietly', () => {
  const b = apply({ year: 2026, players: [] }, { user: { login: 'a' }, body: body(pay(5000)) }, new Date('2026-12-10T10:00Z')).board;
  const r = apply(b, { user: { login: 'a' }, body: body(pay(9e6 / 1e3)) }, new Date('2026-12-11T10:00Z'), [], { action: 'edited', sender: { login: 'owner' } });
  assert.equal(r.verdict.ok, false); assert.equal(r.verdict.quiet, true); assert.equal(r.board, b);
});

test('board page: movement chip only when tokens grew; the month season ranks by that month; past champions', () => {
  const P = [
    { github: 'a', tokens: 9e9, harness: 'codex', year: 2026, wrap: 'x', months: months(1e9, 4e9), move: { tokens: 2e9, rank: 1 } },
    { github: 'b', tokens: 8e9, harness: 'claude-code', year: 2026, wrap: 'y', months: months(3e9, 1e9), move: { tokens: 0, rank: 0 } },
    { github: 'c', tokens: 1e9, harness: 'pi', year: 2026, wrap: 'z' },
  ];
  assert.deepEqual(season(P, 2026, 11).map(p => p.github), ['b', 'a']);
  P.forEach(p => { p.updated = '2026-12-17'; });
  const html = leaderboardHTML({ year: 2026, players: P }, { now: new Date('2026-12-17T12:00Z') });
  assert.doesNotMatch(leaderboardHTML({ year: 2026, players: P.map(p => ({ ...p, updated: '2026-12-01' })) }, { now: new Date('2026-12-17T12:00Z') }), /class="mv"/, 'stale movement hidden');
  assert.equal((html.match(/class="mv"/g) || []).length, 1);
  assert.match(html, /2\.0B<b>↑1<\/b>/);
  assert.match(html, /December season/); assert.match(html, /15 days left/);
  assert.match(html, /<span class="hud">Nov<\/span>.*?@a<\/b><span>4\.0B/s);
  assert.equal((html.match(/ id="a"/g) || []).length, 1, 'season rows carry no duplicate ids');
});

test('Leaderboard Wrapped: totals, champion, closest race, seasons, climber', () => {
  const board = { year: 2026, players: [
    { github: 'a', tokens: 10e9, harness: 'codex', year: 2026, prompts: 100, days: 50, streak: 9, cls: 'Vibecoder', months: months(2e9), hist: [['2026-12-01', 4e9], ['2026-12-17', 10e9]] },
    { github: 'b', tokens: 9.5e9, harness: 'claude-code', year: 2026, prompts: 50, days: 80, streak: 20, cls: 'Vibecoder' },
    { github: 'c', tokens: 1e9, harness: 'claude-code', year: 2026, prompts: 5, days: 3, streak: 1 },
  ] };
  const F = boardFacts(board, new Date('2026-12-17T12:00Z'));
  assert.equal(F.tokens, 20.5e9); assert.equal(F.champion.github, 'a');
  assert.deepEqual([F.race.a.github, F.race.b.github, F.race.rank], ['a', 'b', 1]);
  assert.deepEqual(F.harnesses.map(h => [h.id, h.players]), [['claude-code', 2], ['codex', 1]]);
  assert.deepEqual(F.seasons.map(s => [s.name, s.github, s.live]), [['December', 'a', true]]);
  assert.deepEqual(F.climber, { github: 'a', gain: 6e9, from: '2026-12-01' });
  assert.equal(F.streak.github, 'b'); assert.deepEqual(F.cls, { name: 'Vibecoder', players: 2 });
  const html = boardWrappedHTML(board, { now: new Date('2026-12-17T12:00Z') });
  assert.match(html, /Closest race/); assert.match(html, /Biggest climber/); assert.match(html, /npx wrapped-agents --daily/);
  assert.match(boardWrappedHTML({ year: 2026, players: [] }), /0 players/);
});

test('daily job files: systemd timer, cron line, launchd plist, schtasks args', () => {
  const f = jobFiles({ cmd: ['/usr/bin/npx', '-y', 'wrapped-agents@1.6.0', '--sync'], at: [7, 5], envPath: '/usr/bin:/bin', log: '/home/u/.config/agent-wrapped/sync.log' });
  assert.match(f.timer, /OnCalendar=\*-\*-\* 07:05:00/); assert.match(f.timer, /Persistent=true/);
  assert.match(f.service, /ExecStart=\/usr\/bin\/npx -y wrapped-agents@1\.6\.0 --sync/);
  assert.equal(f.cron, '5 7 * * * PATH=/usr/bin:/bin /usr/bin/npx -y wrapped-agents@1.6.0 --sync >> /home/u/.config/agent-wrapped/sync.log 2>&1 # agent-wrapped-sync');
  assert.match(f.plist, /<key>Hour<\/key><integer>7<\/integer><key>Minute<\/key><integer>5<\/integer>/);
  assert.deepEqual(f.schtasks.slice(0, 8), ['/Create', '/F', '/SC', 'DAILY', '/TN', 'AgentWrappedSync', '/ST', '07:05']);
});

test('the sync reuses the agent lines saved at --join (same year only)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-lines-'));
  saveLines({ year: 2026, roast: 'r', roastBy: 'Claude Code', compare: { text: 'q', by: 'Claude Code' }, dayLine: 'd' }, dir);
  const w = applyLines({ year: 2026, roast: null, compare: { text: 'engine' }, busiest: { date: '2026-10-29' } }, dir);
  assert.deepEqual([w.roast, w.roastBy, w.compare.text, w.compare.by, w.dayLine], ['r', 'Claude Code', 'q', 'Claude Code', 'd']);
  assert.equal(applyLines({ year: 2027, roast: null }, dir).roast, null);
});

test('review fixes: other-year wraps, shrinking syncs, month rounding of small players', () => {
  let b = apply({ year: 2026, players: [] }, { user: { login: 'a' }, body: body(pay(8000)) }, new Date('2026-12-30T10:00Z')).board;
  const ed = { action: 'edited', sender: { login: 'a' } };
  // a 2027 wrap (new-year sync) never replaces the 2026 entry
  const y27 = Buffer.from(JSON.stringify({ v: 1, y: 2027, t: [1, 1, 1, 1, 5, 0, 0] })).toString('base64url');
  let r = apply(b, { user: { login: 'a' }, body: body(y27) }, new Date('2027-01-01T10:00Z'), [], ed);
  assert.equal(r.verdict.ok, false); assert.equal(r.board, b);
  // a smaller total from another machine is ignored quietly
  r = apply(b, { user: { login: 'a' }, body: body(pay(3000)) }, new Date('2026-12-31T10:00Z'), [], ed);
  assert.equal(r.verdict.ok, false); assert.equal(r.verdict.quiet, true); assert.equal(r.board.players[0].tokens, 8e9);
  // 12 months of 0.5M round up to 12 × 1M against a 6M year: still accepted
  r = apply(b, { user: { login: 's' }, body: body(pay(6, { m: Array(12).fill(1) })) }, new Date('2026-12-31T10:00Z'));
  assert.equal(r.board.players.find(p => p.github === 's').months.length, 12);
});

test('Repo Wrapped: facts from GitHub + npm data; page renders; empty data degrades', async () => {
  const { repoFacts, repoWrappedHTML } = await import('../src/repo-wrapped.mjs');
  const D = { year: 2026, repo: 'o/r', pkg: 'p', created: '2026-12-04T10:00:00Z', fetched: '2026-12-06T12:00:00Z', stars: 3, forks: 1,
    starDates: [], stargazers: ['x', 'y', 'z'],
    commits: [{ date: '2026-12-04T07:00:00Z', login: 'o' }, { date: '2026-12-04T07:30:00Z', login: 'o' }, { date: '2026-12-05T09:00:00Z', login: 'o' }, { date: '2026-12-05T09:00:00Z', login: 'github-actions[bot]', bot: true }],
    issues: [{ n: 1, pr: false, login: 'a', title: 'Leaderboard: @a' }, { n: 2, pr: false, login: 'b', title: 'bug' }, { n: 3, pr: true, login: 'c', title: 'Add X', merged: '2026-12-05' }, { n: 4, pr: true, login: 'o', title: 'mine', merged: '2026-12-05' }],
    releases: [{ tag: 'v1.0.0', date: '2026-12-04T12:00:00Z' }, { tag: 'v1.0.1', date: '2026-12-06T12:00:00Z' }], npm: [['2026-12-04', 10], ['2026-12-05', 30]] };
  const F = repoFacts(D);
  assert.equal(F.age, 3); assert.equal(F.commits, 3); assert.equal(F.botCommits, 1);
  assert.deepEqual(F.busiest, ['2026-12-04', 2]); assert.equal(F.peakHour, 7);
  assert.equal(F.downloads, 40); assert.deepEqual(F.bestNpm, ['2026-12-05', 30]);
  assert.deepEqual([F.issues, F.joins, F.otherIssues], [2, 1, 1]);
  assert.deepEqual(F.contributors, [{ login: 'c', titles: ['Add X'] }]);
  const html = repoWrappedHTML(D);
  assert.match(html, /3 days old/); assert.match(html, /v1\.0\.1/); assert.match(html, /@c/);
  assert.doesNotMatch(repoWrappedHTML({ ...D, npm: [], stars: 0, stargazers: [], releases: [], issues: [] }), /downloads<\/p>/);
});

test('second review: year rollover archives, edits never re-join, banned edits are quiet, same-day movement keeps the day', () => {
  const ed = login => ({ action: 'edited', sender: { login } });
  let b = apply({ year: 2026, players: [] }, { user: { login: 'a' }, body: body(pay(8000)) }, new Date('2026-12-30T10:00Z')).board;
  // January still finishes 2026: a 2026 sync is accepted, a 2027 wrap is not
  assert.equal(apply(b, { user: { login: 'a' }, body: body(pay(9000)) }, new Date('2027-01-20T10:00Z'), [], ed('a')).verdict.ok, true);
  const y27 = (tokM, extra = {}) => Buffer.from(JSON.stringify({ v: 1, y: 2027, t: [1, 1, 3, 1, tokM, 0, 0], ...extra })).toString('base64url');
  assert.equal(apply(b, { user: { login: 'n' }, body: body(y27(50)) }, new Date('2027-01-20T10:00Z')).verdict.ok, false);
  // February: the first 2027 wrap archives 2026 and starts a fresh board; a sync stays quiet
  let r = apply(b, { user: { login: 'a' }, body: body(y27(50)) }, new Date('2027-02-01T10:00Z'), [], ed('a'));
  assert.equal(r.verdict.ok, true); assert.equal(r.verdict.quiet, true);
  assert.equal(r.archive.year, 2026); assert.equal(r.board.year, 2027); assert.deepEqual(r.board.players.map(p => p.tokens), [50e6]);
  // a removed player's daily edit doesn't bring them back; a banned player's edit gets no comment
  assert.equal(apply({ year: 2026, players: [] }, { user: { login: 'gone' }, body: body(pay(10)) }, new Date('2026-12-30T10:00Z'), [], ed('gone')).verdict.quiet, true);
  assert.equal(apply(b, { user: { login: 'a' }, body: body(pay(9000)) }, new Date('2026-12-31T10:00Z'), ['a'], ed('a')).verdict.quiet, true);
  // two updates on one day: movement stays measured from the previous day
  b = apply(b, { user: { login: 'a' }, body: body(pay(9000)) }, new Date('2026-12-31T09:00Z'), [], ed('a')).board;
  b = apply(b, { user: { login: 'a' }, body: body(pay(9500)) }, new Date('2026-12-31T20:00Z'), [], ed('a')).board;
  assert.deepEqual(b.players[0].move, { tokens: 1.5e9, rank: 0, since: '2026-12-30' });
});

test('share slides: visible to everyone, four sizes, captions; New Year carries players over', async () => {
  const { boardWrappedHTML } = await import('../src/board-wrapped.mjs');
  const board = { year: 2026, players: [{ github: 'LeonardoDaviti', tokens: 8e9, harness: 'claude-code', year: 2026 }, { github: 'k', tokens: 9e9, harness: 'codex', year: 2026 }] };
  const html = boardWrappedHTML(board, { now: new Date('2026-12-17T12:00Z'), base: 'https://x/' });
  assert.match(html, /<section class="s share" data-kind="lb">/);
  for (const f of ['story', 'portrait', 'square', 'wide']) assert.match(html, new RegExp(`data-f="${f}"`));
  assert.match(html, /#{rank} on the Agent Wrapped leaderboard 2026/);
  assert.match(html, /data-login="leonardodaviti" data-rank="2"/);
  // February 2027: after the first sync archived 2026, the others' syncs still carry them over (from the archive)
  const ed = login => ({ action: 'edited', sender: { login } });
  const b26 = { year: 2026, players: [{ github: 'a', tokens: 5e9, year: 2026 }, { github: 'b', tokens: 4e9, year: 2026 }] };
  const y27 = Buffer.from(JSON.stringify({ v: 1, y: 2027, t: [1, 1, 3, 1, 40, 0, 0] })).toString('base64url');
  let r = apply(b26, { user: { login: 'a' }, body: body(y27) }, new Date('2027-02-01T10:00Z'), [], ed('a'));
  r = apply(r.board, { user: { login: 'b' }, body: body(y27) }, new Date('2027-02-01T11:00Z'), [], ed('b'), r.archive);
  assert.equal(r.verdict.ok, true); assert.deepEqual(r.board.players.map(p => p.github).sort(), ['a', 'b']);
  // a stranger's edit still doesn't join
  assert.equal(apply(r.board, { user: { login: 'z' }, body: body(y27) }, new Date('2027-02-02T11:00Z'), [], ed('z'), b26).verdict.ok, false);
});
