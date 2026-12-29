// Universal GA4 event taxonomy, progressive 4-stage journey tiering,
// human-readable display metadata, custom-dimension matching, and per-project
// event configuration helpers. Works out of the box for any GA4 property
// without hardcoding site-specific domains, while supporting per-project
// display names, notes, tier overrides, and custom conversion funnels.

export type EventTier =
  | 'attention'
  | 'evaluation'
  | 'adoption'
  | 'conversion'
  | 'friction'
  | 'automatic'
  | 'other';

export type ProgressiveTier =
  'attention' | 'evaluation' | 'adoption' | 'conversion';

export type CoreEventTier = ProgressiveTier | 'friction';

export type ConfigurableEventTier = CoreEventTier | 'ignore';

export type EventFunnelStepConfig = {
  id: string;
  label: string;
  /** Either a built-in base metric ('sessions' | 'engaged') or one or more GA4 event names (OR semantics). */
  kind: 'sessions' | 'engaged' | 'events';
  events?: string[];
};

export type ProjectEventConfig = {
  /** Per-event tier override keyed by GA4 eventName. */
  tiers: Record<string, ConfigurableEventTier>;
  /** Optional human-readable display name override keyed by GA4 eventName. */
  labels: Record<string, string>;
  /** Optional short business description override keyed by GA4 eventName. */
  descriptions: Record<string, string>;
  /** Optional custom funnel steps; when empty, NocoReach derives a smart 4-stage OR-deduplicated funnel. */
  funnel: EventFunnelStepConfig[];
  /** Preferred highlight events pinned at the top of the Events explorer. */
  pinnedEvents: string[];
};

export const EMPTY_EVENT_CONFIG: ProjectEventConfig = {
  tiers: {},
  labels: {},
  descriptions: {},
  funnel: [],
  pinnedEvents: [],
};

// Note: video_complete is intentionally NOT treated as an automatic-only event
// because custom film/product video tracking emits it as a high-value attention milestone.
export const AUTOMATIC_GA4_EVENTS = new Set([
  'page_view',
  'session_start',
  'first_visit',
  'user_engagement',
  'scroll',
  'click',
  'form_start',
  'form_submit',
  'file_download',
  'view_search_results',
  'video_start',
  'video_progress',
]);

/**
 * Built-in catalog mapping standard GA4 and common product/docs/conversion event
 * names to i18n keys for intuitive display names and plain-language descriptions.
 * Projects can override any event's label or description in ProjectEventConfig.
 */
export const KNOWN_EVENT_META: Readonly<
  Record<string, { labelKey: string; descKey: string }>
