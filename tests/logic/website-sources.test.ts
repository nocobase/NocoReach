import { describe, expect, it } from 'vitest';

import {
  channelSources,
  mergeSources,
} from '../../client/pages/data-website/model';

const row = (
  source: string,
  medium: string,
  channel: string | undefined,
  sessions: number,
  keyEventRate: number,
) => ({
  key: [source, medium, ...(channel ? [channel] : [])].join('\u0001'),
  dims: {
    sessionSource: source,
    sessionMedium: medium,
    ...(channel ? { sessionDefaultChannelGroup: channel } : {}),
  },
  users: sessions - 2,
  sessions,
  engaged: sessions / 2,
  duration: sessions * 60,
  keyEvents: sessions * keyEventRate,
  keyEventRate,
});

describe('Traffic sources by channel', () => {
  const rows = [
    row('google', 'cpc', 'Paid Search', 30, 0.1),
    row('aocr.org', 'referral', 'Referral', 40, 0),
    row('google', 'cpc', 'Paid Shopping', 20, 0.05),
  ];

  it("lists a channel's own rows", () => {
    expect(channelSources(rows, 'Referral').map((r) => r.key)).toEqual([
      'aocr.org\u0001referral\u0001Referral',
    ]);
  });

  it('merges a source / medium seen in several channels into one row, largest first, weighting the key event rate by sessions', () => {
    const merged = mergeSources(rows);
    expect(merged.map((r) => [r.key, r.dims, r.sessions])).toEqual([
      [
        'google\u0001cpc',
        { sessionSource: 'google', sessionMedium: 'cpc' },
        50,
      ],
      [
        'aocr.org\u0001referral',
        { sessionSource: 'aocr.org', sessionMedium: 'referral' },
        40,
      ],
    ]);
    expect(merged[0]).toMatchObject({
      users: 46,
      engaged: 25,
      duration: 3000,
      keyEvents: 4,
    });
    expect(merged[0].keyEventRate).toBeCloseTo(0.08);
    expect(rows[0].sessions).toBe(30);
  });

  it('reads rows without a channel (a report saved before channels were read) as they are', () => {
    const saved = [row('google', 'organic', undefined, 9, 0)];
    expect(mergeSources(saved).map((r) => [r.key, r.sessions])).toEqual([
      ['google\u0001organic', 9],
    ]);
    expect(channelSources(saved, 'Organic Search')).toEqual([]);
  });
});
