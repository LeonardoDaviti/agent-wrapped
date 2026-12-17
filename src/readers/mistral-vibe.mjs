// Mistral Vibe reader: ~/.vibe/logs/session/unified/<sessionId>/ (content-addressed chunks/*.json holding the
// session's history entries, journal/*.jsonl with entries not yet checkpointed, generations/*/projection-state.json)
// plus unified/.session-index.json (model, cwd, cumulative token usage per session). ~/.vibe/vibehistory is a capped
// prompt log without timestamps, used only when no session store exists. config.toml: model, theme.
import path from 'node:path';
import fsp from 'node:fs/promises';
import {
  eachLine, parse, readJSON, readText, isDir, exists, localDate, localMonth, toMs, windowOf, basename, maxConcurrent,
  gitUndoKinds, emptyUndos, phraseCounts, emptyAssistant, addPhrases, inc, tokBucket, emptyFacts, day,
  countPromptTime, finishCoverage, longestSession, mostResumed,
} from './_util.mjs';
import { PromptStats } from './_prompts.mjs';
import { mapFiles } from './_pool.mjs';

export const id = 'mistral-vibe';
export const label = 'Mistral Vibe';

const vibeDir = env => path.join(env.home, '.vibe');
const unified = env => path.join(vibeDir(env), 'logs', 'session', 'unified');

export async function detect(env) {
  const roots = [];
  if (await isDir(unified(env))) roots.push(unified(env));
  if (await exists(path.join(vibeDir(env), 'vibehistory'))) roots.push(path.join(vibeDir(env), 'vibehistory'));
  return { found: roots.length > 0, roots };
}

/** one session directory (runs in a worker) */
export async function scanDir(dir, ctx) {
  const r = { id: path.basename(dir), entries: {}, outcomes: {}, usage: null, meta: null };
  const add = e => {
    if (!e || typeof e !== 'object' || !e.id || !e.type || e.id in r.entries) return;
    const ms = toMs(e.createdAt); const x = { type: e.type, ms, end: toMs(e.updatedAt) };
    if (e.type === 'message' && e.role === 'user' && (e.source === 'turn_start' || e.source === 'turn_steer')) {
      const c = Array.isArray(e.content) ? e.content : [];
      x.prompt = c.filter(b => b && b.type === 'text').map(b => b.text || '').join(' ');
      x.images = c.filter(b => b && b.type === 'image').length;
    } else if (e.type === 'message' && e.role === 'assistant') {
      x.phr = phraseCounts((Array.isArray(e.content) ? e.content : []).map(b => (b && b.text) || '').join(' '));
    } else if (e.type === 'effect') {
      const d = e.detail || {}; const st = e.state || {}; const inp = d.input || {};
      x.tool = d.toolName || d.kind || '?'; x.ok = st.status === 'completed';
      if (/bash|shell|process\.start/.test(x.tool)) x.undo = gitUndoKinds(String(inp.command || ''));
      if (x.ok && /write_file$/.test(x.tool)) x.add = String(inp.content || '').split('\n').length;
      if (x.ok && /\.edit$/.test(x.tool)) { x.add = lineCount(inp.new_string); x.rem = lineCount(inp.old_string); }
      if (/^skill\./.test(x.tool)) x.skill = String(inp.name || '?');
    } else if (e.type === 'checkpoint') x.kind = e.kind || null;
    r.entries[e.id] = x;
  };
  let names = [];
  try { names = await fsp.readdir(path.join(dir, 'chunks')); } catch {}
  for (const n of names) {
    if (!n.endsWith('.json')) continue;
    let o; try { o = JSON.parse(await fsp.readFile(path.join(dir, 'chunks', n), 'utf8')); } catch { continue; }
    if (Array.isArray(o)) for (const e of o) add(e);
  }
  let jn = [];
  try { jn = await fsp.readdir(path.join(dir, 'journal')); } catch {}
  for (const n of jn) if (n.endsWith('.jsonl')) await eachLine(path.join(dir, 'journal', n), line => {
    if (!line.includes('append_entry')) return;
    const o = parse(line); const delta = o && o.payload && o.payload.delta;
    if (Array.isArray(delta)) for (const d of delta) if (d && d.op === 'append_entry') add(d.entry);
  });
  const cur = parse((await readText(path.join(dir, 'CURRENT'))) || '');
  if (cur && cur.generation) {
    const ps = await readJSON(path.join(dir, 'generations', cur.generation, 'projection-state.json'));
    if (ps) {
      for (const [k, v] of Object.entries((ps.session_api || {}).turn_outcomes || {})) r.outcomes[k] = (v && v.termination && v.termination.outcome) || null;
      const s = ps.snapshot && ps.snapshot.session; if (s) r.usage = { tokenUsage: s.tokenUsage || null, createdAt: s.createdAt, updatedAt: s.updatedAt };
    }
  }
  const meta = await readJSON(path.join(dir, 'meta.json'));
  if (meta) r.meta = { model: (meta.config || {}).active_model || null, cwd: (meta.environment || {}).working_directory || null, start: meta.start_time || null, parent: meta.parent_session_id || null };
  // subagent sessions (child-*) have no meta.json and aren't in the index; their listing summary names the parent
  const ls = await readJSON(path.join(dir, 'listing-summary.json'));
  const lss = ls && ls.entry && ls.entry.session;
  // a main session's own summary names itself as root: only a different id makes it a child
  if (lss) { const p = [lss.parentSessionId, lss.rootSessionId].find(x => x && x !== r.id); r.parent = p || null; }
  return r;
}
const lineCount = s => (s ? String(s).split('\n').length : 0);

