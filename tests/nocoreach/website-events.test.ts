import { describe, expect, it } from 'vitest';
import {
  classifyEventTier,
  deriveSiteVersionGroups,
  humanizeEventName,
  normalizeEventConfig,
  parseGa4CustomDimensions,
  suggestedDimensionsForEvent,
} from '../../shared/event-taxonomy.js';
import {
  buildEventAttribution,
  buildEventsOverview,
  eventGroupKey,
  resolveOrSessionGroups,
} from '../../server/nocoreach/website-events.js';

describe('event-taxonomy (4-stage progressive journey classification)', () => {
  it('classifies attention, evaluation, adoption, conversion, friction, and automatic events cleanly', () => {
    // L1 Deep attention (main brand film vs solution intro videos are tracked separately)
    expect(classifyEventTier('engaged_read')).toBe('attention');
    expect(classifyEventTier('video_play')).toBe('attention');
    expect(classifyEventTier('video_milestone')).toBe('attention');
    expect(classifyEventTier('video_complete')).toBe('attention');
    expect(classifyEventTier('solution_video_play')).toBe('attention');
    expect(classifyEventTier('solution_video_milestone')).toBe('attention');
    expect(classifyEventTier('solution_video_complete', { keyEvents: 10 })).toBe(
      'attention',
    );
    // Video complete stays in L1 Attention even if also marked as a GA4 Key Event.
    expect(classifyEventTier('video_complete', { keyEvents: 40 })).toBe(
      'attention',
    );
    // L2 Active evaluation
    expect(classifyEventTier('cta_click')).toBe('evaluation');
    expect(classifyEventTier('quickstart_open')).toBe('evaluation');
    expect(classifyEventTier('doc_search')).toBe('evaluation');
    expect(classifyEventTier('doc_ask_submit')).toBe('evaluation');
    expect(classifyEventTier('doc_ai_action')).toBe('evaluation');
    // L3 Hands-on adoption (stays adoption even when marked as GA4 Key Event)
    expect(classifyEventTier('demo_launch', { keyEvents: 12 })).toBe(
      'adoption',
    );
    expect(classifyEventTier('solution_demo_try', { keyEvents: 8 })).toBe(
      'adoption',
    );
    expect(classifyEventTier('solution_demo_open', { keyEvents: 6 })).toBe(
      'adoption',
    );
    expect(classifyEventTier('install_cmd_copy', { keyEvents: 15 })).toBe(
      'adoption',
    );
    expect(classifyEventTier('doc_code_copy', { keyEvents: 25 })).toBe(
      'adoption',
    );
    // L4 Commercial conversion (including WeChat scan and Customer Portal commercial milestones)
    expect(classifyEventTier('lead_submit_success')).toBe('conversion');
    expect(classifyEventTier('partner_apply_success')).toBe('conversion');
    expect(classifyEventTier('wechat_qr_scan')).toBe('conversion');
    expect(classifyEventTier('customer_signup')).toBe('conversion');
    expect(classifyEventTier('commercial_order_paid')).toBe('conversion');
    expect(classifyEventTier('wechat_qr_open')).toBe('evaluation');
    expect(classifyEventTier('wechat_code_copy')).toBe('evaluation');
    expect(classifyEventTier('wechat_official_open')).toBe('attention');

    // Site version grouping splits V3 vs V2 host families automatically.
    expect(
      deriveSiteVersionGroups([
        'www.nocobase.com',
        'docs.nocobase.com',
        'nocode.nocobase.com',
      ]),
    ).toEqual([
      { id: 'v3', hosts: ['www.nocobase.com', 'docs.nocobase.com'] },
      { id: 'v2', hosts: ['nocode.nocobase.com'] },
    ]);
    // Friction
    expect(classifyEventTier('lead_submit_error')).toBe('friction');
    expect(classifyEventTier('partner_apply_error')).toBe('friction');
    // Automatic GA4 events stay automatic even if misconfigured as key events.
    expect(classifyEventTier('page_view')).toBe('automatic');
    expect(classifyEventTier('page_view', { keyEvents: 1000 })).toBe(
      'automatic',
    );
    // Unknown custom events marked as key events in GA4 default to conversion.
    expect(
      classifyEventTier('custom_enterprise_request', { keyEvents: 5 }),
    ).toBe('conversion');
    // Explicit project overrides win over heuristics.
    expect(
      classifyEventTier('cta_click', {
        config: { tiers: { cta_click: 'conversion' } },
      }),
    ).toBe('conversion');
  });

  it('humanizes unknown snake_case and kebab-case event names readably', () => {
    expect(humanizeEventName('pricing_plan_select')).toBe(
      'Pricing plan select',
    );
    expect(humanizeEventName('cta_banner_click')).toBe('CTA banner click');
    expect(humanizeEventName('doc-ai-feedback')).toBe('Doc AI feedback');
  });

  it('normalizes project config including legacy tier migration, labels, descriptions, and funnel steps', () => {
    const cfg = normalizeEventConfig({
      tiers: {
        install_cmd_copy: 'intent',
        doc_search: 'engagement',
        cta_click: 'evaluation',
        bad_tier: 'unknown',
      },
      labels: {
        install_cmd_copy: '  Copy install command  ',
        empty: '   ',
      },
      descriptions: {
        install_cmd_copy: 'Copied from quickstart dialog',
      },
      funnel: [
        { id: 's1', label: 'Visits', kind: 'sessions' },
        {
          id: 's2',
          label: 'Installed',
          kind: 'events',
          events: ['install_cmd_copy', 'install_cmd_copy'],
        },
        { id: 'bad', label: 'Empty events', kind: 'events', events: [] },
      ],
      pinnedEvents: ['lead_submit_success', 'install_cmd_copy'],
    });

    expect(cfg.tiers).toEqual({
      install_cmd_copy: 'adoption',
      doc_search: 'evaluation',
      cta_click: 'evaluation',
    });
    expect(cfg.labels).toEqual({ install_cmd_copy: 'Copy install command' });
    expect(cfg.descriptions).toEqual({
      install_cmd_copy: 'Copied from quickstart dialog',
    });
    expect(cfg.funnel).toHaveLength(2);
    expect(cfg.funnel[1].events).toEqual(['install_cmd_copy']);
    expect(cfg.pinnedEvents).toEqual([
      'lead_submit_success',
      'install_cmd_copy',
    ]);
  });

  it('parses GA4 metadata custom dimensions and ranks relevant params for an event', () => {
    const dims = parseGa4CustomDimensions({
      dimensions: [
        { apiName: 'pagePath', uiName: 'Page path' },
        { apiName: 'customEvent:cta_id', uiName: 'CTA ID' },
        { apiName: 'customEvent:site_app', uiName: 'Site App' },
        { apiName: 'customEvent:zero_results', uiName: 'Zero Results' },
        { apiName: 'customEvent:percent', uiName: 'Video Percent' },
        { apiName: 'customUser:client_env', uiName: 'User Client Env' },
      ],
    });
    expect(dims).toHaveLength(5);
    expect(dims.find((d) => d.parameterName === 'client_env')?.scope).toBe(
      'user',
    );

    expect(
      suggestedDimensionsForEvent('cta_click', dims)[0].parameterName,
    ).toBe('cta_id');
    expect(
      suggestedDimensionsForEvent('doc_search', dims)[0].parameterName,
    ).toBe('zero_results');
    expect(
      suggestedDimensionsForEvent('video_milestone', dims)[0].parameterName,
    ).toBe('percent');
  });
});

