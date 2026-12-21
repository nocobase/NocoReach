import { chineseReady } from './zh.js';
import { englishReady } from './en.js';
import { legacyKeysReady } from './legacy-keys.js';

/** Settles once the three dictionaries are read; the application starts after it (fill.ts). */
export const dictionariesReady: Promise<unknown> = Promise.all([
  englishReady,
  chineseReady,
  legacyKeysReady,
]);
