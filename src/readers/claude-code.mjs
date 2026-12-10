// Claude Code reader: ~/.claude/history.jsonl (prompts), stats-cache.json (daily aggregates before transcripts),
// projects/**/*.jsonl transcripts incl. subagents/ (tokens, tools, sessions, markers).
import path from 'node:path';
import {
  eachLine, parse, readJSON, isDir, exists, walk, localDate, localMonth, utcDate, toMs, windowOf, inWin, basename,
  maxConcurrent, peakThreads, gitUndoKinds, emptyUndos, phraseCounts, emptyAssistant, addPhrases, hash, inc, tokBucket,
  emptyFacts, day, countPromptTime, finishCoverage, longestSession, mostResumed, episodes, skillReadsIn, skillOfPath,
} from './_util.mjs';
import { PromptStats, slashOf } from './_prompts.mjs';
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

// Skills and custom commands installed for Claude Code: ~/.claude/skills/[category/]NAME, ~/.claude/commands/**.md, and
// every plugin under plugins/ (a folder with .claude-plugin/plugin.json owns the skills/ and commands/ below it; the
// installed cache wins over marketplace copies). pack: skill → plugin name; packLabel: plugin name → author name.
async function installedSkills(base) {
  const fsp = (await import('node:fs/promises')).default;
  const skills = new Set(), commands = new Set(), pack = {}, packLabel = {};
  const ls = async dir => { try { return await fsp.readdir(dir, { withFileTypes: true }); } catch { return []; } };
  const addSkills = async (dir, plug, depth = 0) => {
    for (const e of await ls(dir)) if (e.isDirectory() || e.isSymbolicLink()) {
      const p = path.join(dir, e.name);
      if (await exists(path.join(p, 'SKILL.md'))) { skills.add(e.name); if (plug && !(e.name in pack)) pack[e.name] = plug; }
      else if (depth < 2) await addSkills(p, plug, depth + 1); // category folder
    }
  };
  const addCommands = async (dir, depth = 0) => {
    for (const e of await ls(dir)) {
      if (e.isFile() && e.name.endsWith('.md')) commands.add(e.name.slice(0, -3));
      else if (e.isDirectory() && depth < 3) await addCommands(path.join(dir, e.name), depth + 1);
    }
  };
  const walkPlugins = async (dir, plug, depth) => {
    if (depth > 7) return;
    const pj = await readJSON(path.join(dir, '.claude-plugin', 'plugin.json'));
    if (pj && typeof pj.name === 'string' && pj.name) {
      plug = pj.name; const a = pj.author; const who = typeof a === 'string' ? a : a && a.name;
      if (!(plug in packLabel)) packLabel[plug] = (typeof who === 'string' && who.trim()) || plug;
    }
    const ents = (await ls(dir)).filter(e => e.isDirectory() && !/^(\.claude-plugin|\.git|node_modules)$/.test(e.name));
    ents.sort((x, y) => (y.name === 'cache') - (x.name === 'cache')); // installed copies first
    for (const e of ents) {
      const p = path.join(dir, e.name);
      if (e.name === 'skills') await addSkills(p, plug); else if (e.name === 'commands') await addCommands(p); else await walkPlugins(p, plug, depth + 1);
    }
  };
  await addSkills(path.join(base, 'skills'), null);
  await addCommands(path.join(base, 'commands'));
  await walkPlugins(path.join(base, 'plugins'), null, 0);
  return { skills, commands, pack, packLabel };
}

const RE_EP = /"entrypoint":"([^"]+)"/;
const INTR = 'Request interrupted by user';

