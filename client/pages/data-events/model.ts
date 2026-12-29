// Client-side types and human-readable presentation helpers for Site & product > Events.
import { $t } from '#i18n';
import {
  humanizeEventName,
  KNOWN_EVENT_META,
  KNOWN_PARAM_VALUE_KEYS,
  type ConfigurableEventTier,
  type CoreEventTier,
  type CustomDimensionInfo,
  type EventFunnelStepConfig,
  type EventTier,
  type ProjectEventConfig,
} from '../../../shared/event-taxonomy.js';
import type { SavedCopy } from '../../../shared/google-cache.js';
import type { TrafficMode, Window } from '../data-website/model';

export type {
  ConfigurableEventTier,
  CoreEventTier,
  CustomDimensionInfo,
  EventFunnelStepConfig,
  EventTier,
  ProjectEventConfig,
};

export type EventRow = {
  eventName: string;
  tier: EventTier;
  isAutomatic: boolean;
  isKeyEvent: boolean;
  events: number;
  previousEvents: number | null;
  change: number | null;
  users: number;
  previousUsers: number | null;
  keyEvents: number;
  eventsPerUser: number | null;
  userRate: number | null;
  sessionRate: number | null;
};

export type EventTierSummary = {
  tier: CoreEventTier;
  events: number;
  previousEvents: number | null;
  change: number | null;
  sessions: number | null;
  previousSessions: number | null;
  sessionsChange: number | null;
  sessionsRate: number | null;
  eventNames: string[];
  sessionRate: number | null;
};

export type EventFunnelStep = {
  id: string;
  label: string;
  kind: 'sessions' | 'engaged' | 'events';
  events?: string[];
  deduplicated: boolean;
  count: number;
  previousCount: number | null;
  change: number | null;
  rateFromStart: number | null;
  rateFromPrevious: number | null;
};

export type EventDailyPoint = {
  date: string;
  sessions: number;
  attention: number;
  evaluation: number;
  adoption: number;
  conversion: number;
  friction: number;
  businessTotal: number;
};

export type EventReadiness = {
  registeredDimensions: CustomDimensionInfo[];
  missingRecommendedDimensions: string[];
  autoKeyEvents: string[];
  customEventCount: number;
  metadataAvailable: boolean;
};

export type SiteVersionComparisonRow = {
  id: 'v3' | 'v2';
  hosts: string[];
  sessions: number;
  attention: number;
  evaluation: number;
  adoption: number;
  conversion: number;
  friction: number;
  businessEvents: number;
  conversionRate: number | null;
};

export type EventsReport = Partial<SavedCopy> & {
  connected: boolean;
  cacheExpiresAt?: number;
  cutoff?: string | null;
  settledThrough?: string | null;
  window?: Window;
  totals?: {
    sessions: number;
    previousSessions: number | null;
    engagedSessions: number;
    previousEngagedSessions: number | null;
    users: number;
    previousUsers: number | null;
    keyEvents: number;
    previousKeyEvents: number | null;
    businessEvents: number;
    previousBusinessEvents: number | null;
  };
  tiers?: EventTierSummary[];
  funnel?: EventFunnelStep[];
  daily?: EventDailyPoint[];
  events?: EventRow[];
  siteVersions?: SiteVersionComparisonRow[];
  config?: ProjectEventConfig;
  readiness?: EventReadiness;
  trafficMode?: TrafficMode;
  hosts?: string[];
  complete?: boolean;
};

export type EventAttributionChannel = {
  channel: string;
  events: number;
  users: number;
  keyEvents: number;
  share: number;
  channelSessions: number;
  conversionRate: number | null;
};

export type EventAttributionSource = {
  source: string;
  medium: string;
  ai: string | null;
  events: number;
  users: number;
  keyEvents: number;
  share: number;
};

export type EventAttributionPage = {
  host?: string;
  path: string;
  events: number;
  users: number;
  keyEvents: number;
  share: number;
};

export type EventParamRow = {
  value: string;
  events: number;
  users: number;
  keyEvents: number;
  share: number;
};

