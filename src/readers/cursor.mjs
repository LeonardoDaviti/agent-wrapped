// Cursor reader: the IDE's agent/chat ("composer") history and the cursor-agent CLI's chats. Beta: built from public
// write-ups of Cursor's storage (Cursor is closed source and documents none of it), not yet verified on real data.
//
// IDE, User dir: ~/.config/Cursor/User (Linux, $XDG_CONFIG_HOME honoured), ~/Library/Application Support/Cursor/User (macOS),
// %APPDATA%\Cursor\User (Windows). SQLite globalStorage/state.vscdb, table cursorDiskKV(key, value JSON):
//   composerData:<composerId>          { createdAt (ms), modelConfig.modelName, subagentInfo.parentComposerId,
//                                        workspaceIdentifier.uri.fsPath, trackedGitRepos[].repoPath, conversation[] (older, inline) }
//   bubbleId:<composerId>:<bubbleId>   one message: { type: 1 user | 2 assistant, text, createdAt (ISO or ms), timingInfo,
//                                        tokenCount.{inputTokens,outputTokens} (mostly zero since early 2026), modelInfo.modelName,
//                                        toolFormerData.{name,status,params,rawArgs}, images[] }
//   table composerHeaders(composerId, workspaceId, isSubagent, createdAt) in newer versions;
//   workspaceStorage/<id>/workspace.json { folder: "file:///…" } and older workspaceStorage/<id>/state.vscdb
//   ItemTable 'composer.composerData' { allComposers: [{ composerId }] } map chats to folders.
//   Sources: https://github.com/Callum-Ward/cursaves/blob/main/docs/how-cursor-stores-chats.md
//            https://github.com/SupermodularAI/agents-wake/issues/95 (field prevalence on a real 6 GB store)
//            https://github.com/SergeyGalaxyOrsik/codewrapped/pull/6 (packages/parser/src/adapters/cursor.ts)
//            https://github.com/f/agentlytics/blob/master/CONTRIBUTING.md
// ItemTable in the global database holds Cursor's login tokens and is never queried.
//
// CLI (cursor-agent): ${CURSOR_CONFIG_DIR:-~/.cursor}/chats/<md5(cwd)>/<chatId>/store.db (+ meta.json { cwd, createdAtMs }):
//   meta(key, value = hex JSON { agentId, createdAt, lastUsedModel, latestRootBlobId, name, mode }), blobs(id, data):
//   the root blob is protobuf whose repeated field 1 lists 32-byte digests of message blobs, each JSON { role, content } in
//   the Vercel AI SDK shape (text / reasoning / tool-call parts). No per-message time is stored: a user turn's
//   <timestamp>…</timestamp> block is used when present, else the chat's start.
//   Sources: https://vshulcz.github.io/deja-vu/registry/cursor , https://github.com/seanthegeek/doubleagent/issues/235
import path from 'node:path';
import fsp from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import {
  readJSON, readText, exists, localDate, windowOf, basename, maxConcurrent, gitUndoKinds, emptyUndos, phraseCounts,
  emptyAssistant, addPhrases, inc, addTok, emptyFacts, day, countPromptTime, finishCoverage, longestSession, mostResumed,
  realEnv, parseJSONC, parse,
} from './_util.mjs';
import { PromptStats } from './_prompts.mjs';
import { sqlite, openRO, rows, tables, close, NEEDS_NODE } from './_sqlite.mjs';

export const id = 'cursor';
export const label = 'Cursor';
export const BETA = "beta reader (built from Cursor's storage as documented by community tools, not yet verified on real data)";

