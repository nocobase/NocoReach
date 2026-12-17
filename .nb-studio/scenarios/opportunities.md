---
function: Opportunities
---

```json
[
  {
    "key": "opportunities.handOff",
    "title": "Handing off an opportunity to an agent requires the tasks capability",
    "expected": "A member uses Hand off to agent on an opportunity and a task is created for it; a view-only member reads the opportunity and its evidence but cannot hand it off, and no task is created.",
    "permission": true
  },
  {
    "key": "opportunities.evidence",
    "title": "Inspect an opportunity",
    "expected": "The detail shows its number and supporting changes."
  },
  {
    "key": "opportunities.ignore",
    "title": "Dismiss an opportunity",
    "expected": "The opportunity leaves the pending list."
  },
  {
    "key": "opportunities.restore",
    "title": "Return an ignored opportunity to consideration",
    "expected": "The same opportunity number appears in pending work."
  },
  {
    "key": "opportunities.dismissWatch",
    "title": "Dismiss a watched change",
    "expected": "The change leaves the watch list."
  },
  {
    "key": "opportunities.restoreWatch",
    "title": "Resume watching a change",
    "expected": "The previously dismissed change appears under watched changes."
  },
  {
    "key": "opportunities.split",
    "title": "Create tasks for selected publishing destinations",
    "expected": "Each selected destination has a linked task."
  }
]
```
