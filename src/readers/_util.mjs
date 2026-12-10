// Shared helpers for readers: streaming, dates, windows, small aggregates.
// Nothing here keeps prompt or response text.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import zlib from 'node:zlib';

/** can this Node read .zst files? */
export const ZSTD = typeof zlib.createZstdDecompress === 'function';

/** call fn(line) for every line of a file, streamed (never loads the whole file) */
export async function eachLine(file, fn) {
  let stream;
  try {
    stream = fs.createReadStream(file, { highWaterMark: 1 << 20 });
    // Codex can store old rollouts zstd-compressed (rollout-*.jsonl.zst); Node ≥ 22.15 decompresses them natively
    if (file.endsWith('.zst')) { if (!ZSTD) return false; stream = stream.pipe(zlib.createZstdDecompress()); }
    stream.setEncoding('utf8');
  } catch { return false; }
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
  try {
    for await (const line of rl) if (line) fn(line);
  } catch { return false; } finally { rl.close(); stream.destroy(); }
  return true;
}

/** JSON.parse that returns undefined instead of throwing */
export function parse(line) { try { return JSON.parse(line); } catch { return undefined; } }

/** read a small whole-JSON config/aggregate file (not a log) */
export async function readJSON(file) {
  try { return JSON.parse(await fsp.readFile(file, 'utf8')); } catch { return undefined; }
}
export async function readText(file) { try { return await fsp.readFile(file, 'utf8'); } catch { return undefined; } }
export async function exists(p) { try { await fsp.access(p); return true; } catch { return false; } }
export async function isDir(p) { try { return (await fsp.stat(p)).isDirectory(); } catch { return false; } }

/** recursive file list, filtered by name; sizes included for scheduling */
export async function walk(root, keep = () => true, out = []) {
  let ents;
  try { ents = await fsp.readdir(root, { withFileTypes: true }); } catch { return out; }
  await Promise.all(ents.map(async e => {
    const p = path.join(root, e.name);
    if (e.isDirectory()) await walk(p, keep, out);
    else if (e.isFile() && keep(e.name, p)) {
      let size = 0; try { size = (await fsp.stat(p)).size; } catch {}
      out.push({ path: p, size });
    }
  }));
  return out;
}

