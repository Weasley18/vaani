export const TRANSCRIPTION_MODES = ['codemix', 'transcribe', 'translit', 'translate', 'verbatim'] as const;
export type TranscriptionMode = (typeof TRANSCRIPTION_MODES)[number];

export const LANGUAGES = {
  auto: 'Detect automatically',
  'hi-IN': 'Hindi',
  'en-IN': 'English',
  'bn-IN': 'Bengali',
  'gu-IN': 'Gujarati',
  'kn-IN': 'Kannada',
  'ml-IN': 'Malayalam',
  'mr-IN': 'Marathi',
  'or-IN': 'Odia',
  'pa-IN': 'Punjabi',
  'ta-IN': 'Tamil',
  'te-IN': 'Telugu',
  'ur-IN': 'Urdu',
  'as-IN': 'Assamese',
  'ne-IN': 'Nepali',
  'kok-IN': 'Konkani',
  'ks-IN': 'Kashmiri',
  'sd-IN': 'Sindhi',
  'sa-IN': 'Sanskrit',
  'sat-IN': 'Santali',
  'mni-IN': 'Manipuri',
  'brx-IN': 'Bodo',
  'mai-IN': 'Maithili',
  'doi-IN': 'Dogri',
} as const;
export type LanguageCode = keyof typeof LANGUAGES;
export const LANGUAGE_CODES = Object.keys(LANGUAGES) as [LanguageCode, ...LanguageCode[]];

/**
 * Sarvam understands English just as well when told to expect Hindi, and then never writes Hindi in Latin
 * letters by mistake, which detection sometimes does (see evaluation/README.md).
 */
export const DEFAULT_LANGUAGE: LanguageCode = 'hi-IN';
