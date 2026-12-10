// Pi reader: ~/.pi/agent/sessions/<cwd-slug>/<ts>_<uuid>.jsonl (one file = one session, entries form a tree).
// Theme: ~/.pi/agent/settings.json `theme` + ~/.pi/agent/themes/<name>.json (vars resolved to hex).
import path from 'node:path';
import {
  eachLine, parse, readJSON, isDir, walk, localDate, toMs, windowOf, basename, maxConcurrent, gitUndoKinds,
  emptyUndos, phraseCounts, emptyAssistant, addPhrases, inc, addTok, emptyFacts, day, countPromptTime,
  finishCoverage, longestSession, mostResumed,
} from './_util.mjs';
import { PromptStats } from './_prompts.mjs';
import { mapFiles } from './_pool.mjs';

export const id = 'pi';
export const label = 'Pi';

const agentDir = env => path.join(env.home, '.pi', 'agent');
const BUILTIN = new Set(['dark', 'light']);
const SUBAGENT_TOOLS = /^(subagent|subagents|spawn_agent|task|agent)$/i;

export async function detect(env) {
  const d = path.join(agentDir(env), 'sessions');
  return (await isDir(d)) ? { found: true, roots: [d] } : { found: false, roots: [] };
}

export async function scanFile(file, ctx) {
  const r = { sid: null, cwd: null, t: [], prompts: [], models: [], tools: [], aborted: 0, errors: [], compactions: 0,
    added: 0, removed: 0, undo: [], phr: [], kids: [] };
  const win = ms => ms >= ctx.start && ms < ctx.end;
  const writes = new Map();
  await eachLine(file, line => {
    const o = parse(line); if (!o) return;
    const t = o.type;
    if (t === 'session') { r.sid = o.id || null; r.cwd = o.cwd || null; return; }
    const ms = toMs(o.timestamp); if (!win(ms)) return;
    if (t === 'compaction') { r.compactions++; return; }
    if (t !== 'message') return;
    const m = o.message || {}; const role = m.role; const ct = m.content;
    r.t.push(ms);
    if (role === 'user') {
      const blocks = Array.isArray(ct) ? ct.filter(x => x && typeof x === 'object') : [];
      if (typeof ct === 'string' || blocks.some(x => x.type === 'text')) {
        const text = typeof ct === 'string' ? ct : blocks.filter(x => x.type === 'text').map(x => x.text || '').join(' ');
        r.prompts.push([ms, text, blocks.filter(x => x.type === 'image').length]);
        if (o.parentId) r.kids.push([o.parentId, o.id]);
      }
    } else if (role === 'assistant') {
      const u = m.usage || {};
      r.models.push([m.model || '?', ms, u.input || 0, u.output || 0, u.cacheRead || 0, u.cacheWrite || 0, m.provider || null]);
      if (m.stopReason === 'aborted') r.aborted++;
      else if (m.stopReason === 'error') {
        const em = String(m.errorMessage || '').toLowerCase();
        if (/429|rate.?limit|too many requests|quota/.test(em)) r.errors.push(ms);
      }
      for (const c of Array.isArray(ct) ? ct : []) {
        if (!c || typeof c !== 'object') continue;
        if (c.type === 'text') { const pc = phraseCounts(c.text); if (pc) r.phr.push(pc); }
        else if (c.type === 'toolCall') {
          r.tools.push(c.name || '?'); const a = c.arguments || {};
          if (c.name === 'bash') { const u = gitUndoKinds(String(a.command || '')); if (u) r.undo.push(u); }
          else if (c.name === 'write') writes.set(c.id, String(a.content || '').split('\n').length);
        }
      }
    } else if (role === 'toolResult' && !m.isError) {
      if (m.toolName === 'edit') {
        for (const ln of String((m.details || {}).diff || '').split('\n')) { if (ln[0] === '+') r.added++; else if (ln[0] === '-') r.removed++; }
      } else if (m.toolName === 'write' && writes.has(m.toolCallId)) r.added += writes.get(m.toolCallId);
    }
  });
  return r;
}

