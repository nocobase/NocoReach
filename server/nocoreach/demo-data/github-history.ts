import { createHash } from 'node:crypto';

const DAY = 86_400_000;

type Samples = Record<string, number>;
interface TrendingEntry {
  repo: string;
  gained?: number | null;
}
interface HotState {
  lastRun?: { day?: string };
  stars?: Record<string, Samples>;
  repos?: Record<string, { createdAt?: string | null }>;
  trending?: Record<string, Partial<Record<string, TrendingEntry[]>>>;
}
interface HotStore {
  mutate(id: string, fn: (old: HotState | null) => HotState | null): unknown;
}

const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const unit = (text: string) =>
  createHash('sha256').update(text).digest()[0] / 255;

/**
 * Demo and mock data only: GitHub hot topics as if it had recorded stars daily for `days` days, rather than once just
 * now, so Gainers has a day, a week and a month to compare. A repository in today's Trending gained what Trending says
 * for today, this week and this month; any other gains a steady few a day. A repository created inside the window has
 * no stars on the day it was created and is recorded from the day after, as a daily read would first meet it. Records a
 * read made stay as they are, so running this again changes nothing.
 */
export async function backdateGitHubStars(
  trends: HotStore,
  id: string,
  days = 31,
) {
  await trends.mutate(id, (old) => {
    const today = old?.lastRun?.day;
    if (!old?.stars || !today) return old;
    const end = Date.parse(`${today}T00:00:00.000Z`);
    const latest = Object.keys(old.trending ?? {})
      .sort()
      .at(-1);
    const listed = latest ? old.trending?.[latest] : undefined;
    const said = (since: string, repo: string) => {
      const gained = listed?.[since]?.find((x) => x.repo === repo)?.gained;
      return typeof gained === 'number' && Number.isFinite(gained)
        ? gained
        : undefined;
    };
    const stars: Record<string, Samples> = {};
    for (const [repo, samples] of Object.entries(old.stars)) {
      const now = samples[today];
      if (!Number.isFinite(now)) {
        stars[repo] = samples;
        continue;
      }
      // Whole days since the day it was created; the first record is the day after.
      const created = Date.parse(
        `${String(old.repos?.[repo]?.createdAt ?? '').slice(0, 10)}T00:00:00.000Z`,
      );
      const age = Number.isFinite(created)
        ? Math.round((end - created) / DAY)
        : Infinity;
      // A repository created inside the window gains its stars evenly from its first day; an older one a steady few.
      const rate = Math.max(
        1,
        Math.round(
          age <= days ? now / age : now * (0.0005 + unit(repo) * 0.002),
        ),
      );
      // Stars gained by so many days back, never fewer than by a nearer day and never more than it has; all of
      // them by the day it was created.
      const anchors: [number, number][] = (
        [
          [0, 0],
          [1, said('daily', repo) ?? rate],
          [7, said('weekly', repo) ?? rate * 7],
          [30, said('monthly', repo) ?? rate * 30],
        ] as [number, number][]
      ).filter(([at]) => at < age);
      if (Number.isFinite(age)) anchors.push([age, now]);
      for (let i = 1; i < anchors.length; i++)
        anchors[i][1] = Math.min(
          now,
          Math.max(anchors[i][1], anchors[i - 1][1]),
        );
      const gainedBy = (d: number) => {
        const next = anchors.findIndex(([at]) => at >= d);
        if (next === -1) {
          const [dl, gl] = anchors[anchors.length - 1];
          return gl + Math.round(((d - dl) * gl) / dl);
        }
        const [d1, g1] = anchors[next];
        if (d1 === d || next === 0) return g1;
        const [d0, g0] = anchors[next - 1];
        return Math.round(g0 + ((g1 - g0) * (d - d0)) / (d1 - d0));
      };
      // Walking back from today, a day never has more stars than the day after it.
      const out: Samples = { ...samples };
      let after = now;
      for (let d = 1; d <= days && d < age; d++) {
        const day = iso(end - d * DAY);
        if (!(day in out))
          out[day] = Math.max(0, Math.min(after, now - gainedBy(d)));
        after = out[day];
      }
      stars[repo] = Object.fromEntries(
        Object.entries(out).sort(([a], [b]) => a.localeCompare(b)),
      );
    }
    return { ...old, stars };
  });
}

interface TrafficItem {
  count: number;
  uniques: number;
  referrer?: string;
  path?: string;
}
type TrafficLists = Record<string, TrafficItem[]>;
interface TrafficState {
  traffic?: { referrers?: TrafficLists; paths?: TrafficLists };
}
interface TrafficStore {
  mutate(
    id: string,
    fn: (old: TrafficState | null) => TrafficState | null,
  ): unknown;
}

// Daily visits a launch post on a content site brings, by days since it was posted, and how long ago it was posted.
const LAUNCH = [1400, 650, 320, 160, 90, 55, 35, 25, 18, 14, 11, 9, 8, 7, 6];
const LAUNCH_DAYS_AGO = 38;

/**
 * Demo and mock data only: Referring sites and Popular pages as if they had been read daily for `days` days, rather
 * than once just now, so their trend above the table has lines. Each item of the latest read drifts around its count
 * and grows towards today; on referring sites a launch post brings a burst that leaves the top ten once its days pass
 * out of GitHub's 14-day window. Each read covers the 14 days before the day it was made. Reads already made stay as
 * they are, so running this again changes nothing.
 */
export async function backdateGitHubTraffic(
  source: TrafficStore,
  id: string,
  days = 60,
) {
  await source.mutate(id, (old) => {
    const traffic = old?.traffic;
    if (!traffic) return old;
    const next = { ...traffic };
    for (const kind of ['referrers', 'paths'] as const) {
      const store: TrafficLists = { ...(traffic[kind] ?? {}) };
      const today = Object.keys(store).sort().at(-1);
      if (!today) continue;
      const end = Date.parse(`${today}T00:00:00.000Z`);
      const latest = store[today];
      for (let back = 1; back < days; back++) {
        const day = iso(end - back * DAY);
        if (store[day]) continue;
        const items = latest.map((x) => {
          const key = String(x.referrer ?? x.path);
          const u = unit(key);
          // Slow growth and a wave that both meet the latest read at today, and a little day-to-day noise.
          const phase = u * 6;
          const wave =
            1 + 0.12 * (Math.sin(back / (4 + u * 6) + phase) - Math.sin(phase));
          const growth = 1 - ((0.1 + 0.35 * u) * back) / days;
          const noise = 1 + (unit(`${key}@${day}`) - 0.5) * 0.04;
          const f = wave * growth * noise;
          return {
            ...x,
            count: Math.max(1, Math.round(x.count * f)),
            uniques: Math.max(1, Math.round(x.uniques * f)),
          };
        });
        if (kind === 'referrers') {
          // The read made `back` days ago covers the 14 days before it.
          let burst = 0;
          for (let k = 0; k < LAUNCH.length; k++) {
            const ago = LAUNCH_DAYS_AGO - k;
            if (ago > back && ago <= back + 14) burst += LAUNCH[k];
          }
          if (burst >= 20)
            items.push({
              referrer: 'producthunt.com',
              count: burst,
              uniques: Math.round(burst * 0.82),
            });
        }
        store[day] = items.sort((a, b) => b.count - a.count).slice(0, 10);
      }
      next[kind] = Object.fromEntries(
        Object.entries(store).sort(([a], [b]) => a.localeCompare(b)),
      );
    }
    return { ...old, traffic: next };
  });
}
