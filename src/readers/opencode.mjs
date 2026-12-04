// OpenCode reader (anomalyco/opencode, formerly sst/opencode). Beta: built from OpenCode's source, not yet verified on real data.
//
// Data dir = $XDG_DATA_HOME/opencode, else ~/.local/share/opencode on every OS (xdg-basedir / util/global-roots.ts):
//   https://github.com/anomalyco/opencode/blob/dev/packages/util/src/global-roots.ts
// Three storage generations, read newest first and de-duplicated by session id:
//  1. opencode.db (or opencode-<channel>.db, opencode-next.db), "v2" tables (2026-06 →):
//     session_v2(id, parent_id, directory, version, summary_additions, summary_deletions, time_created, time_updated, …)
//     session_message(id, session_id, type, seq, time_created, data JSON)   type: user | assistant | compaction | idle | skill | …
//     session_part(message_id, session_id, ordinal, type, call_id, time_created, data JSON)   assistant content rows (2026-10 →)
//     https://github.com/anomalyco/opencode/blob/dev/packages/core/src/session/sql.ts
//     https://github.com/anomalyco/opencode/blob/dev/packages/schema/src/session-message.ts
//  2. the same db, "v1" tables (2026-01 →, kept after the v2 migration): session / message / part with `data` JSON
//     https://github.com/anomalyco/opencode/blob/dev/packages/core/src/database/migration/20260127222353_familiar_lady_ursula.ts
//     https://github.com/anomalyco/opencode/blob/dev/packages/schema/src/v1/session.ts
//  3. JSON files (≤ 2025): storage/session/<projectID>/<sessionID>.json, storage/message/<sessionID>/<msgID>.json,
//     storage/part/<msgID>/<partID>.json — same v1 shapes. https://github.com/anomalyco/opencode/blob/v1.0.0/packages/opencode/src/storage/storage.ts
// Theme: `theme` (string, or { name, mode }) in ~/.config/opencode/{opencode,tui}.json[c] or ~/.local/state/opencode/kv.json;
// custom themes are ~/.config/opencode/themes/<name>.json ({ defs, theme: { key: hex | def | { dark, light } } }).
import path from 'node:path';
import fsp from 'node:fs/promises';
import {
  readJSON, readText, isDir, localDate, windowOf, basename, maxConcurrent, gitUndoKinds, emptyUndos, phraseCounts,
  emptyAssistant, addPhrases, inc, addTok, emptyFacts, day, countPromptTime, finishCoverage, longestSession, mostResumed,
  realEnv, parseJSONC, parse,
} from './_util.mjs';
import { PromptStats } from './_prompts.mjs';
import { sqlite, openRO, rows, tables, close, NEEDS_NODE } from './_sqlite.mjs';

export const id = 'opencode';
export const label = 'OpenCode';
export const BETA = "beta reader (built from OpenCode's source, not yet verified on real data)";

const uniq = a => [...new Set(a.filter(Boolean))];
const dataDirs = env => uniq([realEnv(env, 'XDG_DATA_HOME') && path.join(realEnv(env, 'XDG_DATA_HOME'), 'opencode'), path.join(env.home, '.local', 'share', 'opencode')]);
const configDirs = env => uniq([realEnv(env, 'OPENCODE_CONFIG_DIR'), realEnv(env, 'XDG_CONFIG_HOME') && path.join(realEnv(env, 'XDG_CONFIG_HOME'), 'opencode'), path.join(env.home, '.config', 'opencode')]);
const stateDirs = env => uniq([realEnv(env, 'XDG_STATE_HOME') && path.join(realEnv(env, 'XDG_STATE_HOME'), 'opencode'), path.join(env.home, '.local', 'state', 'opencode')]);

async function dbFiles(dir) {
  let names = []; try { names = await fsp.readdir(dir); } catch {}
  return names.filter(n => /^opencode(-[\w.-]+)?\.db$/.test(n)).sort((a, b) => (a === 'opencode.db' ? -1 : b === 'opencode.db' ? 1 : a.localeCompare(b))).map(n => path.join(dir, n));
}

export async function detect(env) {
  const roots = [];
  for (const d of dataDirs(env)) {
    for (const f of await dbFiles(d)) roots.push(f);
    if (await isDir(path.join(d, 'storage', 'session'))) roots.push(path.join(d, 'storage'));
  }
  return { found: roots.length > 0, roots };
}

const RATE = /\b429\b|rate.?limit|too many requests|quota|overloaded/i;
const isImage = m => /^image\//i.test(String(m || ''));

