---
function: Additional data connections
---

```json
[
  {
    "key": "connections.githubConnect",
    "title": "Connect a source for GitHub",
    "expected": "Data sources shows the selected GitHub source as connected.",
    "requires": ["gitHost"]
  },
  {
    "key": "connections.githubSync",
    "title": "Refresh GitHub data",
    "expected": "The latest repository metrics appear for the selected GitHub source.",
    "requires": ["gitHost"]
  },
  {
    "key": "connections.githubDisconnect",
    "title": "Disconnect a source for GitHub",
    "expected": "The selected GitHub source is no longer connected."
  },
  {
    "key": "connections.packagesConnect",
    "title": "Connect a source for package registry",
    "expected": "Data sources shows the selected package registry source as connected."
  },
  {
    "key": "connections.packagesSync",
    "title": "Refresh package registry data",
    "expected": "The latest downloads appear for the selected package registry source."
  },
  {
    "key": "connections.packagesDisconnect",
    "title": "Disconnect a source for package registry",
    "expected": "The selected package registry source is no longer connected."
  },
  {
    "key": "connections.trendsConnect",
    "title": "Connect a source for Google Trends",
    "expected": "Data sources shows the selected Google Trends source as connected."
  },
  {
    "key": "connections.trendsSync",
    "title": "Refresh Google Trends data",
    "expected": "The latest interest data appears for the selected Google Trends source."
  },
  {
    "key": "connections.trendsDisconnect",
    "title": "Disconnect a source for Google Trends",
    "expected": "The selected Google Trends source is no longer connected."
  },
  {
    "key": "connections.webConnect",
    "title": "Connect a source for public web",
    "expected": "Data sources shows the selected public web source as connected."
  },
  {
    "key": "connections.webSync",
    "title": "Refresh public web data",
    "expected": "The latest articles appear for the selected public web source."
  },
  {
    "key": "connections.webDisconnect",
    "title": "Disconnect a source for public web",
    "expected": "The selected public web source is no longer connected."
  }
]
```
