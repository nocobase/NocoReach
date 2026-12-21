/// <reference types="vite/client" />

interface Window {
  [key: string]: unknown;
}

// A business dictionary read as a file of its own (client/i18n/dictionaries/fill.ts).
declare module '*.json?dictionary' {
  const values: Record<string, string>;
  export default values;
}
