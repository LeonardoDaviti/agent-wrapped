// Leaderboard bot (GitHub Action, issues): validate one join/update/leave request and rewrite leaderboard/players.json.
// Identity = the issue author (GitHub proves it). Numbers are self-reported: honour system + sanity checks.
// node scripts/leaderboard.mjs <event.json>  → prints a JSON verdict { ok, action, message } for the workflow to comment with.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILE = path.join(ROOT, 'leaderboard', 'players.json');
const BANNED = path.join(ROOT, 'leaderboard', 'banned.json');
export const loadBanned = (file = BANNED) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return []; } };
export const LIMITS = { maxTokens: 5e12, maxPerActiveDay: 5e10, maxPayload: 2000 };
const HARNESSES = ['claude-code', 'codex', 'cursor', 'gemini-cli', 'qwen-code', 'opencode', 'pi', 'openclaw', 'antigravity', 'mistral-vibe'];

/** the issue-form body → { wrap, remove } */
export function parseBody(body = '') {
  const sec = {}; let cur = null;
  for (const line of String(body).split(/\r?\n/)) { const m = line.match(/^###\s+(.*)$/); if (m) { cur = m[1].trim(); sec[cur] = []; } else if (cur) sec[cur].push(line); }
  const text = k => (sec[k] || []).join('\n').trim();
  const wrap = (text('Your wrap').match(/[A-Za-z0-9_-]{40,}/) || [])[0] || null; // the #d= payload (base64url JSON)
  return { wrap, remove: /-\s*\[x\]\s*Remove me/i.test(text('Leave')) };
}

import { boardYear } from '../src/common.mjs';
export { boardYear };

/** payload → entry, or throws with a human reason */
export function toEntry(login, payload, now = new Date()) {
  if (!payload) throw new Error('No wrap found. Use the "Join the leaderboard" button on your wrap so it fills this in.');
  if (payload.length > LIMITS.maxPayload) throw new Error('That wrap is too large to be a real one.');
  let c; try { c = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')); } catch { throw new Error('The wrap could not be read. Press the Join button again.'); }
  const t = Array.isArray(c.t) ? c.t : [], tokens = Math.round((+t[4] || 0) * 1e6), days = +t[2] || 0;
  if (c.v !== 1 || !Number.isInteger(c.y)) throw new Error('Unknown wrap format.');
  if (c.y !== boardYear(now)) throw new Error(`The leaderboard is for ${boardYear(now)} right now${now.getUTCMonth() === 0 ? ` (January finishes ${boardYear(now)}; ${now.getUTCFullYear()} opens on February 1)` : ''}.`);
  if (!(tokens > 0)) throw new Error('A wrap with no tokens.');
  if (tokens > LIMITS.maxTokens) throw new Error('More than 5 trillion tokens in a year is not believable.');
  if (days < 1 || days > 366 || tokens / days > LIMITS.maxPerActiveDay) throw new Error('Those tokens per active day are not believable.');
  // tokens per month (Jan..Dec, millions) → the monthly seasons; ignored if they don't add up to the year
  let months = null;
  if (Array.isArray(c.m) && c.m.length === 12 && c.m.every(x => Number.isFinite(+x) && +x >= 0)) {
    const mm = c.m.map(x => Math.round(+x * 1e6)), sum = mm.reduce((a, b) => a + b, 0);
    if (sum <= tokens * 1.02 + 7e6) months = mm;   // + 12 × 0.5M rounding
  }
  const H = Array.isArray(c.H) ? c.H.filter(h => Array.isArray(h) && HARNESSES.includes(h[0])) : [];
  return {
    github: login, tokens, harness: H[0]?.[0] || null, harnesses: H.slice(0, 3).map(h => h[0]),
    prompts: +t[0] || 0, days, streak: +t[3] || 0, cls: Array.isArray(c.T) ? c.T[1] || null : null,
    ...(months ? { months } : {}), year: c.y, wrap: payload, updated: now.toISOString().slice(0, 10),
  };
}

export function load(file = FILE) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return { year: new Date().getUTCFullYear(), players: [] }; } }
export function rankOf(players, tokens) { return players.filter(p => p.tokens > tokens).length + 1; }
export function sorted(players) { return [...players].sort((a, b) => b.tokens - a.tokens || a.github.localeCompare(b.github)); }

/** owner moderation: remove a player (and optionally ban the account) → { board, banned, removed } */
export function removePlayer(board, login, { ban = false, banned = [] } = {}) {
  const lo = String(login || '').replace(/^@/, '').toLowerCase();
  const players = board.players.filter(p => p.github.toLowerCase() !== lo);
  const b = ban && lo && !banned.some(x => x.toLowerCase() === lo) ? [...banned, lo] : banned;
  return { board: { ...board, players }, banned: b, removed: board.players.length - players.length };
}

export const HIST_MAX = 400;
/** the previous entry → this update's movement (tokens gained, places climbed) and the daily history (one point per day) */
export function withHistory(e, prev, prevRank, rank) {
  if (!prev) return { ...e, hist: [[e.updated, e.tokens]] };
  const hist = (Array.isArray(prev.hist) && prev.hist.length ? prev.hist : [[prev.updated, prev.tokens]]).filter(h => h[0] !== e.updated);
  // movement = since the last day before today (a second update the same day doesn't shrink it to the intraday gain)
  const base = hist.at(-1), sameDay = prev.updated === e.updated && prev.move;
  hist.push([e.updated, e.tokens]);
  const move = base ? { tokens: e.tokens - base[1], rank: sameDay ? prev.move.rank + (prevRank - rank) : prevRank - rank, since: base[0] } : { tokens: e.tokens - prev.tokens, rank: prevRank - rank, since: prev.updated };
  return { ...e, move, hist: hist.slice(-HIST_MAX) };
}

/** apply one request → { board, verdict }. ev: { action, sender } of the issue event (daily syncs edit the join issue) */
export function apply(board, issue, now = new Date(), banned = [], ev = {}, lastYear = null) {
  const login = issue.user?.login; if (!login || issue.user?.type === 'Bot') return { board, verdict: { ok: false, message: 'Bots can’t join.' } };
  // an edit counts only when the author made it (GitHub lets maintainers edit others' issues)
  if (ev.action === 'edited' && ev.sender?.login && ev.sender.login.toLowerCase() !== login.toLowerCase()) return { board, verdict: { ok: false, quiet: true, message: 'Edited by someone else: ignored.' } };
  if (banned.some(b => b.toLowerCase() === login.toLowerCase())) return { board, verdict: { ok: false, quiet: ev.action === 'edited', message: `@${login}, this account can’t join the leaderboard.` } };
  const { wrap, remove } = parseBody(issue.body);
  const others = board.players.filter(p => p.github.toLowerCase() !== login.toLowerCase());
  if (remove) return { board: { ...board, players: sorted(others) }, verdict: { ok: true, action: 'removed', message: `@${login}, you're off the leaderboard.` } };
  const prev = board.players.find(p => p.github.toLowerCase() === login.toLowerCase());
  // a daily sync (issue edit) only updates an entry: it never brings back someone who left or was removed.
  // At the new year everyone's first sync carries them over from last year's (archived) board.
  const onLastYear = b => !!b && (b.players || []).some(p => p.github.toLowerCase() === login.toLowerCase());
  const archivedNow = board.year && board.year < boardYear(now) ? board : null;
  if (ev.action === 'edited' && !prev && !onLastYear(lastYear) && !onLastYear(archivedNow)) return { board, verdict: { ok: false, quiet: true, message: 'Not on the board: an edit does not join (open a new join issue).' } };
  // a wrap that fails a check is always answered (also on a sync), so the player knows why their entry stopped moving
  let e0; try { e0 = toEntry(login, wrap, now); } catch (err) { return { board, verdict: { ok: false, message: `@${login}, ${err.message}` } }; }
  // a new year (February 1): last year's board is archived (leaderboard/players-<year>.json) and this one starts empty
  let archive = null;
  if (board.year && board.year < e0.year) { archive = board; board = { year: e0.year, players: [] }; }
  // a daily sync never lowers an entry: a smaller total means another machine (or a wiped log), not a real loss
  if (ev.action === 'edited' && prev && prev.year === e0.year && e0.tokens < prev.tokens) return { board, verdict: { ok: false, quiet: true, message: 'Lower than the entry: ignored.' } };
  const others2 = board.players.filter(p => p.github.toLowerCase() !== login.toLowerCase());
  const prevRank = prev && prev.year === e0.year ? rankOf(board.players.filter(p => p !== prev), prev.tokens) : null;
  const rank0 = rankOf(others2, e0.tokens);
  const e = withHistory(e0, prev && prev.year === e0.year ? prev : null, prevRank, rank0);
  const players = sorted([...others2, e]), rank = rankOf(players, e.tokens);
  const had = !!prev && prev.year === e0.year;
  return { board: { year: e.year, players }, ...(archive ? { archive } : {}), verdict: { ok: true, action: had ? 'updated' : 'joined', rank, quiet: !!prev && ev.action === 'edited', message: `@${login}, you're **#${rank}** of ${players.length} on the leaderboard 🏆 https://leonardodaviti.github.io/agent-wrapped/leaderboard.html#${login}` } };
}

if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv[2] === '--remove') {
  // node scripts/leaderboard.mjs --remove <login> [--ban]   (the leaderboard-admin workflow)
  const r = removePlayer(load(), process.argv[3], { ban: process.argv.includes('--ban'), banned: loadBanned() });
  fs.writeFileSync(FILE, JSON.stringify(r.board, null, 1) + '\n'); fs.writeFileSync(BANNED, JSON.stringify(r.banned, null, 1) + '\n');
  console.log(JSON.stringify({ ok: true, removed: r.removed, banned: r.banned.length }));
} else if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const ev = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
  let out;
  const now = new Date(), lastYear = load(path.join(ROOT, 'leaderboard', `players-${boardYear(now) - 1}.json`));
  try { const r = apply(load(), ev.issue, now, loadBanned(), { action: ev.action, sender: ev.sender }, lastYear.players.length ? lastYear : null); if (r.verdict.ok) { if (r.archive) fs.writeFileSync(path.join(ROOT, 'leaderboard', `players-${r.archive.year}.json`), JSON.stringify(r.archive, null, 1) + '\n'); fs.writeFileSync(FILE, JSON.stringify(r.board, null, 1) + '\n'); } out = r.verdict; }
  catch (e) { out = { ok: false, message: e.message }; }
  console.log(JSON.stringify(out));
}