> = {
  // L1 Deep Attention (reading & video)
  engaged_read: {
    labelKey: 'dataEvents.known.engagedRead.label',
    descKey: 'dataEvents.known.engagedRead.desc',
  },
  video_play: {
    labelKey: 'dataEvents.known.videoPlay.label',
    descKey: 'dataEvents.known.videoPlay.desc',
  },
  video_milestone: {
    labelKey: 'dataEvents.known.videoMilestone.label',
    descKey: 'dataEvents.known.videoMilestone.desc',
  },
  video_complete: {
    labelKey: 'dataEvents.known.videoComplete.label',
    descKey: 'dataEvents.known.videoComplete.desc',
  },
  solution_video_play: {
    labelKey: 'dataEvents.known.solutionVideoPlay.label',
    descKey: 'dataEvents.known.solutionVideoPlay.desc',
  },
  solution_video_milestone: {
    labelKey: 'dataEvents.known.solutionVideoMilestone.label',
    descKey: 'dataEvents.known.solutionVideoMilestone.desc',
  },
  solution_video_complete: {
    labelKey: 'dataEvents.known.solutionVideoComplete.label',
    descKey: 'dataEvents.known.solutionVideoComplete.desc',
  },
  wechat_official_open: {
    labelKey: 'dataEvents.known.wechatOfficialOpen.label',
    descKey: 'dataEvents.known.wechatOfficialOpen.desc',
  },
  // L2 Active Evaluation (CTA, quickstart, docs search & AI)
  cta_click: {
    labelKey: 'dataEvents.known.ctaClick.label',
    descKey: 'dataEvents.known.ctaClick.desc',
  },
  quickstart_open: {
    labelKey: 'dataEvents.known.quickstartOpen.label',
    descKey: 'dataEvents.known.quickstartOpen.desc',
  },
  wechat_qr_open: {
    labelKey: 'dataEvents.known.wechatQrOpen.label',
    descKey: 'dataEvents.known.wechatQrOpen.desc',
  },
  wechat_code_copy: {
    labelKey: 'dataEvents.known.wechatCodeCopy.label',
    descKey: 'dataEvents.known.wechatCodeCopy.desc',
  },
  doc_search: {
    labelKey: 'dataEvents.known.docSearch.label',
    descKey: 'dataEvents.known.docSearch.desc',
  },
  doc_search_select: {
    labelKey: 'dataEvents.known.docSearchSelect.label',
    descKey: 'dataEvents.known.docSearchSelect.desc',
  },
  doc_ask_submit: {
    labelKey: 'dataEvents.known.docAskSubmit.label',
    descKey: 'dataEvents.known.docAskSubmit.desc',
  },
  doc_ask_citation_click: {
    labelKey: 'dataEvents.known.docAskCitationClick.label',
    descKey: 'dataEvents.known.docAskCitationClick.desc',
  },
  doc_ai_action: {
    labelKey: 'dataEvents.known.docAiAction.label',
    descKey: 'dataEvents.known.docAiAction.desc',
  },
  // L3 Hands-on Adoption (install / demo launch / code copy / trial start)
  demo_launch: {
    labelKey: 'dataEvents.known.demoLaunch.label',
    descKey: 'dataEvents.known.demoLaunch.desc',
  },
  solution_demo_try: {
    labelKey: 'dataEvents.known.solutionDemoTry.label',
    descKey: 'dataEvents.known.solutionDemoTry.desc',
  },
  solution_demo_open: {
    labelKey: 'dataEvents.known.solutionDemoOpen.label',
    descKey: 'dataEvents.known.solutionDemoOpen.desc',
  },
  install_cmd_copy: {
    labelKey: 'dataEvents.known.installCmdCopy.label',
    descKey: 'dataEvents.known.installCmdCopy.desc',
  },
  doc_code_copy: {
    labelKey: 'dataEvents.known.docCodeCopy.label',
    descKey: 'dataEvents.known.docCodeCopy.desc',
  },
  begin_checkout: {
    labelKey: 'dataEvents.known.beginCheckout.label',
    descKey: 'dataEvents.known.beginCheckout.desc',
  },
  // L4 Commercial Conversion
  lead_submit_success: {
    labelKey: 'dataEvents.known.leadSubmitSuccess.label',
    descKey: 'dataEvents.known.leadSubmitSuccess.desc',
  },
  partner_apply_success: {
    labelKey: 'dataEvents.known.partnerApplySuccess.label',
    descKey: 'dataEvents.known.partnerApplySuccess.desc',
  },
  wechat_qr_scan: {
    labelKey: 'dataEvents.known.wechatQrScan.label',
    descKey: 'dataEvents.known.wechatQrScan.desc',
  },
  customer_signup: {
    labelKey: 'dataEvents.known.customerSignup.label',
    descKey: 'dataEvents.known.customerSignup.desc',
  },
  commercial_order_paid: {
    labelKey: 'dataEvents.known.commercialOrderPaid.label',
    descKey: 'dataEvents.known.commercialOrderPaid.desc',
  },
  generate_lead: {
    labelKey: 'dataEvents.known.generateLead.label',
    descKey: 'dataEvents.known.generateLead.desc',
  },
  sign_up: {
    labelKey: 'dataEvents.known.signUp.label',
    descKey: 'dataEvents.known.signUp.desc',
  },
  purchase: {
    labelKey: 'dataEvents.known.purchase.label',
    descKey: 'dataEvents.known.purchase.desc',
  },
  // Friction & Errors
  lead_submit_error: {
    labelKey: 'dataEvents.known.leadSubmitError.label',
    descKey: 'dataEvents.known.leadSubmitError.desc',
  },
  partner_apply_error: {
    labelKey: 'dataEvents.known.partnerApplyError.label',
    descKey: 'dataEvents.known.partnerApplyError.desc',
  },
  // Automatic GA4 Events
  page_view: {
    labelKey: 'dataEvents.known.pageView.label',
    descKey: 'dataEvents.known.pageView.desc',
  },
  session_start: {
    labelKey: 'dataEvents.known.sessionStart.label',
    descKey: 'dataEvents.known.sessionStart.desc',
  },
  first_visit: {
    labelKey: 'dataEvents.known.firstVisit.label',
    descKey: 'dataEvents.known.firstVisit.desc',
  },
  user_engagement: {
    labelKey: 'dataEvents.known.userEngagement.label',
    descKey: 'dataEvents.known.userEngagement.desc',
  },
  scroll: {
    labelKey: 'dataEvents.known.scroll.label',
    descKey: 'dataEvents.known.scroll.desc',
  },
  click: {
    labelKey: 'dataEvents.known.click.label',
    descKey: 'dataEvents.known.click.desc',
  },
  form_start: {
    labelKey: 'dataEvents.known.formStart.label',
    descKey: 'dataEvents.known.formStart.desc',
  },
  form_submit: {
    labelKey: 'dataEvents.known.formSubmit.label',
    descKey: 'dataEvents.known.formSubmit.desc',
  },
  file_download: {
    labelKey: 'dataEvents.known.fileDownload.label',
    descKey: 'dataEvents.known.fileDownload.desc',
  },
  view_search_results: {
    labelKey: 'dataEvents.known.viewSearchResults.label',
    descKey: 'dataEvents.known.viewSearchResults.desc',
  },
  video_start: {
    labelKey: 'dataEvents.known.videoStart.label',
    descKey: 'dataEvents.known.videoStart.desc',
  },
  video_progress: {
    labelKey: 'dataEvents.known.videoProgress.label',
    descKey: 'dataEvents.known.videoProgress.desc',
  },
};

