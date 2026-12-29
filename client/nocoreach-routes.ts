import { runtimesRoute, modelsRoute, usageRoute } from '@nocobase/app-plugin-agents/client/routes';
import { demoModeRoutes } from '@nocobase/app-plugin-demo-mode/client';
import { CONTENT_WORKSHOP } from './lib/features.js';
// NocoReach's business pages keep the classic portal paths (apps/portal/src/routes.tsx), so links inside them keep
// working. The top menu is 洞察 → 机会 → 任务, 网站与产品, 搜索与市场, 社区, AI 团队 and 设置. Settings lists Members,
// Roles, API keys and the other settings as peers. Business pages use
// `authz: 'skip'`; official Agents pages retain their page/settings grants. MemberGate and each server action also check
// NocoReach access independently.
// Old addresses that moved redirect as they did before.
//
// A data page is in the menu once its source is connected (client/components/app-shell/nav-sources.tsx); its address
// opens it either way, with the page's own prompt to connect.
import {
  Activity,
  AtSign,
  Clock,
  Bookmark,
  Bot,
  ChartNoAxesCombined,
  ClipboardCheck,
  Earth,
  Link2,
  Files,
  Github,
  Globe,
  Hash,
  Lightbulb,
  ListTodo,
  MessageCircle,
  MessagesSquare,
  MessageSquareText,
  Newspaper,
  NotebookPen,
  Package,
  DatabaseZap,
  Plug,
  Search,
  Slack,
  SlidersHorizontal,
  Sparkles,
  TrendingUp,
  Users,
  WandSparkles,
  Workflow,
  Globe2,
  Store,
  Settings2,
  Shapes,
  KeyRound,
  BookHeart,
  TvMinimalPlay,
  Youtube,
} from 'lucide-react';
import { createElement, Fragment, type ComponentType } from 'react';
import { Navigate } from 'react-router';
import {
  defineAppRoutes,
  type AppClientRouteContribution,
  type AppClientRouteDefinition,
  type AppClientRoutePageDefinition,
} from '@nocobase/app-client/plugins';

import { useNocoReachLocale } from './i18n/index.js';
import { MODELS_ACCESS, RUNNER_ACCESS, RUNTIMES_ACCESS, USAGE_ACCESS } from './pages/agents/access.js';

type Loader = () => Promise<{ default: ComponentType<object> }>;

// Every NocoReach page sits behind the member and project gates the classic layout had (pages/nocoreach-page.tsx).
const gated =
  (
    load: () => Promise<{ default: ComponentType<object> }>,
    fullHeight = false,
    projectRequired = true,
  ): Loader =>
  async () => {
    const [{ default: Page }, { NocoReachPage }] = await Promise.all([
      load(),
      import('./pages/nocoreach-page.js'),
    ]);
    return {
      default: function NocoReachRoute(props: object) {
        useNocoReachLocale();
        return createElement(
          NocoReachPage,
          { fullHeight, projectRequired },
          createElement(Page, props),
        );
      },
    };
  };

// The runtimes page with what "shared with the team" and "owner only" mean under its list (2026-10-21 user decision).
const withRuntimesSharing: Loader = async () => {
  const [{ default: Page }, { RuntimesSharing }] = await Promise.all([
    runtimesRoute.componentLoader() as Promise<{ default: ComponentType<object> }>,
    import('./pages/agents/runtimes-sharing.js'),
  ]);
  return {
    default: function RuntimesPage(props: object) {
      return createElement(Fragment, null, createElement(Page, props), createElement(RuntimesSharing));
    },
  };
};

const redirect =
  (to: string): Loader =>
  () =>
    Promise.resolve({
      default: () => createElement(Navigate, { to, replace: true }),
    });

const page = (
  name: string,
  path: string,
  load: () => Promise<{ default: ComponentType<object> }>,
  navigation?: { title: string; icon?: ComponentType<{ className?: string }>; order?: number; tag?: string },
): AppClientRoutePageDefinition => ({
  name,
  path,
  auth: 'required',
  authz: { resource: { type: 'page', id: name }, action: 'access' },
  componentLoader: gated(load, false, !['members', 'keys', 'demo-data'].includes(name)),
  ...(navigation ? { navigation } : {}),
});

