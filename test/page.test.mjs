import { pathToFileURL } from 'node:url';
// page/story.html: template markers, the rendered single file, the QR encoder and the #d= share payload
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TPL = fs.readFileSync(path.join(ROOT, 'page', 'story.html'), 'utf8');
const SAMPLE = JSON.parse(fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'sample-wrapped.json'), 'utf8'));
const GOLDEN = JSON.parse(fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'qr-golden.json'), 'utf8')).vectors;

const block = name => { const m = new RegExp(`// <${name}>[^\\n]*\\n([\\s\\S]*?)// </${name}>`).exec(TPL); assert.ok(m, `block ${name} in story.html`); return m[1]; };
const QR = new Function(block('qr') + '\nreturn QR;')();
const B64U = new Function(block('b64u') + '\nreturn B64U;')();
const SHARE = new Function('QR', 'B64U', block('share') + '\nreturn { compact, shareURL, expand, SITE };')(QR, B64U);

test('template has each marker exactly once, before the app script', () => {
  for (const m of ['<style id="aw-fonts"></style>', '<script id="aw-data"></script>']) assert.equal(TPL.split(m).length, 2, m);
  assert.ok(TPL.indexOf('<script id="aw-data"></script>') < TPL.lastIndexOf('<script>'), 'data script comes before the app');
});

test('render: one self-contained file from the sample', async () => {
  const { render } = await import(pathToFileURL(path.join(ROOT, 'src', 'render.mjs')).href);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-page-'));
  const out = render(SAMPLE, { outDir: dir });
  const html = fs.readFileSync(out, 'utf8');
  assert.match(html, /<style id="aw-fonts">@font-face\{font-family:'/);
  assert.match(html, /<script id="aw-data">window\.WRAPPED=\{/);
  assert.match(html, /window\.AW_LOGOS=\{"[^"]+":"\\u003csvg/);
  assert.ok(!html.includes('<style id="aw-fonts"></style>') && !html.includes('<script id="aw-data"></script>'), 'markers filled');
  const size = fs.statSync(out).size;
  assert.ok(size > 300e3 && size < 4e6, `size ${size}`);
  // nothing loads from the network: no external src/href/url()/import/fetch
  assert.doesNotMatch(html, /\b(src|href)\s*=\s*["']?(https?:)?\/\//i);
  assert.doesNotMatch(html, /url\(\s*["']?(https?:)?\/\//i);
  assert.doesNotMatch(html, /@import|<link\b|<iframe\b|\bfetch\(|XMLHttpRequest|navigator\.sendBeacon|new WebSocket/);
  // every inline script parses
  for (const [, js] of html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)) assert.doesNotThrow(() => new Function(js));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('QR: Reed–Solomon matches the ISO/Thonky vector (1-M, "01234567")', () => {
  assert.deepEqual(QR.ecc([16, 32, 12, 86, 97, 128, 236, 17, 236, 17, 236, 17, 236, 17, 236, 17], 10), [165, 36, 212, 193, 237, 54, 199, 135, 44, 85]);
});

test('QR: format information for ECC M', () => {
  assert.equal(QR.formatBits(0).toString(2).padStart(15, '0'), '101010000010010');
  assert.equal(QR.formatBits(5).toString(2).padStart(15, '0'), '100000011001110');
  assert.equal(QR.formatBits(7).toString(2).padStart(15, '0'), '100101010100000');
});

test('QR: byte capacities at ECC M', () => {
  assert.deepEqual([1, 2, 5, 10, 15, 16, 18, 20].map(QR.capacity), [14, 26, 84, 213, 412, 450, 560, 666]); // ISO 18004 table 7
  assert.throws(() => QR.encode('x'.repeat(667)), /too big/);
  assert.equal(QR.encode('x'.repeat(666)).version, 20);
});

test('QR: matrices identical to qrencode with the same mask (v4, v11 incl. version info)', () => {
  for (const g of GOLDEN) {
    const q = QR.encode(g.text, { mask: g.mask });
    assert.equal(q.version, g.version);
    const rows = q.modules.map(r => BigInt('0b' + r.map(v => v ? 1 : 0).join('')).toString(16));
    assert.deepEqual(rows, g.rows, `v${g.version}`);
  }
});

const hasZbar = (() => { try { execFileSync('zbarimg', ['--version'], { stdio: 'ignore' }); return true; } catch { return false; } })();
test('QR: zbarimg decodes our output at every size and mask', { skip: !hasZbar && 'zbarimg not installed' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-qr-'));
  for (const len of [10, 40, 100, 200, 300, 412]) for (const mask of [undefined, 2, 5]) {
    const text = (SHARE.SITE + '#d=' + 'eyJ2IjoxLCJ5IjoyMDI2fQ-_'.repeat(30)).slice(0, len);
    const q = QR.encode(text, { mask }), s = 4, n = q.size + 2 * s;
    let pbm = `P1\n${n * 3} ${n * 3}\n`;
    for (let y = 0; y < n * 3; y++) { const r = []; for (let x = 0; x < n * 3; x++) { const X = Math.floor(x / 3) - s, Y = Math.floor(y / 3) - s; r.push(q.modules[Y]?.[X] ? 1 : 0); } pbm += r.join(' ') + '\n'; }
    const f = path.join(dir, 'q.pbm'); fs.writeFileSync(f, pbm);
    assert.equal(execFileSync('zbarimg', ['-q', '--raw', f]).toString().replace(/\n$/, ''), text, `len ${len} mask ${mask}`);
  }
  fs.rmSync(dir, { recursive: true, force: true });
});

test('share link: fits a version-20 QR and round-trips through #d=', () => {
  const url = SHARE.shareURL(SAMPLE);
  assert.ok(url.startsWith('https://leonardodaviti.github.io/agent-wrapped/#d='));
  assert.ok(url.length <= QR.capacity(20), `url ${url.length} bytes`);
  assert.ok(QR.encode(url).version <= 20);
  const c = JSON.parse(B64U.dec(url.split('#d=')[1]));
  assert.equal(c.y, 2026); assert.equal(c.h, 'LeonardoDaviti'); assert.equal(c.s, 'claude-code');
  const W = SHARE.expand(c);
  assert.ok(W.totals.prompts > 0);
  assert.equal(W.harnesses[0].label, 'Claude Code');
  assert.equal(W.roast, SAMPLE.roast);
  assert.ok(Math.abs(W.totals.tokens - SAMPLE.totals.tokens) < 1e6);
});

test('share link: drops optional fields, never the core, when the data is huge', () => {
  const big = structuredClone(SAMPLE);
  big.roast = 'x'.repeat(500); big.awards.forEach(a => a.value = a.value + ' '.repeat(40));
  const c = SHARE.compact(big);
  assert.ok(SHARE.shareURL(big).length <= QR.capacity(20));
  assert.ok(c.t && c.y && c.h, 'core kept'); assert.equal(c.r, undefined, 'oversized roast dropped');
});

test('base64url: UTF-8 safe, no padding or +/', () => {
  const s = JSON.stringify({ r: '“You’re right” 🫠 ≈ $29.4K' });
  const e = B64U.enc(s);
  assert.doesNotMatch(e, /[+/=]/);
  assert.equal(B64U.dec(e), s);
});