const uniq = a => [...new Set(a.filter(Boolean))];
function userDirs(env) {
  const h = env.home; const xdg = realEnv(env, 'XDG_CONFIG_HOME'); const app = realEnv(env, 'APPDATA');
  return uniq([
    xdg && path.join(xdg, 'Cursor', 'User'), path.join(h, '.config', 'Cursor', 'User'),
    path.join(h, 'Library', 'Application Support', 'Cursor', 'User'),
    app && path.join(app, 'Cursor', 'User'), path.join(h, 'AppData', 'Roaming', 'Cursor', 'User'),
  ]);
}
function cliDirs(env) {
  const xdg = realEnv(env, 'XDG_CONFIG_HOME');
  return uniq([realEnv(env, 'CURSOR_CONFIG_DIR'), path.join(env.home, '.cursor'), xdg && path.join(xdg, 'cursor'), path.join(env.home, '.config', 'cursor')]);
}

async function cliStores(env) {
  const out = [];
  for (const d of cliDirs(env)) {
    const chats = path.join(d, 'chats');
    let ws = []; try { ws = await fsp.readdir(chats); } catch { continue; }
    for (const w of ws) {
      let ids = []; try { ids = await fsp.readdir(path.join(chats, w)); } catch { continue; }
      for (const c of ids) { const f = path.join(chats, w, c, 'store.db'); if (await exists(f)) out.push(f); }
    }
  }
  return out;
}

export async function detect(env) {
  const roots = [];
  for (const u of userDirs(env)) if (await exists(path.join(u, 'globalStorage', 'state.vscdb'))) roots.push(path.join(u, 'globalStorage', 'state.vscdb'));
  for (const f of await cliStores(env)) roots.push(path.dirname(path.dirname(path.dirname(f)))); // …/chats
  return { found: roots.length > 0, roots: uniq(roots) };
}

const SHELL = /^(run_terminal_cmd|run_terminal_command(_v\d)?|shell|bash|terminal)$/i;
const modelName = m => (m === 'default' ? 'cursor-auto' : m || null); // Cursor saves its "Auto" model as "default"
/** ISO string or epoch ms (Cursor has written both); NaN if unknown */
const when = v => (typeof v === 'number' ? (v > 1e12 ? v : NaN) : typeof v === 'string' ? (/^\d+$/.test(v) ? +v : Date.parse(v)) : NaN);
const firstOk = (...v) => { for (const x of v) { const t = when(x); if (Number.isFinite(t)) return t; } return NaN; };

function uriPath(u) {
  let x; try { x = new URL(u); } catch { return null; }
  if (x.protocol === 'file:') try { return fileURLToPath(x); } catch { /* a POSIX file URL read on Windows */ }
  try { return decodeURIComponent(x.pathname || ''); } catch { return x.pathname || null; }
}

class Acc {
  constructor(w) {
    this.w = w; this.f = emptyFacts(id, label); this.ps = new PromptStats();
    this.sessions = new Map(); this.bySession = new Map(); this.concEv = []; this.undos = emptyUndos(); this.assistant = emptyAssistant();
    this.subs = new Set(); this.tokensSeen = false;
  }
  in(ms) { return ms >= this.w.start && ms < this.w.end; }
  time(sid, proj, ms) { if (!this.in(ms)) return; const s = this.sessions.get(sid) || { t: [], project: proj }; s.t.push(ms); this.sessions.set(sid, s); }
  prompt(sid, proj, ms, text, images) {
    if (!this.in(ms)) return;
    this.ps.add(text, { images }); countPromptTime(this.f, ms); this.concEv.push([ms, sid]); this.time(sid, proj, ms);
    if (proj) inc(this.f.projects, proj);
    const b = this.bySession.get(sid) || { days: new Set(), project: proj }; b.days.add(localDate(ms)); this.bySession.set(sid, b);
  }
  tokens(model, ms, i, o) {
    if (!this.in(ms) || !(i + o)) return;
    this.tokensSeen = true; addTok(this.f.models, model || 'cursor-unknown', ms, i, o, 0, 0); day(this.f, localDate(ms)).tokens += i + o;
  }
  tool(name, cmd) {
    inc(this.f.tools, name);
    if (cmd && SHELL.test(name)) { const u = gitUndoKinds(String(cmd)); if (u) for (const k of u) this.undos[k]++; }
  }
}

