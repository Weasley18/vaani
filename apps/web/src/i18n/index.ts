import { DEFAULT_LANGUAGE, LANGUAGES, type LanguageCode, type TranscriptionMode } from '@vaani/shared';
import { useSyncExternalStore } from 'react';
import en from './messages/en.json';

export type MessageKey = keyof typeof en;
type Messages = Partial<Record<MessageKey, string>>;

/** One file per translated language, loaded when it is first needed. */
const files = import.meta.glob<Messages>(['./messages/*.json', '!./messages/en.json'], { import: 'default' });
const fileFor = (language: LanguageCode) => files[`./messages/${language.split('-')[0]}.json`];

const RIGHT_TO_LEFT = new Set<LanguageCode>(['ur-IN']);
const STORAGE_KEY = 'vaani-language';
const ENGLISH = 'en-IN';

interface LanguageState {
  /** The language people speak in their recordings. */
  spoken: LanguageCode;
  /** The language of the interface. Follows `spoken` when that changes, and can be switched back to English. */
  shown: LanguageCode;
}

let state: LanguageState = { spoken: DEFAULT_LANGUAGE, shown: ENGLISH };
let messages: Messages = {};
const subscribers = new Set<() => void>();

/** Looks up interface text. Anything a language does not have yet is shown in English. */
export function t(key: MessageKey, values: Record<string, string | number> = {}): string {
  const text = messages[key] ?? en[key];
  return text.replace(/\{(\w+)\}/g, (placeholder, name: string) => String(values[name] ?? placeholder));
}

export const modeName = (mode: TranscriptionMode) => t(`mode.${mode}`);

/**
 * For Intl. Digits stay 0 to 9 in every language, to match timestamps and transcripts. Urdu uses the 24-hour
 * clock, because "AM" in Latin letters jumps to the other side of the time in right-to-left text.
 */
export function intlLocale() {
  if (state.shown === ENGLISH) return undefined;
  return `${state.shown}-u-nu-latn${isRightToLeft(state.shown) ? '-hc-h23' : ''}`;
}

export const isRightToLeft = (language: LanguageCode) => RIGHT_TO_LEFT.has(language);

export const isTranslated = (language: LanguageCode) => language === ENGLISH || fileFor(language) !== undefined;

/** Called once, high up: a change re-renders the app, so `t` works anywhere without a hook. */
export const useLanguage = () =>
  useSyncExternalStore(
    (listener) => {
      subscribers.add(listener);
      return () => subscribers.delete(listener);
    },
    () => state,
  );

async function apply(next: LanguageState) {
  messages = (await fileFor(next.shown)?.()) ?? {};
  state = next;
  document.documentElement.lang = next.shown;
  document.documentElement.dir = isRightToLeft(next.shown) ? 'rtl' : 'ltr';
  localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  for (const listener of subscribers) listener();
}

export const setSpokenLanguage = (spoken: LanguageCode) =>
  apply({ spoken, shown: isTranslated(spoken) ? spoken : ENGLISH });

/** The other interface language on offer, or null if there is only English. */
export function alternativeLanguage(): LanguageCode | null {
  if (state.shown !== ENGLISH) return ENGLISH;
  return state.spoken !== ENGLISH && isTranslated(state.spoken) ? state.spoken : null;
}

export const showInterfaceIn = (shown: LanguageCode) => apply({ ...state, shown });

export async function restoreLanguage() {
  const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as LanguageState | null;
  if (saved && saved.spoken in LANGUAGES && isTranslated(saved.shown)) await apply(saved);
}

/** Each language in its own words, so people can find theirs whatever the interface is set to. */
export const NATIVE_NAMES: Record<Exclude<LanguageCode, 'auto'>, string> = {
  'hi-IN': 'हिन्दी',
  'en-IN': 'English',
  'bn-IN': 'বাংলা',
  'gu-IN': 'ગુજરાતી',
  'kn-IN': 'ಕನ್ನಡ',
  'ml-IN': 'മലയാളം',
  'mr-IN': 'मराठी',
  'or-IN': 'ଓଡ଼ିଆ',
  'pa-IN': 'ਪੰਜਾਬੀ',
  'ta-IN': 'தமிழ்',
  'te-IN': 'తెలుగు',
  'ur-IN': 'اردو',
  'as-IN': 'অসমীয়া',
  'ne-IN': 'नेपाली',
  'kok-IN': 'कोंकणी',
  'ks-IN': 'کٲشُر',
  'sd-IN': 'سنڌي',
  'sa-IN': 'संस्कृतम्',
  'sat-IN': 'ᱥᱟᱱᱛᱟᱲᱤ',
  'mni-IN': 'ꯃꯩꯇꯩꯂꯣꯟ',
  'brx-IN': 'बर’',
  'mai-IN': 'मैथिली',
  'doi-IN': 'डोगरी',
};

export const languageLabel = (code: LanguageCode) => {
  if (code === 'auto') return t('setup.detect');
  return code === DEFAULT_LANGUAGE ? `${NATIVE_NAMES[code]} + English` : NATIVE_NAMES[code];
};
