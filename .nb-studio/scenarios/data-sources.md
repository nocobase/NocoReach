---
function: Data sources
---

```json
[
  {
    "key": "dataSources.configure",
    "title": "Connect a website",
    "expected": "A source manager sees the confirmed site on Data sources. A regular member can read the status but cannot change the connection.",
    "permission": true
  },
  {
    "key": "dataSources.useRequired",
    "title": "A role without a source's use capability cannot open its data",
    "expected": "A view-only member opening a source's data page, such as GitHub or Keywords, sees no data of that source and its sync is refused, while a regular member of the same project sees the data.",
    "permission": true
  },
  {
    "key": "dataSources.discover",
    "title": "Discover available sources",
    "expected": "The supplied project address produces source candidates for review."
  },
  {
    "key": "dataSources.add",
    "title": "Add a discovered source",
    "expected": "The confirmed candidate appears in the source list."
  },
  {
    "key": "dataSources.remove",
    "title": "Disconnect a discovered source",
    "expected": "The removed candidate is no longer active."
  },
  {
    "key": "dataSources.site",
    "title": "Remove a website",
    "expected": "The site disappears from connected websites."
  },
  {
    "key": "dataSources.google",
    "title": "Authorize Google access",
    "expected": "The completed authorization lists accessible properties."
  },
  {
    "key": "dataSources.select",
    "title": "Choose Google properties",
    "expected": "The selected properties appear on the connection."
  },
  {
    "key": "dataSources.sync",
    "title": "Start Google synchronization",
    "expected": "The source shows synchronization progress."
  },
  {
    "key": "dataSources.control",
    "title": "Pause a Google sync",
    "expected": "Progress shows the paused state."
  },
  {
    "key": "dataSources.retry",
    "title": "Retry failed Google sync jobs",
    "expected": "Failed jobs return to the queue."
  },
  {
    "key": "dataSources.enable",
    "title": "Enable scheduled Google updates",
    "expected": "The connection shows automatic synchronization enabled."
  },
  {
    "key": "dataSources.disable",
    "title": "Disable scheduled Google updates",
    "expected": "The connection shows automatic synchronization disabled."
  },
  {
    "key": "dataSources.resume",
    "title": "Resume a paused Google sync",
    "expected": "Progress continues for the same connection."
  },
  {
    "key": "dataSources.disconnect",
    "title": "Disconnect Google",
    "expected": "The project no longer shows linked properties."
  },
  {
    "key": "dataSources.token",
    "title": "Store a GitHub token",
    "expected": "The connection indicates that a token is configured.",
    "requires": ["gitHost"]
  },
  {
    "key": "dataSources.clearToken",
    "title": "Remove the GitHub token",
    "expected": "The connection no longer shows a saved token."
  },
  {
    "key": "dataSources.backfill",
    "title": "Load older GitHub history",
    "expected": "Earlier dates appear in the repository report.",
    "requires": ["gitHost"]
  },
  {
    "key": "dataSources.credentials",
    "title": "Configure the keyword provider",
    "expected": "The provider shows connected status."
  },
  {
    "key": "dataSources.budget",
    "title": "Set a keyword research budget",
    "expected": "The cost panel displays the saved spending limit."
  },
  {
    "key": "dataSources.unlinkKeywords",
    "title": "Disconnect the keyword provider",
    "expected": "The provider no longer appears connected."
  },
  {
    "key": "dataSources.collector",
    "title": "Configure a browser collector",
    "expected": "The saved collector settings appear on reopening the form."
  }
]
```