// ------------------------------------------------------------------ IDE
const V = "cast(value as text)";
const COMPOSERS = `select substr(key, 14) as id, json_extract(v, '$.createdAt') as created, json_extract(v, '$.modelConfig.modelName') as model,
  json_extract(v, '$.subagentInfo.parentComposerId') as parent, json_extract(v, '$.workspaceIdentifier.uri.fsPath') as folder,
  json_extract(v, '$.trackedGitRepos[0].repoPath') as git, json_array_length(v, '$.conversation') as inline
  from (select key, ${V} as v from cursorDiskKV where key >= 'composerData:' and key < 'composerData;') where json_valid(v)`;
const BUBBLE_COLS = (j) => `json_extract(${j}, '$.type') as type, json_extract(${j}, '$.createdAt') as created, json_extract(${j}, '$.timestamp') as ts,
  json_extract(${j}, '$.timingInfo.clientStartTime') as cst, json_extract(${j}, '$.timingInfo.clientEndTime') as cet,
  json_extract(${j}, '$.tokenCount.inputTokens') as ti, json_extract(${j}, '$.tokenCount.outputTokens') as tout,
  json_extract(${j}, '$.modelInfo.modelName') as model, json_extract(${j}, '$.toolFormerData.name') as tool,
  coalesce(json_extract(${j}, '$.text'), json_extract(${j}, '$.rawText')) as text, json_array_length(${j}, '$.images') as images,
  json_extract(${j}, '$.toolFormerData.params') as params, json_extract(${j}, '$.toolFormerData.rawArgs') as raw`;
const BUBBLES = `select key, ${BUBBLE_COLS('v')} from (select key, ${V} as v from cursorDiskKV where key >= 'bubbleId:' and key < 'bubbleId;') where json_valid(v) order by key`;
const INLINE = `select ${BUBBLE_COLS('j.value')} from cursorDiskKV as k, json_each(cast(k.value as text), '$.conversation') as j
  where k.key = ? and json_valid(cast(k.value as text))`;

function command(b) {
  for (const s of [b.params, b.raw]) { const o = typeof s === 'string' ? parse(s) : s; if (o && typeof o === 'object' && typeof o.command === 'string') return o.command; }
  return null;
}

async function workspaceFolders(userDir) {
  // workspace id → folder name, and composer id → workspace id from older per-workspace lists
  const root = path.join(userDir, 'workspaceStorage'); const folders = new Map(); const chatWs = new Map();
  let ids = []; try { ids = await fsp.readdir(root); } catch { return { folders, chatWs }; }
  for (const ws of ids) {
    const wj = await readJSON(path.join(root, ws, 'workspace.json'));
    const u = wj && (wj.folder || wj.workspace); if (u) folders.set(ws, (basename(uriPath(u) || '') || '').replace(/\.code-workspace$/, '') || null);
    const db = await openRO(path.join(root, ws, 'state.vscdb')); if (!db) continue;
    try {
      for (const r of rows(db, "select cast(value as text) as v from ItemTable where key = 'composer.composerData'")) {
        const o = parse(r.v); for (const c of (o && Array.isArray(o.allComposers) ? o.allComposers : [])) if (c && c.composerId) chatWs.set(c.composerId, ws);
      }
    } finally { close(db); }
  }
  return { folders, chatWs };
}

