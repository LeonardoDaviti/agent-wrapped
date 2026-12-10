// Claude Code reader: ~/.claude/history.jsonl (prompts), stats-cache.json (daily aggregates before transcripts),
// projects/**/*.jsonl transcripts incl. subagents/ (tokens, tools, sessions, markers).
import path from 'node:path';
import {
  eachLine, parse, readJSON, isDir, exists, walk, localDate, localMonth, utcDate, toMs, windowOf, inWin, basename,
  maxConcurrent, peakThreads, gitUndoKinds, emptyUndos, phraseCounts, emptyAssistant, addPhrases, hash, inc, tokBucket,
  emptyFacts, day, countPromptTime, finishCoverage, longestSession, mostResumed,
} from './_util.mjs';
import { PromptStats } from './_prompts.mjs';
import { mapFiles } from './_pool.mjs';

export const id = 'claude-code';
export const label = 'Claude Code';

const BUILTIN_THEMES = new Set(['dark', 'light', 'dark-daltonized', 'light-daltonized', 'dark-ansi', 'light-ansi', 'auto']);
// per-field de-dup factors measured on one machine; used only when no overlap exists to measure them locally
const DEFAULT_FACTOR = { input: 0.52, output: 0.45, cacheRead: 0.52, cacheWrite: 0.54 };
const F = ['input', 'output', 'cacheRead', 'cacheWrite'];

const root = env => path.join(env.home, '.claude');

export async function detect(env) {
  const r = root(env); const roots = [];
  for (const p of ['history.jsonl', 'stats-cache.json', 'projects']) if (await exists(path.join(r, p))) roots.push(path.join(r, p));
  return { found: roots.length > 0, roots };
}

// ------------------------------------------------------------------ one transcript file (runs in a worker)

const RE_TS = /"timestamp":"([^"]+)"/;
const RE_SID = /"sessionId":"([^"]+)"/;

// names of skills installed for Claude Code: ~/.claude/skills/NAME and any plugins/.../skills/NAME
async function installedSkills(base) {
  const out = new Set(), fsp = (await import('node:fs/promises')).default;
  const add = async (dir, depth = 0) => {
    let ents; try { ents = await fsp.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const e of ents) if (e.isDirectory() || e.isSymbolicLink()) {
      const p = path.join(dir, e.name); out.add(e.name);
      if (depth < 2) { try { await fsp.access(path.join(p, 'SKILL.md')); } catch { await add(p, depth + 1); } } // category folder
    }
  };
  await add(path.join(base, 'skills'));
  const walkSkills = async (dir, depth) => {
    if (depth > 6) return; let ents; try { ents = await fsp.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const e of ents) if (e.isDirectory()) { const p = path.join(dir, e.name); if (e.name === 'skills') await add(p); else await walkSkills(p, depth + 1); }
  };
  await walkSkills(path.join(base, 'plugins'), 0);
  return out;
}