export async function scanFile(file, ctx) {
  const side = /[\\/]subagents[\\/]/.test(file);
  // a subagent file (subagents/agent-X.jsonl, subagents/workflows/wf_N/agent-X.jsonl) belongs to the session folder above it
  const rootSid = side ? basename(file.split(/[\\/]subagents[\\/]/)[0]) : null;
  const r = {
    side, agent: side ? basename(file).replace(/\.jsonl$/, '') : null, live: false,
    bad: 0, msgs: {}, rawUtc: {}, rawToolsUtc: {}, tools: {}, prompts: [], sess: {}, phr: [], patches: [],
    intr: [], compact: [], apimsg: [], kids: [], version: null, versionTs: 0, minTs: Infinity, th: [], skillUse: [],
  };
  const win = ms => ms >= ctx.start && ms < ctx.end;
  // sessions: timestamps, cwd, and whether a person was there (any line not from the headless Agent SDK, entrypoint sdk-cli)
  const sessT = (sid, ms, cwd, ep) => {
    if (!sid) return; const s = r.sess[sid] ||= { t: [], cwd: null, inter: false };
    s.t.push(ms); if (cwd && !s.cwd) s.cwd = cwd; if (ep !== 'sdk-cli') s.inter = true;
  };
  const skillUse = (sid, sk) => { if (sk) r.skillUse.push([side ? rootSid : sid, sk.name, sk.pack]); };
  await eachLine(file, line => {
    const isA = line.includes('"type":"assistant"');
    const isU = !isA && line.includes('"type":"user"');
    if (isA) {
      const o = parse(line); if (!o) { r.bad++; return; }
      if (o.type !== 'assistant') return;
      const ms = toMs(o.timestamp); if (!win(ms)) return;
      if (ms < r.minTs) r.minTs = ms;
      r.live = true; r.th.push(ms); // this file = one agent thread (a session, or one subagent under subagents/): for "agents at once"
      if (!side && !o.isSidechain) sessT(o.sessionId, ms, o.cwd, o.entrypoint);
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
          else if (name === 'Bash') { const cmd = String(inp.command || ''); extra = gitUndoKinds(cmd); for (const sk of skillReadsIn(cmd)) skillUse(o.sessionId, sk); }
          else if (name === 'Read') skillUse(o.sessionId, skillOfPath(inp.file_path)); // a skill loaded by reading its SKILL.md
          r.tools[c.id || hash(line)] = [name, extra, ms, side ? rootSid : o.sessionId];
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
      const wantIntr = line.includes(INTR);
      if (hasTUR && !wantPatch && !wantIntr) { // cheap path: only time + session for activity
        const t = RE_TS.exec(line); if (!t) return; const ms = Date.parse(t[1]); if (!win(ms)) return;
        r.live = true;
        if (side || line.includes('"isSidechain":true')) return;
        const s = RE_SID.exec(line); const ep = RE_EP.exec(line); if (s) sessT(s[1], ms, null, ep && ep[1]);
        return;
      }
      const o = parse(line); if (!o) { r.bad++; return; }
      if (o.type !== 'user') return;
      const ms = toMs(o.timestamp); if (!win(ms)) return;
      r.live = true;
      if (!side && !o.isSidechain) sessT(o.sessionId, ms, o.cwd, o.entrypoint);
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
      if (!side) {
        let hit = texts.some(t => t.startsWith('[' + INTR));
        // Esc while a tool runs can leave the marker only inside the tool_result
        if (!hit && wantIntr) for (const b of blocks) if (b.type === 'tool_result') {
          const c = b.content; const parts = typeof c === 'string' ? [c] : Array.isArray(c) ? c.map(x => (x && x.text) || '') : [];
          if (parts.some(t => t.trimStart().startsWith('[' + INTR))) hit = true;
        }
        if (hit) r.intr.push(o.uuid);
      }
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
  const inst = await installedSkills(base);
  // skill uses: once per (root conversation, skill). Subagent threads fold into the session that started them.
  const skillSeen = new Set(); const skillPack = {};
  const useSkill = (sid, raw, pack = null) => {
    const name = String(raw || '').replace(/^\//, ''); const bare = name.split(':').pop(); if (!bare) return;
    const p = name.includes(':') ? name.split(':')[0] : pack || inst.pack[bare] || null;
    if (p && !skillPack[bare]) skillPack[bare] = p; else if (!(bare in skillPack)) skillPack[bare] = null;
    const k = sid + '\0' + bare; if (skillSeen.has(k)) return; skillSeen.add(k); inc(f.skills, bare);
  };

  // ---- history.jsonl: every prompt typed in the REPL. Built-in UI commands (/resume, /usage, /model …) are not prompts.
  const histFile = path.join(base, 'history.jsonl');
  const hist = { n: 0, days: new Set() }; const bySession = new Map(); const concEv = []; const threads = [];
  const histCompact = [], histRl = [], maybeBuiltin = [];
  const countPrompt = (text, ms, o, images) => {
    ps.add(text, { images });
    countPromptTime(f, ms); hist.n++;
    const proj = basename(o.project); if (proj) inc(f.projects, proj);
    if (o.sessionId) {
      const s = bySession.get(o.sessionId) || { days: new Set(), project: proj }; s.days.add(localDate(ms)); bySession.set(o.sessionId, s);
      concEv.push([ms, o.sessionId]);
    }
  };
  if (await exists(histFile)) {
    f.coverage.sources.push('history.jsonl');
    await eachLine(histFile, line => {
      const o = parse(line); if (!o) return;
      const ms = toMs(o.timestamp); if (!inWin(w, ms)) return;
      const text = String(o.display || '');
      const images = (text.match(/\[Image #\d+\]/g) || []).length;
      const cmd = slashOf(text);
      if (cmd) {
        const name = cmd.slice(1), bare = name.split(':').pop();
        if (name === 'compact') histCompact.push(ms); else if (name === 'rate-limit-options') histRl.push(ms);
        // a skill you start yourself (/mattpocock-skills:grilling, /grilling): plugin-namespaced or installed
        if (name.includes(':') || inst.skills.has(bare)) useSkill(o.sessionId || 'h' + ms, name);
        else if (!inst.commands.has(name) && !inst.commands.has(bare)) { maybeBuiltin.push([cmd, text, ms, o, images]); return; } // decided after transcripts
      }
      countPrompt(text, ms, o, images);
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
  let interrupts = 0, compactions = 0, bad = 0, sideFiles = 0, agentCalls = 0, version = null, versionTs = 0;
  const rlTs = []; const toolTimes = []; const agentFiles = new Set(); const skillUses = [];
  if (files.length) {
    f.coverage.sources.push('projects/*.jsonl');
    progress(`Claude Code: ${files.length} transcript files`);
    await mapFiles(import.meta.url, 'scanFile', files, { start: w.start, end: w.end }, r => {
      bad += r.bad; if (r.side) { sideFiles++; if (r.live) agentFiles.add(r.agent); } if (r.minTs < firstTs) firstTs = r.minTs;
      if (r.version && r.versionTs >= versionTs) { version = r.version; versionTs = r.versionTs; }
      for (const ud in r.rawUtc) { const d = rawUtc[ud] ||= {}; for (const m in r.rawUtc[ud]) { const a = d[m] ||= [0, 0, 0, 0]; const b = r.rawUtc[ud][m]; for (let i = 0; i < 4; i++) a[i] += b[i]; } }
      for (const ud in r.rawToolsUtc) rawToolsUtc[ud] = (rawToolsUtc[ud] || 0) + r.rawToolsUtc[ud];
      for (const mid in r.msgs) if (!seenMsg.has(mid)) seenMsg.set(mid, r.msgs[mid]);
      for (const tid in r.tools) {
        if (seenTool.has(tid)) continue; seenTool.add(tid);
        const [name, extra, tms, sid] = r.tools[tid]; inc(f.tools, name); toolTimes.push(tms);
        if (name === 'Skill') skillUses.push([sid, extra, null]);
        else if (name === 'Bash' && extra) for (const k of extra) undos[k]++;
        else if (name === 'Agent' || name === 'Task') agentCalls++;
        if (name.startsWith('mcp__')) inc(f.mcp, name.split('__')[1] || '?');
      }
      for (const [k, c] of r.phr) { if (seenPhr.has(k)) continue; seenPhr.add(k); addPhrases(assistant, c); }
      for (const [k, a, b] of r.patches) { if (seenPatch.has(k)) continue; seenPatch.add(k); lines.added += a; lines.removed += b; }
      for (const u of r.intr) { if (seenIntr.has(u)) continue; seenIntr.add(u); interrupts++; }
      for (const u of r.compact) { if (seenCompact.has(u)) continue; seenCompact.add(u); compactions++; }
      for (const [u, ms, err] of r.apimsg) { if (seenApi.has(u)) continue; seenApi.add(u); if (err === 'rate_limit') rlTs.push(ms); }
      for (const x of r.skillUse) skillUses.push(x);
      for (const [u, ms] of r.prompts) { if (txPromptIds.has(u)) continue; txPromptIds.add(u); txPromptDays.add(localDate(ms)); }
      for (const [p, u] of r.kids) { const s = kids.get(p) || new Set(); s.add(u); kids.set(p, s); }
      if (r.th.length) threads.push(r.th);
      for (const sid in r.sess) {
        const s = sessions.get(sid) || { t: [], project: null, inter: false }; const x = r.sess[sid];
        for (const t of x.t) s.t.push(t); if (!s.project && x.cwd) s.project = basename(x.cwd); if (x.inter) s.inter = true; sessions.set(sid, s);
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

  // ---- sessions, days. Headless Agent SDK runs (every line entrypoint sdk-cli) are not sessions: no person typed in
  // them and their prompts are not counted either; their tokens still are.
  let postSessions = 0, headless = 0;
  for (const [sid, s] of sessions) {
    if (!s.t.length) continue;
    if (!s.inter) { headless++; sessions.delete(sid); continue; }
    let mn = Infinity; for (const t of s.t) if (t < mn) mn = t;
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

  // ---- skills: the Skill tool, SKILL.md reads (subagents too), and slash commands that turn out to be skills the agent
  // also loaded by itself (/grilling when grilling is not installed any more); other slash commands are built-ins.
  for (const [sid, name, pack] of skillUses) useSkill(sid, name, pack);
  const known = new Set(Object.keys(f.skills));
  for (const [cmd, text, ms, o, images] of maybeBuiltin) {
    const bare = cmd.slice(1).split(':').pop();
    if (known.has(bare)) { useSkill(o.sessionId || 'h' + ms, cmd); countPrompt(text, ms, o, images); } else ps.addBuiltin(cmd);
  }
  f.skillPacks = skillPack;
  const labels = {}; for (const k of new Set(Object.values(skillPack))) if (k && inst.packLabel[k] && inst.packLabel[k] !== k) labels[k] = inst.packLabel[k];
  if (Object.keys(labels).length) f.packLabels = labels;

  // ---- the rest
  const pj = ps.toJSON(); f.slash = ps.slash; f.prompts = pj;
  for (const t of toolTimes) if (utcDate(t) >= cut) f.toolCalls++; // tool names exist only in transcripts; totals before cut from stats-cache
  // swarm: every subagent thread on disk (Agent/Task calls, Workflow agents under subagents/workflows/, forked skills)
  f.subagents = files.length ? Math.max(agentFiles.size, agentCalls) : null;
  // history.jsonl covers the months before transcripts were pruned: manual /compact and /rate-limit-options from there
  const preTx = ms => ms < firstTs;
  const histCompacts = histCompact.filter(preTx).length;
  f.compactions = files.length || histCompacts ? compactions + histCompacts : null;
  // limits: one hit per episode (retries and parallel subagents within 30 min are one), plus history-only days
  const rlDays = new Set(rlTs.map(localDate));
  const histOnly = histRl.filter(ms => !rlDays.has(localDate(ms)));
  for (const ms of histRl) rlDays.add(localDate(ms));
  const rlHits = episodes(rlTs) + episodes(histOnly);
  f.interrupts = files.length ? interrupts : null;
  f.rateLimits = files.length || histRl.length ? { hits: rlHits, days: rlDays.size } : null;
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
  f.coverage.notes.push('prompts from history.jsonl (interactive prompts only; SDK/headless prompts missing; built-in slash commands not prompts)');
  if (headless) f.coverage.notes.push(`${headless} headless runs (Agent SDK) not counted as sessions; their tokens are`);
  if (bad) f.coverage.notes.push(`${bad} unparseable lines skipped`);
  Object.defineProperty(f, '_debug', { enumerable: false, value: { cut, lastSc, factor, fAll, rawOvSum, dedOvSum, rawToolsUtc, files: files.length, sideFiles, historyPrompts: hist.n, txPrompts: txPromptIds.size } });
  return finishCoverage(f);
}

function nextDay(ds) { const d = new Date(ds + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); }