async function readIDE(acc, file, userDir, seen) {
  const db = await openRO(file); if (!db) { acc.f.coverage.notes.push('could not open Cursor state.vscdb'); return; }
  try {
    const t = tables(db); if (!t.has('cursorDiskKV')) return;
    const comp = new Map(); for (const r of rows(db, COMPOSERS)) comp.set(r.id, r);
    const headers = new Map();
    if (t.has('composerHeaders')) for (const r of rows(db, 'select composerId, workspaceId, isSubagent from composerHeaders')) headers.set(r.composerId, r);
    const { folders, chatWs } = await workspaceFolders(userDir);
    const project = cid => {
      const c = comp.get(cid) || {}; if (c.folder || c.git) return basename(c.folder || c.git);
      const ws = (headers.get(cid) || {}).workspaceId || chatWs.get(cid); return (ws && folders.get(ws)) || null;
    };
    const isSub = cid => !!((comp.get(cid) || {}).parent || (headers.get(cid) || {}).isSubagent);
    let n = 0;
    const handle = (cid, list) => {
      if (seen.has(cid)) return; seen.add(cid);
      const c = comp.get(cid) || {}; const sub = isSub(cid); const proj = project(cid);
      let model = modelName(c.model); const start = when(c.created); let active = false;
      for (const b of list) {
        if (typeof b.type !== 'number') continue; // partial rows (a checkpoint id, a token count alone)
        const ms = firstOk(b.created, b.ts, b.cst, start); if (!Number.isFinite(ms) || !acc.in(ms)) continue;
        active = true;
        if (b.type === 1) {
          model = modelName(b.model) || model;
          if (sub) continue;
          const text = String(b.text || ''); const images = +b.images || 0;
          if (!text.trim() && !images) continue;
          acc.prompt(cid, proj, ms, text, images);
        } else {
          if (!sub) { acc.time(cid, proj, ms); const end = when(b.cet); if (end > ms) acc.time(cid, proj, end); }
          acc.tokens(modelName(b.model) || model, ms, +b.ti || 0, +b.tout || 0);
          if (b.tool) acc.tool(String(b.tool), command(b));
          else if (b.text) addPhrases(acc.assistant, phraseCounts(String(b.text)));
        }
      }
      if (sub && active) acc.subs.add(cid);
      if (active) n++;
    };
    // newer: one row per bubble, keys sorted so a composer's bubbles arrive together
    let cur = null, buf = [];
    for (const r of rows(db, BUBBLES)) {
      const cid = r.key.slice(9, r.key.indexOf(':', 9));
      if (cid !== cur) { if (cur) handle(cur, buf.sort(byTime)); cur = cid; buf = []; }
      buf.push(r);
    }
    if (cur) handle(cur, buf.sort(byTime));
    // older: bubbles inline in composerData.conversation
    for (const [cid, c] of comp) if (c.inline > 0 && !seen.has(cid)) handle(cid, [...rows(db, INLINE, 'composerData:' + cid)]);
    if (n) acc.f.coverage.sources.push('Cursor/User/globalStorage/state.vscdb (composerData, bubbleId)');
  } finally { close(db); }
}
const byTime = (a, b) => (firstOk(a.created, a.ts, a.cst) || 0) - (firstOk(b.created, b.ts, b.cst) || 0);

// ------------------------------------------------------------------ CLI
function varint(buf, i) { let v = 0, m = 1, b; do { b = buf[i++]; v += (b & 127) * m; m *= 128; } while (b & 128 && i < buf.length); return [v, i]; }
/** repeated bytes field 1 of a protobuf message */
function pbField1(buf) {
  const out = []; let i = 0;
  while (i < buf.length) {
    let tag; [tag, i] = varint(buf, i); const f = Math.floor(tag / 8), wt = tag & 7;
    if (wt === 2) { let len; [len, i] = varint(buf, i); if (f === 1) out.push(buf.subarray(i, i + len)); i += len; }
    else if (wt === 0) [, i] = varint(buf, i);
    else if (wt === 1) i += 8; else if (wt === 5) i += 4; else break;
  }
  return out;
}
const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
/** "<timestamp>Sunday, Jul 26, 2026, 1:06 PM (UTC+3)</timestamp>" → epoch ms */
export function turnTime(text) {
  const m = /<timestamp>[^<]*?([A-Za-z]{3})[a-z]*\.? (\d{1,2}), (\d{4}),? (\d{1,2}):(\d{2})\s*(AM|PM)?\s*\(UTC([+-]\d{1,2})?(?::?(\d{2}))?\)/i.exec(text);
  if (!m) return NaN;
  const mo = MONTHS[m[1].toLowerCase()]; if (mo == null) return NaN;
  let h = +m[4] % (m[6] ? 12 : 24); if (m[6] && m[6].toUpperCase() === 'PM') h += 12;
  const off = (+(m[7] || 0)) * 60 + Math.sign(+(m[7] || 0) || 1) * (+(m[8] || 0));
  return Date.UTC(+m[3], mo, +m[2], h, +m[5]) - off * 60e3;
}
const contentText = c => (typeof c === 'string' ? c : Array.isArray(c) ? c.filter(p => p && p.type === 'text').map(p => p.text || '').join(' ') : '');
const userQuery = t => { const q = /<user_query>([\s\S]*?)<\/user_query>/.exec(t); return q ? q[1] : t; };

