// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { expect, it } from 'vitest';
import { PROJECT_SNAPSHOTS } from '../../server/nocoreach/demo-data/clear';

// Global snapshots, or snapshots addressed by a skill/run ID rather than a project ID.
const SHARED_SNAPSHOTS = new Set([
  'nr-skill',
  'nr-task-materials',
  'nr-migrations',
  'mock-demo',
  'editing-suggestions', // Editing and suggestions' own cloud model (cloud-models.ts), application-wide.
]);
// A conservative scan also encounters these non-snapshot prefixes. Keep them explicit so a new storage namespace
// cannot silently be excluded. Signals and command IDs live inside their owning project's snapshot.
const NON_SNAPSHOT_PREFIXES = new Set([
  'demo', // Simulated runtime run ID; the persisted row remains nr-task-run.
  'page', // An opportunity's place (`page:<host/path>`), kept on a task's `evidence.part` and its proposal.
  'task', // Proposal group of a task handed off without an opportunity (`task:<id>`), kept inside the strategy snapshot.
  'run', // Owner of an Agent's uploaded card images (`run:<runId>`), a column of nrTaskMedia.
  'cards', // Owner of card images a person draws with Edit directly (`cards:<userId>`), a column of nrTaskMedia.
  'workshop', // Task key of a Content workshop start (`workshop:<user>:<request>:<item>`), kept on nrTasks.
  'ai-answer',
  'ai-cited',
  'ai-dropped',
  'ai-missing',
  'ai-share',
  'ai-uncited',
  'community-category',
  'community-covered',
  'community-gap',
  'competitor-gap',
  'competitor-pages',
  'competitor-release',
  'ga4-low-conversion',
  'github-new-repo',
  'github-referrer',
  'github-release',
  'github-rival-stars',
  'github-topic',
  'gsc-click-drop',
  'gsc-low-ctr',
  'gsc-near-first',
  'gsc-new-query',
  'hn-story',
  'keyword-demand',
  'keyword-rising',
  'packages-downloads',
  'rank-drop',
  'rank-lost',
  'rank-page',
  'rank-top10',
  'site-stale',
  'site-thin',
  'trends-kw-move',
  'trends-kw-rising',
  'x-hot',
  // Step 2b signals (topic-signals.ts, source-signals.ts) and a forum group of questions (`forum:<topic id>`).
  'asked-often',
  'new-topic',
  'other-market',
  'people-also-ask',
  'site-search',
  'topic-hot',
  'topic-rise',
  'youtube-hot',
  // A growth point a Skill of the daily analysis found (skill-analysis.ts, `skill:<skill id>:<kind>:<hash>`).
  'skill',
  'forum',
  'connect',
  'content',
  'created',
  'draft',
  'field',
  'ga4',
  'growth-google',
  'gsc',
  'handoff',
  'id',
  'keyword',
  'locale',
  'lock',
  'manual',
  'metadata',
  'missing',
  'mock-google-run',
  'nocobase-editorial-v1',
  'nocoreach',
  'pick',
  'repo',
  'saved',
  'topic',
  'upload',
  'docs',
  'http',
  'https',
  'data',
  'node',
  'file',
  'mailto',
  'sc-domain',
  'site',
  'socks5',
  'socks5h',
  'ytsearch5',
  'urn',
  'beh',
  'mob',
  'ref',
  'res',
]);

it('classifies every literal snapshot prefix and the task/report namespace factories', () => {
  const root = path.resolve(import.meta.dirname, '../../server/nocoreach');
  const unclassified = new Set<string>();
  const found = new Set<string>();
  const check = (prefix: string, file: string) => {
    found.add(prefix);
    if (
      !PROJECT_SNAPSHOTS.has(prefix) &&
      !SHARED_SNAPSHOTS.has(prefix) &&
      !NON_SNAPSHOT_PREFIXES.has(prefix)
    )
      unclassified.add(`${file}: ${prefix}`);
  };
  for (const file of readdirSync(root, { recursive: true }) as string[]) {
    if (!file.endsWith('.ts') || file.startsWith('demo-data/')) continue;
    const source = ts.createSourceFile(
      file,
      readFileSync(path.join(root, file), 'utf8'),
      ts.ScriptTarget.Latest,
      true,
    );
    const visit = (node: ts.Node) => {
      const text = ts.isStringLiteralLike(node)
        ? node.text
        : ts.isTemplateExpression(node)
          ? node.head.text
          : '';
      // A sort value ("traffic:desc", Domain overview's keyword sorts) is not a storage namespace.
      const prefix = /^[a-z][a-z0-9-]*:(?:asc|desc)$/.test(text)
        ? undefined
        : /^([a-z][a-z0-9-]*):/.exec(text)?.[1];
      if (prefix) check(prefix, file);
      // TaskService.key(kind, project, task, id) constructs nr-task-${kind}:... dynamically.
      if (
        file.startsWith('execution/') &&
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        node.expression.name.text === 'key' &&
        node.arguments.length >= 3 &&
        ts.isStringLiteralLike(node.arguments[0]!)
      )
        check(`nr-task-${node.arguments[0]!.text}`, file);
      if (
        ts.isNewExpression(node) &&
        ['GoogleReportCache', 'Ga4ReportCache'].includes(
          node.expression.getText(source),
        )
      ) {
        const namespace = node.arguments?.[1];
        expect(
          !namespace || ts.isStringLiteralLike(namespace),
          `${file}: report namespace must be explicit`,
        ).toBe(true);
        check(
          namespace && ts.isStringLiteralLike(namespace)
            ? namespace.text
            : 'ga4-reports',
          file,
        );
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  expect([...unclassified].sort()).toEqual([]);
  expect(found.has('nr-task-op')).toBe(true);
  expect(found.has('google-local-reports')).toBe(true);
  expect(
    [...PROJECT_SNAPSHOTS].filter((key) => SHARED_SNAPSHOTS.has(key)),
  ).toEqual([]);
});
