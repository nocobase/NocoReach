import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Application } from '@nocobase/app-server/application';
import { loggingToken } from '@nocobase/app-server/logging';
import { isDemoMode } from '@nocobase/app-plugin-demo-mode/server';
import { ServiceProvider } from '@nocobase/service-provider';

/**
 * The test datasets, built at startup when an isolated test instance sets `APP_TEST_DATA` (`app.testData`), as a
 * NocoBase Studio quality test does: `quality` for permissions and the interface (quality/seed.ts), `perf` for page and
 * API measurements (perf/seed.ts). An ordinary start leaves the setting unset and this does nothing. Before writing
 * anything it checks that the instance is isolated, failing startup when it is not; each generator then refuses a
 * database with business data of its own.
 */
export default class TestDataProvider extends ServiceProvider<Application> {
  public readonly name = 'nocoreach/test-data';

  public override async ready(): Promise<void> {
    const { config } = this.app;
    const kind = config.get<'quality' | 'perf'>('app.testData');
    if (kind === undefined) return;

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
    if (kind === 'perf') return this.loadPerformance();
    const password = config.get<string>('app.testDataPassword');
    if (!password || password.length < 12 || password.length > 128)
      throw new Error(
        'Set QUALITY_SEED_PASSWORD to a private 12–128 character test password.',
      );

    const { seedQualityData } = await import('./quality/seed.js');
    const { manifest, ...summary } = await seedQualityData(this.app, password);
    const file = await this.writeJson('quality/manifest.json', manifest, 2);
    this.report({ ...summary, manifestFile: file }, 'Loaded quality test data');
  }

  private async loadPerformance(): Promise<void> {
    const { seedPerformanceData } = await import('./perf/seed.js');
    const { manifest, params, ...summary } = await seedPerformanceData(
      this.app,
    );
    const paramsFile = await this.writeJson(
      'performance/params.json',
      { ...params, digest: summary.digest },
      2,
    );
    // Some 80,000 rows: written without indentation.
    const manifestFile = await this.writeJson(
      'performance/manifest.json',
      manifest,
    );
    this.report(
      { ...summary, manifestFile, paramsFile },
      'Loaded performance test data',
    );
  }

  private async writeJson(
    relativePath: string,
    data: object,
    indent?: number,
  ): Promise<string> {
    const file = this.app.paths.storage(relativePath);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, `${JSON.stringify(data, null, indent)}\n`, {
      mode: 0o600,
    });
    return file;
  }

  private report(summary: object, message: string): void {
    this.app.container
      .resolve(loggingToken)
      .getLogger('app')
      .info(summary, message);
  }
}