/** everything one read collects, shared by the three storage generations */
class Acc {
  constructor(w) {
    this.w = w; this.f = emptyFacts(id, label); this.ps = new PromptStats();
    this.seen = new Set(); this.sessions = new Map(); this.bySession = new Map(); this.concEv = [];
    this.undos = emptyUndos(); this.assistant = emptyAssistant(); this.lines = { added: 0, removed: 0 };
    this.rlDays = new Set(); this.rlHits = 0; this.interrupts = 0; this.compactions = 0; this.subagents = 0;
    this.version = null; this.versionAt = -Infinity; this.toolKeys = new Set();
  }
  in(ms) { return ms >= this.w.start && ms < this.w.end; }
  /** register a session once (newest storage wins); false if already read from a newer store */
  session(s) {
    if (!s.id || this.seen.has(s.id)) return false;
    this.seen.add(s.id);
    const created = +s.created || 0;
    if (s.version && (+s.updated || created) > this.versionAt) { this.version = String(s.version); this.versionAt = +s.updated || created; }
    if (s.parent) { if (this.in(created)) this.subagents++; }
    else if (this.in(created)) { this.lines.added += +s.additions || 0; this.lines.removed += +s.deletions || 0; }
    this.cur = { id: s.id, child: !!s.parent, project: basename(s.dir) };
    return true;
  }
  time(ms) {
    if (!this.in(ms) || this.cur.child) return;
    const s = this.sessions.get(this.cur.id) || { t: [], project: this.cur.project }; s.t.push(ms); this.sessions.set(this.cur.id, s);
  }
  prompt(ms, text, images) {
    if (!this.in(ms) || this.cur.child) return;
    const sid = this.cur.id, proj = this.cur.project;
    this.ps.add(text, { images }); countPromptTime(this.f, ms); this.concEv.push([ms, sid]); this.time(ms);
    if (proj) inc(this.f.projects, proj);
    const b = this.bySession.get(sid) || { days: new Set(), project: proj }; b.days.add(localDate(ms)); this.bySession.set(sid, b);
  }
  tokens(model, provider, ms, t) {
    if (!this.in(ms) || !t) return;
    const c = t.cache || {};
    const i = +t.input || 0, o = (+t.output || 0) + (+t.reasoning || 0), cr = +c.read || 0, cw = +c.write || 0;
    this.time(ms);
    if (!(i + o + cr + cw)) return;
    const key = model || '?';
    addTok(this.f.models, key, ms, i, o, cr, cw);
    if (provider && !this.f.models[key].provider) this.f.models[key].provider = provider;
    day(this.f, localDate(ms)).tokens += i + o + cr + cw;
  }
  tool(key, name, input) {
    if (key) { if (this.toolKeys.has(key)) return; this.toolKeys.add(key); }
    inc(this.f.tools, name || '?');
    if (/^skill$/i.test(name) && input && typeof input.name === 'string') inc(this.f.skills, input.name);
    if (/^(bash|shell)$/i.test(name) && input) { const u = gitUndoKinds(String(input.command || '')); if (u) for (const k of u) this.undos[k]++; }
  }
  error(ms, err) {
    if (!err || !this.in(ms)) return;
    const s = JSON.stringify(err);
    if (/MessageAbortedError|"aborted"|interrupted/i.test(s)) this.interrupts++;
    else if (RATE.test(s) || err.statusCode === 429 || (err.data && err.data.statusCode === 429)) { this.rlHits++; this.rlDays.add(localDate(ms)); }
  }
  phrases(text) { addPhrases(this.assistant, phraseCounts(text)); }

  finish() {
    const f = this.f;
    for (const [, s] of this.sessions) {
      let mn = Infinity; for (const t of s.t) { if (t < mn) mn = t; day(f, localDate(t)); }
      day(f, localDate(mn)).sessions++; f.sessions.count++;
    }
    f.sessions.longest = longestSession(this.sessions);
    f.sessions.mostResumed = mostResumed(this.bySession);
    f.sessions.maxConcurrent = maxConcurrent(this.concEv);
    f.prompts = this.ps.toJSON(); f.slash = this.ps.slash;
    f.subagents = this.subagents; f.interrupts = this.interrupts; f.compactions = this.compactions;
    f.rateLimits = { hits: this.rlHits, days: this.rlDays.size };
    f.lines = this.lines; f.gitUndos = this.undos; f.assistant = this.assistant; f.rewinds = null; // no rewind log, only the current revert point
    f.version = this.version;
    f.projects = Object.fromEntries(Object.entries(f.projects).sort((a, b) => b[1] - a[1]).slice(0, 20));
    return f;
  }
}

