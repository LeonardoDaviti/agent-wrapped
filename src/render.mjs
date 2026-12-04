// Inline the story template into ONE self-contained HTML file: data, fonts and logos embedded,
// so it opens from file:// with no server and no network.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PAGE = path.join(ROOT, 'page');

const FONT_FAMILIES = {
  'poppins': 'Poppins', 'lora': 'Lora', 'mona-sans': 'Mona Sans', 'oswald': 'Oswald', 'dm-mono': 'DM Mono',
  'source-serif-4': 'Source Serif 4', 'commit-mono': 'Commit Mono', 'openmono': 'OpenMono',
};

/** @font-face rules with base64 data URLs for every bundled font */
export function fontCSS() {
  const dir = path.join(PAGE, 'assets', 'fonts'), rules = [];
  for (const [d, family] of Object.entries(FONT_FAMILIES)) {
    const fd = path.join(dir, d);
    if (!fs.existsSync(fd)) continue;
    for (const f of fs.readdirSync(fd).filter(f => f.endsWith('.woff2')).sort()) {
      let weight = 400, style = 'normal';
      const m = f.match(/-(\d{3})-(normal|italic)\.woff2$/);
      if (m) { weight = +m[1]; style = m[2]; }
      else if (/ExtraBold/i.test(f)) weight = 800; else if (/Bold/i.test(f)) weight = 700;
      const b64 = fs.readFileSync(path.join(fd, f)).toString('base64');
      rules.push(`@font-face{font-family:'${family}';src:url(data:font/woff2;base64,${b64}) format('woff2');font-weight:${weight};font-style:${style};font-display:block}`);
    }
  }
  return rules.join('\n');
}

/** { 'claude-code': '<svg…>' } with width/height stripped so CSS sizes them */
export function logos() {
  const dir = path.join(PAGE, 'assets', 'logos'), out = {};
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.svg'))) {
    let s = fs.readFileSync(path.join(dir, f), 'utf8').replace(/<\?xml[^>]*\?>|<!--[\s\S]*?-->|<title>[\s\S]*?<\/title>/g, '').trim();
    s = s.replace(/<svg\b[^>]*>/, tag => tag.replace(/\s(width|height|style)="[^"]*"/g, '').replace('<svg', '<svg style="width:100%;height:100%" preserveAspectRatio="xMidYMid meet"'));
    out[f.replace(/\.svg$/, '')] = s.replace(/\s+/g, ' ');
  }
  return out;
}

const safeJSON = v => JSON.stringify(v).replace(/</g, '\\u003c').replace(/[\u2028\u2029]/g, c => '\\u' + c.charCodeAt(0).toString(16));

/** build the page; returns the absolute path of the written file */
export function render(wrapped, { outDir, file = `agent-wrapped-${wrapped?.year || 'year'}.html` } = {}) {
  const tpl = fs.readFileSync(path.join(PAGE, 'story.html'), 'utf8');
  for (const marker of ['<style id="aw-fonts"></style>', '<script id="aw-data"></script>'])
    if (!tpl.includes(marker)) throw new Error(`page/story.html is missing the marker ${marker}`);
  const html = tpl
    .replace('<style id="aw-fonts"></style>', () => `<style id="aw-fonts">${fontCSS()}</style>`)
    .replace('<script id="aw-data"></script>', () => `<script id="aw-data">window.WRAPPED=${safeJSON(wrapped)};window.AW_LOGOS=${safeJSON(logos())};</script>`);
  fs.mkdirSync(outDir, { recursive: true });
  const out = path.join(outDir, file);
  fs.writeFileSync(out, html);
  return out;
}

// dev: node src/render.mjs <wrapped.json> [outDir]  → writes the page and prints its path
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const src = process.argv[2] || path.join(ROOT, 'test', 'fixtures', 'sample-wrapped.json');
  const out = render(JSON.parse(fs.readFileSync(src, 'utf8')), { outDir: process.argv[3] || path.join(ROOT, 'out') });
  console.log(out);
}
