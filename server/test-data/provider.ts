import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Application } from '@nocobase/app-server/application';
import { loggingToken } from '@nocobase/app-server/logging';
import { isDemoMode } from '@nocobase/app-plugin-demo-mode/server';
import { ServiceProvider } from '@nocobase/service-provider';

/**
 * The quality test dataset, built at startup when an isolated test instance sets `APP_TEST_DATA=quality`
 * (`app.testData`), as a NocoBase Studio quality test does before testing permissions, performance and the interface.
 * An ordinary start leaves the setting unset and this does nothing. Before writing anything it checks that the instance
 * is isolated, failing startup when it is not; the generator then refuses a database with business data of its own
 * (quality/seed.ts). NocoReach has no performance dataset yet.
 */
export default class TestDataProvider extends ServiceProvider<Application> {
  public readonly name = 'nocoreach/test-data';

  public override async ready(): Promise<void> {
    const { config } = this.app;
    const kind = config.get<'quality' | 'perf'>('app.testData');
    if (kind === undefined) return;
    if (kind === 'perf')
      throw new Error('This application has no performance test data yet.');

    const origin = URL.parse(config.get<string>('app.publicOrigin') ?? '');
    if (
      origin?.protocol !== 'http:' ||
      origin.hostname !== '127.0.0.1' ||
      !origin.port ||
      origin.username ||
      origin.password
    )
      throw new Error(
        'Test data requires a 127.0.0.1 HTTP public origin with an explicit port.',
      );
    if (config.get<boolean>('app.sampleData'))
      throw new Error('Test data requires app.sampleData=false.');
    if (isDemoMode(this.app.container))
      throw new Error('Test data requires Demo Mode to be off.');
    if (config.get<string>('drive.disks.local.driver') !== 'fs')
      throw new Error('Test data requires drive.disks.local.driver=fs.');
    const password = config.get<string>('app.testDataPassword');
    if (!password || password.length < 12 || password.length > 128)
      throw new Error(
        'Set QUALITY_SEED_PASSWORD to a private 12–128 character test password.',
      );

    const { seedQualityData } = await import('./quality/seed.js');
    const { manifest, ...summary } = await seedQualityData(this.app, password);
    const file = this.app.paths.storage('quality/manifest.json');
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, `${JSON.stringify(manifest, null, 2)}\n`, {
      mode: 0o600,
    });
    this.app.container
      .resolve(loggingToken)
      .getLogger('app')
      .info({ ...summary, manifestFile: file }, 'Loaded quality test data');
  }
}
