import { fill } from './fill.js';

/** English, the language the others fall back to (shared/i18n/en.json), filled when the file has been read (fill.ts). */
const english: Record<string, string> = {};
export default english;
export const englishReady: Promise<void> =
  import('../../../shared/i18n/en.json?dictionary').then(
    (m: { default: Record<string, string> }) => fill(english, m.default),
  );
