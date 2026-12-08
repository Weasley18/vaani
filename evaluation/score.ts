/**
 * Differences that are spelling conventions rather than recognition errors are removed from both sides:
 * case, punctuation, the optional nukta dot (फ़ोन / फोन), and chandrabindu written as anusvara (पाँच / पांच).
 * Script is kept. A Hindi word written in Latin letters counts as wrong, because these modes promise
 * a particular script.
 */
export function normalize(text: string): string[] {
  return text
    .normalize('NFD')
    .replace(/़/g, '')
    .replace(/ँ/g, 'ं')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

/** Levenshtein distance, plus which reference tokens were matched exactly on a cheapest alignment. */
export function align(reference: string[], hypothesis: string[]) {
  const rows = reference.length + 1;
  const columns = hypothesis.length + 1;
  const cost = Array.from({ length: rows }, (_, i) => Array.from({ length: columns }, (_, j) => (i === 0 ? j : i)));
  for (let i = 1; i < rows; i++) {
    for (let j = 1; j < columns; j++) {
      const substitution = cost[i - 1]![j - 1]! + Number(reference[i - 1] !== hypothesis[j - 1]);
      cost[i]![j] = Math.min(substitution, cost[i - 1]![j]! + 1, cost[i]![j - 1]! + 1);
    }
  }
  const matched = reference.map(() => false);
  let i = reference.length;
  let j = hypothesis.length;
  while (i > 0 && j > 0) {
    const same = reference[i - 1] === hypothesis[j - 1];
    if (cost[i]![j] === cost[i - 1]![j - 1]! + Number(!same)) {
      matched[--i] = same;
      j--;
    } else if (cost[i]![j] === cost[i - 1]![j]! + 1) i--;
    else j--;
  }
  return { errors: cost[reference.length]![hypothesis.length]!, matched };
}

const isLatin = (word: string) => /\p{Script=Latin}/u.test(word);

/** Error counts rather than rates, so clips can be added up without short ones weighing too much. */
export function score(referenceText: string, hypothesisText: string) {
  const reference = normalize(referenceText);
  const hypothesis = normalize(hypothesisText);
  const words = align(reference, hypothesis);
  const characters = align([...reference.join(' ')], [...hypothesis.join(' ')]);
  // The words on either side of a language switch, where recognisers tend to slip.
  const atSwitch = reference.flatMap((word, i) => {
    const switches = [reference[i - 1], reference[i + 1]].some((other) => other && isLatin(other) !== isLatin(word));
    return switches ? [words.matched[i]!] : [];
  });
  return {
    words: reference.length,
    wordErrors: words.errors,
    characters: [...reference.join(' ')].length,
    characterErrors: characters.errors,
    switchWords: atSwitch.length,
    switchErrors: atSwitch.filter((matched) => !matched).length,
  };
}
