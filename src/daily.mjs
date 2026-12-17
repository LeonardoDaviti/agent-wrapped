// --daily: keep your leaderboard entry fresh. Once a day a scheduled job re-reads your logs on this machine and edits
// your own join issue with the new board numbers (the same #d= payload as the Join button: totals and your agent's
// lines, never prompts or project names). The bot moves you on the board; it doesn't comment, so no daily notification.
// --no-daily removes the job. Needs gh signed in (the issue edit is how GitHub proves it's you).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { payloadOf, issueBody, join } from './join.mjs';

const VERSION = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

const REPO = 'LeonardoDaviti/agent-wrapped';
const NAME = 'agent-wrapped-sync', LABEL = 'dev.agentwrapped.sync', TASK = 'AgentWrappedSync', MARK = '# agent-wrapped-sync';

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

// ---- the scheduled job: one run a day at a time picked once per machine (so syncs don't all land on the bot at once)
export function command(platform = process.platform, execPath = process.execPath) {
  const npx = path.join(path.dirname(execPath), platform === 'win32' ? 'npx.cmd' : 'npx');
  // pinned to the version you ran --daily with: nothing new runs unattended; re-run --daily to move to a newer one
  return [fs.existsSync(npx) ? npx : (platform === 'win32' ? 'npx.cmd' : 'npx'), '-y', `wrapped-agents@${VERSION}`, '--sync'];
}
const q = s => /^[\w@%+=:,./-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`;
const xml = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

/** the files / lines each scheduler gets (pure, for tests) */
export function jobFiles({ cmd, at: [hh, mm], envPath, log, bus = '' }) {
  const pad = n => String(n).padStart(2, '0');
  return {
    service: `[Unit]\nDescription=Agent Wrapped: daily leaderboard sync\n\n[Service]\nType=oneshot\nEnvironment=PATH=${envPath}\nExecStart=${cmd.map(q).join(' ')}\n`,
    timer: `[Unit]\nDescription=Agent Wrapped: daily leaderboard sync\n\n[Timer]\nOnCalendar=*-*-* ${pad(hh)}:${pad(mm)}:00\nPersistent=true\n\n[Install]\nWantedBy=timers.target\n`,
    cron: `${mm} ${hh} * * * PATH=${q(envPath)}${bus ? ` DBUS_SESSION_BUS_ADDRESS=${q(bus)}` : ''} ${cmd.map(q).join(' ')} >> ${q(log)} 2>&1 ${MARK}`,
    plist: `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${LABEL}</string>
<key>ProgramArguments</key><array>${cmd.map(c => `<string>${xml(c)}</string>`).join('')}</array>
<key>EnvironmentVariables</key><dict><key>PATH</key><string>${xml(envPath)}</string></dict>
<key>StartCalendarInterval</key><dict><key>Hour</key><integer>${hh}</integer><key>Minute</key><integer>${mm}</integer></dict>
<key>StandardOutPath</key><string>${xml(log)}</string><key>StandardErrorPath</key><string>${xml(log)}</string>
</dict></plist>
`,
    schtasks: ['/Create', '/F', '/SC', 'DAILY', '/TN', TASK, '/ST', `${pad(hh)}:${pad(mm)}`, '/TR', cmd.map(c => /\s/.test(c) ? `"${c}"` : c).join(' ')],
  };
}

/** install (or replace) the daily job → a one-line description of what was installed */
export async function install({ platform = process.platform, home = os.homedir(), dir = configDir() } = {}) {
  if (!(await run('gh', ['auth', 'status'])).ok) throw new Error('gh is not signed in (gh auth login)');
  fs.mkdirSync(dir, { recursive: true });
  const at = [Math.floor(Math.random() * 24), Math.floor(Math.random() * 60)];
  const log = path.join(dir, 'sync.log');
  const f = jobFiles({ cmd: command(platform), at, envPath: process.env.PATH || '/usr/bin:/bin', log, bus: process.env.DBUS_SESSION_BUS_ADDRESS || '' });
  const when = `every day at ${String(at[0]).padStart(2, '0')}:${String(at[1]).padStart(2, '0')}`;
  if (platform === 'win32') {
    const r = await run('schtasks', f.schtasks); if (!r.ok) throw new Error('schtasks: ' + r.err.split('\n')[0]);
    return `Task Scheduler task "${TASK}", ${when}`;
  }
  if (platform === 'darwin') {
    const p = path.join(home, 'Library', 'LaunchAgents', `${LABEL}.plist`);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    await run('launchctl', ['unload', p]); fs.writeFileSync(p, f.plist);
    const r = await run('launchctl', ['load', '-w', p]); if (!r.ok) throw new Error('launchctl: ' + r.err.split('\n')[0]);
    return `launchd job ${p}, ${when}`;
  }
  if ((await run('systemctl', ['--user', 'show-environment'])).ok) {
    const d = path.join(process.env.XDG_CONFIG_HOME || path.join(home, '.config'), 'systemd', 'user');
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, `${NAME}.service`), f.service); fs.writeFileSync(path.join(d, `${NAME}.timer`), f.timer);
    await run('systemctl', ['--user', 'daemon-reload']);
    const r = await run('systemctl', ['--user', 'enable', '--now', `${NAME}.timer`]); if (!r.ok) throw new Error('systemctl: ' + r.err.split('\n')[0]);
    return `systemd user timer ${NAME}.timer, ${when}`;
  }
  const cur = await run('crontab', ['-l']);
  const lines = (cur.ok ? cur.out : '').split('\n').filter(l => l && !l.includes(MARK));
  const r = await run('crontab', ['-'], [...lines, f.cron].join('\n') + '\n'); if (!r.ok) throw new Error('crontab: ' + r.err.split('\n')[0]);
  return `cron job, ${when}`;
}

/** remove the daily job wherever it is → what was removed */
export async function uninstall({ platform = process.platform, home = os.homedir() } = {}) {
  const gone = [];
  if (platform === 'win32') { if ((await run('schtasks', ['/Delete', '/F', '/TN', TASK])).ok) gone.push('Task Scheduler task'); return gone; }
  if (platform === 'darwin') {
    const p = path.join(home, 'Library', 'LaunchAgents', `${LABEL}.plist`);
    if (fs.existsSync(p)) { await run('launchctl', ['unload', '-w', p]); fs.rmSync(p); gone.push('launchd job'); }
    return gone;
  }
  const d = path.join(process.env.XDG_CONFIG_HOME || path.join(home, '.config'), 'systemd', 'user');
  if (fs.existsSync(path.join(d, `${NAME}.timer`))) {
    await run('systemctl', ['--user', 'disable', '--now', `${NAME}.timer`]);
    for (const x of ['timer', 'service']) fs.rmSync(path.join(d, `${NAME}.${x}`), { force: true });
    await run('systemctl', ['--user', 'daemon-reload']); gone.push('systemd timer');
  }
  const cur = await run('crontab', ['-l']);
  if (cur.ok && cur.out.includes(MARK)) { await run('crontab', ['-'], cur.out.split('\n').filter(l => !l.includes(MARK)).join('\n') + '\n'); gone.push('cron job'); }
  return gone;
}
