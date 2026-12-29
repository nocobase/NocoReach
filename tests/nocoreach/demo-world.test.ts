// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { demoContent } from '../../server/nocoreach/demo-data/content';
import {
  acmeGrowthBriefs,
  crmGrowthBriefs,
} from '../../server/nocoreach/demo-data/growth-briefs';
import { opportunityHistory } from '../../server/nocoreach/demo-data/opportunities';
import { GROWTH_CATEGORIES, GROWTH_KINDS } from '../../shared/growth';
import { worldResponse } from '../../server/nocoreach/demo-data/world';
import { World } from '../../server/nocoreach/demo-data/world/world';
import { propertyId } from '../../server/nocoreach/demo-data/world/google';
import {
  result as backlinksResult,
  specification as backlinksSpec,
} from '../../server/nocoreach/backlinks-service';
import {
  result as domainResult,
  specification as domainSpec,
} from '../../server/nocoreach/domain-service';
import {
  compare,
  type Partition,
} from '../../server/nocoreach/execution/effect';

const now = Date.parse('2026-10-28T12:00:00Z');

describe.each(['zh-CN', 'en-US'])(
  'the complete %s demo edition',
  (language) => {
    const content = demoContent(language);

    it('gives every hot discussion and video opportunity the post its Sources link opens', () => {
      for (const which of ['main', 'second'] as const) {
        const { insights } = opportunityHistory(
          { language, clock: { now: new Date(now) } } as never,
          content,
          which,
          [],
          [],
        );
        const hot = insights!.items.filter((c) =>
          ['hot-discussion', 'hot-video'].includes(c.growth?.kind ?? ''),
        );
        expect(hot.length).toBeGreaterThan(0);
        for (const card of hot) {
          const signal = insights!.evidence.signals!.items.find((s) =>
            card.signalIds!.includes(s.key),
          )!;
          expect(signal.url).toMatch(/reddit|youtube|ycombinator/u);
          expect(signal.title).not.toBe(card.title);
        }
      }
    });
    it('gives both projects distinct, linked stories and every result state without real product branding', () => {
      expect(JSON.stringify(content)).not.toMatch(/nocobase|nococrm/i);
      for (const which of ['main', 'second'] as const) {
        const project = content.projects[which];
        const world = new World({ id: which, ...project, language }, now);
        const stories =
          which === 'main' ? content.stories : content.secondTasks;
        const opportunities =
          which === 'main'
            ? content.opportunities
            : content.secondOpportunities!;
        const documents =
          which === 'main' ? content.documents : content.secondDocuments!;
        expect(stories.length).toBeGreaterThanOrEqual(20);
        expect(new Set(stories.map((s) => s.key)).size).toBe(stories.length);
        expect(new Set(stories.map((s) => s.state))).toEqual(
          new Set(['todo', 'doing', 'review', 'done']),
        );
        expect(
          new Set(
            stories
              .filter((s) => s.state === 'done' && !s.archived)
              .map((s) => s.outcome),
          ),
        ).toEqual(
          new Set(['up', 'down', 'flat', 'insufficient', 'waiting', undefined]),
        );
        expect(stories.some((s) => s.rejected)).toBe(true);
        expect(stories.some((s) => s.cancelled)).toBe(true);
        expect(stories.some((s) => s.archived)).toBe(true);
        for (const story of stories) {
          expect(
            world.page(story.path),
            `${which}: ${story.key}: ${story.path}`,
          ).toBeDefined();
          if (story.age)
            expect(world.page(story.path)!.published).toBeGreaterThan(
              story.age,
            );
          expect(story.comments.length).toBeGreaterThanOrEqual(1);
          expect(story.brief).toContain(
            language === 'en-US' ? 'Acceptance criteria' : '验收条件',
          );
          expect(story.caseStudy.document.length).toBeGreaterThan(
            language === 'en-US' ? 700 : 220,
          );
          if (story.state === 'done' || story.state === 'review') {
            expect(story.draft).toContain(story.caseStudy.document);
            expect(story.draft).not.toBe(story.brief);
          }
          if (story.previousDraft) {
            expect(story.previousDraft.length).toBeGreaterThan(
              language === 'en-US' ? 500 : 180,
            );
            expect(story.previousDraft).toContain(
              language === 'en-US' ? 'Open review issues' : '初稿待复核',
            );
            expect(story.draft).not.toContain(story.previousDraft);
          }
        }
        expect(documents.length).toBeGreaterThanOrEqual(8);
        // Two handed off and two ignored; the pending ones are growth points of the four categories (2026-11-10).
        expect(opportunities.briefs).toHaveLength(4);
        expect(opportunities.watches).toHaveLength(6);
        for (const brief of opportunities.briefs)
          expect(world.page(brief[6])).toBeDefined();
        const growth = (which === 'main' ? acmeGrowthBriefs : crmGrowthBriefs)(
          new Date(now),
        );
        expect(growth).toHaveLength(which === 'main' ? 25 : 14);
        const lang = language === 'en-US' ? 'en' : 'zh';
        const kinds = growth.map((brief) => brief.growth(lang).kind);
        // Acme has two or more of each category; with Acme CRM every kind is shown.
        if (which === 'main') {
          const categories = growth.map((brief) => brief.growth(lang).category);
          for (const category of GROWTH_CATEGORIES)
            expect(
              categories.filter((c) => c === category).length,
            ).toBeGreaterThanOrEqual(2);
          // To do keeps about the proportion of the approved mockup, not mostly Content optimization; the rest are
          // under Handled (2026-11-10 review).
          const todo = growth.filter((brief) => !brief.ignored),
            count = (category: string) =>
              todo.filter((brief) => brief.growth(lang).category === category)
                .length;
          expect(count('trending')).toBeGreaterThanOrEqual(4);
          expect(count('new-content')).toBe(3);
          expect(count('competitor-gaps')).toBeGreaterThanOrEqual(3);
          expect(count('competitor-gaps')).toBeLessThanOrEqual(4);
          expect(count('optimize')).toBeLessThanOrEqual(3);
          // Most worth a look today is a trending one of high priority, as is another, so both lead To do.
          const leading = todo.filter(
            (brief) =>
              brief.priority === 'high' &&
              brief.growth(lang).category === 'trending',
          );
          expect(leading.map((brief) => brief.key)).toContain(
            opportunities.lead,
          );
          expect(leading.length).toBeGreaterThanOrEqual(2);
          const crm = crmGrowthBriefs(new Date(now)).map(
            (brief) => brief.growth(lang).kind,
          );
          expect([...new Set([...kinds, ...crm])].sort()).toEqual(
            Object.keys(GROWTH_KINDS).sort(),
          );
        }
        for (const brief of growth) {
          const g = brief.growth(lang);
          expect(g.figures.length).toBeGreaterThanOrEqual(1);
          expect(g.figures.length).toBeLessThanOrEqual(4);
          expect(g.evidence!.rows.length).toBeLessThanOrEqual(10);
          expect(g.evidence!.total).toBeGreaterThanOrEqual(
            g.evidence!.rows.length,
          );
          // The list's line states the size of the growth; a title never says to keep traffic (2026-11-10 review).
          expect(brief.reason[lang]).toMatch(/\d/u);
          expect(brief.title[lang]).not.toMatch(/保住|留住|守住|\bkeep\b/iu);
        }
        expect(JSON.stringify(growth.map((b) => b.growth(lang)))).not.toMatch(
          /nocobase|nococrm/i,
        );
        expect(world.queries.length).toBeGreaterThanOrEqual(50);
        expect(world.research.length).toBeGreaterThanOrEqual(40);
        for (const query of world.queries)
          expect(world.page(query.path)).toBeDefined();
        for (const question of world.aiQuestions)
          for (const path of question.cites)
            expect(world.page(path)).toBeDefined();
        for (const page of world.site.pages)
          for (const path of page.links ?? [])
            expect(
              Boolean(world.page(path) || world.site.missing?.includes(path)),
            ).toBe(true);
        for (const source of world.analytics.sources)
          for (const [path] of source.lands ?? [])
            expect(world.page(path)).toBeDefined();
        const script = JSON.stringify({
          site: world.site,
          repository: world.repository,
          forum: world.forum,
          media: world.youtube,
          questions: world.aiQuestions,
        });
        expect(script).not.toMatch(/nocobase|nococrm/i);
      }
      expect(content.secondTasks.map((s) => s.title)).not.toEqual(
        content.stories.slice(0, 20).map((s) => s.title),
      );
    });

    it('connects the Acme import opportunity to recent unanswered customer questions', () => {
      const world = new World(
        { id: 'main', ...content.projects.main, language },
        now,
      );
      const imports = world.forum.topics.filter((topic) =>
        topic.tags?.includes('excel-import'),
      );
      expect(imports).toHaveLength(5);
      expect(imports.every((topic) => topic.opened <= 14)).toBe(true);
      expect(imports.filter((topic) => topic.posts.length === 1)).toHaveLength(
        3,
      );
      expect(acmeGrowthBriefs(new Date(now))[0].path).toBe(
        '/docs/import-excel',
      );
      const query = world.queries.find(
        (q) =>
          q.q ===
          (language === 'en-US'
            ? 'project management software'
            : '專案管理軟體'),
      );
      expect(query).toMatchObject({ path: '/', position: 6, rank: { by: -5 } });
      expect(JSON.stringify(world.site)).not.toMatch(
        /low.code|no.code|低代码|数据建模/i,
      );
      expect(world.competitors.map((c) => c.domain)).toEqual([
        'nimbus.example',
        'tasks.example',
      ]);
    });

    it('answers Google with a page and title of its own for every result, in the market script', async () => {
      const market =
        language === 'zh-CN'
          ? { location_code: 2158, language_code: 'zh-TW' }
          : { location_code: 2840, language_code: 'en' };
      for (const which of ['main', 'second'] as const) {
        const project = { id: which, ...content.projects[which], language };
        for (const k of new World(project, now).research.slice(0, 15)) {
          const response = await worldResponse(
            project,
            'https://api.dataforseo.com/v3/serp/google/organic/live/advanced',
            {
              method: 'POST',
              body: JSON.stringify([
                { keyword: k.keyword, depth: 10, ...market },
              ]),
            },
            now,
          );
          const items: {
            domain: string;
            url: string;
            title: string;
            breadcrumb: string;
            website_name: string;
          }[] = (await response.json()).tasks[0].result[0].items.filter(
            (i: { type: string }) => i.type === 'organic',
          );
          const label = `${which}: ${k.keyword}`;
          expect(new Set(items.map((i) => i.title)).size, label).toBe(
            items.length,
          );
          expect(new Set(items.map((i) => i.url)).size, label).toBe(
            items.length,
          );
          for (const i of items) {
            expect(i.website_name, label).toBeTruthy();
            expect(i.breadcrumb.startsWith(`https://${i.domain}`), label).toBe(
              true,
            );
          }
          // The Chinese demo's market is Taiwan: no Simplified-only characters in its titles.
          if (language === 'zh-CN')
            expect(items.map((i) => i.title).join(' '), label).not.toMatch(
              /[与项务团队时间说导个们发会录评论实际费历区]/,
            );
        }
      }
    });

    it("pages through a site's ranking keywords in the sort Domain overview asks for", async () => {
      const project = { id: 'main', ...content.projects.main, language };
      const market =
        language === 'zh-CN'
          ? { locationCode: 2158, language: 'zh-TW' }
          : { locationCode: 2840, language: 'en' };
      const read = async (offset: number, sort?: string) => {
        const spec = domainSpec({
          view: 'keywords',
          target: 'nocobase.com',
          ...market,
          offset,
          sort,
        });
        const raw = await (
          await worldResponse(
            project,
            `https://api.dataforseo.com/v3/${spec.path}`,
            { method: 'POST', body: JSON.stringify([spec.request]) },
            now,
          )
        ).json();
        return domainResult(raw, spec).result;
      };
      const first = await read(0);
      const total = first.totalCount;
      expect(total).toBeGreaterThan(100);
      const all = [...first.items];
      for (let offset = 100; offset < total; offset += 100)
        all.push(...(await read(offset)).items);
      expect(all).toHaveLength(total);
      expect(new Set(all.map((i: any) => i.keyword)).size).toBe(total);
      const traffic = all.map((i: any) => i.traffic);
      expect(traffic).toEqual([...traffic].sort((a, b) => b - a));
      const volume = (await read(0, 'volume:asc')).items.map(
        (i: any) => i.volume,
      );
      expect(volume).toEqual([...volume].sort((a, b) => a - b));
    });

    it('answers every Search & market › Backlinks lookup the way the service reads it', async () => {
      const project = { id: 'main', ...content.projects.main, language };
      const ask = async (path: string, body: unknown) =>
        (
          await worldResponse(
            project,
            `https://api.dataforseo.com/v3/${path}`,
            { method: 'POST', body: JSON.stringify([body]) },
            now,
          )
        ).json();
      const target = new URL(new World(project, now).origin).hostname;
      const runs: Record<string, any> = {};
      for (const view of ['overview', 'links', 'domains', 'pages']) {
        const spec = backlinksSpec({ view, target });
        const raw = spec.requests
          ? await Promise.all(
              spec.requests.map((q: { path: string; body: unknown }) =>
                ask(q.path, q.body),
              ),
            )
          : await ask(spec.path, spec.request);
        runs[view] = backlinksResult(raw, spec);
        expect(runs[view].status, view).toBe('completed');
      }
      expect(runs.overview.result.summary.rank).toBeLessThanOrEqual(100);
      expect(runs.overview.result.history.length).toBeGreaterThan(6);
      expect(runs.links.result.items.some((r: any) => r.spam >= 40)).toBe(true);
      expect(runs.links.result.items.some((r: any) => r.isLost)).toBe(false);
      expect(
        runs.links.result.items.some((r: any) => r.dofollow === false),
      ).toBe(true);
      expect(runs.domains.result.items.length).toBeGreaterThan(0);
      // Link gap against the demo's competitors: each has its own sites, some shared.
      const gapSpec = backlinksSpec({
        view: 'gap',
        target,
        competitors: ['nimbus.example', 'tasks.example'],
      });
      const gap = backlinksResult(
        await Promise.all(
          gapSpec.requests.map((q: { path: string; body: unknown }) =>
            ask(q.path, q.body),
          ),
        ),
        gapSpec,
      );
      expect(gap.status).toBe('completed');
      expect(gap.result.items.length).toBeGreaterThan(0);
      expect(
        gap.result.items.some((r: any) => r.competitors.length === 2),
      ).toBe(true);
      expect(
        gap.result.items.some((r: any) => r.competitors.length === 1),
      ).toBe(true);
      expect(runs.pages.result.items.length).toBeGreaterThan(0);
    });

    it('answers the step 2b lookups: site search, Google Ads search volume and topic stories', async () => {
      const ask = async (
        which: 'main' | 'second',
        url: string,
        body?: unknown,
      ) => {
        const project = { id: which, ...content.projects[which], language };
        return (
          await worldResponse(
            project,
            url,
            body ? { method: 'POST', body: JSON.stringify(body) } : {},
            now,
          )
        ).json();
      };
      const siteSearch = async (which: 'main' | 'second') => {
        const world = new World(
          { id: which, ...content.projects[which], language },
          now,
        );
        return ask(
          which,
          `https://analyticsdata.googleapis.com/v1beta/properties/${propertyId(world)}:runReport`,
          {
            dateRanges: [{ startDate: '28daysAgo', endDate: 'yesterday' }],
            dimensions: [{ name: 'searchTerm' }],
            metrics: [{ name: 'eventCount' }, { name: 'totalUsers' }],
            dimensionFilter: {
              filter: {
                fieldName: 'eventName',
                stringFilter: { value: 'view_search_results' },
              },
            },
          },
        );
      };
      // Acme's site has site search off, so GA4 answers no terms; Acme CRM's visitors search for a few.
      expect((await siteSearch('main')).rows ?? []).toHaveLength(0);
      const crm = await siteSearch('second');
      expect(crm.rows.length).toBeGreaterThanOrEqual(5);
      expect(crm.rows[0].dimensionValues[0].value).toBe(
        language === 'en-US' ? 'merge duplicate contacts' : '合并重复联系人',
      );
      // Google Ads search volume on the Standard queue: posting returns a task, reading it twelve months a keyword.
      const posted = await ask(
        'main',
        'https://api.dataforseo.com/v3/keywords_data/google_ads/search_volume/task_post',
        [
          {
            keywords: ['ガントチャート', 'タスク管理'],
            location_code: 2392,
            language_code: 'ja',
          },
        ],
      );
      expect(posted.tasks[0].cost).toBe(0.06);
      const read = await ask(
        'main',
        `https://api.dataforseo.com/v3/keywords_data/google_ads/search_volume/task_get/${posted.tasks[0].id}`,
      );
      const volumes = read.tasks[0].result;
      expect(volumes.map((r: { keyword: string }) => r.keyword)).toEqual([
        'ガントチャート',
        'タスク管理',
      ]);
      expect(volumes[0].search_volume).toBeGreaterThan(0);
      expect(volumes[0].monthly_searches).toHaveLength(12);
      // A followed topic's Hacker News story opens with its comments, which name products.
      const stories = await ask(
        'main',
        'https://hn.algolia.com/api/v1/search?query=%22project%20management%22&tags=story&hitsPerPage=20',
      );
      expect(stories.hits.length).toBeGreaterThan(0);
      const story = await ask(
        'main',
        `https://hn.algolia.com/api/v1/items/${stories.hits[0].objectID}`,
      );
      expect(story.title).toBe(stories.hits[0].title);
      expect(story.children.length).toBeGreaterThan(0);
    });

    it('keeps CRM sources and GitHub scoped to CRM, offline and in the imported language', async () => {
      const project = {
        id: 'crm-project',
        ...content.projects.second,
        language,
      };
      const network = vi
        .spyOn(globalThis, 'fetch')
        .mockRejectedValue(new Error('Unexpected live network'));
      try {
        const html = await (
          await worldResponse(
            project,
            'https://crm.acme.example/docs/lead-routing',
            {},
            now,
          )
        ).text();
        expect(html).toContain(
          language === 'en-US' ? 'Lead routing' : '线索分配',
        );
        expect(html).not.toContain('https://acme.example/');
        const forum = await (
          await worldResponse(
            project,
            'https://community.crm.acme.example/latest.json',
            {},
            now,
          )
        ).json();
        expect(forum.topic_list.topics.length).toBeGreaterThan(10);
        const issues = await (
          await worldResponse(
            project,
            'https://api.github.com/repos/acme/crm/issues?state=all&per_page=100',
            {},
            now,
          )
        ).json();
        expect(issues.length).toBeGreaterThan(10);
        expect(JSON.stringify(issues)).toContain(
          language === 'en-US' ? 'quote' : '报价',
        );
        const wrongRepo = await worldResponse(
          project,
          'https://api.github.com/repos/acme/acme',
          {},
          now,
        );
        expect(wrongRepo.status).toBe(404);
        await expect(
          worldResponse(project, 'https://outside.invalid/', {}, now),
        ).rejects.toThrow();
        expect(network).not.toHaveBeenCalled();
      } finally {
        network.mockRestore();
      }
    });

    it('keeps daily analytics totals consistent and exposes different movements', () => {
      for (const which of ['main', 'second'] as const) {
        const world = new World(
          { id: which, ...content.projects[which], language },
          now,
        );
        const date = '2026-10-26';
        const visits = world.visitsOn(date);
        const total = visits.reduce((sum, item) => sum + item.sessions, 0);
        expect(total).toBeGreaterThan(0);
        expect(Math.abs(total - world.sessionsOn(date))).toBeLessThanOrEqual(1);
        expect(world.visitsOn(date)).toEqual(visits);
        const changes = world.site.pages.flatMap((p) => p.changes ?? []);
        expect(changes.some((c) => c.kind === 'step' && c.to > 1)).toBe(true);
        expect(changes.some((c) => c.kind === 'step' && c.to < 1)).toBe(true);
        expect(changes.some((c) => c.kind === 'launch')).toBe(true);
      }
    });

    it.each([
      ['main', '/docs/guests', 'up'],
      ['second', '/pricing', 'down'],
    ] as const)(
      'measures %s %s from source data in either language',
      async (which, path, conclusion) => {
        const project = { id: which, ...content.projects[which], language };
        const response = await worldResponse(
          project,
          `https://www.googleapis.com/webmasters/v3/sites/sc-domain%3A${project.domain}/searchAnalytics/query`,
          {
            method: 'POST',
            body: JSON.stringify({
              startDate: '2026-10-07',
              endDate: '2026-10-21',
              dimensions: ['date', 'query', 'page'],
              rowLimit: 25000,
            }),
          },
          now,
        );
        const data = (await response.json()) as {
          rows: {
            keys: string[];
            clicks: number;
            impressions: number;
            position: number;
          }[];
        };
        const dates = new Map<string, Partition>();
        for (const row of data.rows) {
          const [date, keyword, page] = row.keys;
          if (!dates.has(date))
            dates.set(date, {
              date,
              source: 'gsc',
              grain: 'query_page',
              payload: [],
            });
          dates.get(date)!.payload.push({
            keyword,
            page,
            clicks: row.clicks,
            impressions: row.impressions,
            position: row.position,
          });
        }
        const effect = compare(
          7,
          '2026-10-14',
          [`https://${project.domain}${path}`],
          [...dates.values()],
          '2026-10-24T12:00:00Z',
        );
        expect(effect.coverage?.gsc).toEqual({ baselineDays: 7, afterDays: 7 });
        expect(effect.conclusion).toBe(conclusion);
        expect(
          Math.abs(effect.gsc!.clicks[0] - effect.gsc!.clicks[1]),
        ).toBeGreaterThanOrEqual(10);
      },
    );
  },
);
