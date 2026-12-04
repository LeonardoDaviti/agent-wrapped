// Gemini CLI reader, plus the shared reader for Qwen Code (qwen-code.mjs). Beta: built from the tools' source, not yet
// verified on real data. Read from the public repositories only; no Google service or API is used.
//
// Gemini CLI (github.com/google-gemini/gemini-cli), runtime dir ~/.gemini (or $GEMINI_CLI_HOME/.gemini):
//   tmp/<project>/chats/session-<time>-<id>.jsonl   one session; <project> is a slug (projects.json) or an older sha256 hash
//   tmp/<project>/chats/<parentSessionId>/<id>.jsonl  subagent sessions (kind: 'subagent')
//   tmp/<project>/chats/session-*.json              older whole-file ConversationRecord
//   tmp/<project>/logs.json                          [{ sessionId, messageId, timestamp, type: 'user', message }] prompt log
//   JSONL lines: a metadata record { sessionId, projectHash, startTime, kind }, MessageRecord { id, timestamp, type:
//   'user'|'gemini'|'info'|'error'|'warning', content, displayContent, tokens: { input, output, cached, thoughts, tool, total },
//   model, toolCalls: [{ name, args, status }] } (re-appended with the same id when updated), { $rewindTo }, { $patch }, { $set }.
//   https://github.com/google-gemini/gemini-cli/blob/main/packages/core/src/services/chatRecordingTypes.ts
//   https://github.com/google-gemini/gemini-cli/blob/main/packages/core/src/services/chatRecordingService.ts
//   https://github.com/google-gemini/gemini-cli/blob/main/packages/core/src/config/storage.ts
//   tokens.input is promptTokenCount, which includes tokens.cached (Gemini usage metadata), so input = input − cached.
// Theme: settings.json `ui.theme` (older: top-level `theme`); custom themes in `ui.customThemes` / `customThemes` or ~/.gemini/theme.json.
//   https://github.com/google-gemini/gemini-cli/blob/main/docs/cli/themes.md
//
// Qwen Code (github.com/QwenLM/qwen-code) forked Gemini CLI but now writes its own format, ~/.qwen (or $QWEN_HOME):
//   projects/<sanitized-cwd>/chats/<sessionId>.jsonl, one ChatRecord per line: { uuid, parentUuid, sessionId, timestamp,
//   type: 'user'|'assistant'|'tool_result'|'system', subtype?, provenance?, isSidechain?, agentId?, cwd, version, message:
//   { role, parts }, model, usageMetadata: { promptTokenCount, candidatesTokenCount, cachedContentTokenCount,
//   thoughtsTokenCount, toolUsePromptTokenCount }, systemPayload } (system subtypes: chat_compression, slash_command, rewind…)
//   https://github.com/QwenLM/qwen-code/blob/main/packages/core/src/services/chatRecordingService.ts
//   https://github.com/QwenLM/qwen-code/blob/main/packages/core/src/config/storage.ts
//   Older Qwen Code versions wrote the Gemini layout under ~/.qwen/tmp/, which is read the same way as Gemini CLI.
import path from 'node:path';
import {
  eachLine, parse, readJSON, isDir, walk, localDate, toMs, windowOf, basename, maxConcurrent, gitUndoKinds,
  emptyUndos, phraseCounts, emptyAssistant, addPhrases, inc, addTok, emptyFacts, day, countPromptTime, finishCoverage,
  longestSession, mostResumed, realEnv,
} from './_util.mjs';
import { PromptStats } from './_prompts.mjs';
import { mapFiles } from './_pool.mjs';

const RATE = /\b429\b|rate.?limit|too many requests|quota|resource.?exhausted/i;
const SHELL = /^(run_shell_command|shell|bash)$/i;
const IGNORED = /^(<session_context>|<hook_context>|\?)/; // not prompts (sessionUtils.isIgnoredUserContent); '/' kept as slash

