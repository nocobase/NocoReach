import { describe, expect, it } from 'vitest';
import {
  buildBotExpression,
  buildTrafficFilter,
  countFilterDimensions,
  detectBehavioralClusters,
  detectReferralSpam,
  detectResolutionClusters,
  GA4_MAX_DIMENSIONS,
  isNonProdHost,
} from '../../server/nocoreach/traffic-integrity.js';

describe('traffic-integrity (universal anomaly detection)', () => {
  it('identifies non-production hosts without flagging configured project domains', () => {
    expect(isNonProdHost('localhost')).toBe(true);
    expect(isNonProdHost('127.0.0.1')).toBe(true);
    expect(isNonProdHost('192.168.11.107')).toBe(true);
    expect(isNonProdHost('10.0.0.5')).toBe(true);
    expect(isNonProdHost('81.161.117.235')).toBe(true);
    expect(isNonProdHost('preview2.dev.example.ai')).toBe(true);
    expect(isNonProdHost('demo-abc.trycloudflare.com')).toBe(true);
    expect(isNonProdHost('www-example-com.translate.goog', ['example.com'])).toBe(true);
    expect(isNonProdHost('copied-site.com', ['example.com'])).toBe(true);
    expect(isNonProdHost('www.example.com', ['example.com'])).toBe(false);
    expect(isNonProdHost('docs.example.com', ['example.com'])).toBe(false);
    expect(isNonProdHost('example.ru', ['example.com'])).toBe(false);
    expect(isNonProdHost('www.example.com')).toBe(false);
    expect(isNonProdHost('docs.example.com')).toBe(false);
    expect(isNonProdHost('dev.custom.com', ['dev.custom.com'])).toBe(false);
  });

  it('statistically detects high-volume zero-engagement clusters regardless of country', () => {
    const rows = [
      {
        screenResolution: '1920x1080',
        sessionDefaultChannelGroup: 'Direct',
        country: 'Brazil',
        operatingSystemWithVersion: 'Linux',
        browser: 'Chrome',
        newVsReturning: 'new',
        sessions: 2400,
        activeUsers: 2380,
        newUsers: 2370,
        engagedSessions: 120,
        userEngagementDuration: 4200,
        screenPageViews: 2450,
      },
      {
        screenResolution: '1920x1080',
        sessionDefaultChannelGroup: 'Organic Search',
        country: 'United States',
        operatingSystemWithVersion: 'Windows 11',
        browser: 'Chrome',
        newVsReturning: 'new',
        sessions: 3000,
        activeUsers: 2600,
        newUsers: 2500,
        engagedSessions: 1950,
        userEngagementDuration: 240000,
        screenPageViews: 7800,
      },
    ];
    const { specs, summaries } = detectBehavioralClusters(rows);
    expect(specs).toHaveLength(1);
    expect(specs[0].country).toBe('Brazil');
    expect(summaries[0].kind).toBe('behavioral_cluster');
  });

  it('statistically detects referral spam without hardcoding spam domains', () => {
    const spam = detectReferralSpam([
      {
        sessionSource: 'spam-ref.example',
        sessionMedium: 'referral',
        sessions: 800,
        activeUsers: 795,
        newUsers: 790,
        engagedSessions: 250,
        userEngagementDuration: 240,
        screenPageViews: 800,
      },
      {
        sessionSource: 'github.com',
        sessionMedium: 'referral',
        sessions: 1200,
        activeUsers: 800,
        newUsers: 500,
        engagedSessions: 800,
        userEngagementDuration: 110000,
        screenPageViews: 4200,
      },
    ]);
    expect(spam).toHaveLength(1);
    expect(spam[0].label).toBe('spam-ref.example / referral');
  });

  it('flags headless screen resolutions and keeps GA4 filter within 6 unique dimensions', () => {
    const res = detectResolutionClusters([
      {
        screenResolution: '1280x1200',
        sessions: 5000,
        activeUsers: 4900,
        engagedSessions: 300,
        userEngagementDuration: 1000,
        screenPageViews: 4950,
      },
      {
        screenResolution: '2560x1440',
        sessions: 4000,
        activeUsers: 2000,
        engagedSessions: 2600,
        userEngagementDuration: 340000,
        screenPageViews: 12000,
      },
    ]);
    expect(res).toHaveLength(1);
    expect(res[0].label).toBe('1280x1200');

    const expr = buildBotExpression([
      {
        screenResolution: '1920x1080',
        channel: 'Direct',
        country: 'China',
        osVersion: 'Windows 11',
        browser: 'Chrome',
        newVsReturning: 'new',
      },
    ]);
    const fields = new Set<string>();
    const walk = (node: unknown) => {
      if (!node || typeof node !== 'object') return;
      const o = node as Record<string, unknown>;
      if (typeof o.fieldName === 'string') fields.add(o.fieldName);
      for (const v of Object.values(o)) {
        if (Array.isArray(v)) v.forEach(walk);
        else walk(v);
      }
    };
    walk(expr);
    expect(fields.size).toBeLessThanOrEqual(6);

    const human = buildTrafficFilter({
      trafficMode: 'human',
      hosts: ['www.nocobase.com', 'docs.nocobase.com'],
      nonProdHosts: ['localhost'],
      behavioralClusters: [],
    });
    expect(human).toBeTruthy();
  });

  it('keeps total GA4 dimensions within the 9-dimension limit for 3-dim drill-down queries', () => {
    const behavioralClusters = [
      {
        screenResolution: '1920x1080',
        channel: 'Direct',
        country: 'China',
        osVersion: 'Windows 11',
        browser: 'Chrome',
        newVsReturning: 'new',
      },
    ];
    const nonProdHosts = ['localhost', '127.0.0.1'];
    const totalDims = (queryDimensions: string[], filter: unknown) =>
      new Set([...queryDimensions, ...countFilterDimensions(filter)]).size;

    // sourceMedium / AI drill-down: date + sessionSource + sessionMedium (3 dims)
    // Swaps Direct channel -> sessionSource='(direct)' so Layer 1 + Direct Layer 2 stay within 9 dims.
    const aiRowDims = ['date', 'sessionSource', 'sessionMedium'];
    const aiRowFilter = buildTrafficFilter({
      trafficMode: 'human',
      hosts: [],
      nonProdHosts,
      behavioralClusters,
      queryDimensions: aiRowDims,
    });
    const aiRowFields = countFilterDimensions(aiRowFilter);
    expect(totalDims(aiRowDims, aiRowFilter)).toBeLessThanOrEqual(
      GA4_MAX_DIMENSIONS,
    );
    expect(aiRowFields.has('sessionDefaultChannelGroup')).toBe(false);
    expect(aiRowFields.has('hostName')).toBe(true);
    expect(aiRowFields.has('country')).toBe(true);
    expect(aiRowFields.has('operatingSystemWithVersion')).toBe(true);

    // Event attribution source breakdown: eventName + sessionSource + sessionMedium
    const eventSrcDims = ['eventName', 'sessionSource', 'sessionMedium'];
    const eventSrcFilter = buildTrafficFilter({
      trafficMode: 'human',
      hosts: [],
      nonProdHosts,
      behavioralClusters,
      queryDimensions: eventSrcDims,
    });
    expect(totalDims(eventSrcDims, eventSrcFilter)).toBeLessThanOrEqual(
      GA4_MAX_DIMENSIONS,
    );
    expect(countFilterDimensions(eventSrcFilter).has('country')).toBe(true);

    // Non-source 2-dim row drill-downs (city, language, deviceModel): date + 2 dims
    // Drops Layer 2 (country, operatingSystemWithVersion) while preserving hostName + Layer 1 (8 dims total).
    for (const rowDims of [
      ['date', 'city', 'countryId'],
      ['date', 'languageCode', 'language'],
      ['date', 'mobileDeviceBranding', 'mobileDeviceModel'],
    ]) {
      const f = buildTrafficFilter({
        trafficMode: 'human',
        hosts: [],
        nonProdHosts,
        behavioralClusters,
        queryDimensions: rowDims,
      });
      const fields = countFilterDimensions(f);
      expect(totalDims(rowDims, f)).toBeLessThanOrEqual(GA4_MAX_DIMENSIONS);
      expect(fields.has('hostName')).toBe(true);
      expect(fields.has('screenResolution')).toBe(true);
      expect(fields.has('browser')).toBe(true);
    }

    // 1-dim row drill-down (page): date + pagePath = 2 dims + 7 filter dims = 9 dims (keeps full Layer 1 + Layer 2).
    const pageRowDims = ['date', 'pagePath'];
    const pageRowFilter = buildTrafficFilter({
      trafficMode: 'human',
      hosts: [],
      nonProdHosts,
      behavioralClusters,
      queryDimensions: pageRowDims,
    });
    expect(totalDims(pageRowDims, pageRowFilter)).toBe(9);
    expect(
      countFilterDimensions(pageRowFilter).has('sessionDefaultChannelGroup'),
    ).toBe(true);
    expect(countFilterDimensions(pageRowFilter).has('country')).toBe(true);
  });
});
