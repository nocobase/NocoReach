import { fileURLToPath } from 'node:url';

import { createReactVitestConfig } from '@nocobase/dev-config/vitest/react';

import { DurationSequencer } from './tests/setup/shard-sequencer';

const root = fileURLToPath(new URL('.', import.meta.url));

export default createReactVitestConfig({
  test: {
    root,
    // Browser tests must use jsdom storage rather than Node 26's experimental process-global storage.
    execArgv: ['--no-experimental-webstorage'],
    server: {
      deps: {
        // Transform the public Client surfaces so vi.mock applies, without duplicating the Server packages' identity tokens.
        inline: [
          /@nocobase\/app-testing\/(?:dist\/)?src\/client\//u,
          /@nocobase\/app-client\//u,
          /@[^/]+\/app-plugin-[^/]+\/(?:dist\/)?client\//u,
        ],
      },
    },
    // A glob rather than a list of filenames. The list had to be edited by hand for every test added or removed and
    // silently drifted: it named a file that no longer existed while several real test files were absent from it, so
    // those tests were never run at all.
    include: ['tests/**/*.test.{ts,tsx}'],
    // Playwright runs tests/playwright/ against a built application; its files are named *.test.ts too.
    exclude: ['tests/playwright/**'],
    setupFiles: ['./tests/setup/client-config.ts'],
    // CI runs `--shard`; split by expected time rather than by path hash, and start slow files first.
    sequence: { sequencer: DurationSequencer },
    // Keep the command usable if an application intentionally removes all scaffold tests before adding its own.
    passWithNoTests: true,
    coverage: {
      provider: 'v8',
      reportsDirectory: './coverage',
      reporter: ['text', 'html'],
    },
  },
});