const pad = n => (n < 10 ? '0' : '') + n;
/** local YYYY-MM-DD for epoch ms */
export function localDate(ms) { const d = new Date(ms); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
export function localMonth(ms) { const d = new Date(ms); return d.getFullYear() + '-' + pad(d.getMonth() + 1); }
export const utcDate = ms => new Date(ms).toISOString().slice(0, 10);

/** epoch ms from ISO string / epoch s / epoch ms; NaN if unknown */
export function toMs(t) {
  if (typeof t === 'number') return t > 1e12 ? t : t * 1000;
  if (typeof t === 'string') return Date.parse(t);
  return NaN;
}

/** [start, end) of the year window, local time, end capped at now */
export function windowOf(env, opts = {}) {
  const year = opts.year ?? env.year ?? new Date().getFullYear();
  const now = env.now ? +new Date(env.now) : Date.now();
  const start = +new Date(year, 0, 1);
  const end = Math.min(now, +new Date(year + 1, 0, 1));
  return { year, start, end };
}
export const inWin = (w, ms) => ms >= w.start && ms < w.end;

export const basename = p => { const s = String(p || '').replace(/[\\/]+$/, ''); return s.split(/[\\/]/).pop() || null; };

/** active time: sum of gaps between sorted timestamps, only gaps <= idle */
export function activeMs(sorted, idle = 30 * 60e3) {
  let a = 0; for (let i = 1; i < sorted.length; i++) { const g = sorted[i] - sorted[i - 1]; if (g <= idle) a += g; } return a;
}

/** max distinct sessions with a prompt inside a sliding window (default 10 min) */
export function maxConcurrent(events, winMs = 10 * 60e3) {
  const ev = events.filter(e => e[1]).sort((a, b) => a[0] - b[0]);
  const live = new Map(); let j = 0, best = 0;
  for (const [t, s] of ev) {
    live.set(s, (live.get(s) || 0) + 1);
    while (ev[j][0] < t - winMs) { const k = ev[j][1]; const n = live.get(k) - 1; if (n) live.set(k, n); else live.delete(k); j++; }
    if (live.size > best) best = live.size;
  }
  return ev.length ? best : null;
}

/** most threads (sessions + subagents) working at the same moment. A thread works from one event to the next while the
 *  gaps stay under `gap`; a longer silence ends that stretch. threads: iterable of timestamp arrays (ms). */
export function peakThreads(threads, gap = 10 * 60e3) {
  const ev = [];
  for (const ts of threads) {
    if (!ts || !ts.length) continue;
    const t = [...ts].sort((a, b) => a - b); let a = t[0], b = t[0];
    for (let i = 1; i <= t.length; i++) {
      if (i < t.length && t[i] - b <= gap) { b = t[i]; continue; }
      ev.push([a, 1], [Math.max(b, a + 1000), -1]); if (i < t.length) a = b = t[i];
    }
  }
  ev.sort((x, y) => x[0] - y[0] || x[1] - y[1]); // ends before starts at the same instant
  let n = 0, best = 0; for (const [, d] of ev) { n += d; if (n > best) best = n; }
  return ev.length ? best : null;
}

/** git commands that undo work, from a shell command string */
const UNDO = {
  revert: /\bgit\s+(?:-C\s+\S+\s+)?revert\b/,
  reset: /\bgit\s+(?:-C\s+\S+\s+)?reset\b[^;&|\n]*--hard/,
  restore: /\bgit\s+(?:-C\s+\S+\s+)?restore\b/,
  checkout: /\bgit\s+(?:-C\s+\S+\s+)?checkout\b[^;&|\n]*\s--(?:\s|$)/,
  stash: /\bgit\s+(?:-C\s+\S+\s+)?stash\b(?!\s+(?:list|show))/,
};
export function gitUndoKinds(cmd) {
  if (!cmd || cmd.indexOf('git') < 0) return null;
  const out = []; for (const k in UNDO) if (UNDO[k].test(cmd)) out.push(k); return out.length ? out : null;
}
export const emptyUndos = () => ({ reset: 0, checkout: 0, stash: 0, restore: 0, revert: 0 });

/** assistant phrases (counted, never kept) */
const PHR = {
  youreRight: /\byou(?:'re| are) (?:\w+ )?right\b/gi,
  absolutelyRight: /\byou(?:'re| are) absolutely right\b/gi,
  perfect: /\bperfect!/gi,
  greatQuestion: /\bgreat question\b/gi,
};
export function phraseCounts(text) {
  if (!text) return null;
  const t = text.indexOf('’') >= 0 ? text.replace(/’/g, "'") : text;
  let out = null;
  for (const k in PHR) { const m = t.match(PHR[k]); if (m) (out ||= {})[k] = m.length; }
  return out;
}
export const emptyAssistant = () => ({ youreRight: 0, absolutelyRight: 0, perfect: 0, greatQuestion: 0 });
export function addPhrases(acc, c) { if (c) for (const k in c) acc[k] += c[k]; }

/** cheap 52-bit string hash (FNV-1a variant), for de-dup keys without keeping text */
export function hash(s) {
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619); h2 = Math.imul(h2 ^ c, 2246822519); }
  return (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36) + s.length.toString(36);
}

export const inc = (o, k, by = 1) => { if (k != null) o[k] = (o[k] || 0) + by; };
export function topN(obj, n) { return Object.fromEntries(Object.entries(obj).sort((a, b) => b[1] - a[1]).slice(0, n)); }

/** model token bucket */
export const tokBucket = () => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0, byMonth: {}, estimated: false });
export function addTok(models, model, ms, i, o, cr, cw) {
  const b = models[model] ||= tokBucket();
  b.input += i; b.output += o; b.cacheRead += cr; b.cacheWrite += cw;
  if (ms != null) inc(b.byMonth, localMonth(ms), i + o + cr + cw);
}

/** new empty HarnessFacts */
export function emptyFacts(id, label) {
  return {
    harness: id, label, version: null,
    coverage: { from: null, to: null, sources: [], notes: [] },
    days: {}, hours: Array(24).fill(0), weekdays: Array(7).fill(0), months: Array(12).fill(0),
    sessions: { count: 0, longest: null, mostResumed: null, maxConcurrent: null },
    prompts: null, models: {}, tools: {}, toolCalls: 0, skills: {}, mcp: {}, slash: {}, projects: {},
    subagents: null, interrupts: null, compactions: null, rateLimits: null, lines: null,
    gitUndos: null, rewinds: null, assistant: null, theme: null,
  };
}
export function day(f, ds) { return f.days[ds] ||= { prompts: 0, sessions: 0, tokens: 0 }; }

/** count one prompt timestamp into hours / weekdays / months / days */
export function countPromptTime(f, ms) {
  const d = new Date(ms);
  f.hours[d.getHours()]++; f.weekdays[(d.getDay() + 6) % 7]++; f.months[d.getMonth()]++;
  day(f, localDate(ms)).prompts++;
}

/** set coverage from/to from the days map */
export function finishCoverage(f) {
  const ds = Object.keys(f.days).sort();
  f.coverage.from = ds[0] || null; f.coverage.to = ds[ds.length - 1] || null;
  f.days = Object.fromEntries(ds.map(d => [d, f.days[d]]));
  f.toolCalls = f.toolCalls || Object.values(f.tools).reduce((a, b) => a + b, 0);
  return f;
}

