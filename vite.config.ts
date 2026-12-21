import { createAppViteConfig } from '@nocobase/dev-config/vite/app';
import { loadAppVitePlugins } from '@nocobase/dev-config/vite/plugins';
import path from 'path';
import type { Plugin } from 'vite';
import {
  createDevClientConfigPlugin,
  createDevProxy,
} from '@nocobase/app-cli/dev/proxy';

const numberFromEnv = (value: string | undefined): number | undefined => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
};

// The business dictionaries are read as files of their own beside the application's script (1.8 MB of its 3.3 MB):
// every import of shared/i18n/en.json, zh.json or legacy-keys.json resolves to the module of the same name in
// client/i18n/dictionaries/, which awaits a `?dictionary` import of the file at its top level, so the modules importing
// it start once it is read (hence the build target with top-level await). The server and the tests import the files.
function lazyDictionaries(): Plugin {
  const stubs = new Map(
    ['en', 'zh', 'legacy-keys'].map((name) => [
      path.resolve(__dirname, `shared/i18n/${name}.json`),
      path.resolve(__dirname, `client/i18n/dictionaries/${name}.ts`),
    ]),
  );
  return {
    name: 'nocoreach:lazy-dictionaries',
    enforce: 'pre',
    async resolveId(source, importer, options) {
      if (!importer || !/(?:en|zh|legacy-keys)\.json$/.test(source))
        return null;
      const resolved = await this.resolve(source, importer, {
        ...options,
        skipSelf: true,
      });
      return (resolved && stubs.get(resolved.id)) ?? null;
    },
  };
}

// https://vite.dev/config/
export default createAppViteConfig(async (environment) => {
  const command = environment.command;
  // Configuration is loaded by the application runtime. Vite should only
  // consume the environment explicitly supplied by the invoking process;
  // reading .env here would make the client and server use different paths.
  const env = process.env;
  // `pnpm dev` passes the mount path it resolved; the preset serves from it, and a build does not depend on one.
  const appBase = env.APP_BASE_PATH ?? '';
  const devClientConfig =
    command === 'serve'
      ? createDevClientConfigPlugin(appBase, env.PROXY_TARGET_URL)
      : undefined;
  const viteHmrHost = env.APP_VITE_HMR_HOST;
  const viteDevPort = numberFromEnv(env.APP_VITE_DEV_PORT) ?? 5173;

  return {
    root: __dirname,
    ...(command === 'build' ? { base: env.CDN_BASE_URL?.trim() || './' } : {}),
    plugins: [
      lazyDictionaries(),
      ...(await loadAppVitePlugins({ appRoot: __dirname, environment })),
      ...(devClientConfig ? [devClientConfig] : []),
    ],
    server: {
      proxy:
        command === 'serve'
          ? createDevProxy(appBase, env.PROXY_TARGET_URL)
          : undefined,
      watch: {
        ignored: [
          '**/storage/**',
          // Vite only excludes dist/client automatically. The server build and
          // vendored packages also live in dist and can exhaust file watchers.
          // Scope this to the app so linked dependencies still receive HMR.
          (filePath: string) => {
            const relativePath = path.relative(__dirname, filePath);
            return (
              relativePath === 'dist' ||
              relativePath.startsWith(`dist${path.sep}`)
            );
          },
        ],
      },
      ...(command === 'serve'
        ? {
            hmr: {
              ...(viteHmrHost ? { host: viteHmrHost } : {}),
              clientPort: viteDevPort,
            },
          }
        : {}),
    },
    resolve: {
      dedupe: ['react', 'react-dom', 'react-router'],
    },
    // Vite's default browsers less the ones without top-level await (lazyDictionaries).
    build: {
      target: ['es2022', 'chrome89', 'edge89', 'firefox89', 'safari15'],
    },
  };
});
