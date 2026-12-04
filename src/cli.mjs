#!/usr/bin/env node
// agent-wrapped: detect harnesses → read logs locally → build wrapped.json → render one HTML file → open it.
// Nothing about your usage leaves this machine.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { readers } from './readers/index.mjs';
import { buildWrapped } from './stats/index.mjs';
import { render } from './render.mjs';
import { builtInRoast, roastOk, roastNumbersOk, agentPrompt } from './stats/roast.mjs';
import readline from 'node:readline/promises';

const run = promisify(execFile);
const HELP = `agent-wrapped — your year with AI coding agents, wrapped

usage: npx agent-wrapped [options]

  --year <yyyy>        year to wrap (default: this year)
  --handle <name>      GitHub username shown on the cards (default: detected)
  --skin <name>        wrapped | anthropic | claude-code | codex | opencode | pi | hermes | mistral-vibe | yours
  --out <dir>          where to write the page (default: ${path.join(os.tmpdir(), 'agent-wrapped')})
  --json               build wrapped.json only and print its path (for agents)
  --from <file>        render from an existing wrapped.json instead of reading logs
  --roast "<line>"     use this roast (≤ 12 words, numbers from your wrap)
  --roast-by <name>    who wrote it, e.g. "Claude Code" (shown under the roast)
  --no-roast           no roast slide
  --no-agent           don't offer to let your own agent (claude / codex) write the roast
  --show-projects      show project names (hidden by default)
  --no-git             skip git commits / PRs
  --no-open            don't open the browser
  -h, --help`;

function args(argv) {
  const a = { year: new Date().getFullYear(), out: path.join(os.tmpdir(), 'agent-wrapped'), git: true, open: true, agent: true };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i], v = () => argv[++i];
    if (k === '-h' || k === '--help') a.help = true;
    else if (k === '--year') a.year = +v();
    else if (k === '--handle') a.handle = v();
    else if (k === '--skin') a.skin = v();
    else if (k === '--out') a.out = path.resolve(v());
    else if (k === '--json') a.json = true;
    else if (k === '--from') a.from = path.resolve(v());
    else if (k === '--roast') a.roast = v();
    else if (k === '--no-roast') a.roast = '';
    else if (k === '--roast-by') a.roastBy = v();
    else if (k === '--no-agent') a.agent = false;
    else if (k === '--show-projects') a.showProjects = true;
    else if (k === '--no-git') a.git = false;
    else if (k === '--no-open') a.open = false;
    else { console.error(`unknown option ${k}\n\n${HELP}`); process.exit(2); }
  }
  return a;
}

const log = (...m) => process.stderr.write(m.join(' ') + '\n');

/** GitHub username: gh (if already logged in) → git config github.user → null (the skill then asks) */
async function detectHandle() {
  try { const { stdout } = await run('gh', ['api', 'user', '--jq', '.login'], { timeout: 5000 }); if (stdout.trim()) return stdout.trim(); } catch {}
  try { const { stdout } = await run('git', ['config', '--global', 'github.user'], { timeout: 3000 }); if (stdout.trim()) return stdout.trim(); } catch {}
  return null;
}

function openFile(file) {
  const cmd = process.platform === 'darwin' ? ['open', [file]] : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', file]] : ['xdg-open', [file]];
  try { spawn(cmd[0], cmd[1], { detached: true, stdio: 'ignore' }).unref(); return true; } catch { return false; }
}

