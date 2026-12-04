// Read-only SQLite for readers, on Node's built-in node:sqlite (Node ≥ 22.5). No dependencies.
// On older Node (or Bun/Deno without it) sqlite() resolves to null and readers report it in coverage notes.
let mod; // undefined = not tried, null = unavailable

/** node:sqlite's DatabaseSync, or null; the ExperimentalWarning some Node versions print is kept off stderr */
export async function sqlite() {
  if (mod !== undefined) return mod;
  const orig = process.emitWarning;
  process.emitWarning = function (w, ...a) {
    if (/sqlite/i.test(String((w && w.message) || w))) return;
    return orig.call(this, w, ...a);
  };
  try { mod = (await import('node:sqlite')).DatabaseSync || null; } catch { mod = null; } finally { process.emitWarning = orig; }
  return mod;
}

export const NEEDS_NODE = 'needs Node 22.5+ to read';

/** open a database read-only in place (WAL readers never block the app writing it); null if it can't be opened */
export async function openRO(file) {
  const DB = await sqlite(); if (!DB) return null;
  try { const db = new DB(file, { readOnly: true }); db.prepare('select 1').get(); return db; } catch { return null; }
}

/** rows of a query, streamed when this Node can (StatementSync.iterate), else all at once */
export function* rows(db, sql, ...params) {
  let st; try { st = db.prepare(sql); } catch { return; }
  if (typeof st.iterate === 'function') { try { yield* st.iterate(...params); } catch {} return; }
  let all = []; try { all = st.all(...params); } catch {}
  yield* all;
}

export function tables(db) {
  const out = new Set();
  for (const r of rows(db, "select name from sqlite_master where type = 'table'")) out.add(r.name);
  return out;
}

export function close(db) { try { db && db.close(); } catch {} }


/** tests only: pretend node:sqlite is missing (true) or reset detection (false) */
export function _simulateNoSqlite(on) { mod = on ? null : undefined; }
