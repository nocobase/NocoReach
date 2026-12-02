import { describe, expect, it } from 'vitest';
import { demoContent } from '../../server/nocoreach/demo-data/content';
import { worldResponse } from '../../server/nocoreach/demo-data/world';
import {
  pastDays,
  pastYear,
  result,
  specification,
} from '../../server/nocoreach/trends-source';

const now = Date.parse('2026-11-29T12:00:00Z');
type Parsed = {
  result: {
    points: { date: string }[];
    top: { query: string }[];
    rising: { query: string }[];
  };
};

// The demo world answers Trends' time ranges as Google Trends does: 30 or 90 days by day, 12 months by week.
describe('demo Trends time range', () => {
  const ask = async (input: object) => {
    const spec = specification(input);
    const replies = await Promise.all(
      spec.requests.map(async (q: { path: string; body: object }) =>
        (
          await worldResponse(
            {
              id: 'main',
              ...demoContent('en-US').projects.main,
              language: 'en-US',
            },
            `https://api.dataforseo.com/v3/${q.path}`,
            { method: 'POST', body: JSON.stringify([q.body]) },
            now,
          )
        ).json(),
      ),
    );
    return (result(replies, spec) as Parsed).result;
  };
  it('gives one point a day for exactly the 30 days asked', async () => {
    const range = pastDays(now, 30);
    const short = await ask({ terms: 'NocoBase', period: '30d', range });
    expect(short.points.map((p) => p.date)).toHaveLength(30);
    expect([short.points[0].date, short.points.at(-1)?.date]).toEqual([
      range.from,
      range.to,
    ]);
    const year = await ask({ terms: 'NocoBase', range: pastYear(now) });
    expect(year.points).toHaveLength(52);
    expect(short.rising.length).toBeGreaterThan(0);
    expect(short.top.map((q) => q.query)).not.toEqual(
      year.top.map((q) => q.query),
    );
  });
});
