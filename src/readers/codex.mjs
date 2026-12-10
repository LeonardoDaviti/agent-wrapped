// Codex reader: ~/.codex/sessions/**/rollout-*.jsonl and ~/.codex/archived_sessions/*.jsonl.
// Sessions, prompts and projects come from top-level threads; tokens, tools and markers from every thread.
import path from 'node:path';
import {
  eachLine, parse, readText, isDir, walk, localDate, localMonth, toMs, windowOf, basename, maxConcurrent,
  gitUndoKinds, emptyUndos, phraseCounts, emptyAssistant, addPhrases, hash, inc, tokBucket, emptyFacts, day,
  countPromptTime, finishCoverage, longestSession, mostResumed, ZSTD, peakThreads,
} from './_util.mjs';
import { PromptStats } from './_prompts.mjs';
import { mapFiles } from './_pool.mjs';

export const id = 'codex';
export const label = 'Codex';

const dirs = env => [path.join(env.home, '.codex', 'sessions'), path.join(env.home, '.codex', 'archived_sessions')];

export async function detect(env) {
  const roots = []; for (const d of dirs(env)) if (await isDir(d)) roots.push(d);
  return { found: roots.length > 0, roots };
}

const PATCH = /\*\*\* Begin Patch([\s\S]*?)\*\*\* End Patch/g;

