import { DEFAULT_LANGUAGE, type LanguageCode, type TranscriptionMode } from '@vaani/shared';
import specimens from './specimens.json';

/**
 * One sentence, spoken in each language, as Saaras v4 wrote it down in each mode. Assamese and Nepali are
 * written by hand, because there was no good voice to record them with.
 */
export function specimenFor(language: LanguageCode): { lang: LanguageCode; text: Record<TranscriptionMode, string> } {
  const lang = language in specimens ? language : DEFAULT_LANGUAGE;
  return { lang, text: specimens[lang as keyof typeof specimens] };
}