const moved = (name: string, path: string, to: string): AppClientRouteDefinition => ({
  name,
  path,
  auth: 'required',
  authz: 'skip',
  componentLoader: redirect(to),
});

const group = (
  name: string,
  title: string,
  icon: ComponentType<{ className?: string }>,
  order: number,
  children: AppClientRouteDefinition[],
): AppClientRouteDefinition => ({ name, navigation: { title, icon, order }, children });

const nav = (key: string) => `nocoreach.nav.${key}`;

export const nocoReachRoutes: AppClientRouteContribution = defineAppRoutes([
  // The main line, without a group title.
  page('growth-overview', '/home', () => import('./pages/strategy/index.js'), { title: nav('insights'), icon: Sparkles, order: 1 }),
  // Adapt into short posts (Content workshop v4, 2026-11-13) opens the workshop's What to make step over a Trending now
  // opportunity.
  { ...page('opportunity-library', '/opportunities', () => import('./pages/strategy/library.js'), { title: nav('opportunities'), icon: Lightbulb, order: 2 }), children: CONTENT_WORKSHOP ? [{ name: 'opportunity-repurpose', path: 'repurpose', auth: 'required', authz: 'skip', componentLoader: () => import('./pages/workshop/pick.js') } satisfies AppClientRouteDefinition] : [] },
  {...page('action-center', '/actions', () => import('./pages/optimization-work.js'), { title: nav('tasks'), icon: ListTodo, order: 3 }), children:[{name:'task-create',path:'new',auth:'required',authz:{resource:{type:'page',id:'task-create'},action:'access'},componentLoader:gated(() => import('./pages/task-create.js'))}]},
  // The article's reading page covers the task (RouteChildPage) at /actions/:taskId/article; it renders inside the task
  // page, which already passed the gates.
  // Process this one (Content workshop's step 2 over the task, 2026-11-13) opens from a blog article task's live card.
  { ...page('task-work', '/actions/:taskId', () => import('./pages/task-work.js')), children: [{ name: 'task-article', path: 'article', auth: 'required', authz: 'skip', componentLoader: () => import('./pages/task-detail/article-reader.js') }, ...(CONTENT_WORKSHOP ? [{ name: 'task-repurpose', path: 'repurpose', auth: 'required', authz: 'skip', componentLoader: () => import('./pages/workshop/pick.js') } satisfies AppClientRouteDefinition] : [])] },
  // Content workshop (2026-11-13 user decision): a sibling of Tasks right below it, not a child route, so it renders on
  // its own and the Tasks badge stays. Choose content to process and Brand and templates open as dialogs over it.
  // Hidden while CONTENT_WORKSHOP is off (client/lib/features.ts).
  ...(CONTENT_WORKSHOP ? [
  { ...page('content-workshop', '/workshop', () => import('./pages/workshop/index.js'), { title: nav('workshop'), icon: Shapes, order: 3.2 }), children: [
    { name: 'workshop-pick', path: 'new', auth: 'required', authz: 'skip', componentLoader: () => import('./pages/workshop/pick.js') },
    { name: 'workshop-brand', path: 'brand', auth: 'required', authz: 'skip', componentLoader: () => import('./pages/workshop/brand.js') },
  ] } satisfies AppClientRouteDefinition,
  ] : []),
  // 成果 is a dashboard; 全部成果 covers it at /results/all. A result's drawer opens over whichever of the two it was
  // opened from, so it is declared under both.
  { ...page('result-list', '/results', () => import('./pages/results/index.js'), { title: nav('results'), icon: ChartNoAxesCombined, order: 3.5 }), children: [
    { name: 'result-all', path: 'all', auth: 'required', authz: 'skip', componentLoader: () => import('./pages/results/all.js'), children: [
      { ...page('result-all-detail', ':taskId', () => import('./pages/results/detail.js')), authz: { resource: { type: 'page', id: 'result-detail' }, action: 'access' } },
    ] },
    page('result-detail', ':taskId', () => import('./pages/results/detail.js')),
  ] },
  page('opportunity-explore', '/home/explore', () => import('./pages/strategy/index.js')),

  group('nav-site', nav('site'), Globe2, 4, [
    page('content-index', '/content', () => import('./pages/content-index.js'), { title: nav('pages'), icon: Files, order: 2 }),
    page('website-performance', '/website', () => import('./pages/data-website/index.js'), { title: nav('traffic'), icon: Globe, order: 1 }),
    page('website-events', '/events', () => import('./pages/data-events/index.js'), { title: nav('events'), icon: Activity, order: 1.5 }),
    page('site-audit', '/audit', () => import('./pages/site-audit.js'), { title: nav('audit'), icon: ClipboardCheck, order: 3 }),
    page('data-github', '/data/github', () => import('./pages/data-github/index.js'), { title: nav('github'), icon: Github, order: 4 }),
    page('data-downloads', '/data/downloads', () => import('./pages/data-downloads/index.js'), { title: nav('downloads'), icon: Package, order: 5 }),
  ]),
  // Keywords and AI search are the hands-on tools among pages that show data, so they come first, tagged with what they
  // work on, SEO and GEO (2026-11-05 user decision); the menu's structure and every other group stay as they were.
  group('nav-search', nav('search'), Store, 5, [
    // Keywords › Detail covers whichever tab of Keywords opened it (RouteChildPage), at that tab's URL plus /detail. It
    // renders inside the Keywords page, which already passed the gates; gated() would wrap it in a second content
    // container, and the layer would cover that empty container instead of the page.
    { ...page('saved-keywords', '/keywords', () => import('./pages/saved-keywords.js'), { title: nav('keywords'), icon: Bookmark, order: 1, tag: nav('seoTag') }), children: [{ name: 'keyword-detail', path: 'detail', auth: 'required', authz: 'skip', componentLoader: () => import('./pages/keyword-detail.js') }] },
    page('ai-search', '/ai-search', () => import('./pages/ai-search.js'), { title: nav('aiSearch'), icon: MessageSquareText, order: 2, tag: nav('geoTag') }),
    page('search-growth', '/seo-opportunities', () => import('./pages/search-performance/index.js'), { title: nav('searchPerformance'), icon: Search, order: 3 }),
    page('data-trends', '/trends', () => import('./pages/data-trends.js'), { title: nav('trends'), icon: TrendingUp, order: 4 }),
    page('domain-overview', '/research/domain', () => import('./pages/competitors-page.js'), { title: nav('competitors'), icon: Earth, order: 5 }),
    // Backlinks (2026-11-09 user request: a menu entry of its own): link profiles and the link gap through DataForSEO.
    page('backlinks', '/backlinks', () => import('./pages/backlinks.js'), { title: nav('backlinks'), icon: Link2, order: 6 }),
  ]),
  group('nav-community', nav('community'), MessagesSquare, 6, [
    page('data-community', '/data/community', () => import('./pages/data-community.js'), { title: nav('forum'), icon: MessagesSquare, order: 1 }),
    page('data-hackernews', '/data/hackernews', () => import('./pages/data-hackernews.js'), { title: nav('hackerNews'), icon: Newspaper, order: 2 }),
    page('data-reddit', '/data/reddit', () => import('./pages/data-reddit.js'), { title: nav('reddit'), icon: MessageCircle, order: 3 }),
    page('data-x', '/data/x', () => import('./pages/data-x.js'), { title: nav('x'), icon: AtSign, order: 4 }),
    page('data-discord', '/data/discord', () => import('./pages/data-discord.js'), { title: nav('discord'), icon: Hash, order: 5 }),
    page('data-slack', '/data/slack', () => import('./pages/data-slack.js'), { title: nav('slack'), icon: Slack, order: 6 }),
    page('data-xiaohongshu', '/data/xiaohongshu', () => import('./pages/data-xiaohongshu.js'), { title: nav('xiaohongshu'), icon: BookHeart, order: 7 }),
    page('data-bilibili', '/data/bilibili', () => import('./pages/data-bilibili.js'), { title: nav('bilibili'), icon: TvMinimalPlay, order: 8 }),
    page('data-youtube', '/data/youtube', () => import('./pages/data-youtube.js'), { title: nav('youtube'), icon: Youtube, order: 9 }),
  ]),
  group('nav-ai', nav('aiTeam'), Sparkles, 7, [
    // Agent: who does the work above four tabs (local agents, runtimes, model services, usage). The runtimes, model
    // services and usage tabs are the Agents plugin's own pages under its own grants. The chat agent's settings open as
    // a dialog over the page.
    { ...page('agents', '/agents', () => import('./pages/agents/index.js'), { title: nav('agent'), icon: Bot, order: 1 }), children: [
      { ...page('runner-agents', 'runner', () => import('./pages/agents/runner.js')), authz: RUNNER_ACCESS },
      { ...runtimesRoute, path: 'runtimes', authz: RUNTIMES_ACCESS, componentLoader: gated(withRuntimesSharing) },
      { ...modelsRoute, authz: MODELS_ACCESS, path: 'models', componentLoader: gated(modelsRoute.componentLoader) },
      { ...usageRoute, authz: USAGE_ACCESS, path: 'usage', componentLoader: gated(usageRoute.componentLoader) },
      page('online-agent-new', 'chat/new', () => import('./online-agent/edit.js')),
      page('online-agent-edit', 'chat/:onlineAgentId', () => import('./online-agent/edit.js')),
    ] },
    page('playbooks', '/playbooks', () => import('./pages/playbooks.js'), { title: nav('playbooks'), icon: Workflow, order: 3 }),
    page('skills', '/skills', () => import('./pages/skills.js'), { title: nav('skills'), icon: WandSparkles, order: 4 }),
    // 项目知识 has two tabs, 记忆 and 知识库; each opens its dialogs and drawer over itself.
    { ...page('project-settings', '/project', () => import('./pages/project-knowledge/index.js'), { title: nav('projectKnowledge'), icon: NotebookPen, order: 5 }), children: [
      { name: 'project-memory', path: 'memory', auth: 'required', authz: 'skip', componentLoader: () => import('./pages/project-knowledge/memory.js'), children: [
        { name: 'project-memory-edit', path: 'edit', auth: 'required', authz: 'skip', componentLoader: () => import('./pages/project-knowledge/memory-edit.js') },
        { name: 'project-memory-generate', path: 'generate', auth: 'required', authz: 'skip', componentLoader: () => import('./pages/project-knowledge/memory-generate.js') },
      ] },
      { name: 'project-knowledge-base', path: 'knowledge', auth: 'required', authz: 'skip', componentLoader: () => import('./pages/project-knowledge/knowledge-base.js'), children: [
        { name: 'project-knowledge-new', path: 'new', auth: 'required', authz: 'skip', componentLoader: () => import('./pages/project-knowledge/knowledge-add.js') },
        { name: 'project-knowledge-item', path: ':itemId', auth: 'required', authz: 'skip', componentLoader: () => import('./pages/project-knowledge/knowledge-item.js') },
      ] },
    ] },
    page('analysis-rules', '/rules', () => import('./pages/analysis-rules.js'), { title: nav('analysisRules'), icon: SlidersHorizontal, order: 6 }),
  ]),
  group('nav-settings', nav('settings'), Settings2, 8, [
    {
      name: 'schedules',
      path: '/schedules',
      auth: 'required',
      // Match the official Scheduler API; membership alone does not grant task administration.
      authz: {
        resource: { type: 'page', id: 'scheduler.schedules' },
        action: 'access',
      },
      navigation: { title: 'schedules.title', icon: Clock, order: 6 },
      componentLoader: gated(() => import('./pages/schedules/index.js'), true),
      // The time dialog and the run history drawer open over the list.
      children: [
        {
          name: 'schedule-edit',
          path: ':scheduleId/edit',
          componentLoader: () => import('./pages/schedules/edit.js'),
        },
        {
          name: 'schedule-detail',
          path: ':scheduleId',
          componentLoader: () => import('./pages/schedules/history.js'),
        },
      ],
    },
    page('data-connections', '/connections', () => import('./pages/source-connections.js'), { title: nav('connections'), icon: Plug, order: 1 }),
    ...demoModeRoutes([
      page('demo-data', '/demo-data', () => import('./pages/demo-management/index.js'), { title: nav('demoData'), icon: DatabaseZap, order: 7 }),
    ]),
    { ...page('proxy-profiles', '/proxy-profiles', () => import('./pages/network.js'), { title: nav('proxyProfiles'), icon: Globe2, order: 5 }), children: [
      { name: 'network-proxy', path: 'proxy', componentLoader: () => import('./pages/proxy-profiles/proxy-form.js') },
      { name: 'proxy-profile-new', path: 'new', componentLoader: () => import('./pages/proxy-profiles/edit.js') },
      { name: 'proxy-profile-edit', path: ':profileId/edit', componentLoader: () => import('./pages/proxy-profiles/edit.js') },
    ] },
    { ...page('members', '/members', () => import('./pages/members.js'), { title: nav('members'), icon: Users, order: 2 }), children: [
      { name: 'member-invite', path: 'invite', componentLoader: () => import('./pages/access/invite-form.js') },
      // Role paths come before :memberId/roles so /members/roles/roles opens the role, not a member.
      { name: 'role-new', path: 'roles/new', componentLoader: () => import('./pages/access/role-form.js') },
      { name: 'role-edit', path: 'roles/:roleKey', componentLoader: () => import('./pages/access/role-form.js') },
      { name: 'member-roles', path: ':memberId/roles', componentLoader: () => import('./pages/access/member-form.js') },
      { name: 'member-password', path: ':memberId/password', componentLoader: () => import('./pages/access/member-password.js') },
    ] },
    { ...page('keys', '/keys', () => import('./pages/access/keys.js'), { title: nav('apiKeys'), icon: KeyRound, order: 4 }), authz: { resource: { type: 'page', id: 'members' }, action: 'access' }, children: [
        { name: 'key-new', path: 'new', componentLoader: () => import('./pages/access/key-form.js') },
        { name: 'key-history', path: ':ownerId/:keyId', componentLoader: () => import('./pages/access/key-history.js') },
    ] },
  ]),

  // Old addresses.
  moved('flows-legacy', '/flows', '/playbooks'),
  moved('online-agents-legacy', '/agents/online', '/agents'),
  moved('online-agent-new-legacy', '/agents/online/new', '/agents/chat/new'),
  // Settings held the runtimes, model services and usage pages for one release (2026-10-22).
  moved('runtimes-legacy', '/runtimes', '/agents/runtimes'),
  moved('runtimes-connect-legacy', '/runtimes/connect', '/agents/runtimes/connect'),
  moved('models-legacy', '/models', '/agents/models'),
  moved('usage-legacy', '/usage', '/agents/usage'),
  moved('network-settings', '/network', '/proxy-profiles'),
  moved('data-overview', '/data', '/home'),
  moved('data-chat', '/data/chat', '/data/discord'),
  moved('keyword-research', '/research/keywords', '/keywords?tab=research'),
  moved('project-strategy', '/project/strategy', '/home'),
  moved('insights-opportunities', '/insights', '/home'),
  moved('action-plan', '/action-plan', '/actions'),
  page('search-overview-legacy', '/seo-opportunities/overview', () => import('./pages/search-performance/index.js')),
  page('search-performance-legacy', '/seo-opportunities/performance', () => import('./pages/search-performance/index.js')),
  moved('search-opportunities-legacy', '/seo-opportunities/opportunities', '/keywords'),
  moved('website-overview', '/website/overview', '/website'),
  moved('website-sources', '/website/sources', '/website'),
  moved('website-conversion', '/website/conversion', '/website'),
  moved('website-pages', '/website/pages', '/website?tab=pages'),
]);
