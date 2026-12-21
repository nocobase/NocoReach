// The browser build's shared/i18n/zh.json (vite.config.ts `lazyDictionaries`): read as a file of its own beside the
// main script, and awaited here, so every module importing it starts once it is read and can read it while it loads.

/** Chinese, which the application started in, with every key there is. */
const { default: chinese } =
  await import('../../../shared/i18n/zh.json?dictionary');
export default chinese;