async function readCLI(acc, file) {
  const db = await openRO(file); if (!db) return false;
  try {
    const t = tables(db); if (!t.has('blobs')) return false;
    const mj = await readJSON(path.join(path.dirname(file), 'meta.json')) || {};
    let meta = {};
    if (t.has('meta')) for (const r of rows(db, 'select value from meta')) {
      const v = String(r.value || ''); const o = /^[0-9a-f]+$/i.test(v) ? parse(Buffer.from(v, 'hex').toString('utf8')) : parse(v);
      if (o && typeof o === 'object') meta = { ...meta, ...o };
    }
    const sid = meta.agentId || path.basename(path.dirname(file));
    const proj = basename(mj.cwd || meta.cwd);
    const start = firstOk(mj.createdAtMs, meta.createdAt, mj.createdAt);
    const blob = idHex => { for (const r of rows(db, 'select data from blobs where id = ?', idHex)) return r.data; return null; };
    const asMsg = data => { if (!data) return null; const s = Buffer.from(data).toString('utf8'); return s[0] === '{' ? parse(s) : null; };
    let msgs = [];
    const root = meta.latestRootBlobId && blob(meta.latestRootBlobId);
    if (root && !asMsg(root)) for (const d of pbField1(Buffer.from(root))) { const m = asMsg(blob(Buffer.from(d).toString('hex'))); if (m) msgs.push(m); }
    if (!msgs.length) for (const r of rows(db, 'select data from blobs')) { const m = asMsg(r.data); if (m && m.role) msgs.push(m); }
    let last = start;
    for (const m of msgs) {
      if (m.role === 'user') {
        const raw = contentText(m.content); const tt = turnTime(raw); if (Number.isFinite(tt)) last = tt;
        const text = userQuery(raw).replace(/<(user_info|timestamp|system_reminder|attached_files)[^>]*>[\s\S]*?<\/\1>/g, ' ').trim();
        if (!text) continue;
        acc.prompt(sid, proj, last, text, Array.isArray(m.content) ? m.content.filter(p => p && p.type === 'image').length : 0);
      } else if (m.role === 'assistant') {
        acc.time(sid, proj, last);
        for (const p of Array.isArray(m.content) ? m.content : []) {
          if (!p || typeof p !== 'object') continue;
          if (p.type === 'tool-call' && p.toolName) acc.tool(String(p.toolName), (p.args || {}).command);
          else if (p.type === 'text') addPhrases(acc.assistant, phraseCounts(p.text));
        }
        for (const tc of Array.isArray(m.tool_calls) ? m.tool_calls : []) if (tc && tc.function && tc.function.name) acc.tool(String(tc.function.name), (parse(tc.function.arguments) || {}).command);
      }
    }
    const end = firstOk(mj.updatedAtMs); if (acc.sessions.has(sid) && Number.isFinite(end)) acc.time(sid, proj, end);
    return msgs.length > 0;
  } finally { close(db); }
}