let AGENT_LABEL = 'your agent';
/** optional: the user's own agent writes the roast from the totals (asks first; interactive terminals only) */
async function agentRoast(w) {
  if (!process.stdin.isTTY || !process.stderr.isTTY) return null;
  const which = async c => { try { await run(c, ['--version'], { timeout: 4000 }); return true; } catch { return false; } };
  const agent = (await which('claude')) ? ['claude', ['-p']] : (await which('codex')) ? ['codex', ['exec']] : null;
  if (!agent) return null;
  const rl = readline.createInterface({ input: process.stdin, output: process.stderr });
  const ans = (await rl.question(`  Let ${agent[0] === 'claude' ? 'Claude Code' : 'Codex'} write your roast? It sees your totals only, never your prompts. [y/N] `)).trim().toLowerCase();
  rl.close();
  if (ans !== 'y' && ans !== 'yes') return null;
  try {
    const { stdout } = await run(agent[0], [...agent[1], agentPrompt(w)], { timeout: 90000, maxBuffer: 1 << 20 });
    const line = cleanRoast(stdout.split('\n').map(l => l.trim()).filter(Boolean).pop()?.replace(/^["“']|["”']$/g, ''));
    if (roastOk(w, line)) { AGENT_LABEL = agent[0] === 'claude' ? 'Claude Code' : 'Codex'; return line; }
    log('  the agent\'s roast broke the rules (length or numbers), using the built-in one');
  } catch (e) { log(`  ${agent[0]} couldn't write the roast (${e.code || e.message}); using the built-in one`); }
  return null;
}

function cleanRoast(s) {
  const r = String(s || '').replace(/\s+/g, ' ').trim();
  if (!r) return null;
  const words = r.split(' ');
  return words.length > 14 ? words.slice(0, 14).join(' ') + '…' : r;
}

async function main() {
  const a = args(process.argv.slice(2));
  if (a.help) return console.log(HELP);
  const env = { home: os.homedir(), platform: process.platform, now: new Date(), year: a.year };
  let wrapped;

  if (a.from) {
    wrapped = JSON.parse(fs.readFileSync(a.from, 'utf8'));
  } else {
    const t0 = Date.now(), facts = [];
    for (const r of readers) {
      let d;
      try { d = await r.detect(env); } catch (e) { log(`  ${r.label}: skipped (${e.message})`); continue; }
      if (!d?.found) continue;
      log(`  reading ${r.label}…`);
      try { facts.push(await r.read(env, { year: a.year, onProgress: m => log(`    ${m}`) })); }
      catch (e) { log(`  ${r.label}: could not read (${e.message})`); }
    }
    if (!facts.length) { log('No agent history found for', a.year, '(looked for Claude Code, Codex, Pi, Mistral Vibe).'); process.exit(1); }
    let extras = null;
    if (a.git) { try { const { collectExtras } = await import('./stats/git.mjs'); extras = await collectExtras({ home: env.home, year: a.year }); } catch (e) { log(`  git: skipped (${e.message})`); } }
    const handle = a.handle || await detectHandle();
    wrapped = buildWrapped(facts, { year: a.year, extras, handle, now: env.now });
    log(`  done in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  }

  if (a.handle) wrapped.handle = { ...(wrapped.handle || {}), github: a.handle, display: a.handle };
  if (a.skin) wrapped.theme = { ...(wrapped.theme || {}), skin: a.skin };
  if (a.roast !== undefined) {
    wrapped.roast = cleanRoast(a.roast);
    wrapped.roastBy = a.roastBy || 'your agent';
    // every number in the roast must exist in this wrap (agents sometimes reuse numbers from an older run)
    if (wrapped.roast && !roastNumbersOk(wrapped, wrapped.roast)) log(`warning: the roast cites numbers that aren't in this wrap; please re-write it from wrapped-${wrapped.year}.json`);
  } else if (!a.json && !wrapped.roast) {
    const ar = a.agent ? await agentRoast(wrapped) : null;
    wrapped.roast = ar || builtInRoast(wrapped);
    wrapped.roastBy = ar ? AGENT_LABEL : 'built-in';
  }
  if (a.showProjects) wrapped.privacy = { ...(wrapped.privacy || {}), projectsHidden: false };

  fs.mkdirSync(a.out, { recursive: true });
  const json = path.join(a.out, `wrapped-${wrapped.year}.json`);
  fs.writeFileSync(json, JSON.stringify(wrapped, null, 1));
  if (a.json) { console.log(json); return; }

  const page = render(wrapped, { outDir: a.out });
  console.log(page);
  if (a.open && !openFile(page)) log('Open this file in your browser:', page);
}

main().catch(e => { log('agent-wrapped failed:', e.stack || e.message); process.exit(1); });