/**
 * Built-in readable i18n keys for common event parameter values (such as cta_id,
 * action, reason, zero_results, site_app) so parameter breakdowns read clearly.
 */
export const KNOWN_PARAM_VALUE_KEYS: Readonly<
  Record<string, Readonly<Record<string, string>>>
> = {
  cta_id: {
    github: 'dataEvents.paramVal.ctaGithub',
    demo: 'dataEvents.paramVal.ctaDemo',
    solution_try_online: 'dataEvents.paramVal.ctaSolutionTryOnline',
    solution_demo: 'dataEvents.paramVal.ctaSolutionDemo',
    watch_main_video: 'dataEvents.paramVal.ctaWatchMainVideo',
    studio_install: 'dataEvents.paramVal.ctaStudioInstall',
    studio_docs: 'dataEvents.paramVal.ctaStudioDocs',
    studio: 'dataEvents.paramVal.ctaStudio',
    docs: 'dataEvents.paramVal.ctaDocs',
    forum: 'dataEvents.paramVal.ctaForum',
    nocode_v2: 'dataEvents.paramVal.ctaNocodeV2',
    get_started: 'dataEvents.paramVal.ctaGetStarted',
    get_started_home: 'dataEvents.paramVal.ctaGetStartedHome',
    get_started_core: 'dataEvents.paramVal.ctaGetStartedCore',
    get_started_solutions: 'dataEvents.paramVal.ctaGetStartedSolutions',
    get_started_community: 'dataEvents.paramVal.ctaGetStartedCommunity',
    get_started_feature: 'dataEvents.paramVal.ctaGetStartedFeature',
    pricing: 'dataEvents.paramVal.ctaPricing',
    contact: 'dataEvents.paramVal.ctaContact',
    contact_pro: 'dataEvents.paramVal.ctaContactPro',
    contact_enterprise: 'dataEvents.paramVal.ctaContactEnterprise',
    contact_studio: 'dataEvents.paramVal.ctaContactStudio',
    partner: 'dataEvents.paramVal.ctaPartner',
    partner_apply_jump: 'dataEvents.paramVal.ctaPartnerApplyJump',
    find_partner_jump: 'dataEvents.paramVal.ctaFindPartnerJump',
    customer_portal: 'dataEvents.paramVal.ctaCustomerPortal',
  },
  solution_app: {
    crm: 'dataEvents.paramVal.solutionAppCrm',
    itam: 'dataEvents.paramVal.solutionAppItam',
    support: 'dataEvents.paramVal.solutionAppSupport',
    reach: 'dataEvents.paramVal.solutionAppReach',
  },
  action: {
    copy_md: 'dataEvents.paramVal.actionCopyMd',
    copy_md_link: 'dataEvents.paramVal.actionCopyMdLink',
    open_chatgpt: 'dataEvents.paramVal.actionOpenChatgpt',
    open_claude: 'dataEvents.paramVal.actionOpenClaude',
    open_ai: 'dataEvents.paramVal.actionOpenAi',
  },
  zero_results: {
    true: 'dataEvents.paramVal.zeroResultsTrue',
    false: 'dataEvents.paramVal.zeroResultsFalse',
  },
  reason: {
    invalid: 'dataEvents.paramVal.reasonInvalid',
    rate_limit: 'dataEvents.paramVal.reasonRateLimit',
    fail: 'dataEvents.paramVal.reasonFail',
  },
  site_app: {
    homepage: 'dataEvents.paramVal.siteAppHomepage',
    docs: 'dataEvents.paramVal.siteAppDocs',
    legacy_v2: 'dataEvents.paramVal.siteAppLegacyV2',
  },
  client_env: {
    standard: 'dataEvents.paramVal.clientEnvStandard',
    automated: 'dataEvents.paramVal.clientEnvAutomated',
  },
};