/** longest session from a Map sid -> {t: number[], project} */
export function longestSession(sessions) {
  let best = null;
  for (const [, s] of sessions) {
    if (!s.t.length) continue;
    const t = s.t.sort((a, b) => a - b); const act = activeMs(t);
    if (!best || act > best.act) best = { act, wall: t[t.length - 1] - t[0], project: s.project ?? null, start: t[0] };
  }
  return best && { activeHours: +(best.act / 3.6e6).toFixed(2), wallHours: +(best.wall / 3.6e6).toFixed(2), project: best.project, start: new Date(best.start).toISOString() };
}

/** most resumed: distinct local days with prompts per session */
export function mostResumed(promptsBySession) {
  let best = null;
  for (const [, s] of promptsBySession) if (!best || s.days.size > best.days) best = { days: s.days.size, project: s.project ?? null };
  return best && best.days ? best : null;
}

/** an environment variable, only when reading the real home (tests pass a fixture home and must not see the user's env) */
export function realEnv(env, name) {
  return env.home === os.homedir() && process.env[name] ? process.env[name] : null;
}

/** JSON with comments / trailing commas (VS Code settings, opencode.jsonc), parsed leniently; undefined if unreadable */
export function parseJSONC(text) {
  if (typeof text !== 'string') return undefined;
  let out = '', i = 0, str = false;
  while (i < text.length) {
    const c = text[i], n = text[i + 1];
    if (str) { out += c; if (c === '\\') { out += n ?? ''; i += 2; continue; } if (c === '"') str = false; i++; continue; }
    if (c === '"') { str = true; out += c; i++; continue; }
    if (c === '/' && n === '/') { while (i < text.length && text[i] !== '\n') i++; continue; }
    if (c === '/' && n === '*') { i += 2; while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i++; i += 2; continue; }
    out += c; i++;
  }
  try { return JSON.parse(out.replace(/,(\s*[}\]])/g, '$1')); } catch { return undefined; }
}

/** events → episodes: sorted timestamps (ms) whose gaps stay ≤ `gap` collapse into one (retries, parallel subagents) */
export function episodes(ts, gap = 30 * 60e3) {
  const t = [...ts].filter(Number.isFinite).sort((a, b) => a - b); let n = 0;
  for (let i = 0; i < t.length; i++) if (!i || t[i] - t[i - 1] > gap) n++;
  return n;
}

/** a skill used by reading its SKILL.md from a shell (cat / sed / head / tail / nl / less / bat), also among other files:
 *  `cat a.md ~/.x/skills/[category/]name/SKILL.md`. Stops at ; & | newlines (and escaped \n inside JSON/JS strings). */
const RE_SKILL_READ = /\b(?:cat|sed -n \S+|head(?: -n ?\d+)?|tail(?: -n ?\d+)?|nl -ba|less|bat)\s+(?:(?!\\n)[^;&|\n`])*?((?:[^\s"'`;&|]*\/)?skills\/((?:[\w.:-]+\/)*?[\w.:-]+)\/SKILL\.md)/g;
const RE_SKILL_PATH = /^(.*\/)?skills\/((?:[\w.:-]+\/)*?[\w.:-]+)\/SKILL\.md$/;
/** shell command → [{ name, pack }] of skills read (name = last folder before SKILL.md) */
export function skillReadsIn(cmd) {
  if (!cmd || cmd.indexOf('SKILL.md') < 0) return [];
  const out = []; for (const m of cmd.matchAll(RE_SKILL_READ)) out.push({ name: m[2].split('/').pop(), pack: packOfSkillPath(m[1]) });
  return out;
}
/** path of a file → { name, pack } when it is a skills/…/NAME/SKILL.md, else null */
export function skillOfPath(p) {
  const m = RE_SKILL_PATH.exec(String(p || '').replace(/\\/g, '/')); if (!m) return null;
  return { name: m[2].split('/').pop(), pack: packOfSkillPath(p) };
}
/** the plugin / package a SKILL.md path belongs to; null for the user's own skills (~/.codex/skills, ~/.claude/skills …) */
export function packOfSkillPath(p) {
  const s = String(p || '').replace(/\\/g, '/');
  let m = /\/plugins\/cache\/[^/]+\/([^/]+)\//.exec(s); if (m) return m[1];         // …/plugins/cache/<marketplace>/<plugin>/<ver>/skills/
  m = /\/plugins\/marketplaces\/([^/]+)\/(?:plugins\/([^/]+)\/)?/.exec(s); if (m) return m[2] || m[1];
  m = /\/(?:plugins|node_modules|packages|git\/[^/]+\/[^/]+)\/((?:@[^/]+\/)?[^/]+)\/(?:[^/]+\/)*?skills\//.exec(s); if (m) return m[1];
  return null;
}
