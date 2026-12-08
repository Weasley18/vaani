import { describe, expect, it } from 'vitest';
import { align, normalize, score } from '../score.ts';

describe('normalize', () => {
  it('ignores case, punctuation, nukta and chandrabindu, but not script', () => {
    expect(normalize('मेरा फ़ोन, पाँच।')).toEqual(normalize('मेरा फोन पांच'));
    expect(normalize('Click करें!')).toEqual(['click', 'करें']);
    expect(normalize('फोन')).not.toEqual(normalize('phone'));
  });
});

describe('align', () => {
  it('counts substitutions, insertions and deletions', () => {
    expect(align(['a', 'b', 'c'], ['a', 'x', 'c']).errors).toBe(1);
    expect(align(['a', 'b'], ['a', 'x', 'b']).errors).toBe(1);
    expect(align(['a', 'b', 'c'], ['a', 'c'])).toEqual({ errors: 1, matched: [true, false, true] });
    expect(align([], ['a']).errors).toBe(1);
    expect(align(['a', 'b'], []).errors).toBe(2);
  });
});

describe('score', () => {
  it('measures words, characters and the words around a language switch', () => {
    expect(score('file को close करें', 'File को close करे')).toEqual({
      words: 4,
      wordErrors: 1,
      characters: 18,
      characterErrors: 1,
      switchWords: 4,
      switchErrors: 1,
    });
  });

  it('has no switch words in a single language', () => {
    expect(score('यह हिंदी है', 'यह हिंदी है')).toMatchObject({ wordErrors: 0, switchWords: 0 });
  });
});
