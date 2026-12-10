// OpenClaw reader (beta): OpenClaw runs on Pi's agent core and writes the same session JSONL,
// one folder per agent: $OPENCLAW_STATE_DIR (default ~/.openclaw)/agents/<agentId>/sessions/<sessionId>.jsonl.
// Deleted sessions (*.jsonl.deleted.<ts>) are skipped. Newer builds also keep a per-agent SQLite store; until its
// schema is published we read the JSONL transcripts, which OpenClaw keeps as the archive.
import path from 'node:path';
import fsp from 'node:fs/promises';
import { isDir } from './_util.mjs';
import { read as readPi } from './pi.mjs';

export const id = 'openclaw';
export const label = 'OpenClaw';

const stateDir = env => (env.env || process.env).OPENCLAW_STATE_DIR || path.join(env.home, '.openclaw');
async function dirs(env) {
  const agents = path.join(stateDir(env), 'agents'); let names = [];
  try { names = await fsp.readdir(agents); } catch { return []; }
  return names.map(n => path.join(agents, n, 'sessions'));
}

export async function detect(env) {
  const roots = []; for (const d of await dirs(env)) if (await isDir(d)) roots.push(d);
  return { found: roots.length > 0, roots };
}

export async function read(env, opts = {}) {
  const f = await readPi(env, opts, { id, label, dirs, source: 'agents/*/sessions/*.jsonl' });
  f.coverage.notes.push('beta reader: OpenClaw session transcripts (same format as Pi)');
  return f;
}
