import type { ApplicationServiceProviderConstructor } from '@nocobase/app-server/application';

import NocoReachProvider from './nocoreach.js';
import OnlineAgentsProvider from './online-agents.js';
import ManualTasksProvider from './manual-tasks.js';
import TestDataProvider from '../test-data/provider.js';

const serviceProviders: readonly ApplicationServiceProviderConstructor[] = [
  NocoReachProvider,
  OnlineAgentsProvider,
  ManualTasksProvider,
  // The quality test dataset, built only when an isolated test instance sets APP_TEST_DATA (server/test-data/).
  TestDataProvider,
];

export default serviceProviders;

export { nocoReachToken } from './nocoreach.js';
