// #3199: et navn i Fraunces skal aldri deles midt i ordet når det kan unngås.

/** Omtrentlig bredde i em, litt over de målte i `Fraunces500O28` (avviket er 0–18 % på vanlige navn). */
function wordEm(word: string): number {
  return [...word].reduce(
    (sum, c) =>
      sum + (/[fijlrst\-'.]/.test(c) ? 0.42 : /[mwMWæÆ@]/.test(c) ? 0.95 : c !== c.toLowerCase() ? 0.78 : 0.6),
    0,
  );
}

/** Hvor mye et navn kan vokse før den lengste delen er bredere enn `width`. Aldri under vanlig størrelse. */
export function nameTextCap(name: string, size: number, width: number): number {
  const longest = Math.max(...name.split(/\s+|(?<=-)/).map(wordEm));
  return longest > 0 ? Math.max(1, width / (longest * size)) : 1;
}