describe('website-events (OR-deduplicated funnel overview & attribution)', () => {
  const window = {
    start: '2026-12-01',
    end: '2026-12-03',
    previousStart: '2026-11-28',
    previousEnd: '2026-11-30',
  };

  it('builds 4-stage OR-deduplicated funnel sessions and stage summaries without double-counting', () => {
    const eventRows = [
      {
        dateRange: 'current',
        eventName: 'page_view',
        eventCount: 2500,
        activeUsers: 800,
        keyEvents: 10,
      },
      {
        dateRange: 'current',
        eventName: 'engaged_read',
        eventCount: 620,
        activeUsers: 390,
        keyEvents: 0,
      },
      {
        dateRange: 'current',
        eventName: 'video_complete',
        eventCount: 110,
        activeUsers: 100,
        keyEvents: 95,
      },
      {
        dateRange: 'current',
        eventName: 'cta_click',
        eventCount: 340,
        activeUsers: 220,
        keyEvents: 0,
      },
      {
        dateRange: 'current',
        eventName: 'install_cmd_copy',
        eventCount: 120,
        activeUsers: 95,
        keyEvents: 90,
      },
      {
        dateRange: 'current',
        eventName: 'doc_code_copy',
        eventCount: 180,
        activeUsers: 110,
        keyEvents: 100,
      },
      {
        dateRange: 'current',
        eventName: 'lead_submit_success',
        eventCount: 20,
        activeUsers: 19,
        keyEvents: 20,
      },
      {
        dateRange: 'previous',
        eventName: 'lead_submit_success',
        eventCount: 10,
        activeUsers: 10,
        keyEvents: 10,
      },
      {
        dateRange: 'current',
        eventName: 'lead_submit_error',
        eventCount: 3,
        activeUsers: 3,
        keyEvents: 0,
      },
    ];

    const groups = resolveOrSessionGroups({ eventRows });
    expect(groups.length).toBe(5);

    const groupSessions = {
      [eventGroupKey(['engaged_read', 'video_complete'])]: {
        currentSessions: 450,
        previousSessions: 360,
        currentUsers: 430,
        previousUsers: 350,
      },
      [eventGroupKey(['cta_click'])]: {
        currentSessions: 210,
        previousSessions: 170,
        currentUsers: 200,
        previousUsers: 165,
      },
      [eventGroupKey(['install_cmd_copy', 'doc_code_copy'])]: {
        currentSessions: 145,
        previousSessions: 120,
        currentUsers: 140,
        previousUsers: 115,
      },
      [eventGroupKey(['lead_submit_success'])]: {
        currentSessions: 19,
        previousSessions: 10,
        currentUsers: 19,
        previousUsers: 10,
      },
      [eventGroupKey(['lead_submit_error'])]: {
        currentSessions: 3,
        previousSessions: 1,
        currentUsers: 3,
        previousUsers: 1,
      },
    };

    const overview = buildEventsOverview({
      window,
      totalsRows: [
        {
          dateRange: 'current',
          sessions: 1000,
          engagedSessions: 650,
          activeUsers: 800,
          keyEvents: 315,
        },
        {
          dateRange: 'previous',
          sessions: 800,
          engagedSessions: 500,
          activeUsers: 640,
          keyEvents: 220,
        },
      ],
      eventRows,
      dailySessionRows: [
        { date: '20261201', sessions: 300 },
        { date: '20261202', sessions: 350 },
        { date: '20261203', sessions: 350 },
      ],
      dailyEventRows: [
        { date: '20261201', eventName: 'engaged_read', eventCount: 200 },
        { date: '20261201', eventName: 'cta_click', eventCount: 80 },
        { date: '20261201', eventName: 'install_cmd_copy', eventCount: 40 },
        { date: '20261201', eventName: 'lead_submit_success', eventCount: 6 },
        { date: '20261202', eventName: 'lead_submit_error', eventCount: 3 },
      ],
      hostSessionRows: [
        { hostName: 'www.nocobase.com', sessions: 700 },
        { hostName: 'docs.nocobase.com', sessions: 100 },
        { hostName: 'nocode.nocobase.com', sessions: 200 },
      ],
      hostEventRows: [
        {
          hostName: 'www.nocobase.com',
          eventName: 'engaged_read',
          eventCount: 500,
        },
        {
          hostName: 'www.nocobase.com',
          eventName: 'lead_submit_success',
          eventCount: 16,
        },
        {
          hostName: 'nocode.nocobase.com',
          eventName: 'engaged_read',
          eventCount: 120,
        },
        {
          hostName: 'nocode.nocobase.com',
          eventName: 'lead_submit_success',
          eventCount: 4,
        },
      ],
      groupSessions,
      metadata: {
        dimensions: [{ apiName: 'customEvent:cta_id', uiName: 'CTA ID' }],
      },
      metadataAvailable: true,
      complete: true,
    });

    const att = overview.tiers.find((t) => t.tier === 'attention')!;
    const evalT = overview.tiers.find((t) => t.tier === 'evaluation')!;
    const adopt = overview.tiers.find((t) => t.tier === 'adoption')!;
    const conv = overview.tiers.find((t) => t.tier === 'conversion')!;
    const fric = overview.tiers.find((t) => t.tier === 'friction')!;

    // Attention OR-deduplicated sessions is 450 (45% of 1000), even though raw triggers sum to 730.
    expect(att.sessions).toBe(450);
    expect(att.sessionsRate).toBeCloseTo(0.45);
    expect(att.events).toBe(730);
    expect(evalT.sessions).toBe(210);
    expect(adopt.sessions).toBe(145);
    expect(adopt.events).toBe(300);
    expect(conv.sessions).toBe(19);
    expect(fric.sessions).toBe(3);

    // Readiness flags page_view (automatic) but does NOT flag video_complete.
    expect(overview.readiness.autoKeyEvents).toEqual(['page_view']);

    // Default progressive funnel uses OR-deduplicated sessions across all 4 stages.
    expect(overview.funnel.map((s) => s.id)).toEqual([
      'sessions',
      'attention',
      'evaluation',
      'adoption',
      'conversion',
    ]);
    expect(overview.funnel.every((s) => s.deduplicated)).toBe(true);
    expect(overview.funnel[1].count).toBe(450);
    expect(overview.funnel[1].rateFromStart).toBeCloseTo(0.45);
    expect(overview.funnel[3].count).toBe(145);
    expect(overview.funnel[4].count).toBe(19);

    // Daily trend splits across the 4 progressive stages cleanly.
    expect(overview.daily[0]).toMatchObject({
      date: '2026-12-01',
      sessions: 300,
      attention: 200,
      evaluation: 80,
      adoption: 40,
      conversion: 6,
      businessTotal: 326,
    });

    // V3 vs V2 site-version comparison computes sessions and conversion rates per host group.
    expect(overview.siteVersions).toHaveLength(2);
    expect(overview.siteVersions[0]).toMatchObject({
      id: 'v3',
      sessions: 800,
      attention: 500,
      conversion: 16,
    });
    expect(overview.siteVersions[0].conversionRate).toBeCloseTo(16 / 800);
    expect(overview.siteVersions[1]).toMatchObject({
      id: 'v2',
      sessions: 200,
      attention: 120,
      conversion: 4,
    });
  });

  it('builds single-event attribution with channel conversion rates, AI sources, and parameter breakdown', () => {
    const activeParam = {
      apiName: 'customEvent:cta_id',
      parameterName: 'cta_id',
      uiName: 'CTA ID',
      scope: 'event' as const,
    };
    const attr = buildEventAttribution({
      eventName: 'cta_click',
      window,
      totalsRows: [
        {
          dateRange: 'current',
          eventCount: 200,
          activeUsers: 150,
          keyEvents: 0,
        },
        {
          dateRange: 'previous',
          eventCount: 100,
          activeUsers: 80,
          keyEvents: 0,
        },
      ],
      dailyRows: [
        {
          dateRange: 'current',
          date: '20261201',
          eventCount: 90,
          activeUsers: 70,
          keyEvents: 0,
        },
        {
          dateRange: 'current',
          date: '20261202',
          eventCount: 110,
          activeUsers: 80,
          keyEvents: 0,
        },
      ],
      channelRows: [
        {
          sessionDefaultChannelGroup: 'Organic Search',
          eventCount: 120,
          activeUsers: 90,
          keyEvents: 0,
        },
        {
          sessionDefaultChannelGroup: 'Referral',
          eventCount: 80,
          activeUsers: 60,
          keyEvents: 0,
        },
      ],
      channelSessionRows: [
        {
          sessionDefaultChannelGroup: 'Organic Search',
          sessions: 1200,
          activeUsers: 900,
        },
        {
          sessionDefaultChannelGroup: 'Referral',
          sessions: 400,
          activeUsers: 300,
        },
      ],
      sourceRows: [
        {
          sessionSource: 'chatgpt.com',
          sessionMedium: 'referral',
          eventCount: 40,
          activeUsers: 35,
          keyEvents: 0,
        },
      ],
      landingRows: [
        {
          landingPagePlusQueryString: '/en/pricing',
          eventCount: 80,
          activeUsers: 65,
          keyEvents: 0,
        },
      ],
      pageRows: [
        {
          hostName: 'www.nocobase.com',
          pagePath: '/en/pricing',
          eventCount: 100,
          activeUsers: 80,
          keyEvents: 0,
        },
      ],
      paramRows: [
        {
          'customEvent:cta_id': 'demo',
          eventCount: 130,
          activeUsers: 100,
          keyEvents: 0,
        },
        {
          'customEvent:cta_id': 'github',
          eventCount: 70,
          activeUsers: 50,
          keyEvents: 0,
        },
      ],
      availableParams: [activeParam],
      activeParam,
    });

    expect(attr.tier).toBe('evaluation');
    expect(attr.totals.sessions).toBe(1600);
    expect(attr.totals.sessionRate).toBeCloseTo(200 / 1600);
    expect(attr.channels[0].conversionRate).toBeCloseTo(0.1);
    expect(attr.channels[1].conversionRate).toBeCloseTo(0.2);
    expect(attr.sources[0].ai).toBe('ChatGPT');
    expect(attr.paramBreakdown[0]).toMatchObject({
      value: 'demo',
      events: 130,
      share: 0.65,
    });
  });
});