/** text and image count from a Gemini PartListUnion */
function partsText(c) {
  if (typeof c === 'string') return { text: c, images: 0 };
  const arr = Array.isArray(c) ? c : c && typeof c === 'object' ? [c] : [];
  let text = '', images = 0, other = false;
  for (const p of arr) {
    if (typeof p === 'string') { text += (text ? ' ' : '') + p; continue; }
    if (!p || typeof p !== 'object') continue;
    if (typeof p.text === 'string' && !p.thought) text += (text ? ' ' : '') + p.text;
    else if (/^image\//.test(String((p.inlineData || p.fileData || {}).mimeType || ''))) images++;
    else if (p.functionResponse || p.functionCall) other = true;
  }
  return { text, images, other };
}

// ------------------------------------------------------------------ Gemini layout (one file, in a worker)
export async function scanGeminiFile(file, ctx) {
  const win = ms => ms >= ctx.start && ms < ctx.end;
  const msgs = new Map(); let meta = {}; let rewinds = 0;
  const take = m => { if (m && typeof m.id === 'string' && m.type) msgs.set(m.id, m); };
  if (file.endsWith('.json')) {
    const o = await readJSON(file); if (!o || typeof o !== 'object') return null;
    meta = o; for (const m of Array.isArray(o.messages) ? o.messages : []) take(m);
  } else {
    await eachLine(file, line => {
      const o = parse(line); if (!o || typeof o !== 'object') return;
      if (typeof o.$rewindTo === 'string') { rewinds++; return; }
      if (o.$patch) { const p = o.$patch; const ups = [p, ...(Array.isArray(p.updates) ? p.updates : [])];
        for (const u of ups) { const m = u && msgs.get(u.id); if (m && u.content !== undefined) m.content = u.content; } return; }
      if (o.$set && typeof o.$set === 'object') { meta = { ...meta, ...o.$set }; for (const m of Array.isArray(o.$set.messages) ? o.$set.messages : []) take(m); return; }
      if (typeof o.sessionId === 'string' && typeof o.projectHash === 'string') { meta = { ...meta, ...o }; for (const m of Array.isArray(o.messages) ? o.messages : []) take(m); return; }
      take(o); // a message record; a later copy with the same id is the updated one
    });
  }
  const r = { sid: meta.sessionId || path.basename(file).replace(/\.jsonl?$/, ''), sub: meta.kind === 'subagent', t: [], prompts: [], models: [],
    tools: [], undo: [], phr: [], rl: [], rewinds: 0 };
  for (const m of msgs.values()) {
    const ms = toMs(m.timestamp); if (!win(ms)) continue;
    r.t.push(ms);
    if (m.type === 'user') {
      const { text, images, other } = partsText(m.displayContent ?? m.content);
      const t = text.trim();
      if ((!t && !images) || IGNORED.test(t) || (other && !t)) continue;
      r.prompts.push([ms, text, images]);
    } else if (m.type === 'gemini') {
      const k = m.tokens;
      if (k && typeof k === 'object') {
        const cached = +k.cached || 0, inp = Math.max(0, (+k.input || 0) - cached) + (+k.tool || 0);
        r.models.push([m.model || '?', ms, inp, (+k.output || 0) + (+k.thoughts || 0), cached]);
      }
      for (const tc of Array.isArray(m.toolCalls) ? m.toolCalls : []) {
        if (!tc || !tc.name) continue; r.tools.push(String(tc.name));
        if (SHELL.test(tc.name)) { const u = gitUndoKinds(String((tc.args || {}).command || '')); if (u) r.undo.push(u); }
      }
      const pc = phraseCounts(partsText(m.content).text); if (pc) r.phr.push(pc);
    } else if (m.type === 'error') {
      if (RATE.test(partsText(m.content).text)) r.rl.push(ms);
    }
  }
  if (r.t.length) r.rewinds = rewinds;
  return r;
}

// ------------------------------------------------------------------ Qwen Code layout (one file, in a worker)
export async function scanQwenFile(file, ctx) {
  const win = ms => ms >= ctx.start && ms < ctx.end;
  const r = { sid: path.basename(file, '.jsonl'), cwd: null, version: null, vAt: 0, t: [], prompts: [], models: [], tools: [], undo: [], phr: [],
    rl: [], rewinds: 0, compactions: 0, slash: [], agents: [], uuids: [] };
  await eachLine(file, line => {
    const o = parse(line); if (!o || typeof o !== 'object' || !o.type) return;
    const ms = toMs(o.timestamp);
    if (o.version && ms >= r.vAt) { r.version = String(o.version); r.vAt = ms; }
    if (!win(ms)) return;
    if (o.sessionId) r.sid = o.sessionId;
    if (o.forkedFrom) return;                // a /branch copy of a record already counted in its source session
    if (o.uuid) r.uuids.push(o.uuid);       // backstop: any other copy with the same uuid is de-duplicated on the main thread
    const k = o.uuid || null; const side = !!o.isSidechain;
    if (!side && o.cwd && !r.cwd) r.cwd = o.cwd;
    if (!side) r.t.push([k, ms]);
    if (side && o.agentId) r.agents.push(String(o.agentId));
    const parts = (o.message && o.message.parts) || [];
    if (o.type === 'user') {
      if (side || (o.provenance && o.provenance !== 'real_user') || (o.subtype && o.subtype !== 'mid_turn_user_message')) return;
      const pt = partsText(parts); const sp = o.systemPayload || {};
      const text = typeof sp.displayText === 'string' && sp.displayText ? sp.displayText : pt.text;
      const t = text.trim();
      if ((!t && !pt.images) || IGNORED.test(t) || (pt.other && !t) || t.startsWith('/')) return; // slash commands come from system records
      r.prompts.push([k, ms, text, pt.images]);
    } else if (o.type === 'assistant') {
      const u = o.usageMetadata;
      if (u && typeof u === 'object') {
        const cached = +u.cachedContentTokenCount || 0;
        r.models.push([k, o.model || '?', ms, Math.max(0, (+u.promptTokenCount || 0) - cached) + (+u.toolUsePromptTokenCount || 0), (+u.candidatesTokenCount || 0) + (+u.thoughtsTokenCount || 0), cached]);
      }
      for (const p of Array.isArray(parts) ? parts : []) {
        const fc = p && p.functionCall; if (!fc || !fc.name) continue;
        r.tools.push([k, String(fc.name)]);
        if (SHELL.test(fc.name)) { const g = gitUndoKinds(String((fc.args || {}).command || '')); if (g) r.undo.push([k, g]); }
      }
      if (!side) { const pc = phraseCounts(partsText(parts).text); if (pc) r.phr.push([k, pc]); }
    } else if (o.type === 'system') {
      const sp = o.systemPayload || {};
      if (o.subtype === 'chat_compression') r.compactions++;
      else if (o.subtype === 'rewind') r.rewinds++;
      else if (o.subtype === 'slash_command' && sp.phase === 'invocation' && typeof sp.rawCommand === 'string' && !side) r.slash.push([k, ms, sp.rawCommand]);
      else if (o.subtype === 'turn_result' && RATE.test(JSON.stringify(sp.error || ''))) r.rl.push(ms);
    }
  });
  return r;
}

// ------------------------------------------------------------------ reader factory
const BUILTIN = new Set(['ansi', 'atom one', 'ayu', 'default', 'dracula', 'github', 'holiday', 'shades of purple', 'solarized dark', 'tokyo night',
  'ansi light', 'ayu light', 'default light', 'github light', 'google code', 'solarized light', 'xcode', 'no color', 'qwen dark', 'qwen light',
  'github dark colorblind', 'github light colorblind']);

/** cfg: { id, label, tool, dir: '.gemini', homeEnv: 'GEMINI_CLI_HOME', qwen: bool } */
export function makeReader(cfg) {
  const BETA = `beta reader (built from ${cfg.tool}'s source, not yet verified on real data)`;
  const base = env => {
    const h = realEnv(env, cfg.homeEnv);
    return cfg.qwen ? (h || path.join(env.home, cfg.dir)) : path.join(h || env.home, cfg.dir);
  };
  // Qwen Code keeps sessions under $QWEN_RUNTIME_DIR when set, settings under $QWEN_HOME
  const runBase = env => (cfg.qwen && realEnv(env, 'QWEN_RUNTIME_DIR')) || base(env);
  const roots = async env => {
    const b = runBase(env); const out = [];
    if (await isDir(path.join(b, 'tmp'))) out.push(path.join(b, 'tmp'));
    if (cfg.qwen && await isDir(path.join(b, 'projects'))) out.push(path.join(b, 'projects'));
    return out;
  };

  async function detect(env) {
    // tmp/ exists for every install; it is found only when it holds a session or a prompt log
    const out = [];
    for (const r of await roots(env)) {
      const hit = (await walk(r, (n, p) => /\.jsonl?$/.test(n) && (/[\\/]chats[\\/]/.test(p) || n === 'logs.json'))).length > 0;
      if (hit) out.push(r);
    }
    return { found: out.length > 0, roots: out };
  }

  async function read(env, opts = {}) {
    const w = windowOf(env, opts); const progress = opts.onProgress || (() => {});
    const f = emptyFacts(cfg.id, cfg.label); const ps = new PromptStats(); const b = base(env); const rb = runBase(env);
    f.coverage.notes.push(BETA);
    const sessions = new Map(); const bySession = new Map(); const concEv = [];
    const undos = emptyUndos(); const assistant = emptyAssistant(); const rlDays = new Set();
    let rlHits = 0, subagents = 0, rewinds = 0, compactions = null; const agentIds = new Set();
    const projectName = await projectNames(b);
    const promptAt = (sid, proj, ms, text, images) => {
      ps.add(text, { images }); countPromptTime(f, ms); concEv.push([ms, sid]);
      if (proj) inc(f.projects, proj);
      const s = bySession.get(sid) || { days: new Set(), project: proj }; s.days.add(localDate(ms)); bySession.set(sid, s);
    };
    const times = (sid, proj, list) => { if (!list.length) return; const s = sessions.get(sid) || { t: [], project: proj }; for (const t of list) s.t.push(t); sessions.set(sid, s); };
    const tok = (model, ms, i, o, cr) => { addTok(f.models, model, ms, i, o, cr, 0); day(f, localDate(ms)).tokens += i + o + cr; };

    // Gemini layout: tmp/<project>/chats/**
    const tmp = path.join(rb, 'tmp');
    const gfiles = (await isDir(tmp)) ? await walk(tmp, (n, p) => /[\\/]chats[\\/]/.test(p) && (/\.jsonl$/.test(n) || /^session-.*\.json$/.test(n))) : [];
    const seenSid = new Set();
    if (gfiles.length) f.coverage.sources.push('tmp/*/chats/*.jsonl');
    progress(`${cfg.label}: ${gfiles.length} session files`);
    await mapFiles(import.meta.url, 'scanGeminiFile', gfiles, { start: w.start, end: w.end }, (r, file) => {
      const rel = path.relative(tmp, file.path).split(/[\\/]/);
      const proj = projectName(rel[0]); const sub = r.sub || rel.length > 3;
      seenSid.add(r.sid);
      if (sub) { if (r.t.length) subagents++; }
      else {
        times(r.sid, proj, r.t);
        for (const [ms, text, images] of r.prompts) promptAt(r.sid, proj, ms, text, images);
      }
      for (const [m, ms, i, o, cr] of r.models) tok(m, ms, i, o, cr);
      for (const n of r.tools) inc(f.tools, n);
      for (const u of r.undo) for (const k of u) undos[k]++;
      for (const c of r.phr) addPhrases(assistant, c);
      for (const ms of r.rl) { rlHits++; rlDays.add(localDate(ms)); }
      rewinds += r.rewinds;
    }, { onProgress: m => progress(`${cfg.label}: ${m}`) });

    // prompt logs for sessions without a chat file (older versions, or chat recording turned off)
    const logs = (await isDir(tmp)) ? await walk(tmp, n => n === 'logs.json') : [];
    let fromLogs = 0;
    for (const lf of logs) {
      const arr = await readJSON(lf.path); if (!Array.isArray(arr)) continue;
      const proj = projectName(path.relative(tmp, lf.path).split(/[\\/]/)[0]);
      for (const e of arr) {
        if (!e || e.type !== 'user' || seenSid.has(e.sessionId)) continue;
        const ms = toMs(e.timestamp); if (!(ms >= w.start && ms < w.end)) continue;
        const text = String(e.message || ''); if (!text.trim() || IGNORED.test(text.trim())) continue;
        promptAt(e.sessionId || lf.path, proj, ms, text, 0); times(e.sessionId || lf.path, proj, [ms]); fromLogs++;
      }
    }
    if (fromLogs) { f.coverage.sources.push('tmp/*/logs.json'); f.coverage.notes.push(`${fromLogs} prompts from logs.json only (no chat file: prompts and times, no tokens or tools)`); }

    // Qwen Code layout: projects/<cwd>/chats/<sessionId>.jsonl
    if (cfg.qwen) {
      const pdir = path.join(rb, 'projects');
      const qfiles = (await isDir(pdir)) ? await walk(pdir, (n, p) => n.endsWith('.jsonl') && /[\\/]chats[\\/]/.test(p)) : [];
      if (qfiles.length) { f.coverage.sources.push('projects/*/chats/*.jsonl'); compactions = 0; }
      const seen = new Set();
      let vAt = 0;
      await mapFiles(import.meta.url, 'scanQwenFile', qfiles, { start: w.start, end: w.end }, r => {
        if (r.version && r.vAt >= vAt) { f.version = r.version; vAt = r.vAt; }
        const proj = basename(r.cwd);
        // de-dup across forks: only records whose uuid has not been seen count (order: largest file first)
        const novel = new Set(r.uuids.filter(u => !seen.has(u)));
        const isNew = k => !k || novel.has(k);
        times(r.sid, proj, r.t.filter(([k]) => isNew(k)).map(([, ms]) => ms));
        for (const [k, ms, text, images] of r.prompts) if (isNew(k)) promptAt(r.sid, proj, ms, text, images);
        for (const [k, ms, cmd] of r.slash) if (isNew(k)) promptAt(r.sid, proj, ms, cmd, 0);
        for (const [k, m, ms, i, o, cr] of r.models) if (isNew(k)) tok(m, ms, i, o, cr);
        for (const [k, n] of r.tools) if (isNew(k)) inc(f.tools, n);
        for (const [k, u] of r.undo) if (isNew(k)) for (const x of u) undos[x]++;
        for (const [k, c] of r.phr) if (isNew(k)) addPhrases(assistant, c);
        for (const ms of r.rl) { rlHits++; rlDays.add(localDate(ms)); }
        for (const a of r.agents) agentIds.add(a);
        compactions += r.compactions; rewinds += r.rewinds;
        for (const u of novel) seen.add(u);
      }, { onProgress: m => progress(`${cfg.label}: ${m}`) });
      subagents += agentIds.size;
    }

    for (const [, s] of sessions) {
      let mn = Infinity; for (const t of s.t) { if (t < mn) mn = t; day(f, localDate(t)); }
      day(f, localDate(mn)).sessions++; f.sessions.count++;
    }
    f.sessions.longest = longestSession(sessions);
    f.sessions.mostResumed = mostResumed(bySession);
    f.sessions.maxConcurrent = maxConcurrent(concEv);
    f.prompts = ps.toJSON(); f.slash = ps.slash;
    f.subagents = subagents; f.interrupts = null; f.compactions = compactions;
    f.rateLimits = { hits: rlHits, days: rlDays.size };
    f.lines = null; f.gitUndos = undos; f.assistant = assistant; f.rewinds = rewinds;
    f.projects = Object.fromEntries(Object.entries(f.projects).sort((a, b) => b[1] - a[1]).slice(0, 20));
    f.theme = await readTheme(env, b, cfg);
    return finishCoverage(f);
  }

  return { id: cfg.id, label: cfg.label, detect, read };
}

/** tmp/<id> → project folder name: projects.json { projects: { "/abs/path": "slug" } } or tmp/<slug>/.project_root */
async function projectNames(b) {
  const reg = await readJSON(path.join(b, 'projects.json')); const bySlug = new Map();
  for (const [p, slug] of Object.entries((reg && reg.projects) || {})) bySlug.set(slug, basename(p));
  // a slug is the folder's own name (slugified); older sha256(cwd) directory names can't be turned back into a folder
  return id => (bySlug.has(id) ? bySlug.get(id) : /^[0-9a-f]{64}$/.test(id) ? null : id || null);
}

// ------------------------------------------------------------------ theme
async function readTheme(env, b, cfg) {
  const settings = await readJSON(path.join(b, 'settings.json')) || {};
  const ui = settings.ui && typeof settings.ui === 'object' ? settings.ui : {};
  const name = typeof ui.theme === 'string' ? ui.theme : typeof settings.theme === 'string' ? settings.theme : null;
  if (!name) return null;
  let def = null;
  if (/\.json$/i.test(name)) def = await readJSON(name.startsWith('~') ? path.join(env.home, name.slice(1)) : path.isAbsolute(name) ? name : path.join(b, name));
  if (!def) {
    const files = [await readJSON(path.join(b, 'theme.json')), await readJSON(path.join(realEnv(env, 'XDG_CONFIG_HOME') || path.join(env.home, '.config'), cfg.qwen ? 'qwen' : 'gemini', 'theme.json'))];
    for (const src of [...files, ui.customThemes, settings.customThemes]) {
      if (!src || typeof src !== 'object') continue;
      if (src[name] && typeof src[name] === 'object') { def = src[name]; break; }
      if (src.name === name && src.type === 'custom') { def = src; break; }
    }
  }
  if (!def) return { name, builtin: BUILTIN.has(name.toLowerCase()), colors: null };
  const hex = v => (typeof v === 'string' && /^#[0-9a-f]{3,8}$/i.test(v) ? v.toLowerCase() : null);
  const g = (...ks) => { for (const k of ks) { const v = k.split('.').reduce((o, x) => (o && typeof o === 'object' ? o[x] : undefined), def); const c = hex(v); if (c) return c; } return null; };
  const colors = {
    background: g('background.primary', 'Background'), foreground: g('text.primary', 'Foreground'),
    primary: g('text.accent', 'AccentBlue', 'text.link'), accent: g('text.link', 'AccentPurple', 'text.accent'),
    surface: g('background.secondary', 'ui.focus', 'DiffAdded'), success: g('status.success', 'AccentGreen'),
  };
  for (const [k, ...src] of [['secondary', 'text.secondary', 'Gray'], ['muted', 'ui.comment', 'Comment'], ['error', 'status.error', 'AccentRed'], ['warning', 'status.warning', 'AccentYellow']]) { const c = g(...src); if (c) colors[k] = c; }
  return { name, builtin: false, colors: Object.values(colors).some(Boolean) ? colors : null };
}

const gemini = makeReader({ id: 'gemini-cli', label: 'Gemini CLI', tool: 'Gemini CLI', dir: '.gemini', homeEnv: 'GEMINI_CLI_HOME', qwen: false });
export const id = gemini.id;
export const label = gemini.label;
export const detect = gemini.detect;
export const read = gemini.read;
