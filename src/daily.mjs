// --sync: update your leaderboard entry from fresh logs. It edits your own join issue with the new board numbers (the
// same #d= payload as the Join button: totals and your agent's lines, never prompts or project names); the bot moves
// you on the board without commenting. Needs gh signed in (the issue edit is how GitHub proves it's you).
// Scheduling it (daily) is not this program's job: the user's agent sets that up with whatever fits the machine (SKILL.md).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { payloadOf, issueBody, join } from './join.mjs';


const REPO = 'LeonardoDaviti/agent-wrapped';

export function configDir(env = process.env, platform = process.platform, home = os.homedir()) {
  if (platform === 'win32') return path.join(env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'agent-wrapped');
  return path.join(env.XDG_CONFIG_HOME || path.join(home, '.config'), 'agent-wrapped');
}

const run = (cmd, args, input) => new Promise(res => {
  const p = execFile(cmd, args, { timeout: 30000, windowsHide: true }, (err, stdout, stderr) => res({ ok: !err, out: String(stdout || '').trim(), err: String(stderr || err?.message || '').trim() }));
  if (input != null) p.stdin.end(input);
});

// ---- the agent's lines ride along: a sync has no agent, so it reuses the ones from your last --join
const LINES = dir => path.join(dir, 'lines.json');
export function saveLines(w, dir = configDir()) {
  fs.mkdirSync(dir, { recursive: true });
  const l = { year: w.year, roast: w.roast || null, roastBy: w.roastBy || null, quip: w.compare?.by ? w.compare.text : null, day: w.dayLine || null };
  fs.writeFileSync(LINES(dir), JSON.stringify(l, null, 1));
}
export function applyLines(w, dir = configDir()) {
  let l; try { l = JSON.parse(fs.readFileSync(LINES(dir), 'utf8')); } catch { return w; }
  if (l.year !== w.year) return w;
  if (l.roast) { w.roast = l.roast; w.roastBy = l.roastBy || 'your agent'; }
  if (l.quip && w.compare) { w.compare.text = l.quip; w.compare.by = l.roastBy || 'your agent'; }
  if (l.day && w.busiest) w.dayLine = l.day;
  return w;
}

/** edit your own join issue with today's payload (or open one if you never joined) → { via, url | number } */
export async function sync(w) {
  const payload = payloadOf(w);
  const list = await run('gh', ['issue', 'list', '--repo', REPO, '--author', '@me', '--state', 'all', '--search', 'Leaderboard in:title', '--json', 'number,title,body', '--limit', '20']);
  if (!list.ok) throw new Error('gh: ' + (list.err.split('\n')[0] || 'not signed in') + ' (the daily sync needs gh auth login)');
  // only the join issues themselves ("Leaderboard: @you"), never another issue that mentions the leaderboard
  const mine = JSON.parse(list.out || '[]').filter(i => /^Leaderboard: @/.test(i.title)).sort((a, b) => b.number - a.number)[0];
  // you left the board (ticked "Remove me"): the sync never puts you back
  if (mine && /-\s*\[x\]\s*Remove me/i.test(mine.body || '')) return { via: 'left', number: mine.number };
  if (!mine) { const r = await join(w, {}); if (r.via !== 'gh') throw new Error('could not open the join issue with gh'); return r; }
  if ((mine.body || '').includes(payload)) return { via: 'unchanged', number: mine.number };
  const e = await run('gh', ['issue', 'edit', String(mine.number), '--repo', REPO, '--body-file', '-'], issueBody(payload));
  if (!e.ok) throw new Error('gh issue edit: ' + e.err.split('\n')[0]);
  return { via: 'edited', number: mine.number };
}

export function logSync(line, dir = configDir()) {
  fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, 'sync.log');
  let old = []; try { old = fs.readFileSync(f, 'utf8').split('\n').filter(Boolean); } catch {}
  fs.writeFileSync(f, [...old.slice(-199), `${new Date().toISOString()} ${line}`].join('\n') + '\n');
}

