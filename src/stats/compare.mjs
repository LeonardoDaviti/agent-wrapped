// Facts for the tokens slide's comparison line. The joke itself is written by the user's own agent (SKILL.md, --quip);
// without an agent the page shows a plain factual line. Compares only what was read + written (input + output), never cache.
// Token counts ≈ words × 1.33 (English prose, modern BPE tokenizers); words from public word counts.
export const WORKS = [
  ['Pride and Prejudice', 122_000], ['The Great Gatsby', 47_000], ['Moby-Dick', 210_000], ['Dune', 188_000],
  ['War and Peace', 587_000], ['The Lord of the Rings', 481_000], ['every Harry Potter book', 1_084_000],
  ['the complete works of Shakespeare', 884_000], ['the King James Bible', 783_000], ['The Hobbit', 95_000],
  ['Frankenstein', 75_000], ['Crime and Punishment', 211_000], ['Don Quixote', 430_000], ['Ulysses', 265_000],
  ['The Odyssey', 134_000], ['A Game of Thrones', 298_000], ['Les Misérables', 545_000], ['Alice in Wonderland', 27_000],
  ['The Hitchhiker’s Guide to the Galaxy', 46_000], ['1984', 89_000], ['English Wikipedia', 4_900_000_000],
].map(([name, words]) => ({ name, tokens: Math.round(words * 1.33) }));

const fmt = x => x >= 100 ? Math.round(x).toLocaleString('en-US') : x >= 10 ? x.toFixed(0) : x.toFixed(1);

/** up to 6 random works whose multiple reads well (3×–200k×), plus a plain factual default line; rnd injectable */
export function tokenComparison(ioTokens, rnd = Math.random) {
  if (!ioTokens) return null;
  const fits = WORKS.filter(w => { const x = ioTokens / w.tokens; return x >= 3 && x <= 200_000; });
  const pool = (fits.length ? fits : WORKS).slice();
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  const options = pool.slice(0, 6).map(w => ({ work: w.name, times: fmt(+(ioTokens / w.tokens).toPrecision(2)) }));
  const o = options[0];
  return { ioTokens, options, text: `That’s ${o.work}, ${o.times} times.`, by: null };
}
