## Quality test data: sample records for pages reached by an id

- `APP_TEST_DATA=quality` also creates, in the first project, tasks in progress, in review and done with a deliverable, two days of daily analysis citing a public source and an article publishing target, plus a proxy profile, a pending invitation, a personal API key and a disabled online agent.
- The manifest lists them in `entities`, and gives `params`, one value for each dynamic page route parameter (task, knowledge item, schedule, proxy profile, role, member, API key, online agent, invitation), with `missing` naming the routes no value can open.
- Nothing is sent over the network, and none of these ids is given to the permission scan, so it never revokes, rotates or accepts them.