/** Turns a snake_case or kebab-case eventName into readable title case as a fallback. */
export function humanizeEventName(eventName: string): string {
  const clean = String(eventName || '').trim();
  if (!clean) return '';
  const words = clean.split(/[_-]+/).filter(Boolean);
  if (!words.length) return clean;
  return words
    .map((w, i) => {
      const upper = w.toUpperCase();
      if (
        ['CTA', 'AI', 'URL', 'MD', 'API', 'SDK', 'FAQ', 'PDF'].includes(upper)
      ) {
        return upper;
      }
      return i === 0
        ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()
        : w.toLowerCase();
    })
    .join(' ');
}

// Heuristic patterns for automatic classification across the 4-stage journey + friction.
const FRICTION_RE =
  /(^|_|-)(error|err|fail|failed|failure|timeout|blocked|invalid|rate_limit|404|not_found|zero_result|exception|crash)(_|-|$)/i;

const CONVERSION_RE =
  /(^|_|-)(lead_submit_success|partner_apply_success|wechat_qr_scan|customer_signup|commercial_order_paid|generate_lead|sign_up|signup|register|purchase|subscribe|subscription|book_demo|demo_booked|contact_submit|contact_success|form_success|apply_success|checkout_complete|order_complete|conversion)(_|-|$)/i;

const ADOPTION_RE =
  /(^|_|-)(demo_launch|demo_start|solution_demo_try|solution_demo_open|install_cmd_copy|doc_code_copy|copy_cmd|copy_install|trial_start|start_trial|begin_checkout|add_to_cart|download|deploy|cli_install|sdk_install|self_host|upgrade)(_|-|$)/i;

const EVALUATION_RE =
  /(^|_|-)(cta_click|quickstart_open|quickstart|wechat_qr_open|wechat_code_copy|doc_search|doc_search_select|doc_ask_submit|doc_ask_citation_click|doc_ai_action|pricing|demo|contact_click|github_click|signup_start|lead_start|get_started|search|ask|chat|ai_action|copy_md|open_chatgpt|open_claude|compare)(_|-|$)/i;

const ATTENTION_RE =
  /(^|_|-)(engaged_read|deep_read|article_read|doc_read|video_play|video_milestone|video_complete|wechat_official_open|watch|read_complete|share|bookmark|feedback)(_|-|$)/i;

