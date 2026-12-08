export const TRANSCRIPTION_MODES = ['codemix', 'transcribe', 'translit', 'translate', 'verbatim'] as const;
export type TranscriptionMode = (typeof TRANSCRIPTION_MODES)[number];

/** The examples are what Saaras v4 wrote for one and the same recording. */
export const MODE_INFO: Record<TranscriptionMode, { label: string; description: string; example: string }> = {
  codemix: {
    label: 'Code-mixed',
    description: 'English words in English, Indian-language words in their own script',
    example: 'कल की meeting 5 बजे है, please time पर आना।',
  },
  transcribe: {
    label: 'Original',
    description: 'Everything in the script of the spoken language',
    example: 'कल की मीटिंग 5 बजे है, प्लीज़ टाइम पर आना।',
  },
  translit: {
    label: 'Romanized',
    description: 'Hinglish, all in Latin letters',
    example: 'Kal ki meeting paanch baje hai, please time par aana.',
  },
  translate: {
    label: 'English translation',
    description: 'Translated to English, sentence by sentence',
    example: 'Tomorrow’s meeting is at 5:00 PM, please come on time.',
  },
  verbatim: {
    label: 'Verbatim',
    description: 'Word for word, with numbers written as they were said',
    example: 'कल की मीटिंग पाँच बजे है, प्लीज़ टाइम पर आना।',
  },
};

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

/** Name of a language as something to choose, rather than as something that was detected. */
export const languageChoice = (code: LanguageCode) => (code === 'hi-IN' ? 'Hindi and English' : LANGUAGES[code]);

export const languageName = (code: string) => LANGUAGES[code as LanguageCode] ?? code;
