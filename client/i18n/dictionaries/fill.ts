// The business dictionaries (shared/i18n/en.json, zh.json and legacy-keys.json) are 1.8 MB, more than half of what the
// first page load used to run. In the browser build they are their own files: vite.config.ts (`lazyDictionaries`)
// resolves every import of them to the module of the same name here, which reads the file in the background and fills
// the object every importer holds. client/index.tsx waits for `dictionariesReady` before it starts the application, so
// code reading them while the application runs reads them whole; none reads them while its module loads.

/** Copies a dictionary into the object its importers hold. */
export const fill = (
  into: Record<string, string>,
  values: Record<string, string>,
): void => {
  Object.assign(into, values);
};