export function isAutomaticGa4Event(eventName: string): boolean {
  return AUTOMATIC_GA4_EVENTS.has(String(eventName || '').trim());
}

/**
 * Classifies a GA4 event into one of the progressive journey stages:
 *   attention -> evaluation -> adoption -> conversion (+ friction / automatic / other).
 * Project overrides always win first. Known journey events keep their stage even
 * when also marked as GA4 Key Events, while unknown custom Key Events default to
 * 'conversion'.
 */
export function classifyEventTier(
  eventName: string,
  options: {
    keyEvents?: number;
    config?: Partial<ProjectEventConfig> | null;
  } = {},
): EventTier {
  const name = String(eventName || '').trim();
  if (!name) return 'other';

  const override = options.config?.tiers?.[name];
  if (override && override !== 'ignore') {
    return override;
  }
  if (override === 'ignore') {
    return 'other';
  }

  if (AUTOMATIC_GA4_EVENTS.has(name)) {
    return 'automatic';
  }

  if (FRICTION_RE.test(name)) return 'friction';
  if (CONVERSION_RE.test(name)) return 'conversion';
  if (ADOPTION_RE.test(name)) return 'adoption';
  if (EVALUATION_RE.test(name)) return 'evaluation';
  if (ATTENTION_RE.test(name)) return 'attention';
  if ((options.keyEvents ?? 0) > 0) return 'conversion';
  return 'other';
}

export function isBusinessEventTier(tier: EventTier): boolean {
  return tier !== 'automatic';
}

const EVENT_PREFERRED_PARAMS: Array<{ match: RegExp; params: string[] }> = [
  {
    match: /cta_click/i,
    params: ['cta_id', 'site_section', 'page_lang', 'site_app'],
  },
  {
    match: /engaged_read/i,
    params: ['site_app', 'site_section', 'page_lang', 'site_version'],
  },
  {
    match: /solution_video/i,
    params: ['solution_app', 'video_src', 'percent', 'page_lang', 'site_section'],
  },
  {
    match: /solution_demo/i,
    params: ['solution_app', 'site_section', 'page_lang', 'site_version'],
  },
  { match: /video_milestone/i, params: ['percent', 'video_src', 'page_lang'] },
  { match: /video/i, params: ['video_src', 'page_lang', 'site_section'] },
  { match: /doc_ai_action/i, params: ['action', 'page_lang', 'site_section'] },
  {
    match: /doc_search/i,
    params: ['zero_results', 'search_term', 'page_lang'],
  },
  {
    match: /doc_code_copy/i,
    params: ['code_lang', 'page_lang', 'site_section'],
  },
  { match: /doc_ask/i, params: ['is_followup', 'has_quote', 'page_lang'] },
  {
    match: /demo_launch/i,
    params: ['site_version', 'first_version', 'site_section', 'page_lang'],
  },
  {
    match: /install_cmd_copy/i,
    params: ['target_id', 'page_lang', 'site_section'],
  },
  {
    match: /quickstart/i,
    params: ['trigger', 'modal_id', 'page_lang', 'site_section'],
  },
  {
    match: /partner_apply/i,
    params: ['form_type', 'reason', 'country_code', 'form_lang'],
  },
  {
    match: /lead_submit/i,
    params: ['form_lang', 'reason', 'page_lang', 'site_section'],
  },
  {
    match: /wechat_qr_scan/i,
    params: [
      'orig_version',
      'orig_source',
      'orig_medium',
      'consult_code',
      'orig_landing',
    ],
  },
  {
    match: /wechat/i,
    params: [
      'consult_code',
      'first_version',
      'first_source',
      'site_version',
      'page_lang',
    ],
  },
  {
    match: /commercial|customer_signup/i,
    params: ['first_version', 'first_source', 'site_version', 'consult_code'],
  },
  {
    match: /error|fail/i,
    params: ['reason', 'form_type', 'form_lang', 'site_section'],
  },
];

