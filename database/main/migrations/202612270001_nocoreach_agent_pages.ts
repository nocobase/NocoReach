import { defineAuthorizationMigrationV1 } from '@nocobase/app-plugin-authorization/server';
import { defineMigration, type MigrationDefinition } from '@nocobase/db';

// The Agents migration splits old settings reads into pages and actions. Mirror only the
// page part for NocoReach's own tabs, without adding operations to roles, keys or agents.
const name = '202612270001_nocoreach_agent_pages';
const journal = 'nrAgentPagesJournal';
const page = (id: string) => ({ type: 'page', id, action: 'access' });
const grants = defineAuthorizationMigrationV1({
  name,
  journal,
  mappings: [
    ['settings.agents', 'nocoreach.runnerAgents'],
    ['settings.models', 'nocoreach.models'],
    ['settings.usage', 'nocoreach.usage'],
  ].map(([from, to]) => ({ from: page(from), to: [page(from), page(to)] })),
});

const migration: MigrationDefinition = defineMigration({
  name,
  async up(context) {
    if (!(await context.builder.hasCollection(journal))) {
      await context.builder.createCollection(journal, (c) => {
        c.string('key', { length: 128 }).primary().notNull();
        c.json('value').notNull();
        c.datetime('updatedAt').notNull();
      });
    }
    await grants.up(context);
  },
  async down(context) {
    await grants.down!(context);
    await context.builder.dropCollection(journal);
  },
});
export default migration;
