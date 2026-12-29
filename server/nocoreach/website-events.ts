// Universal GA4 Events & Conversion analytics builder for NocoReach.
// Organizes business events across the 4-stage progressive journey
// (Attention -> Evaluation -> Adoption -> Conversion) plus Friction/Errors,
// supports OR-deduplicated session counts per stage/funnel step via GA4
// `eventName IN [...]` queries, and computes single-event attribution.

import {
  classifyEventTier,
  deriveSiteVersionGroups,
  isAutomaticGa4Event,
  isBusinessEventTier,
  normalizeEventConfig,
  parseGa4CustomDimensions,
  RECOMMENDED_CUSTOM_DIMENSIONS,
  suggestedDimensionsForEvent,
  type CoreEventTier,
  type CustomDimensionInfo,
  type EventFunnelStepConfig,
  type EventTier,
  type ProjectEventConfig,
} from '../../shared/event-taxonomy.js';
import { providerOf } from './ai-providers.js';

export type Ga4Row = Record<string, unknown>;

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
  /** OR-deduplicated sessions that triggered at least one event in this tier. */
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
  /** Whether count represents deduplicated sessions (OR semantics) or raw event occurrences. */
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

export type StepSessionMetric = {
  currentSessions: number;
  previousSessions: number | null;
  currentUsers: number;
  previousUsers: number | null;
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

export type EventsOverviewData = {
  totals: {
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
  tiers: EventTierSummary[];
  funnel: EventFunnelStep[];
  daily: EventDailyPoint[];
  events: EventRow[];
  siteVersions: SiteVersionComparisonRow[];
  config: ProjectEventConfig;
  readiness: EventReadiness;
  complete: boolean;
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

export type EventAttributionData = {
  eventName: string;
  tier: EventTier;
  totals: {
    current: { events: number; users: number; keyEvents: number } | null;
    previous: { events: number; users: number; keyEvents: number } | null;
    sessions: number;
    sessionRate: number | null;
  };
  daily: { date: string; events: number; users: number; keyEvents: number }[];
  previousDaily: {
    date: string;
    events: number;
    users: number;
    keyEvents: number;
  }[];
  channels: EventAttributionChannel[];
  sources: EventAttributionSource[];
  landingPages: EventAttributionPage[];
  pages: EventAttributionPage[];
  availableParams: CustomDimensionInfo[];
  activeParam: CustomDimensionInfo | null;
  paramBreakdown: EventParamRow[];
};

const n = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};

const s = (v: unknown) => (typeof v === 'string' ? v : '');

const fmtDay = (d: string) =>
  d.length === 8 ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}` : d;

const pctChange = (cur: number, prev: number | null): number | null => {
  if (prev === null || prev <= 0) return null;
  return (cur - prev) / prev;
};

const ratio = (num: number, den: number | null | undefined): number | null => {
  if (!den || den <= 0) return null;
  return num / den;
};

export const CORE_TIERS: readonly CoreEventTier[] = [
  'attention',
  'evaluation',
  'adoption',
  'conversion',
  'friction',
];

/**
 * Resolves the event sets that need OR-deduplicated GA4 session queries:
 * each active progressive/friction tier plus any custom funnel steps of kind 'events'.
 */
export function resolveOrSessionGroups(input: {
  eventRows: Ga4Row[];
  config?: unknown;
}): Array<{ key: string; events: string[] }> {
  const config = normalizeEventConfig(input.config);
  const byName = new Map<string, { events: number; keyEvents: number }>();
  for (const r of input.eventRows) {
    const name = s(r.eventName).trim();
    if (!name) continue;
    const period = s(r.dateRange) || 'current';
    if (period === 'previous') continue;
    const cur = byName.get(name) || { events: 0, keyEvents: 0 };
    cur.events += n(r.eventCount);
    cur.keyEvents += n(r.keyEvents);
    byName.set(name, cur);
  }

  const tierEvents = new Map<CoreEventTier, string[]>();
  for (const t of CORE_TIERS) tierEvents.set(t, []);

  for (const [name, counts] of byName.entries()) {
    if (counts.events <= 0) continue;
    const tier = classifyEventTier(name, {
      keyEvents: counts.keyEvents,
      config,
    });
    if (tierEvents.has(tier as CoreEventTier)) {
      tierEvents.get(tier as CoreEventTier)!.push(name);
    }
  }

  const groups: Array<{ key: string; events: string[] }> = [];
  const seen = new Set<string>();
  const addGroup = (events: string[]) => {
    const sorted = [...new Set(events.filter(Boolean))].sort();
    if (!sorted.length) return;
    const key = sorted.join('\u0001');
    if (seen.has(key)) return;
    seen.add(key);
    groups.push({ key, events: sorted });
  };

  for (const t of CORE_TIERS) {
    addGroup(tierEvents.get(t)!);
  }
  for (const step of config.funnel) {
    if (step.kind === 'events' && step.events?.length) {
      addGroup(step.events);
    }
  }
  return groups;
}

export function eventGroupKey(events: readonly string[]): string {
  return [...new Set(events.filter(Boolean))].sort().join('\u0001');
}

export function buildEventsOverview(input: {
  window: {
    start: string;
    end: string;
    previousStart: string;
    previousEnd: string;
    all?: boolean;
  };
  totalsRows: Ga4Row[];
  eventRows: Ga4Row[];
  dailySessionRows: Ga4Row[];
  dailyEventRows: Ga4Row[];
  /** Optional host x event rows and host session rows for V3 vs V2 site-group comparison. */
  hostSessionRows?: Ga4Row[];
  hostEventRows?: Ga4Row[];
  /** Optional map of eventGroupKey(eventNames) -> OR-deduplicated GA4 session counts. */
  groupSessions?: Record<string, StepSessionMetric>;
  metadata: unknown;
  metadataAvailable: boolean;
  config?: unknown;
  complete: boolean;
}): EventsOverviewData {
  const config = normalizeEventConfig(input.config);
  const w = input.window;
  const hasPrevious = !w.all;
  const groupSessions = input.groupSessions || {};

  // Totals for current and previous periods.
  const totByPeriod = new Map<string, Ga4Row>();
  for (const r of input.totalsRows) {
    totByPeriod.set(s(r.dateRange) || 'current', r);
  }
  const curTot = totByPeriod.get('current') || {};
  const prevTot = hasPrevious ? totByPeriod.get('previous') || null : null;

  const curSessions = n(curTot.sessions);
  const prevSessions = prevTot ? n(prevTot.sessions) : null;
  const curEngaged = n(curTot.engagedSessions);
  const prevEngaged = prevTot ? n(prevTot.engagedSessions) : null;
  const curUsers = n(curTot.activeUsers);
  const prevUsers = prevTot ? n(prevTot.activeUsers) : null;
  const curKeyEvents = n(curTot.keyEvents);
  const prevKeyEvents = prevTot ? n(prevTot.keyEvents) : null;

  // Merge event rows across current and previous date ranges.
  const byEvent = new Map<
    string,
    {
      events: number;
      previousEvents: number;
      users: number;
      previousUsers: number;
      keyEvents: number;
    }
  >();
  for (const r of input.eventRows) {
    const name = s(r.eventName).trim();
    if (!name) continue;
    const period = s(r.dateRange) || 'current';
    const cur = byEvent.get(name) || {
      events: 0,
      previousEvents: 0,
      users: 0,
      previousUsers: 0,
      keyEvents: 0,
    };
    if (period === 'previous') {
      cur.previousEvents += n(r.eventCount);
      cur.previousUsers += n(r.activeUsers);
    } else {
      cur.events += n(r.eventCount);
      cur.users += n(r.activeUsers);
      cur.keyEvents += n(r.keyEvents);
    }
    byEvent.set(name, cur);
  }

  const events: EventRow[] = [];
  const autoKeyEvents: string[] = [];

  for (const [eventName, counts] of byEvent.entries()) {
    if (counts.events <= 0 && counts.previousEvents <= 0) continue;
    const isAutomatic = isAutomaticGa4Event(eventName);
    const tier = classifyEventTier(eventName, {
      keyEvents: counts.keyEvents,
      config,
    });
    if (isAutomatic && counts.keyEvents > 0) {
      autoKeyEvents.push(eventName);
    }
    const previousEvents = hasPrevious ? counts.previousEvents : null;
    events.push({
      eventName,
      tier,
      isAutomatic,
      isKeyEvent: counts.keyEvents > 0,
      events: counts.events,
      previousEvents,
      change: pctChange(counts.events, previousEvents),
      users: counts.users,
      previousUsers: hasPrevious ? counts.previousUsers : null,
      keyEvents: counts.keyEvents,
      eventsPerUser: ratio(counts.events, counts.users),
      userRate: ratio(counts.users, curUsers),
      sessionRate: ratio(counts.events, curSessions),
    });
  }

  // Sort: pinned events first, then by current event count descending.
  const pinnedIndex = new Map(config.pinnedEvents.map((e, i) => [e, i]));
  events.sort((a, b) => {
    const pa = pinnedIndex.has(a.eventName)
      ? pinnedIndex.get(a.eventName)!
      : Infinity;
    const pb = pinnedIndex.has(b.eventName)
      ? pinnedIndex.get(b.eventName)!
      : Infinity;
    if (pa !== pb) return pa - pb;
    return b.events - a.events || a.eventName.localeCompare(b.eventName);
  });

  // Aggregate tier summaries with OR-deduplicated sessions when available.
  const tiers: EventTierSummary[] = CORE_TIERS.map((tier) => {
    const matched = events.filter((e) => e.tier === tier);
    const activeNames = matched
      .filter((e) => e.events > 0)
      .map((e) => e.eventName);
    const curSum = matched.reduce((acc, e) => acc + e.events, 0);
    const prevSum = hasPrevious
      ? matched.reduce((acc, e) => acc + (e.previousEvents ?? 0), 0)
      : null;
    const orMetric = activeNames.length
      ? groupSessions[eventGroupKey(activeNames)]
      : undefined;
    const dedupSessions = orMetric
      ? Math.min(
          curSessions || orMetric.currentSessions,
          orMetric.currentSessions,
        )
      : activeNames.length === 0
        ? 0
        : null;
    const prevDedupSessions =
      hasPrevious && orMetric && orMetric.previousSessions !== null
        ? orMetric.previousSessions
        : null;
    return {
      tier,
      events: curSum,
      previousEvents: prevSum,
      change: pctChange(curSum, prevSum),
      sessions: dedupSessions,
      previousSessions: prevDedupSessions,
      sessionsChange:
        dedupSessions !== null
          ? pctChange(dedupSessions, prevDedupSessions)
          : null,
      sessionsRate:
        dedupSessions !== null ? ratio(dedupSessions, curSessions) : null,
      eventNames: matched.map((e) => e.eventName),
      sessionRate: ratio(curSum, curSessions),
    };
  });

  const businessRows = events.filter(
    (e) =>
      !e.isAutomatic &&
      isBusinessEventTier(e.tier) &&
      config.tiers[e.eventName] !== 'ignore',
  );
  const businessEvents = businessRows.reduce((acc, e) => acc + e.events, 0);
  const previousBusinessEvents = hasPrevious
    ? businessRows.reduce((acc, e) => acc + (e.previousEvents ?? 0), 0)
    : null;

  // Build progressive OR-deduplicated conversion funnel (custom config or smart 4-stage default).
  const eventMap = new Map(events.map((e) => [e.eventName, e]));
  const tierById = new Map(tiers.map((t) => [t.tier, t]));

  const hasAttentionEvents = tierById.get('attention')!.eventNames.length > 0;
  const funnelStepsInput: EventFunnelStepConfig[] = config.funnel.length
    ? config.funnel
    : [
        { id: 'sessions', label: 'sessions', kind: 'sessions' },
        ...(hasAttentionEvents
          ? [
              {
                id: 'attention',
                label: 'attention',
                kind: 'events' as const,
                events: tierById.get('attention')!.eventNames,
              },
            ]
          : [{ id: 'engaged', label: 'engaged', kind: 'engaged' as const }]),
        ...(tierById.get('evaluation')!.eventNames.length
          ? [
              {
                id: 'evaluation',
                label: 'evaluation',
                kind: 'events' as const,
                events: tierById.get('evaluation')!.eventNames,
              },
            ]
          : []),
        ...(tierById.get('adoption')!.eventNames.length
          ? [
              {
                id: 'adoption',
                label: 'adoption',
                kind: 'events' as const,
                events: tierById.get('adoption')!.eventNames,
              },
            ]
          : []),
        ...(tierById.get('conversion')!.eventNames.length
          ? [
              {
                id: 'conversion',
                label: 'conversion',
                kind: 'events' as const,
                events: tierById.get('conversion')!.eventNames,
              },
            ]
          : []),
      ];

  const rawFunnel = funnelStepsInput.map((step) => {
    if (step.kind === 'sessions') {
      return {
        ...step,
        deduplicated: true,
        count: curSessions,
        previousCount: prevSessions,
      };
    }
    if (step.kind === 'engaged') {
      return {
        ...step,
        deduplicated: true,
        count: curEngaged,
        previousCount: prevEngaged,
      };
    }
    const names = (step.events || []).filter(Boolean);
    const activeNames = names.filter(
      (nm) => (eventMap.get(nm)?.events ?? 0) > 0,
    );
    const orMetric =
      groupSessions[eventGroupKey(names)] ??
      (activeNames.length
        ? groupSessions[eventGroupKey(activeNames)]
        : undefined);

    if (orMetric) {
      const clamped =
        curSessions > 0
          ? Math.min(curSessions, orMetric.currentSessions)
          : orMetric.currentSessions;
      return {
        ...step,
        deduplicated: true,
        count: clamped,
        previousCount: hasPrevious ? orMetric.previousSessions : null,
      };
    }

    // Fallback when OR-deduplicated GA4 step query was not available: sum event counts.
    const stepEvents = names
      .map((name) => eventMap.get(name))
      .filter((e): e is EventRow => Boolean(e));
    const count = stepEvents.reduce((acc, e) => acc + e.events, 0);
    const previousCount = hasPrevious
      ? stepEvents.reduce((acc, e) => acc + (e.previousEvents ?? 0), 0)
      : null;
    return { ...step, deduplicated: false, count, previousCount };
  });

  const startCount = rawFunnel[0]?.count ?? 0;
  const funnel: EventFunnelStep[] = rawFunnel.map((step, i) => ({
    ...step,
    change: pctChange(step.count, step.previousCount),
    rateFromStart:
      i === 0 ? (startCount > 0 ? 1 : null) : ratio(step.count, startCount),
    rateFromPrevious:
      i === 0
        ? startCount > 0
          ? 1
          : null
        : ratio(step.count, rawFunnel[i - 1]?.count),
  }));

  // Build daily trend series by tier.
  const tierLookup = new Map(events.map((e) => [e.eventName, e.tier]));
  const dailyMap = new Map<string, EventDailyPoint>();
  const ensureDay = (date: string) => {
    let slot = dailyMap.get(date);
    if (!slot) {
      slot = {
        date,
        sessions: 0,
        attention: 0,
        evaluation: 0,
        adoption: 0,
        conversion: 0,
        friction: 0,
        businessTotal: 0,
      };
      dailyMap.set(date, slot);
    }
    return slot;
  };

  for (const r of input.dailySessionRows) {
    const date = fmtDay(s(r.date));
    if (!date || date < w.start || date > w.end) continue;
    ensureDay(date).sessions += n(r.sessions);
  }

  for (const r of input.dailyEventRows) {
    const date = fmtDay(s(r.date));
    const name = s(r.eventName).trim();
    if (!date || !name || date < w.start || date > w.end) continue;
    if (config.tiers[name] === 'ignore') continue;
    const count = n(r.eventCount);
    const tier = tierLookup.get(name) ?? classifyEventTier(name, { config });
    if (tier === 'automatic') continue;
    const slot = ensureDay(date);
    if (tier === 'attention') slot.attention += count;
    else if (tier === 'evaluation') slot.evaluation += count;
    else if (tier === 'adoption') slot.adoption += count;
    else if (tier === 'conversion') slot.conversion += count;
    else if (tier === 'friction') slot.friction += count;
    slot.businessTotal += count;
  }

  const daily = [...dailyMap.values()].sort((a, b) =>
    a.date.localeCompare(b.date),
  );

  // Readiness diagnostics from GA4 metadata + detected events.
  const registeredDimensions = parseGa4CustomDimensions(input.metadata);
  const registeredEventParams = new Set(
    registeredDimensions
      .filter((d) => d.scope === 'event')
      .map((d) => d.parameterName),
  );
  const missingRecommendedDimensions = RECOMMENDED_CUSTOM_DIMENSIONS.filter(
    (d) => !registeredEventParams.has(d.parameterName),
  ).map((d) => d.parameterName);

  const customEventCount = events.filter(
    (e) => !e.isAutomatic && e.events > 0,
  ).length;

  // Build V3 vs V2 site-version comparison when both host families are active.
  const hostSessionsMap = new Map<string, number>();
  for (const r of input.hostSessionRows || []) {
    const h = s(r.hostName).trim().toLowerCase();
    if (!h || h === '(not set)') continue;
    hostSessionsMap.set(h, (hostSessionsMap.get(h) || 0) + n(r.sessions));
  }
  const versionGroups = deriveSiteVersionGroups([...hostSessionsMap.keys()]);
  const hostToGroup = new Map<string, 'v3' | 'v2'>();
  for (const g of versionGroups) {
    for (const h of g.hosts) hostToGroup.set(h, g.id);
  }
  const siteVersions: SiteVersionComparisonRow[] = versionGroups.map((g) => {
    const row: SiteVersionComparisonRow = {
      id: g.id,
      hosts: g.hosts,
      sessions: g.hosts.reduce(
        (acc, h) => acc + (hostSessionsMap.get(h) || 0),
        0,
      ),
      attention: 0,
      evaluation: 0,
      adoption: 0,
      conversion: 0,
      friction: 0,
      businessEvents: 0,
      conversionRate: null,
    };
    return row;
  });
  const versionById = new Map(siteVersions.map((v) => [v.id, v]));
  if (siteVersions.length > 0) {
    for (const r of input.hostEventRows || []) {
      const h = s(r.hostName).trim().toLowerCase();
      const gid = hostToGroup.get(h);
      if (!gid) continue;
      const name = s(r.eventName).trim();
      if (!name || config.tiers[name] === 'ignore') continue;
      const tier = tierLookup.get(name) ?? classifyEventTier(name, { config });
      if (tier === 'automatic') continue;
      const cnt = n(r.eventCount);
      const slot = versionById.get(gid)!;
      if (tier === 'attention') slot.attention += cnt;
      else if (tier === 'evaluation') slot.evaluation += cnt;
      else if (tier === 'adoption') slot.adoption += cnt;
      else if (tier === 'conversion') slot.conversion += cnt;
      else if (tier === 'friction') slot.friction += cnt;
      slot.businessEvents += cnt;
    }
    for (const v of siteVersions) {
      v.conversionRate = ratio(v.conversion, v.sessions);
    }
  }

  return {
    totals: {
      sessions: curSessions,
      previousSessions: prevSessions,
      engagedSessions: curEngaged,
      previousEngagedSessions: prevEngaged,
      users: curUsers,
      previousUsers: prevUsers,
      keyEvents: curKeyEvents,
      previousKeyEvents: prevKeyEvents,
      businessEvents,
      previousBusinessEvents,
    },
    tiers,
    funnel,
    daily,
    events,
    siteVersions,
    config,
    readiness: {
      registeredDimensions,
      missingRecommendedDimensions,
      autoKeyEvents,
      customEventCount,
      metadataAvailable: input.metadataAvailable,
    },
    complete: input.complete,
  };
}

export function buildEventAttribution(input: {
  eventName: string;
  window: {
    start: string;
    end: string;
    previousStart: string;
    previousEnd: string;
    all?: boolean;
  };
  totalsRows: Ga4Row[];
  dailyRows: Ga4Row[];
  channelRows: Ga4Row[];
  channelSessionRows: Ga4Row[];
  sourceRows: Ga4Row[];
  landingRows: Ga4Row[];
  pageRows: Ga4Row[];
  paramRows: Ga4Row[];
  availableParams: CustomDimensionInfo[];
  activeParam: CustomDimensionInfo | null;
  config?: unknown;
}): EventAttributionData {
  const config = normalizeEventConfig(input.config);
  const w = input.window;
  const hasPrevious = !w.all;

  const totByPeriod = new Map<
    string,
    { events: number; users: number; keyEvents: number }
  >();
  for (const r of input.totalsRows) {
    const p = s(r.dateRange) || 'current';
    totByPeriod.set(p, {
      events: n(r.eventCount),
      users: n(r.activeUsers),
      keyEvents: n(r.keyEvents),
    });
  }
  const currentTot = totByPeriod.get('current') || {
    events: 0,
    users: 0,
    keyEvents: 0,
  };
  const previousTot = hasPrevious ? totByPeriod.get('previous') || null : null;

  const totalEventCount = currentTot.events || 0;

  // Channel sessions map to compute conversion rate per acquisition channel.
  const channelSessionsMap = new Map<string, number>();
  let totalSessions = 0;
  for (const r of input.channelSessionRows) {
    const ch = s(r.sessionDefaultChannelGroup) || '(not set)';
    const sess = n(r.sessions);
    channelSessionsMap.set(ch, (channelSessionsMap.get(ch) || 0) + sess);
    totalSessions += sess;
  }

  const channels: EventAttributionChannel[] = input.channelRows
    .map((r) => {
      const channel = s(r.sessionDefaultChannelGroup) || '(not set)';
      const events = n(r.eventCount);
      const users = n(r.activeUsers);
      const keyEvents = n(r.keyEvents);
      const channelSessions = channelSessionsMap.get(channel) || 0;
      return {
        channel,
        events,
        users,
        keyEvents,
        share: totalEventCount > 0 ? events / totalEventCount : 0,
        channelSessions,
        conversionRate: ratio(events, channelSessions),
      };
    })
    .filter((r) => r.events > 0)
    .sort((a, b) => b.events - a.events)
    .slice(0, 20);

  const sources: EventAttributionSource[] = input.sourceRows
    .map((r) => {
      const source = s(r.sessionSource) || '(direct)';
      const medium = s(r.sessionMedium) || '(none)';
      const events = n(r.eventCount);
      return {
        source,
        medium,
        ai: providerOf(source, medium) || null,
        events,
        users: n(r.activeUsers),
        keyEvents: n(r.keyEvents),
        share: totalEventCount > 0 ? events / totalEventCount : 0,
      };
    })
    .filter((r) => r.events > 0)
    .sort((a, b) => b.events - a.events)
    .slice(0, 25);

  const landingPages: EventAttributionPage[] = input.landingRows
    .map((r) => {
      const path = s(r.landingPagePlusQueryString) || '/';
      const events = n(r.eventCount);
      return {
        path,
        events,
        users: n(r.activeUsers),
        keyEvents: n(r.keyEvents),
        share: totalEventCount > 0 ? events / totalEventCount : 0,
      };
    })
    .filter((r) => r.events > 0)
    .sort((a, b) => b.events - a.events)
    .slice(0, 20);

  const pages: EventAttributionPage[] = input.pageRows
    .map((r) => {
      const host = s(r.hostName);
      const path = s(r.pagePath) || '/';
      const events = n(r.eventCount);
      return {
        ...(host ? { host } : {}),
        path,
        events,
        users: n(r.activeUsers),
        keyEvents: n(r.keyEvents),
        share: totalEventCount > 0 ? events / totalEventCount : 0,
      };
    })
    .filter((r) => r.events > 0)
    .sort((a, b) => b.events - a.events)
    .slice(0, 20);

  const paramBreakdown: EventParamRow[] = input.activeParam
    ? input.paramRows
        .map((r) => {
          const val = s(r[input.activeParam!.apiName]) || '(not set)';
          const events = n(r.eventCount);
          return {
            value: val,
            events,
            users: n(r.activeUsers),
            keyEvents: n(r.keyEvents),
            share: totalEventCount > 0 ? events / totalEventCount : 0,
          };
        })
        .filter((r) => r.events > 0)
        .sort((a, b) => b.events - a.events)
        .slice(0, 25)
    : [];

  const daily: EventAttributionData['daily'] = [];
  const previousDaily: EventAttributionData['previousDaily'] = [];
  for (const r of input.dailyRows) {
    const date = fmtDay(s(r.date));
    const period = s(r.dateRange) || 'current';
    const point = {
      date,
      events: n(r.eventCount),
      users: n(r.activeUsers),
      keyEvents: n(r.keyEvents),
    };
    if (period === 'previous') {
      if (hasPrevious && date >= w.previousStart && date <= w.previousEnd) {
        previousDaily.push(point);
      }
    } else if (date >= w.start && date <= w.end) {
      daily.push(point);
    }
  }
  daily.sort((a, b) => a.date.localeCompare(b.date));
  previousDaily.sort((a, b) => a.date.localeCompare(b.date));

  const tier = classifyEventTier(input.eventName, {
    keyEvents: currentTot.keyEvents,
    config,
  });

  return {
    eventName: input.eventName,
    tier,
    totals: {
      current: currentTot,
      previous: previousTot,
      sessions: totalSessions,
      sessionRate: ratio(currentTot.events, totalSessions),
    },
    daily,
    previousDaily,
    channels,
    sources,
    landingPages,
    pages,
    availableParams: input.availableParams,
    activeParam: input.activeParam,
    paramBreakdown,
  };
}

export { suggestedDimensionsForEvent };