const GENERAL_PARAMS = [
  'site_version',
  'first_version',
  'first_source',
  'site_app',
  'site_section',
  'page_lang',
  'client_env',
];

export type CustomDimensionInfo = {
  apiName: string;
  parameterName: string;
  uiName: string;
  scope: 'event' | 'user';
};

export function parseGa4CustomDimensions(
  metadata: unknown,
): CustomDimensionInfo[] {
  const dims =
    metadata &&
    typeof metadata === 'object' &&
    Array.isArray((metadata as { dimensions?: unknown[] }).dimensions)
      ? (metadata as { dimensions: Array<Record<string, unknown>> }).dimensions
      : [];

  const out: CustomDimensionInfo[] = [];
  for (const d of dims) {
    const apiName = typeof d?.apiName === 'string' ? d.apiName : '';
    if (
      !apiName.startsWith('customEvent:') &&
      !apiName.startsWith('customUser:')
    ) {
      continue;
    }
    const scope = apiName.startsWith('customUser:') ? 'user' : 'event';
    const parameterName = apiName.slice(apiName.indexOf(':') + 1);
    const uiName =
      typeof d?.uiName === 'string' && d.uiName.trim()
        ? d.uiName.trim()
        : parameterName;
    if (!parameterName) continue;
    out.push({ apiName, parameterName, uiName, scope });
  }
  return out;
}

export function suggestedDimensionsForEvent(
  eventName: string,
  registered: readonly CustomDimensionInfo[],
): CustomDimensionInfo[] {
  const eventScoped = registered.filter((d) => d.scope === 'event');
  if (!eventScoped.length) return [];
  const byParam = new Map(eventScoped.map((d) => [d.parameterName, d]));
  const ordered: CustomDimensionInfo[] = [];
  const seen = new Set<string>();

  const pushParam = (param: string) => {
    const dim = byParam.get(param);
    if (dim && !seen.has(dim.apiName)) {
      seen.add(dim.apiName);
      ordered.push(dim);
    }
  };

  for (const rule of EVENT_PREFERRED_PARAMS) {
    if (rule.match.test(eventName)) {
      for (const p of rule.params) pushParam(p);
    }
  }
  for (const p of GENERAL_PARAMS) pushParam(p);
  for (const d of eventScoped) {
    if (!seen.has(d.apiName)) {
      seen.add(d.apiName);
      ordered.push(d);
    }
  }
  return ordered.slice(0, 10);
}

export const RECOMMENDED_CUSTOM_DIMENSIONS = [
  { parameterName: 'cta_id', scope: 'event' as const },
  { parameterName: 'site_app', scope: 'event' as const },
  { parameterName: 'site_version', scope: 'event' as const },
  { parameterName: 'first_version', scope: 'event' as const },
  { parameterName: 'first_source', scope: 'event' as const },
  { parameterName: 'site_section', scope: 'event' as const },
  { parameterName: 'page_lang', scope: 'event' as const },
  { parameterName: 'client_env', scope: 'event' as const },
  { parameterName: 'zero_results', scope: 'event' as const },
  { parameterName: 'action', scope: 'event' as const },
  { parameterName: 'reason', scope: 'event' as const },
  { parameterName: 'percent', scope: 'event' as const },
  { parameterName: 'consult_code', scope: 'event' as const },
  { parameterName: 'orig_source', scope: 'event' as const },
  { parameterName: 'orig_version', scope: 'event' as const },
] as const;

export type SiteVersionGroup = {
  id: 'v3' | 'v2';
  hosts: string[];
};

const LEGACY_V2_HOST_RE = /(^|\.)(nocode|v2|legacy)\./i;

/**
 * Universally groups production hostnames into current (V3) vs legacy (V2) site
 * families when both are present on the same GA4 property.
 */
export function deriveSiteVersionGroups(
  hosts: readonly string[],
): SiteVersionGroup[] {
  const clean = [
    ...new Set(
      hosts
        .map((h) => h.trim().toLowerCase())
        .filter((h) => h && h !== '(not set)'),
    ),
  ];
  const v2 = clean.filter((h) => LEGACY_V2_HOST_RE.test(h));
  const v3 = clean.filter((h) => !LEGACY_V2_HOST_RE.test(h));
  if (!v2.length || !v3.length) return [];
  return [
    { id: 'v3', hosts: v3 },
    { id: 'v2', hosts: v2 },
  ];
}

