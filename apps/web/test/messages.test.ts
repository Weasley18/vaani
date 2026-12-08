import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const folder = new URL('../src/i18n/messages/', import.meta.url);
const load = (file: string) => JSON.parse(readFileSync(new URL(file, folder), 'utf8')) as Record<string, string>;
const placeholders = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();

const english = load('en.json');

describe.each(readdirSync(folder).filter((file) => file !== 'en.json'))('%s', (file) => {
  const messages = load(file);

  it('has every text, and none that no longer exists', () => {
    expect(Object.keys(messages).sort()).toEqual(Object.keys(english).sort());
  });

  it('keeps the placeholders', () => {
    for (const [key, text] of Object.entries(messages)) {
      expect([key, placeholders(text)]).toEqual([key, placeholders(english[key]!)]);
    }
  });
});