export async function scanFile(file, ctx) {
  const side = /[\\/]subagents[\\/]/.test(file);
  const r = {
    side, bad: 0, msgs: {}, rawUtc: {}, rawToolsUtc: {}, tools: {}, prompts: [], sess: {}, phr: [], patches: [],
    intr: [], compact: [], apimsg: [], kids: [], version: null, versionTs: 0, minTs: Infinity, th: [],
  };
  const win = ms => ms >= ctx.start && ms < ctx.end;
  const sessT = (sid, ms, cwd) => { if (!sid) return; const s = r.sess[sid] ||= { t: [], cwd: null }; s.t.push(ms); if (cwd && !s.cwd) s.cwd = cwd; };
  await eachLine(file, line => {
    const isA = line.includes('"type":"assistant"');
    const isU = !isA && line.includes('"type":"user"');
    if (isA) {
      const o = parse(line); if (!o) { r.bad++; return; }
      if (o.type !== 'assistant') return;
      const ms = toMs(o.timestamp); if (!win(ms)) return;
      if (ms < r.minTs) r.minTs = ms;
      r.th.push(ms); // this file = one agent thread (a session, or one subagent under subagents/): for "agents at once"
      if (!side && !o.isSidechain) sessT(o.sessionId, ms, o.cwd);
      if (o.version && ms >= r.versionTs) { r.version = o.version; r.versionTs = ms; }
      const m = o.message || {};
      if (o.isApiErrorMessage) { r.apimsg.push([o.uuid, ms, o.error || null]); return; }
      const model = m.model; const mid = m.id || o.uuid; const ud = (o.timestamp || '').slice(0, 10);
      if (model && model !== '<synthetic>') {
        const u = m.usage || {};
        const v = [u.input_tokens || 0, u.output_tokens || 0, u.cache_read_input_tokens || 0, u.cache_creation_input_tokens || 0];
        const ru = (r.rawUtc[ud] ||= {})[model] ||= [0, 0, 0, 0];
        for (let i = 0; i < 4; i++) ru[i] += v[i];
        if (!(mid in r.msgs)) r.msgs[mid] = [ms, model, ...v];
      }
      const content = Array.isArray(m.content) ? m.content : [];
      for (const c of content) {
        if (!c || typeof c !== 'object') continue;
        if (c.type === 'tool_use') {
          r.rawToolsUtc[ud] = (r.rawToolsUtc[ud] || 0) + 1;
          if (c.id in r.tools) continue;
          const name = c.name || '?'; const inp = c.input || {}; let extra = null;
          if (name === 'Skill') extra = String(inp.skill || inp.command || '?');
          else if (name === 'Bash') extra = gitUndoKinds(String(inp.command || ''));
          r.tools[c.id || hash(line)] = [name, extra, ms];
        } else if (c.type === 'text' && model !== '<synthetic>') {
          const pc = phraseCounts(c.text);
          if (pc) r.phr.push([hash(String(mid) + c.text), pc]);
        }
      }
      return;
    }
    if (isU) {
      const hasTUR = line.includes('"toolUseResult"');
      const wantPatch = hasTUR && line.includes('"structuredPatch"');
      const wantIntr = line.includes('Request interrupted by user');
      if (hasTUR && !wantPatch && !wantIntr) { // cheap path: only time + session for activity
        if (side || line.includes('"isSidechain":true')) return;
        const t = RE_TS.exec(line); const s = RE_SID.exec(line); if (!t || !s) return;
        const ms = Date.parse(t[1]); if (win(ms)) sessT(s[1], ms, null);
        return;
      }
      const o = parse(line); if (!o) { r.bad++; return; }
      if (o.type !== 'user') return;
      const ms = toMs(o.timestamp); if (!win(ms)) return;
      if (!side && !o.isSidechain) sessT(o.sessionId, ms, o.cwd);
      const m = o.message || {}; const ct = m.content;
      const blocks = Array.isArray(ct) ? ct.filter(x => x && typeof x === 'object') : [];
      const tur = o.toolUseResult;
      if (tur && typeof tur === 'object' && 'structuredPatch' in tur) {
        let tid = null; for (const b of blocks) if (b.type === 'tool_result') tid = b.tool_use_id;
        let add = 0, rem = 0;
        if (tur.type === 'create' && !(tur.structuredPatch && tur.structuredPatch.length)) add = String(tur.content || '').split(/\r?\n/).filter((x, i, a) => i < a.length - 1 || x).length;
        else for (const h of tur.structuredPatch || []) for (const ln of (h && h.lines) || []) { if (ln[0] === '+') add++; else if (ln[0] === '-') rem++; }
        r.patches.push([tid || o.uuid, add, rem]);
        return;
      }
      const texts = typeof ct === 'string' ? [ct] : blocks.filter(b => b.type === 'text').map(b => b.text || '');
      if (!side) for (const t of texts) if (t.startsWith('[Request interrupted by user')) r.intr.push(o.uuid);
      if (side || o.isSidechain || o.isMeta || o.isCompactSummary || 'toolUseResult' in o) return;
      if (blocks.some(b => b.type === 'tool_result')) return;
      const txt = texts.join('') || (blocks.some(b => b.type === 'image') ? 'img' : '');
      const kind = o.origin && o.origin.kind; let ok = false;
      if (kind === 'human' || o.promptSource === 'typed' || o.promptSource === 'queued') ok = true;
      else if (kind == null && o.promptSource == null && txt) ok = !txt.startsWith('<') || txt.startsWith('<command-name>');
      if (ok) { r.prompts.push([o.uuid, ms]); if (o.parentUuid) r.kids.push([o.parentUuid, o.uuid]); }
      return;
    }
    if (!side && line.includes('"compact_boundary"') && line.includes('"type":"system"')) {
      const o = parse(line); if (!o) { r.bad++; return; }
      if (o.subtype === 'compact_boundary' && win(toMs(o.timestamp))) r.compact.push(o.uuid);
    }
  });
  return r;
}