/** one v1 message (JSON storage or v1 table) with its parts */
function v1Message(acc, m, parts) {
  const ms = +(m.time && m.time.created) || 0;
  if (m.role === 'user') {
    if (parts.some(p => p.type === 'compaction')) { if (acc.in(ms)) acc.compactions++; return; }
    const texts = parts.filter(p => p.type === 'text' && !p.synthetic && !p.ignored && p.text);
    const images = parts.filter(p => p.type === 'file' && isImage(p.mime)).length;
    if (!texts.length && !images) { acc.time(ms); return; } // subtask-only / synthetic turns are not the user's
    acc.prompt(ms, texts.map(p => p.text).join(' '), images);
  } else if (m.role === 'assistant') {
    const end = +(m.time && m.time.completed) || ms;
    acc.tokens(m.modelID, m.providerID, ms, m.tokens); if (end > ms) acc.time(end);
    acc.error(ms, m.error);
    if (!acc.in(ms)) return;
    for (const p of parts) {
      if (p.type === 'tool') acc.tool(`${m.id}:${p.callID || p.id}`, p.tool, (p.state && p.state.input) || null);
      else if (p.type === 'text' && !m.summary) acc.phrases(p.text);
    }
  }
}

/** v2 session_message row (+ its session_part rows) */
function v2Message(acc, row, data, parts) {
  const ms = +row.time_created || +(data.time && data.time.created) || 0;
  switch (row.type) {
    case 'user': {
      const images = (Array.isArray(data.files) ? data.files : []).filter(x => x && isImage(x.mime)).length;
      acc.prompt(ms, String(data.text || ''), images); break;
    }
    case 'assistant': {
      const model = data.model || {};
      acc.tokens(model.id, model.providerID, ms, data.tokens);
      const done = +(data.time && data.time.completed) || 0; if (done > ms) acc.time(done);
      acc.error(ms, data.error);
      if (!acc.in(ms)) break;
      const content = [...(Array.isArray(data.content) ? data.content : []), ...parts];
      for (const c of content) {
        if (!c || typeof c !== 'object') continue;
        if (c.type === 'tool') acc.tool(`${row.id}:${c.id}`, c.name, (c.state && c.state.input && typeof c.state.input === 'object') ? c.state.input : null);
        else if (c.type === 'text') acc.phrases(c.text);
      }
      break;
    }
    case 'compaction': if (acc.in(ms) && data.status !== 'failed') acc.compactions++; acc.time(ms); break;
    case 'idle': if (acc.in(ms) && data.outcome === 'interrupted') acc.interrupts++; break;
    case 'skill': if (acc.in(ms) && data.name) inc(acc.f.skills, String(data.name)); break;
    default: break;
  }
}

const json = s => (typeof s === 'string' ? parse(s) : s && typeof s === 'object' ? s : undefined);

function readV2(acc, db) {
  const { start, end } = acc.w;
  const sess = new Map();
  for (const r of rows(db, 'select id, parent_id, directory, version, summary_additions, summary_deletions, time_created, time_updated from session_v2')) sess.set(r.id, r);
  const t = tables(db);
  const partsOf = new Map();
  if (t.has('session_part')) {
    for (const p of rows(db, "select message_id, data from session_part where type = 'tool' and time_created >= ? and time_created < ?", start, end)) {
      const d = json(p.data); if (!d) continue;
      const a = partsOf.get(p.message_id) || []; a.push(d); partsOf.set(p.message_id, a);
    }
  }
  let cur = null;
  const order = 'select id, session_id, type, time_created, data from session_message where time_created >= ? and time_created < ? order by session_id, seq';
  for (const r of rows(db, order, start, end)) {
    if (r.session_id !== cur) {
      cur = r.session_id; const s = sess.get(cur);
      if (!s || !acc.session({ id: s.id, parent: s.parent_id, dir: s.directory, version: s.version, created: s.time_created, updated: s.time_updated, additions: s.summary_additions, deletions: s.summary_deletions })) { cur = '\0skip:' + cur; }
      sess.delete(r.session_id);
    }
    if (cur.startsWith('\0skip:')) continue;
    const d = json(r.data); if (!d) continue;
    v2Message(acc, r, d, partsOf.get(r.id) || []);
  }
  // sessions with no message this year still count for version / subagents / lines
  for (const [, s] of sess) acc.session({ id: s.id, parent: s.parent_id, dir: s.directory, version: s.version, created: s.time_created, updated: s.time_updated, additions: s.summary_additions, deletions: s.summary_deletions });
}