const RE_SKILL_READ = /(?:cat|sed -n \S+|head(?: -n ?\d+)?|nl -ba|less|bat)\s+["']?[^"'\s]*?skills\/([A-Za-z0-9_.:\/-]+?)\/SKILL\.md/g;

export async function scanFile(file, ctx) {
  const r = {
    meta: null, ts: [], skills: [], prompts: [], tools: [], tok: {}, days: {}, final: 0, aborted: [], patches: [], undo: [],
    phr: [], compacted: [], rl: [], version: null, models: {},
  };
  const win = ms => ms >= ctx.start && ms < ctx.end;
  let model = null, prev = null, sawKinds = false; const um = [];
  await eachLine(file, line => {
    const o = parse(line); if (!o) return;
    const t = o.type; const p = o.payload || {};
    if (t === 'session_meta') { // forked/subagent rollouts embed copies of the parent's meta: the first one is authoritative
      if (!r.meta) r.meta = { id: p.id, start: toMs(p.timestamp || o.timestamp), cwd: p.cwd || null, sub: !!(p.source && typeof p.source === 'object' && 'subagent' in p.source), parent: p.source?.subagent?.thread_spawn?.parent_thread_id || null, version: p.cli_version || null, provider: p.model_provider || null };
      return;
    }
    const ms = toMs(o.timestamp); if (!win(ms)) return;
    r.ts.push(ms);
    if (t === 'turn_context') { model = p.model || model; return; }
    if (t === 'compacted') { r.compacted.push(o.timestamp); return; }
    if (t === 'response_item') {
      const pt = p.type;
      if (pt === 'function_call' || pt === 'custom_tool_call' || pt === 'local_shell_call' || pt === 'web_search_call') {
        const cid = p.call_id || p.id || hash(line);
        let inp = p.input ?? p.arguments ?? ''; if (typeof inp !== 'string') inp = JSON.stringify(inp);
        r.tools.push([cid, p.name || pt]);
        // Codex uses a skill by reading its SKILL.md (cat / sed / head …), often from inside an exec code block
        if (inp.includes('SKILL.md')) { const sk = new Set(); for (const m of inp.matchAll(RE_SKILL_READ)) sk.add(m[1].split('/').pop()); if (sk.size) r.skills.push([cid, [...sk]]); }
        const u = gitUndoKinds(inp.includes('\\"') ? inp.replace(/\\"/g, '"') : inp); if (u) r.undo.push([cid, u]);
        if (inp.includes('Begin Patch')) {
          let add = 0, rem = 0;
          for (const m of inp.matchAll(PATCH)) {
            let blk = m[1]; if (!blk.includes('\n')) blk = blk.replace(/\\n/g, '\n');
            for (const ln of blk.split('\n')) { if (ln.startsWith('***') || ln.startsWith('@@')) continue; if (ln[0] === '+') add++; else if (ln[0] === '-') rem++; }
          }
          r.patches.push([cid, add, rem]);
        }
      } else if (pt === 'message' && p.role === 'user') {
        const kinds = (p.internal_chat_message_metadata_passthrough || {}).content_item_kinds || [];
        if (kinds.length) sawKinds = true;
        if (kinds.includes('user.text')) {
          const c = Array.isArray(p.content) ? p.content : [];
          r.prompts.push([ms, c.filter(x => x && x.type === 'input_text').map(x => x.text || '').join(' '), c.filter(x => x && x.type === 'input_image').length]);
        }
      } else if (pt === 'message' && p.role === 'assistant') {
        inc(r.models, model || '?');
        const txt = (Array.isArray(p.content) ? p.content : []).map(x => (x && x.text) || '').join(' ');
        const pc = phraseCounts(txt); if (pc) r.phr.push([p.id || hash(o.timestamp + txt), pc]);
      }
      return;
    }
    if (t === 'event_msg') {
      const et = p.type;
      if (et === 'user_message') um.push([ms, String(p.message || ''), (p.images || []).length || 0]);
      else if (et === 'turn_aborted') r.aborted.push(p.turn_id || hash(line));
      else if (et === 'token_count') {
        const rl = p.rate_limits || {};
        for (const k of ['primary', 'secondary']) { const x = rl[k] || {}; if ((x.used_percent || 0) >= 100) r.rl.push([`${k}:${x.window_minutes}:${x.resets_at}`, ms]); }
        const tu = p.info && p.info.total_token_usage; if (!tu) return;
        const cur = [tu.input_tokens || 0, tu.cached_input_tokens || 0, tu.output_tokens || 0];
        const d = prev ? cur.map((c, i) => Math.max(0, c - prev[i])) : cur; prev = cur;
        const m = model || '?'; const b = r.tok[m] ||= { input: 0, cached: 0, output: 0, byMonth: {} };
        b.input += d[0] - Math.min(d[0], d[1]); b.cached += Math.min(d[0], d[1]); b.output += d[2];
        inc(b.byMonth, localMonth(ms), d[0] + d[2]);
        inc(r.days, localDate(ms), d[0] + d[2]);
        r.final = cur[0] + cur[2];
      }
    }
  });
  if (!sawKinds && !r.prompts.length) r.prompts = um; // older builds: event_msg/user_message
  if (r.meta && !(r.meta.sub)) { /* keep text */ } else r.prompts = r.prompts.map(([ms]) => [ms, '', 0]);
  return r;
}

export async function read(env, opts = {}) {
  const w = windowOf(env, opts); const progress = opts.onProgress || (() => {});
  const f = emptyFacts(id, label); const ps = new PromptStats();
  let files = [];
  for (const d of dirs(env)) if (await isDir(d)) { files = files.concat(await walk(d, n => n.endsWith('.jsonl') || n.endsWith('.jsonl.zst'))); f.coverage.sources.push(path.relative(path.join(env.home, '.codex'), d) + '/'); }
  const seen = new Set(); const sessions = new Map(); const bySession = new Map(); const concEv = []; const threads = new Map(); const parents = new Map(); const skillUses = [];
  const undos = emptyUndos(); const assistant = emptyAssistant(); const lines = { added: 0, removed: 0 };
  const rlKeys = new Set(); const rlDays = new Set();
  let top = 0, sub = 0, interrupts = 0, compactions = 0, subagents = 0, version = null, noMeta = 0;
  const zst = files.filter(x => x.path.endsWith('.zst')).length;
  if (zst && !ZSTD) { files = files.filter(x => !x.path.endsWith('.zst')); f.coverage.notes.push(`${zst} compressed sessions skipped (need Node 22.15+)`); }
  progress(`Codex: ${files.length} rollout files`);
  await mapFiles(import.meta.url, 'scanFile', files, { start: w.start, end: w.end }, r => {
    const m = r.meta; if (!m) { noMeta++; return; }
    if (m.version && (!version || cmpVer(m.version, version) > 0)) version = m.version;
    const isTop = !m.sub; if (isTop) top++; else sub++;
    for (const [cid, name] of r.tools) { if (seen.has('u' + cid)) continue; seen.add('u' + cid); inc(f.tools, name); if (name === 'spawn_agent') subagents++; }
    if (m.parent) parents.set(m.id, m.parent);
    for (const [cid, names] of r.skills) { if (seen.has('s' + cid)) continue; seen.add('s' + cid); skillUses.push([m.id, names]); }
    for (const [cid, u] of r.undo) { if (seen.has('g' + cid)) continue; seen.add('g' + cid); for (const k of u) undos[k]++; }
    for (const [cid, a, b] of r.patches) { if (seen.has('p' + cid)) continue; seen.add('p' + cid); lines.added += a; lines.removed += b; }
    for (const [k, c] of r.phr) { if (seen.has('t' + k)) continue; seen.add('t' + k); addPhrases(assistant, c); }
    for (const [k, ms] of r.rl) { if (rlKeys.has(k)) continue; rlKeys.add(k); rlDays.add(localDate(ms)); }
    for (const mo in r.tok) {
      const s = r.tok[mo]; const b = f.models[mo] ||= tokBucket(); if (m.provider && !b.provider) b.provider = m.provider;
      b.input += s.input; b.cacheRead += s.cached; b.output += s.output;
      for (const mon in s.byMonth) inc(b.byMonth, mon, s.byMonth[mon]);
    }
    for (const ds in r.days) day(f, ds).tokens += r.days[ds];
    // every thread (top + subagent) counts toward "agents at once"; forks carry copies of older events, so only from its own start
    if (r.ts.length) { const th = threads.get(m.id) || []; for (const t of r.ts) if (!(m.start > t + 1000)) th.push(t); threads.set(m.id, th); }
    if (!isTop) return;
    for (const t of r.aborted) { if (seen.has('a' + t)) continue; seen.add('a' + t); interrupts++; }
    for (const t of r.compacted) { if (seen.has('c' + t)) continue; seen.add('c' + t); compactions++; }
    if (r.ts.length) {
      const s = sessions.get(m.id) || { t: [], project: basename(m.cwd) }; for (const t of r.ts) s.t.push(t); sessions.set(m.id, s);
    }
    for (const [ms, text, images] of r.prompts) {
      ps.add(text, { images }); countPromptTime(f, ms); concEv.push([ms, m.id]);
      const proj = basename(m.cwd); if (proj) inc(f.projects, proj);
      const s = bySession.get(m.id) || { days: new Set(), project: proj }; s.days.add(localDate(ms)); bySession.set(m.id, s);
    }
  }, { onProgress: m => progress('Codex: ' + m) });

  // skills: once per (conversation you started, skill); subagent threads fold into their root via parent_thread_id
  const rootOf = id => { let x = id; for (let i = 0; i < 20 && parents.has(x); i++) x = parents.get(x); return x; };
  const counted = new Set();
  for (const [tid, names] of skillUses) for (const n of names) { const k = rootOf(tid) + '|' + n; if (!counted.has(k)) { counted.add(k); inc(f.skills, n); } }
  for (const [, s] of sessions) {
    if (!s.t.length) continue; let mn = Infinity; for (const t of s.t) { if (t < mn) mn = t; day(f, localDate(t)); }
    day(f, localDate(mn)).sessions++; f.sessions.count++;
  }
  f.sessions.longest = longestSession(sessions);
  f.sessions.mostResumed = mostResumed(bySession);
  f.sessions.maxConcurrent = Math.max(maxConcurrent(concEv) || 0, peakThreads(threads.values()) || 0) || null;
  f.prompts = ps.toJSON(); f.slash = ps.slash;
  f.version = version;
  f.subagents = subagents; f.interrupts = interrupts; f.compactions = compactions;
  f.rateLimits = { hits: rlKeys.size, days: rlDays.size };
  f.lines = lines; f.gitUndos = undos; f.assistant = assistant; f.rewinds = null;
  f.projects = Object.fromEntries(Object.entries(f.projects).sort((a, b) => b[1] - a[1]).slice(0, 20));
  const cfg = await readText(path.join(env.home, '.codex', 'config.toml'));
  const tm = cfg && /^\s*theme\s*=\s*"([^"]+)"/m.exec(cfg);
  f.theme = tm ? { name: tm[1], builtin: true, colors: null } : null;
  if (files.length) f.coverage.notes.push(`${top} top-level threads (sessions, prompts) and ${sub} subagent threads (tokens, tools)`);
  f.coverage.notes.push('lines = apply_patch bodies proposed in tool calls (success not checked)');
  if (noMeta) f.coverage.notes.push(`${noMeta} rollout files without session_meta skipped`);
  Object.defineProperty(f, '_debug', { enumerable: false, value: { files: files.length, top, sub } });
  return finishCoverage(f);
}

function cmpVer(a, b) {
  const pa = String(a).split(/[.-]/), pb = String(b).split(/[.-]/);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] ?? '', y = pb[i] ?? ''; const nx = +x, ny = +y;
    if (!isNaN(nx) && !isNaN(ny) && x !== '' && y !== '') { if (nx !== ny) return nx - ny; } else if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}