const LEGACY_TIER_MAP: Record<string, ConfigurableEventTier> = {
  intent: 'adoption',
  engagement: 'evaluation',
};

const VALID_CONFIG_TIERS = new Set<ConfigurableEventTier>([
  'attention',
  'evaluation',
  'adoption',
  'conversion',
  'friction',
  'ignore',
]);

const VALID_FUNNEL_KINDS = new Set(['sessions', 'engaged', 'events']);

const asStr = (v: unknown) => (typeof v === 'string' ? v : '');

export function normalizeEventConfig(input: unknown): ProjectEventConfig {
  if (!input || typeof input !== 'object') {
    return {
      tiers: {},
      labels: {},
      descriptions: {},
      funnel: [],
      pinnedEvents: [],
    };
  }
  const raw = input as Record<string, unknown>;

  const tiers: Record<string, ConfigurableEventTier> = {};
  if (raw.tiers && typeof raw.tiers === 'object') {
    for (const [key, val] of Object.entries(
      raw.tiers as Record<string, unknown>,
    )) {
      const name = key.trim().slice(0, 100);
      const rawTier = asStr(val);
      const mapped = LEGACY_TIER_MAP[rawTier] ?? rawTier;
      if (!name || !VALID_CONFIG_TIERS.has(mapped)) {
        continue;
      }
      tiers[name] = mapped;
    }
  }

  const labels: Record<string, string> = {};
  if (raw.labels && typeof raw.labels === 'object') {
    for (const [key, val] of Object.entries(
      raw.labels as Record<string, unknown>,
    )) {
      const name = key.trim().slice(0, 100);
      const text = asStr(val).trim().slice(0, 60);
      if (name && text) labels[name] = text;
    }
  }

  const descriptions: Record<string, string> = {};
  if (raw.descriptions && typeof raw.descriptions === 'object') {
    for (const [key, val] of Object.entries(
      raw.descriptions as Record<string, unknown>,
    )) {
      const name = key.trim().slice(0, 100);
      const text = asStr(val).trim().slice(0, 160);
      if (name && text) descriptions[name] = text;
    }
  }

  const funnel: EventFunnelStepConfig[] = [];
  if (Array.isArray(raw.funnel)) {
    const seenIds = new Set<string>();
    for (let i = 0; i < raw.funnel.length && funnel.length < 8; i++) {
      const step = raw.funnel[i] as Record<string, unknown>;
      if (!step || typeof step !== 'object') continue;
      const kind = asStr(step.kind);
      if (!VALID_FUNNEL_KINDS.has(kind)) continue;
      const label = asStr(step.label).trim().slice(0, 60);
      if (!label) continue;
      const events =
        kind === 'events' && Array.isArray(step.events)
          ? [
              ...new Set(
                step.events
                  .map((e) => asStr(e).trim().slice(0, 100))
                  .filter(Boolean),
              ),
            ].slice(0, 20)
          : undefined;
      if (kind === 'events' && (!events || !events.length)) continue;
      const baseId =
        asStr(step.id)
          .trim()
          .replace(/[^a-z0-9_-]/gi, '')
          .slice(0, 32) || `step-${i + 1}`;
      const id = seenIds.has(baseId) ? `${baseId}-${i + 1}` : baseId;
      seenIds.add(id);
      funnel.push({
        id,
        label,
        kind: kind as EventFunnelStepConfig['kind'],
        ...(events ? { events } : {}),
      });
    }
  }

  const pinnedEvents = Array.isArray(raw.pinnedEvents)
    ? [
        ...new Set(
          raw.pinnedEvents
            .map((e) => asStr(e).trim().slice(0, 100))
            .filter(Boolean),
        ),
      ].slice(0, 12)
    : [];

  return { tiers, labels, descriptions, funnel, pinnedEvents };
}
