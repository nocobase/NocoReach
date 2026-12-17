import {
  defineAppConfig,
  envBoolean,
  envString,
  type AppConfigFactory,
} from '@nocobase/app-server/config';
import type { AppIdentityConfig } from '@nocobase/app-server/config';
import {
  joinBasePath,
  normalizeBasePath,
  resolveAppNameFromBasePath,
} from '@nocobase/app-server/support';

// Application change: the quality test dataset's switch and password (server/test-data/), which the template does not
// have.
interface ReachAppConfig extends AppIdentityConfig {
  testData?: 'quality' | 'perf';
  testDataPassword?: string;
}

const app: AppConfigFactory<ReachAppConfig> = defineAppConfig({
  validate: ({ testData }, context) => {
    if (testData !== undefined && testData !== 'quality' && testData !== 'perf')
      context.error('testData', 'Choose quality or perf, or leave it unset.');
  },
  env: {
    APP_PUBLIC_ORIGIN: envString('publicOrigin', {
      description:
        'The origin browsers reach the application at, such as https://apps.example.com, for callbacks and redirects.',
      required: false,
    }),
    APP_TEST_DATA: envString('testData', {
      description:
        'Build the quality test dataset at startup in an isolated test instance.',
      required: false,
    }),
    QUALITY_SEED_PASSWORD: envString('testDataPassword', {
      description:
        'Private password for the generated quality test identities.',
      required: false,
      secret: true,
    }),
    APP_SAMPLE_DATA: envBoolean('sampleData', {
      description:
        'Load sample data while the database is first installed: seeds declared with sample: true and sampleDataToken registrations.',
      required: false,
      firstStartOnly: true,
    }),
  },
  defaults: (runtime) => {
    const { routing } = runtime;
    const publicBasePath = normalizeBasePath(routing.publicBasePath);
    return {
      name: routing.name || resolveAppNameFromBasePath(publicBasePath, 'main'),
      publicBasePath,
      internalBasePath: routing.internalBasePath,
      publicApiUrl: joinBasePath(publicBasePath, '/api'),
    };
  },
});

export default app;