export async function read(env, opts = {}) {
  const w = windowOf(env, opts); const progress = opts.onProgress || (() => {});
  const f = emptyFacts(id, label); const ps = new PromptStats();
  const root = unified(env);
  const index = await readJSON(path.join(root, '.session-index.json'));
  const idx = new Map();
  for (const e of (index && index.entries) || []) if (e && e.session_id) idx.set(e.session_id, e);
  let dirs = [];
  try { dirs = (await fsp.readdir(root, { withFileTypes: true })).filter(d => d.isDirectory() && !d.name.startsWith('.')).map(d => ({ path: path.join(root, d.name), size: 0 })); } catch {}
  if (dirs.length) f.coverage.sources.push('logs/session/unified/*/chunks', '.session-index.json');

  const sessions = new Map(); const bySession = new Map(); const concEv = [];
  const undos = emptyUndos(); const assistant = emptyAssistant(); const lines = { added: 0, removed: 0 };
  const modelOf = new Map(), parentOf = new Map(), pending = [];
  const addUse = (model, inp, cached, out, created) => {
    const b = f.models[model] ||= tokBucket();
    b.input += inp - cached; b.cacheRead += cached; b.output += out; inc(b.byMonth, localMonth(created), inp + out);
    day(f, localDate(created)).tokens += inp + out;
  };
  let interrupts = 0, compactions = 0, rewinds = 0, subagents = 0, roots = 0, benchSkipped = 0;
  progress(`Mistral Vibe: ${dirs.length} sessions`);
  await mapFiles(import.meta.url, 'scanDir', dirs, { start: w.start, end: w.end }, r => {
    const ix = idx.get(r.id); const md = (ix && ix.metadata) || {}; const ss = (ix && ix.session) || {};
    const parent = (r.meta && r.meta.parent) || r.parent || null;
    const isChild = ix ? (ix.identity && ix.identity.depth > 0) : !!parent;
    const model = md.active_model || (r.meta && r.meta.model) || null;
    if (model) modelOf.set(r.id, model);
    if (parent) parentOf.set(r.id, parent);
    const proj = basename(md.cwd || (r.meta && r.meta.cwd));
    // benchmark / batch runs (vibe-bench-*) are not the user's sessions
    if (/bench/i.test(String(r.id)) || /bench/i.test(String(proj || '')) || /bench/i.test(String((r.meta && r.meta.title) || ''))) { benchSkipped++; return; }
    const created = toMs(ss.createdAt ?? (r.usage && r.usage.createdAt) ?? (r.meta && r.meta.start));
    // tokens: cumulative per session (index first, else the latest projection snapshot)
    const tu = ss.tokenUsage || (r.usage && r.usage.tokenUsage);
    if (tu && created >= w.start && created < w.end) {
      const inp = tu.inputTokens || 0, cached = Math.min(inp, tu.cachedInputTokens || 0), out = tu.outputTokens || 0;
      // a subagent runs on its parent's model: resolved after every session is read
      if (model) addUse(model, inp, cached, out, created); else pending.push([parent, inp, cached, out, created]);
    }
    if (isChild) subagents++; else roots++;
    const times = [];
    for (const k in r.entries) {
      const e = r.entries[k]; if (!(e.ms >= w.start && e.ms < w.end)) continue;
      times.push(e.ms); if (e.end > e.ms && e.end < w.end) times.push(e.end);
      if (e.prompt !== undefined && !isChild) {
        ps.add(e.prompt, { images: e.images }); countPromptTime(f, e.ms); concEv.push([e.ms, r.id]);
        if (proj) inc(f.projects, proj);
        const s = bySession.get(r.id) || { days: new Set(), project: proj }; s.days.add(localDate(e.ms)); bySession.set(r.id, s);
      }
      if (e.phr) addPhrases(assistant, e.phr);
      if (e.tool) { inc(f.tools, e.tool); if (e.undo) for (const u of e.undo) undos[u]++; if (e.skill) inc(f.skills, e.skill); lines.added += e.add || 0; lines.removed += e.rem || 0; }
      if (e.kind === 'compaction') compactions++; else if (e.kind === 'rewind') rewinds++;
    }
    for (const k in r.outcomes) if (r.outcomes[k] === 'cancelled') interrupts++;
    if (!isChild && times.length) sessions.set(r.id, { t: times, project: proj });
  }, { onProgress: m => progress('Mistral Vibe: ' + m) });

  // a subagent's model = the nearest ancestor's (subagents can spawn subagents)
  const modelUp = id => { for (let i = 0; id && i < 12; i++, id = parentOf.get(id)) { const m = ((idx.get(id) || {}).metadata || {}).active_model || modelOf.get(id); if (m) return m; } return '?'; };
  for (const [par, inp, cached, out, created] of pending) addUse(modelUp(par), inp, cached, out, created);

  for (const [, s] of sessions) {
    let mn = Infinity; for (const t of s.t) { if (t < mn) mn = t; day(f, localDate(t)); }
    day(f, localDate(mn)).sessions++; f.sessions.count++;
  }
  // no session store: fall back to the capped prompt log (no timestamps, so text stats only)
  const histFile = path.join(vibeDir(env), 'vibehistory');
  if (!dirs.length && await exists(histFile)) {
    f.coverage.sources.push('vibehistory');
    await eachLine(histFile, line => { const s = parse(line); if (typeof s === 'string') ps.add(s); });
    f.coverage.notes.push('prompts from vibehistory only (capped log without dates): no days, hours or sessions');
  }
  if (benchSkipped) f.coverage.notes.push(`${benchSkipped} benchmark/batch sessions skipped`);
  f.sessions.longest = longestSession(sessions);
  f.sessions.mostResumed = mostResumed(bySession);
  f.sessions.maxConcurrent = maxConcurrent(concEv);
  f.prompts = ps.toJSON(); f.slash = ps.slash;
  f.subagents = subagents; f.interrupts = interrupts; f.compactions = compactions; f.rewinds = rewinds;
  f.rateLimits = null; // no rate-limit marker found in the session store
  f.lines = lines; f.gitUndos = undos; f.assistant = assistant;
  f.projects = Object.fromEntries(Object.entries(f.projects).sort((a, b) => b[1] - a[1]).slice(0, 20));

  const ui = await readJSON(path.join(vibeDir(env), 'ui_startup_config.json'));
  if (ui && typeof ui.serverVersion === 'string') f.version = ui.serverVersion;
  const cfg = await readText(path.join(vibeDir(env), 'config.toml'));
  const tm = cfg && /^\s*theme\s*=\s*"([^"]+)"/m.exec(cfg);
  const tname = (tm && tm[1]) || (ui && ui.theme) || null;
  f.theme = tname ? { name: tname, builtin: /^(mistral-|dark$|light$|textual-)/.test(tname), colors: null } : null;
  if (dirs.length) f.coverage.notes.push(`${roots} sessions in the unified store; tokens are per-session totals dated by session start`);
  return finishCoverage(f);
}