function readV1Tables(acc, db) {
  const { start } = acc.w;
  const list = [...rows(db, 'select id, parent_id, directory, version, summary_additions, summary_deletions, time_created, time_updated from session')];
  for (const s of list) {
    if (!acc.session({ id: s.id, parent: s.parent_id, dir: s.directory, version: s.version, created: s.time_created, updated: s.time_updated, additions: s.summary_additions, deletions: s.summary_deletions })) continue;
    if (+s.time_updated < start) continue;
    const parts = new Map();
    for (const p of rows(db, 'select id, message_id, data from part where session_id = ?', s.id)) {
      const d = json(p.data); if (!d) continue; d.id = p.id;
      const a = parts.get(p.message_id) || []; a.push(d); parts.set(p.message_id, a);
    }
    for (const m of rows(db, 'select id, time_created, data from message where session_id = ? order by time_created', s.id)) {
      const d = json(m.data); if (!d) continue; d.id = m.id; d.time = d.time || { created: m.time_created };
      v1Message(acc, d, (parts.get(m.id) || []).sort((a, b) => String(a.id).localeCompare(String(b.id))));
    }
  }
}

async function readJSONStorage(acc, storage) {
  const sdir = path.join(storage, 'session');
  let projects = []; try { projects = await fsp.readdir(sdir); } catch { return 0; }
  let n = 0;
  for (const pid of projects) {
    let files = []; try { files = (await fsp.readdir(path.join(sdir, pid))).filter(x => x.endsWith('.json')); } catch { continue; }
    for (const fn of files) {
      const s = await readJSON(path.join(sdir, pid, fn)); if (!s || !s.id) continue;
      const tm = s.time || {}; const sum = s.summary || {};
      if (!acc.session({ id: s.id, parent: s.parentID, dir: s.directory, version: s.version, created: tm.created, updated: tm.updated, additions: sum.additions, deletions: sum.deletions })) continue;
      n++;
      if ((+tm.updated || +tm.created || 0) < acc.w.start) continue;
      const mdir = path.join(storage, 'message', s.id);
      let mfiles = []; try { mfiles = (await fsp.readdir(mdir)).filter(x => x.endsWith('.json')).sort(); } catch {}
      for (const mf of mfiles) {
        const m = await readJSON(path.join(mdir, mf)); if (!m || !m.role) continue;
        const pdir = path.join(storage, 'part', m.id || mf.slice(0, -5));
        let pfiles = []; try { pfiles = (await fsp.readdir(pdir)).filter(x => x.endsWith('.json')).sort(); } catch {}
        const parts = [];
        for (const pf of pfiles) { const p = await readJSON(path.join(pdir, pf)); if (p) parts.push(p); }
        v1Message(acc, m, parts);
      }
    }
  }
  return n;
}

export async function read(env, opts = {}) {
  const w = windowOf(env, opts); const progress = opts.onProgress || (() => {});
  const acc = new Acc(w); const f = acc.f;
  f.coverage.notes.push(BETA);
  const dirs = dataDirs(env);
  const dbs = []; for (const d of dirs) dbs.push(...await dbFiles(d));
  if (dbs.length && !(await sqlite())) f.coverage.notes.push(`${NEEDS_NODE} OpenCode's database (opencode.db)`);
  else {
    for (const file of dbs) {
      progress(`OpenCode: ${path.basename(file)}`);
      const db = await openRO(file);
      if (!db) { f.coverage.notes.push(`could not open ${path.basename(file)}`); continue; }
      try {
        const t = tables(db);
        if (t.has('session_v2') && t.has('session_message')) { readV2(acc, db); f.coverage.sources.push(path.basename(file) + ' (session_v2)'); }
        if (t.has('session') && t.has('message') && t.has('part')) { readV1Tables(acc, db); f.coverage.sources.push(path.basename(file) + ' (session/message/part)'); }
      } finally { close(db); }
    }
  }
  for (const d of dirs) {
    const storage = path.join(d, 'storage');
    if (await isDir(path.join(storage, 'session'))) {
      progress('OpenCode: storage/*.json');
      const n = await readJSONStorage(acc, storage);
      if (n) f.coverage.sources.push('storage/{session,message,part}/*.json');
    }
  }
  acc.finish();
  const local = await localProviders(env);
  for (const m of Object.values(f.models)) if (m.provider && local(m.provider)) m.local = true;
  f.theme = await readTheme(env);
  f.coverage.notes.push('tokens as OpenCode recorded them (output includes reasoning); lines = session diff summaries');
  return finishCoverage(f);
}