// ------------------------------------------------------------------ main read

export async function read(env, opts = {}) {
  const w = windowOf(env, opts); const progress = opts.onProgress || (() => {});
  const base = root(env); const f = emptyFacts(id, label);
  const ps = new PromptStats();

  // ---- history.jsonl: every prompt typed in the REPL
  const histFile = path.join(base, 'history.jsonl');
  const hist = { n: 0, days: new Set() }; const bySession = new Map(); const concEv = []; const threads = [];
  if (await exists(histFile)) {
    f.coverage.sources.push('history.jsonl');
    await eachLine(histFile, line => {
      const o = parse(line); if (!o) return;
      const ms = toMs(o.timestamp); if (!inWin(w, ms)) return;
      const text = String(o.display || '');
      const images = (text.match(/\[Image #\d+\]/g) || []).length;
      ps.add(text, { images });
      countPromptTime(f, ms); hist.n++;
      const proj = basename(o.project); if (proj) inc(f.projects, proj);
      if (o.sessionId) {
        const s = bySession.get(o.sessionId) || { days: new Set(), project: proj }; s.days.add(localDate(ms)); bySession.set(o.sessionId, s);
        concEv.push([ms, o.sessionId]);
      }
    });
  }

  // ---- transcripts
  const proj = path.join(base, 'projects');
  const files = (await isDir(proj)) ? await walk(proj, n => n.endsWith('.jsonl')) : [];
  let firstTs = Infinity; // earliest transcript line in the window: older transcripts were pruned
  const seenMsg = new Map();          // mid -> [ms, model, i, o, cr, cw]
  const rawUtc = {}; const rawToolsUtc = {};
  const seenTool = new Set(); const seenPhr = new Set(); const seenPatch = new Set(); const seenIntr = new Set();
  const seenCompact = new Set(); const seenApi = new Set(); const kids = new Map();
  const sessions = new Map(); const txPromptIds = new Set(); const txPromptDays = new Set();
  const assistant = emptyAssistant(); const undos = emptyUndos(); const lines = { added: 0, removed: 0 };
  let interrupts = 0, compactions = 0, rlHits = 0, subagents = 0, bad = 0, sideFiles = 0, version = null, versionTs = 0;
  const rlDays = new Set(); const toolTimes = [];
  if (files.length) {
    f.coverage.sources.push('projects/*.jsonl');
    progress(`Claude Code: ${files.length} transcript files`);
    await mapFiles(import.meta.url, 'scanFile', files, { start: w.start, end: w.end }, r => {
      bad += r.bad; if (r.side) sideFiles++; if (r.minTs < firstTs) firstTs = r.minTs;
      if (r.version && r.versionTs >= versionTs) { version = r.version; versionTs = r.versionTs; }
      for (const ud in r.rawUtc) { const d = rawUtc[ud] ||= {}; for (const m in r.rawUtc[ud]) { const a = d[m] ||= [0, 0, 0, 0]; const b = r.rawUtc[ud][m]; for (let i = 0; i < 4; i++) a[i] += b[i]; } }
      for (const ud in r.rawToolsUtc) rawToolsUtc[ud] = (rawToolsUtc[ud] || 0) + r.rawToolsUtc[ud];
      for (const mid in r.msgs) if (!seenMsg.has(mid)) seenMsg.set(mid, r.msgs[mid]);
      for (const tid in r.tools) {
        if (seenTool.has(tid)) continue; seenTool.add(tid);
        const [name, extra, tms] = r.tools[tid]; inc(f.tools, name); toolTimes.push(tms);
        if (name === 'Skill') inc(f.skills, extra);
        else if (name === 'Bash' && extra) for (const k of extra) undos[k]++;
        else if (name === 'Agent' || name === 'Task') subagents++;
        if (name.startsWith('mcp__')) inc(f.mcp, name.split('__')[1] || '?');
      }
      for (const [k, c] of r.phr) { if (seenPhr.has(k)) continue; seenPhr.add(k); addPhrases(assistant, c); }
      for (const [k, a, b] of r.patches) { if (seenPatch.has(k)) continue; seenPatch.add(k); lines.added += a; lines.removed += b; }
      for (const u of r.intr) { if (seenIntr.has(u)) continue; seenIntr.add(u); interrupts++; }
      for (const u of r.compact) { if (seenCompact.has(u)) continue; seenCompact.add(u); compactions++; }
      for (const [u, ms, err] of r.apimsg) { if (seenApi.has(u)) continue; seenApi.add(u); if (err === 'rate_limit') { rlHits++; rlDays.add(localDate(ms)); } }
      for (const [u, ms] of r.prompts) { if (txPromptIds.has(u)) continue; txPromptIds.add(u); txPromptDays.add(localDate(ms)); }
      for (const [p, u] of r.kids) { const s = kids.get(p) || new Set(); s.add(u); kids.set(p, s); }
      if (r.th.length) threads.push(r.th);
      for (const sid in r.sess) {
        const s = sessions.get(sid) || { t: [], project: null }; const x = r.sess[sid];
        for (const t of x.t) s.t.push(t); if (!s.project && x.cwd) s.project = basename(x.cwd); sessions.set(sid, s);
      }
    }, { onProgress: m => progress('Claude Code transcripts: ' + m) });
  }
  f.version = version;

  const oldestTx = firstTs < Infinity ? localDate(firstTs) : null;

  // ---- stats-cache.json: daily aggregates for the time before transcripts are complete
  const sc = await readJSON(path.join(base, 'stats-cache.json'));
  const yr = String(w.year); const endDay = localDate(w.end - 1);
  const scDays = {};
  if (sc && Array.isArray(sc.dailyActivity)) {
    f.coverage.sources.push('stats-cache.json');
    for (const x of sc.dailyActivity) if (x && String(x.date).startsWith(yr) && x.date <= endDay) scDays[x.date] = x;
  }
  const lastSc = sc && sc.lastComputedDate ? sc.lastComputedDate : null;

  // cutover: earliest UTC day from which every stats-cache day up to lastComputedDate has at least as many
  // transcript tool_use lines as stats-cache counted (-1%). Before it, transcripts are partial (pruned).
  let cut;
  if (!lastSc || !Object.keys(scDays).length) cut = '0000-00-00';
  else if (!files.length) cut = nextDay(lastSc);
  else {
    const ov = Object.keys(scDays).filter(d => oldestTx && d >= oldestTx && d <= lastSc).sort();
    cut = nextDay(lastSc);
    for (let i = ov.length - 1; i >= 0; i--) {
      const ds = ov[i]; const sct = scDays[ds].toolCallCount || 0;
      if ((rawToolsUtc[ds] || 0) >= sct - Math.max(2, 0.01 * sct)) cut = ds; else break;
    }
  }

  // de-dup factors on the complete overlap [cut, lastSc]: stats-cache counts tokens per line like the raw sums
  const rawOv = {}; const rawOvSum = [0, 0, 0, 0]; const dedOvSum = [0, 0, 0, 0];
  for (const ud in rawUtc) if (ud >= cut && lastSc && ud <= lastSc) for (const m in rawUtc[ud]) {
    const a = rawOv[m] ||= [0, 0, 0, 0]; for (let i = 0; i < 4; i++) a[i] += rawUtc[ud][m][i];
  }
  // Forked subagents copy the parent's lines (same ids, old timestamps), so raw transcript sums on the overlap grow
  // with every fork created after stats-cache was computed. Scale each model's raw overlap to what stats-cache itself
  // counted on those days (dailyModelTokens), which makes the factor independent of later copies.
  const scOv = {};
  if (sc && lastSc) for (const x of sc.dailyModelTokens || []) if (x && x.date >= cut && x.date <= lastSc) for (const m in x.tokensByModel || {}) inc(scOv, m, x.tokensByModel[m] || 0);
  for (const m in rawOv) {
    const a = rawOv[m]; const s = a[0] + a[1] + a[2] + a[3];
    if (scOv[m] && s > scOv[m]) for (let i = 0; i < 4; i++) a[i] *= scOv[m] / s;
    for (let i = 0; i < 4; i++) rawOvSum[i] += a[i];
  }
  for (const [, v] of seenMsg) { const ud = utcDate(v[0]); if (ud >= cut && lastSc && ud <= lastSc) for (let i = 0; i < 4; i++) dedOvSum[i] += v[2 + i]; }
  const measured = rawOvSum.some(x => x > 0);
  const factor = {}; F.forEach((k, i) => { factor[k] = rawOvSum[i] ? dedOvSum[i] / rawOvSum[i] : DEFAULT_FACTOR[k]; });
  const fAll = rawOvSum.reduce((a, b) => a + b, 0) ? dedOvSum.reduce((a, b) => a + b, 0) / rawOvSum.reduce((a, b) => a + b, 0) : 0.52;

  // ---- tokens after cutover: de-duplicated transcripts
  for (const [, [ms, model, i, o, cr, cw]] of seenMsg) {
    if (utcDate(ms) < cut) continue;
    const b = f.models[model] ||= tokBucket();
    b.input += i; b.output += o; b.cacheRead += cr; b.cacheWrite += cw; inc(b.byMonth, localMonth(ms), i + o + cr + cw);
    day(f, localDate(ms)).tokens += i + o + cr + cw;
  }

  // ---- tokens before cutover: stats-cache aggregates × de-dup factor (estimate)
  if (sc && cut > '0000') {
    const dmt = (sc.dailyModelTokens || []).filter(x => x && String(x.date).startsWith(yr) && x.date < cut);
    const firstDaily = (sc.dailyModelTokens || []).reduce((a, x) => (!a || x.date < a ? x.date : a), null);
    const datedPre = {}; const dayShape = {};
    for (const x of dmt) for (const m in x.tokensByModel || {}) {
      const v = x.tokensByModel[m] || 0; datedPre[m] = (datedPre[m] || 0) + v; inc(dayShape[m] ||= {}, x.date, v);
    }
    const firstSession = sc.firstSessionDate ? localDate(Date.parse(sc.firstSessionDate)) : null;
    const usageIsThisYear = !!firstSession && firstSession >= localDate(w.start);
    // days before dailyModelTokens starts have only message counts: the undated remainder is spread by them
    const act = {}; let actSum = 0;
    for (const ds in scDays) if (ds < cut && (!firstDaily || ds < firstDaily)) { act[ds] = scDays[ds].messageCount || 0; actSum += act[ds]; }
    for (const m in sc.modelUsage || {}) {
      const u = sc.modelUsage[m] || {};
      const raw = [u.inputTokens || 0, u.outputTokens || 0, u.cacheReadInputTokens || 0, u.cacheCreationInputTokens || 0];
      const rawTot = raw.reduce((a, b) => a + b, 0); if (!rawTot) continue;
      const ov = rawOv[m] || [0, 0, 0, 0];
      const pre = usageIsThisYear
        ? raw.map((v, i) => Math.max(0, v - ov[i]))                 // all-time aggregate (this year only) minus the overlap
        : raw.map(v => (datedPre[m] || 0) * v / rawTot);            // older usage exists too: dated days of this year only
      const est = F.map((k, i) => Math.round(pre[i] * factor[k]));
      const tot = est.reduce((a, b) => a + b, 0); if (!tot) continue;
      const b = f.models[m] ||= tokBucket();
      F.forEach((k, i) => { b[k] += est[i]; }); b.estimated = true;
      const shape = { ...(dayShape[m] || {}) };
      const rest = rawTot - (datedPre[m] || 0) - ov.reduce((a, b) => a + b, 0);
      if (usageIsThisYear && actSum && rest > 0) for (const ds in act) inc(shape, ds, rest * act[ds] / actSum);
      const sSum = Object.values(shape).reduce((a, b) => a + b, 0); if (!sSum) continue;
      for (const ds in shape) { const v = Math.round(tot * shape[ds] / sSum); if (!v) continue; inc(b.byMonth, ds.slice(0, 7), v); day(f, ds).tokens += v; }
    }
    if (Object.keys(scDays).some(d => d < cut)) f.coverage.notes.push(`tokens before ${cut} estimated from stats-cache × measured de-dup factor ${fAll.toFixed(2)}${measured ? '' : ' (default)'}; before ${firstDaily || cut} spread over days by message count`);
  }

  // ---- sessions, days
  let postSessions = 0;
  for (const [, s] of sessions) {
    if (!s.t.length) continue; let mn = Infinity; for (const t of s.t) if (t < mn) mn = t;
    if (utcDate(mn) >= cut) { postSessions++; day(f, localDate(mn)).sessions++; }
    for (const t of s.t) { const ds = localDate(t); if (ds >= cut) day(f, ds); }
  }
  let preSessions = 0;
  for (const ds in scDays) if (ds < cut) {
    const x = scDays[ds]; preSessions += x.sessionCount || 0;
    if (x.messageCount || x.sessionCount) day(f, ds).sessions += x.sessionCount || 0;
    f.toolCalls += x.toolCallCount || 0;
  }
  for (const [, v] of seenMsg) { const ds = localDate(v[0]); if (ds >= cut) day(f, ds); }
  for (const ds of txPromptDays) day(f, ds);
  f.sessions.count = preSessions + postSessions;
  f.sessions.longest = longestSession(sessions);
  f.sessions.mostResumed = mostResumed(bySession);
  f.sessions.maxConcurrent = Math.max(maxConcurrent(concEv) || 0, peakThreads(threads) || 0) || null;

  // ---- the rest
  const pj = ps.toJSON(); f.slash = ps.slash; f.prompts = pj;
  // skills you start yourself (/mattpocock-skills:grilling, /grilling) are slash commands, not Skill tool calls: count them too.
  // A slash command is a skill if it is plugin-namespaced, an installed skill, or a skill the agent also loaded by itself.
  const installed = await installedSkills(base);
  for (const [cmd, n] of Object.entries(f.slash || {})) {
    const name = cmd.replace(/^\//, ''), bare = name.split(':').pop();
    if (name.includes(':') || installed.has(bare) || Object.keys(f.skills).some(k => k.split(':').pop() === bare)) inc(f.skills, name, n);
  }
  for (const t of toolTimes) if (utcDate(t) >= cut) f.toolCalls++; // tool names exist only in transcripts; totals before cut from stats-cache
  f.subagents = files.length ? subagents : null;
  f.interrupts = files.length ? interrupts : null;
  f.compactions = files.length ? compactions : null;
  f.rateLimits = files.length ? { hits: rlHits, days: rlDays.size } : null;
  f.lines = files.length ? lines : null;
  f.gitUndos = files.length ? undos : null;
  let rewinds = 0; for (const [, s] of kids) if (s.size > 1) rewinds += s.size - 1;
  f.rewinds = files.length ? rewinds : null;
  f.assistant = files.length ? assistant : null;
  f.projects = Object.fromEntries(Object.entries(f.projects).sort((a, b) => b[1] - a[1]).slice(0, 20));

  // ---- theme
  const settings = await readJSON(path.join(base, 'settings.json'));
  const tname = (settings && typeof settings.theme === 'string' && settings.theme) || 'dark';
  f.theme = { name: tname, builtin: BUILTIN_THEMES.has(tname), colors: null };

  if (files.length) {
    f.coverage.notes.push(`transcripts on disk since ${oldestTx} (older ones pruned): tool names, lines, interrupts, phrases and other markers cover only that span`);
    if (cut > '0000' && lastSc) f.coverage.notes.push(`complete transcripts from ${cut}; before that, stats-cache daily aggregates`);
  }
  f.coverage.notes.push('prompts from history.jsonl (interactive prompts only; SDK/headless prompts missing)');
  if (bad) f.coverage.notes.push(`${bad} unparseable lines skipped`);
  Object.defineProperty(f, '_debug', { enumerable: false, value: { cut, lastSc, factor, fAll, rawOvSum, dedOvSum, rawToolsUtc, files: files.length, sideFiles, historyPrompts: hist.n, txPrompts: txPromptIds.size } });
  return finishCoverage(f);
}

function nextDay(ds) { const d = new Date(ds + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); }
