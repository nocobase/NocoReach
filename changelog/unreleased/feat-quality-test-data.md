## Quality test data for NocoBase Studio

- An isolated test instance started with `APP_TEST_DATA=quality` and `QUALITY_SEED_PASSWORD` builds two projects, seven identities on NocoReach's permission ladder, and a task and a knowledge item in each project. It writes `quality/manifest.json` to application storage for NocoBase Studio's quality tests.
- Permission lists are read from the running permission settings and proven against the API.
- The switch refuses to run beside sample data, in Demo Mode, or outside a `127.0.0.1` origin. `APP_TEST_DATA=perf` reports that there is no performance data yet.
