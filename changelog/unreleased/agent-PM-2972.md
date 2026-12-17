## Performance test data (APP_TEST_DATA=perf)

- `APP_TEST_DATA=perf` builds a fixed baseline for NocoBase Studio's performance tests instead of failing startup: 4 projects of 5,000 tasks each (20,000 in all, across to do, in progress, in review and done, 1,000 with an article draft), 43,000 task records, 200 knowledge items, 1,000 saved keywords, a member, a custom role, proxy profiles, personal API keys, an online agent and an article target, from seed 1367.
- It writes `performance/manifest.json` (ids, relationships and counts) and `performance/params.json` (one value for each dynamic page route parameter, and why the invitation page has none) to application storage, and builds in about 12 seconds.
- It runs only on an isolated instance with an empty business database, as the quality dataset does; a repeat start on the same database rebuilds the same files without writing.