/** `as` lets harnesses built on Pi's agent core (OpenClaw) reuse this reader: { id, label, dirs(env) → [sessionDirs], source } */
export async function read(env, opts = {}, as = null) {
  const w = windowOf(env, opts); const progress = opts.onProgress || (() => {});
  const ID = as?.id || id, LABEL = as?.label || label;
  const f = emptyFacts(ID, LABEL); const ps = new PromptStats();
  let files = [];
  for (const dir of as ? await as.dirs(env) : [path.join(agentDir(env), 'sessions')]) if (await isDir(dir)) files = files.concat(await walk(dir, n => n.endsWith('.jsonl')));
  if (files.length) f.coverage.sources.push(as?.source || 'agent/sessions/*.jsonl');
  const sessions = new Map(); const bySession = new Map(); const concEv = []; const kids = new Map();
  const undos = emptyUndos(); const assistant = emptyAssistant(); const lines = { added: 0, removed: 0 };
  const rlDays = new Set(); let rlHits = 0, interrupts = 0, compactions = 0, subagents = 0;
  const local = await localProviders(env); const providers = {};
  progress(`${LABEL}: ${files.length} session files`);
  await mapFiles(import.meta.url, 'scanFile', files, { start: w.start, end: w.end }, (r, file) => {
    const sid = r.sid || file.path; const proj = basename(r.cwd);
    if (r.t.length) { const s = sessions.get(sid) || { t: [], project: proj }; for (const t of r.t) s.t.push(t); sessions.set(sid, s); }
    for (const [ms, text, images] of r.prompts) {
      ps.add(text, { images }); countPromptTime(f, ms); concEv.push([ms, sid]);
      if (proj) inc(f.projects, proj);
      const s = bySession.get(sid) || { days: new Set(), project: proj }; s.days.add(localDate(ms)); bySession.set(sid, s);
    }
    for (const [m, ms, i, o, cr, cw, prov] of r.models) { addTok(f.models, m, ms, i, o, cr, cw); day(f, localDate(ms)).tokens += i + o + cr + cw; if (prov && !providers[m]) providers[m] = prov; }
    for (const n of r.tools) { inc(f.tools, n); if (SUBAGENT_TOOLS.test(n)) subagents++; }
    for (const u of r.undo) for (const k of u) undos[k]++;
    for (const c of r.phr) addPhrases(assistant, c);
    for (const ms of r.errors) { rlHits++; rlDays.add(localDate(ms)); }
    for (const [p, c] of r.kids) { const s = kids.get(sid + p) || new Set(); s.add(c); kids.set(sid + p, s); }
    interrupts += r.aborted; compactions += r.compactions; lines.added += r.added; lines.removed += r.removed;
  }, { onProgress: m => progress(LABEL + ': ' + m) });

  for (const m in providers) { f.models[m].provider = providers[m]; if (local(providers[m])) f.models[m].local = true; }
  for (const [, s] of sessions) {
    let mn = Infinity; for (const t of s.t) { if (t < mn) mn = t; day(f, localDate(t)); }
    day(f, localDate(mn)).sessions++; f.sessions.count++;
  }
  f.sessions.longest = longestSession(sessions);
  f.sessions.mostResumed = mostResumed(bySession);
  f.sessions.maxConcurrent = maxConcurrent(concEv);
  f.prompts = ps.toJSON(); f.slash = ps.slash;
  f.subagents = subagents; f.interrupts = interrupts; f.compactions = compactions;
  f.rateLimits = { hits: rlHits, days: rlDays.size };
  f.lines = lines; f.gitUndos = undos; f.assistant = assistant;
  let rewinds = 0; for (const [, s] of kids) if (s.size > 1) rewinds += s.size - 1; f.rewinds = rewinds;
  f.projects = Object.fromEntries(Object.entries(f.projects).sort((a, b) => b[1] - a[1]).slice(0, 20));

  if (!as) {
    const settings = await readJSON(path.join(agentDir(env), 'settings.json'));
    if (settings && typeof settings.lastChangelogVersion === 'string') f.version = settings.lastChangelogVersion;
    f.theme = await readTheme(env, settings);
  }
  f.coverage.notes.push('interrupts = assistant turns stopped with Esc (stopReason aborted)');
  return finishCoverage(f);
}

/** provider name -> served on this machine? (models.json baseUrl on localhost, or a known local runtime name) */
async function localProviders(env) {
  const cfg = await readJSON(path.join(agentDir(env), 'models.json')); const byUrl = {};
  for (const [name, p] of Object.entries((cfg && cfg.providers) || {})) byUrl[name] = String((p && p.baseUrl) || '');
  const LOCAL_URL = /^https?:\/\/(localhost|127\.|0\.0\.0\.0|\[::1\]|192\.168\.|10\.|host\.docker\.internal)/i;
  const LOCAL_NAME = /llama|ollama|lm-?studio|vllm|mlx|local/i;
  return prov => (prov in byUrl ? LOCAL_URL.test(byUrl[prov]) : LOCAL_NAME.test(prov));
}

/** resolve a Pi theme into hex colors */
export async function readTheme(env, settings) {
  const name = (settings && typeof settings.theme === 'string' && settings.theme) || 'dark';
  const file = await readJSON(path.join(agentDir(env), 'themes', name + '.json'));
  if (!file) return { name, builtin: BUILTIN.has(name), colors: null };
  const vars = file.vars || {}; const colors = file.colors || {};
  const resolve = (v, depth = 0) => {
    if (typeof v !== 'string' || depth > 8) return null;
    if (/^#[0-9a-f]{3,8}$/i.test(v)) return v.toLowerCase();
    if (v in vars) return resolve(vars[v], depth + 1);
    if (v in colors) return resolve(colors[v], depth + 1);
    return null;
  };
  const pick = (...keys) => { for (const k of keys) { const c = resolve(colors[k]) || resolve(vars[k]); if (c) return c; } return null; };
  const out = {
    background: pick('background', 'pageBg') || resolve((file.export || {}).pageBg),
    foreground: pick('foreground', 'text'),
    primary: pick('primary', 'accent', 'borderAccent'),
    accent: pick('accent', 'primary'),
    surface: pick('surface', 'selectedBg') || resolve((file.export || {}).cardBg),
    success: pick('success', 'toolDiffAdded'),
  };
  for (const k of ['surfaceAlt', 'muted', 'subtle', 'cream', 'secondary', 'error', 'warning']) { const c = pick(k); if (c) out[k] = c; }
  return { name, builtin: false, colors: out };
}
