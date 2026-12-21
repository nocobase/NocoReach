import { fill } from './fill.js';

/** The text the server stored before its messages had keys, with the key of each (shared/i18n/legacy-keys.json), filled when the file has been read (fill.ts). */
const legacyKeys: Record<string, string> = {};
export default legacyKeys;
export const legacyKeysReady: Promise<void> =
  import('../../../shared/i18n/legacy-keys.json?dictionary').then(
    (m: { default: Record<string, string> }) => fill(legacyKeys, m.default),
  );
