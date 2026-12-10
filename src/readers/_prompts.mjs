// Prompt text → counts. Text goes in, only numbers and privacy-filtered words come out.
import { tokens, phrases, words, hasPlease, hasThanks, isCaps, swears, asksUndo, oneWord, Top } from '../privacy.mjs';

const PLACEHOLDER = /\[(?:Pasted text|Image|Pasted image)[^\]]*\]/gi;
const TAGS = /<([a-zA-Z_-]+)[^>]*>[\s\S]*?<\/\1>/g;
const WALL = 120;
const SLASH = /^\/([a-z][a-z0-9:_-]{0,40})(?=\s|$)/; // a command, not a path like /home/...

/** '/cmd' when the prompt is a slash command, else null */
export function slashOf(text) {
  const sl = SLASH.exec(String(text || '').replace(TAGS, ' ').replace(PLACEHOLDER, ' ').trim());
  return sl ? '/' + sl[1] : null;
}

export class PromptStats {
  constructor() {
    this.count = 0; this.wc = new Map(); this.short = 0; this.please = 0; this.thanks = 0; this.caps = 0; this.images = 0;
    this.swearTotal = 0; this.swearBy = {}; this.undoAsks = 0;
    this.one = new Top(20); this.words = new Top(200); this.phr = new Top(100); this.slash = {};
  }
  /** a built-in UI command (/resume, /usage, /model …): kept in `slash`, never a prompt */
  addBuiltin(cmd) { this.slash[cmd] = (this.slash[cmd] || 0) + 1; }
  /** count one prompt; `text` is dropped after this call */
  add(text, { images = 0 } = {}) {
    this.count++; this.images += images;
    const raw = String(text || '');
    const t = raw.replace(TAGS, ' ').replace(PLACEHOLDER, ' ').trim();
    const n = words(t);
    this.wc.set(n, (this.wc.get(n) || 0) + 1);
    if (n < 5) this.short++;
    const sl = SLASH.exec(t);
    if (sl) { const k = '/' + sl[1]; this.slash[k] = (this.slash[k] || 0) + 1; return; }
    if (hasPlease(t)) this.please++;
    if (hasThanks(t)) this.thanks++;
    if (isCaps(t)) this.caps++;
    const sw = swears(t); for (const k in sw) { this.swearBy[k] = (this.swearBy[k] || 0) + sw[k]; this.swearTotal += sw[k]; }
    if (asksUndo(t)) this.undoAsks++;
    const one = oneWord(t); if (one) this.one.add(one);
    if (n > WALL) return;
    for (const w of new Set(tokens(t))) this.words.add(w);
    for (const p of new Set(phrases(t))) this.phr.add(p);
  }
  median() {
    if (!this.count) return null;
    const ks = [...this.wc.keys()].sort((a, b) => a - b); const mid = (this.count - 1) / 2; let seen = 0, lo = null;
    for (const k of ks) {
      const c = this.wc.get(k);
      if (lo === null && seen + c > Math.floor(mid)) lo = k;
      if (seen + c > Math.ceil(mid)) return (lo + k) / 2;
      seen += c;
    }
    return lo;
  }
  toJSON() {
    return {
      count: this.count, medianWords: this.median(), short: this.short,
      wordHist: Object.fromEntries([...this.wc].sort((x, y) => x[0] - y[0])),
      please: this.please, thanks: this.thanks, caps: this.caps, images: this.images,
      swears: { total: this.swearTotal, byWord: this.swearBy }, undoAsks: this.undoAsks,
      oneWord: this.one.toJSON(), words: this.words.toJSON(), phrases: this.phr.toJSON(),
    };
  }
}
