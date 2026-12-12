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

/** payload → entry, or throws with a human reason */
export function toEntry(login, payload, now = new Date()) {
  if (!payload) throw new Error('No wrap found. Use the "Join the leaderboard" button on your wrap so it fills this in.');
  if (payload.length > LIMITS.maxPayload) throw new Error('That wrap is too large to be a real one.');
  let c; try { c = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')); } catch { throw new Error('The wrap could not be read. Press the Join button again.'); }
  const t = Array.isArray(c.t) ? c.t : [], tokens = Math.round((+t[4] || 0) * 1e6), days = +t[2] || 0;
  if (c.v !== 1 || !Number.isInteger(c.y)) throw new Error('Unknown wrap format.');
  if (c.y !== now.getUTCFullYear() && !(c.y === now.getUTCFullYear() - 1 && now.getUTCMonth() === 0)) throw new Error(`This leaderboard is for ${now.getUTCFullYear()}.`);
  if (!(tokens > 0)) throw new Error('A wrap with no tokens.');
  if (tokens > LIMITS.maxTokens) throw new Error('More than 5 trillion tokens in a year is not believable.');
  if (days < 1 || days > 366 || tokens / days > LIMITS.maxPerActiveDay) throw new Error('Those tokens per active day are not believable.');
  const H = Array.isArray(c.H) ? c.H.filter(h => Array.isArray(h) && HARNESSES.includes(h[0])) : [];
  return {
    github: login, tokens, harness: H[0]?.[0] || null, harnesses: H.slice(0, 3).map(h => h[0]),
    prompts: +t[0] || 0, days, streak: +t[3] || 0, cls: Array.isArray(c.T) ? c.T[1] || null : null,
    year: c.y, wrap: payload, updated: now.toISOString().slice(0, 10),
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

/** apply one request → { board, verdict } */
export function apply(board, issue, now = new Date(), banned = []) {
  const login = issue.user?.login; if (!login || issue.user?.type === 'Bot') return { board, verdict: { ok: false, message: 'Bots can’t join.' } };
  if (banned.some(b => b.toLowerCase() === login.toLowerCase())) return { board, verdict: { ok: false, message: `@${login}, this account can’t join the leaderboard.` } };
  const { wrap, remove } = parseBody(issue.body);
  const others = board.players.filter(p => p.github.toLowerCase() !== login.toLowerCase());
  if (remove) return { board: { ...board, players: sorted(others) }, verdict: { ok: true, action: 'removed', message: `@${login}, you're off the leaderboard.` } };
  const e = toEntry(login, wrap, now);
  const players = sorted([...others, e]), rank = rankOf(players, e.tokens);
  const had = others.length !== board.players.length;
  return { board: { year: e.year, players }, verdict: { ok: true, action: had ? 'updated' : 'joined', rank, message: `@${login}, you're **#${rank}** of ${players.length} on the leaderboard 🏆 https://leonardodaviti.github.io/agent-wrapped/leaderboard.html#${login}` } };
}

if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv[2] === '--remove') {
  // node scripts/leaderboard.mjs --remove <login> [--ban]   (the leaderboard-admin workflow)
  const r = removePlayer(load(), process.argv[3], { ban: process.argv.includes('--ban'), banned: loadBanned() });
  fs.writeFileSync(FILE, JSON.stringify(r.board, null, 1) + '\n'); fs.writeFileSync(BANNED, JSON.stringify(r.banned, null, 1) + '\n');
  console.log(JSON.stringify({ ok: true, removed: r.removed, banned: r.banned.length }));
} else if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const ev = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
  let out;
  try { const r = apply(load(), ev.issue, new Date(), loadBanned()); if (r.verdict.ok) fs.writeFileSync(FILE, JSON.stringify(r.board, null, 1) + '\n'); out = r.verdict; }
  catch (e) { out = { ok: false, message: e.message }; }
  console.log(JSON.stringify(out));
}
