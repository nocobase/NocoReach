// The browser build's shared/i18n/legacy-keys.json (vite.config.ts `lazyDictionaries`): read as a file of its own beside the
// main script, and awaited here, so every module importing it starts once it is read and can read it while it loads.

/** The text the server stored before its messages had keys, with the key of each. */
const { default: legacyKeys } =
  await import('../../../shared/i18n/legacy-keys.json?dictionary');
export default legacyKeys;