export type EventAttributionReport = Partial<SavedCopy> & {
  connected: boolean;
  cacheExpiresAt?: number;
  cutoff?: string | null;
  settledThrough?: string | null;
  window?: Window;
  eventName: string;
  tier: EventTier;
  totals?: {
    current: { events: number; users: number; keyEvents: number } | null;
    previous: { events: number; users: number; keyEvents: number } | null;
    sessions: number;
    sessionRate: number | null;
  };
  daily?: { date: string; events: number; users: number; keyEvents: number }[];
  previousDaily?: {
    date: string;
    events: number;
    users: number;
    keyEvents: number;
  }[];
  channels?: EventAttributionChannel[];
  sources?: EventAttributionSource[];
  landingPages?: EventAttributionPage[];
  pages?: EventAttributionPage[];
  availableParams?: CustomDimensionInfo[];
  activeParam?: CustomDimensionInfo | null;
  paramBreakdown?: EventParamRow[];
};

export type EventFunnelStepResult = {
  name: string;
  stepIndex: number;
  users: number;
  rateFromStart: number;
  completionRate: number;
  abandonments: number;
  abandonmentRate: number;
  breakdown: Record<string, { users: number; completionRate: number }>;
  nextActions: { action: string; users: number }[];
};

export type EventFunnelReport = Partial<SavedCopy> & {
  connected: boolean;
  cacheExpiresAt?: number;
  cutoff?: string | null;
  window?: Window;
  steps?: EventFunnelStepResult[];
  breakdowns?: string[];
  breakdownDimension?: string | null;
  openFunnel?: boolean;
};

export type EventDisplay = {
  label: string;
  description: string;
  raw: string;
  hasBuiltIn: boolean;
  isCustom: boolean;
};

export function eventDisplay(
  eventName: string,
  config?: Partial<ProjectEventConfig> | null,
): EventDisplay {
  const raw = String(eventName || '').trim();
  const known = KNOWN_EVENT_META[raw];
  const customLabel = config?.labels?.[raw]?.trim();
  const customDesc = config?.descriptions?.[raw]?.trim();

  const builtInLabel = known ? $t(known.labelKey) : '';
  const builtInDesc = known ? $t(known.descKey) : '';

  return {
    label: customLabel || builtInLabel || humanizeEventName(raw) || raw,
    description: customDesc || builtInDesc || '',
    raw,
    hasBuiltIn: Boolean(known),
    isCustom: Boolean(customLabel || customDesc),
  };
}

export function paramValueLabel(
  parameterName: string,
  rawValue: string,
): { label: string; raw: string; translated: boolean } {
  const raw = String(rawValue || '').trim();
  if (!raw || raw === '(not set)') {
    return { label: $t('dataWebsite.notSet'), raw, translated: true };
  }
  const key = KNOWN_PARAM_VALUE_KEYS[parameterName]?.[raw.toLowerCase()];
  if (key) {
    return { label: $t(key), raw, translated: true };
  }
  return { label: raw, raw, translated: false };
}

export function tierLabel(tier: EventTier): string {
  switch (tier) {
    case 'attention':
      return $t('dataEvents.tierAttention');
    case 'evaluation':
      return $t('dataEvents.tierEvaluation');
    case 'adoption':
      return $t('dataEvents.tierAdoption');
    case 'conversion':
      return $t('dataEvents.tierConversion');
    case 'friction':
      return $t('dataEvents.tierFriction');
    case 'automatic':
      return $t('dataEvents.tierAutomatic');
    default:
      return $t('dataEvents.tierOther');
  }
}

export function tierTone(
  tier: EventTier,
): 'green' | 'blue' | 'violet' | 'red' | 'slate' | 'amber' {
  switch (tier) {
    case 'attention':
      return 'violet';
    case 'evaluation':
      return 'blue';
    case 'adoption':
      return 'amber';
    case 'conversion':
      return 'green';
    case 'friction':
      return 'red';
    case 'automatic':
      return 'slate';
    default:
      return 'slate';
  }
}

export function funnelStepLabel(step: EventFunnelStep): string {
  if (step.id === 'sessions' && step.label === 'sessions') {
    return $t('dataEvents.funnelSessions');
  }
  if (step.id === 'engaged' && step.label === 'engaged') {
    return $t('dataEvents.funnelEngaged');
  }
  if (step.id === 'attention' && step.label === 'attention') {
    return $t('dataEvents.tierAttention');
  }
  if (step.id === 'evaluation' && step.label === 'evaluation') {
    return $t('dataEvents.tierEvaluation');
  }
  if (step.id === 'adoption' && step.label === 'adoption') {
    return $t('dataEvents.tierAdoption');
  }
  if (step.id === 'conversion' && step.label === 'conversion') {
    return $t('dataEvents.tierConversion');
  }
  return step.label;
}
