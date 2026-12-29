import { AuditProvider } from '@nocobase/audit/runtime';
import { MessageBrokerServiceProvider } from '@nocobase/app-server/message-broker';
import { RuntimeModulesProvider } from '@nocobase/app-server/runtime-modules';
import type { Application } from '@nocobase/app-server/application';
import { DatabaseProvider } from '@nocobase/app-server/database';
import { I18nProvider, i18nHttpMiddleware } from '@nocobase/app-server/i18n';
import { CachingProvider } from '@nocobase/app-server/caching';
import { DriveProvider } from '@nocobase/app-server/drive';
import { IdGeneratorProvider } from '@nocobase/app-server/id-generator';
import { demoEffectsGuard } from '@nocobase/app-plugin-demo-mode/server';
import {
  LoggingProvider,
  requestLoggingMiddleware,
} from '@nocobase/app-server/logging';
import { QueueServiceProvider } from '@nocobase/app-server/queue';
import { SecretsProvider } from '@nocobase/app-server/secrets';
import { JobExecutorServiceProvider } from '@nocobase/app-server/jobs';
import {
  SessionProvider,
  sessionHttpMiddleware,
} from '@nocobase/app-server/session';
import { healthCheckApiRoutes } from '@nocobase/app-server/router';
import {
  createAppFromRuntime,
  type AppRuntimeContext,
} from '@nocobase/app-server/runtime';
import { spaRootRoutes } from '@nocobase/app-server/spa';
import { taskAgentRetryGuard } from './routes/agent-retry-guard';
import { responseCompression } from './routes/response-compression.js';
import { accessGuard } from './routes/access-guard.js';
import { MockDatasetSafetyProvider } from './providers/mock-dataset.js';
import {
  assertMockJobsIsolation,
  assertMockNotificationIsolation,
  assertMockMailIsolation,
  isolateMockMailRuntime,
  mockExternalGuard,
} from './routes/mock-external-guard';

export function createApp(runtime: AppRuntimeContext): Application {
  const app = createAppFromRuntime(runtime);
  assertMockJobsIsolation(
    app.config.get('nocoreachMock'),
    app.config.get('jobs'),
    app.config.get('scheduler'),
  );

  assertMockNotificationIsolation(
    app.config.get('nocoreachMock'),
    app.config.get('notification'),
    app.config.get('jobs'),
  );

  assertMockMailIsolation(
    app.config.get('nocoreachMock'),
    app.config.get('mail'),
    app.config.get('jobs'),
  );

  app.addServiceProvider(DatabaseProvider);
  app.addServiceProvider(I18nProvider);
  app.addServiceProvider(LoggingProvider);
  app.addServiceProvider(CachingProvider);
  app.addServiceProvider(IdGeneratorProvider);
  app.addServiceProvider(SecretsProvider);
  app.addServiceProvider(SessionProvider);
  app.addServiceProvider(DriveProvider);
  app.addServiceProvider(QueueServiceProvider, {
    nodeEnv: runtime.env.NODE_ENV,
  });
  app.addServiceProvider(JobExecutorServiceProvider, {
    nodeEnv: runtime.env.NODE_ENV,
  });
  app.addServiceProvider(MessageBrokerServiceProvider);
  app.addServiceProvider(RuntimeModulesProvider);
  app.addServiceProvider(MockDatasetSafetyProvider);
  app.addHttpMiddleware(responseCompression);
  app.addHttpMiddleware(requestLoggingMiddleware);
  app.addHttpMiddleware(sessionHttpMiddleware);
  app.addHttpMiddleware(i18nHttpMiddleware);
  // These write nothing, so the database guard never sees them, and a public demo must not call what a visitor names.
  // Chat, the Demo Agent and read requests do not use them; business AI answers in process.
  app.addHttpMiddleware(
    demoEffectsGuard({
      paths: [
        '/api/agents/discoverModels',
        '/api/agents/checkConnection',
        '/api/agents/checkModel',
        '/api/mail/*',
        '/api/me/mail/*',
      ],
    }),
  );
  app.addRoutes(healthCheckApiRoutes);
  app.addRoutes(accessGuard);
  // The generic Agents retry cannot recreate a NocoReach task's business snapshot.
  // Install the subject-specific guard before plugin contributions (see AGENTS.md).
  app.addRoutes(mockExternalGuard);
  app.addRoutes(taskAgentRetryGuard);
  app.addRuntimeContributions(isolateMockMailRuntime(runtime));
  app.addRoutes(spaRootRoutes);
  app.addServiceProvider(AuditProvider);

  return app;
}
