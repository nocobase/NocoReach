// The browser build's shared/i18n/en.json (vite.config.ts `lazyDictionaries`): read as a file of its own beside the
// main script, and awaited here, so every module importing it starts once it is read and can read it while it loads.

/** English, the language the others fall back to. */
const { default: english } =
  await import('../../../shared/i18n/en.json?dictionary');
export default english;