// ------------------------------------------------------------------ read
export async function read(env, opts = {}) {
  const w = windowOf(env, opts); const progress = opts.onProgress || (() => {});
  const acc = new Acc(w); const f = acc.f;
  f.coverage.notes.push(BETA);
  const ides = []; for (const u of userDirs(env)) { const g = path.join(u, 'globalStorage', 'state.vscdb'); if (await exists(g)) ides.push([g, u]); }
  const clis = await cliStores(env);
  f.theme = await readTheme(env);
  if ((ides.length || clis.length) && !(await sqlite())) {
    f.coverage.notes.push(`${NEEDS_NODE} Cursor's database`);
    f.prompts = null; f.sessions.count = null; f.toolCalls = null;
    return finishCoverage(f);
  }
  const seen = new Set();
  for (const [g, u] of ides) { progress('Cursor: state.vscdb'); await readIDE(acc, g, u, seen); }
  let cliN = 0;
  for (const s of clis) if (await readCLI(acc, s)) cliN++;
  if (cliN) { f.coverage.sources.push('~/.cursor/chats/*/*/store.db'); f.coverage.notes.push('cursor-agent CLI keeps no per-message time: prompts are dated by their <timestamp> block or the chat start'); }

  for (const [, s] of acc.sessions) {
    let mn = Infinity; for (const t of s.t) { if (t < mn) mn = t; day(f, localDate(t)); }
    day(f, localDate(mn)).sessions++; f.sessions.count++;
  }
  f.sessions.longest = longestSession(acc.sessions);
  f.sessions.mostResumed = mostResumed(acc.bySession);
  f.sessions.maxConcurrent = maxConcurrent(acc.concEv);
  f.prompts = acc.ps.toJSON(); f.slash = acc.ps.slash;
  f.subagents = acc.subs.size;
  f.interrupts = null; f.compactions = null; f.rateLimits = null; f.lines = null; f.rewinds = null;
  f.gitUndos = acc.undos; f.assistant = acc.assistant;
  f.projects = Object.fromEntries(Object.entries(f.projects).sort((a, b) => b[1] - a[1]).slice(0, 20));
  if (!acc.tokensSeen && (ides.length || cliN)) f.coverage.notes.push('no token counts: Cursor keeps them locally only on some older chats');
  return finishCoverage(f);
}

// ------------------------------------------------------------------ theme (User/settings.json)
const BUILTIN = /^(cursor|default|visual studio|dark modern|light modern|dark\+|light\+|dark high contrast|light high contrast|abyss|kimbie|monokai|quiet light|red|solarized|tomorrow night blue)/i;

async function readTheme(env) {
  for (const u of userDirs(env)) {
    const s = parseJSONC(await readText(path.join(u, 'settings.json'))); if (!s) continue;
    const name = typeof s['workbench.colorTheme'] === 'string' ? s['workbench.colorTheme'] : null;
    const cc = s['workbench.colorCustomizations'] && typeof s['workbench.colorCustomizations'] === 'object' ? s['workbench.colorCustomizations'] : {};
    const scoped = name && cc[`[${name}]`] && typeof cc[`[${name}]`] === 'object' ? cc[`[${name}]`] : {};
    const all = { ...cc, ...scoped };
    const hex = k => (typeof all[k] === 'string' && /^#[0-9a-f]{3,8}$/i.test(all[k]) ? all[k].toLowerCase() : null);
    const pick = (...ks) => { for (const k of ks) { const c = hex(k); if (c) return c; } return null; };
    const colors = {
      background: pick('editor.background'), foreground: pick('editor.foreground', 'foreground'),
      primary: pick('focusBorder', 'button.background', 'activityBarBadge.background'), accent: pick('activityBarBadge.background', 'textLink.foreground'),
      surface: pick('sideBar.background', 'panel.background'), success: pick('terminal.ansiGreen', 'gitDecoration.addedResourceForeground'),
    };
    const has = Object.values(colors).some(Boolean);
    if (!name && !has) continue;
    const n = name || 'Cursor Dark';
    return { name: n, builtin: BUILTIN.test(n) && !has, colors: has ? colors : null };
  }
  return null;
}