/** provider id -> served on this machine? (config baseURL on localhost, or a known local runtime name) */
async function localProviders(env) {
  const byUrl = {};
  for (const dir of configDirs(env)) for (const fn of ['opencode.jsonc', 'opencode.json', 'config.json']) {
    const cfg = parseJSONC(await readText(path.join(dir, fn)));
    for (const [name, p] of Object.entries((cfg && cfg.provider) || {})) if (!(name in byUrl)) byUrl[name] = String((p && p.options && (p.options.baseURL || p.options.baseUrl)) || '');
  }
  const LOCAL_URL = /^https?:\/\/(localhost|127\.|0\.0\.0\.0|\[::1\]|192\.168\.|10\.|host\.docker\.internal)/i;
  const LOCAL_NAME = /^(ollama|lmstudio|lm-studio|llama\.?cpp|llamacpp|vllm|mlx|local)/i;
  return prov => (byUrl[prov] ? LOCAL_URL.test(byUrl[prov]) : LOCAL_NAME.test(prov));
}

// ------------------------------------------------------------------ theme
const BUILTIN = new Set(['system', 'opencode', 'opencode-classic', 'aura', 'ayu', 'carbonfox', 'catppuccin', 'catppuccin-frappe', 'catppuccin-macchiato',
  'cobalt2', 'cursor', 'dracula', 'everforest', 'flexoki', 'github', 'gruvbox', 'kanagawa', 'lucent-orng', 'material', 'matrix', 'mercury', 'monokai',
  'nightowl', 'nord', 'one-dark', 'orng', 'osaka-jade', 'palenight', 'rosepine', 'solarized', 'synthwave84', 'tokyonight', 'vercel', 'vesper', 'zenburn']);

export async function readTheme(env) {
  let name = null, mode = 'dark';
  for (const dir of configDirs(env)) {
    for (const fn of ['tui.jsonc', 'tui.json', 'opencode.jsonc', 'opencode.json', 'config.json']) {
      const cfg = parseJSONC(await readText(path.join(dir, fn))); const t = cfg && cfg.theme;
      if (typeof t === 'string' && t) { name = t; break; }
      if (t && typeof t === 'object' && typeof t.name === 'string') { name = t.name; if (t.mode === 'light') mode = 'light'; break; }
    }
    if (name) break;
  }
  if (!name) for (const dir of stateDirs(env)) {
    const kv = await readJSON(path.join(dir, 'kv.json'));
    if (kv && typeof kv.theme === 'string') { name = kv.theme; if (kv.theme_mode === 'light') mode = 'light'; break; }
  }
  if (!name) return null;
  let file = null;
  for (const dir of configDirs(env)) { file = await readJSON(path.join(dir, 'themes', name + '.json')); if (file) break; }
  if (!file) return { name, builtin: BUILTIN.has(name), colors: null };
  const defs = file.defs || {}; const th = file.theme || {};
  const resolve = (v, depth = 0) => {
    if (depth > 8 || v == null) return null;
    if (typeof v === 'object') return resolve(v[mode] ?? v.dark ?? v.light, depth + 1);
    if (typeof v !== 'string') return null;
    if (/^#[0-9a-f]{3,8}$/i.test(v)) return v.toLowerCase();
    if (v in defs) return resolve(defs[v], depth + 1);
    if (v in th) return resolve(th[v], depth + 1);
    return null;
  };
  const pick = (...ks) => { for (const k of ks) { const c = resolve(th[k]); if (c) return c; } return null; };
  const colors = {
    background: pick('background'), foreground: pick('text'), primary: pick('primary'), accent: pick('accent', 'primary'),
    surface: pick('backgroundPanel', 'backgroundElement'), success: pick('success'),
  };
  for (const [k, src] of [['secondary', 'secondary'], ['muted', 'textMuted'], ['surfaceAlt', 'backgroundElement'], ['error', 'error'], ['warning', 'warning']]) { const c = pick(src); if (c) colors[k] = c; }
  return { name, builtin: false, colors: Object.values(colors).some(Boolean) ? colors : null };
}
