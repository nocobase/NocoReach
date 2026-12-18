---
function: Schedules
---

```json
[
  {
    "key": "schedules.manage",
    "title": "Change a schedule's timing",
    "expected": "An agent administrator sees the new run time on the schedule list. A regular member cannot edit the schedule.",
    "permission": true
  },
  {
    "key": "schedules.trigger",
    "title": "Run a schedule now",
    "expected": "A new run appears in the selected schedule's history."
  },
  {
    "key": "schedules.history",
    "title": "Inspect a scheduled run",
    "expected": "The history shows the selected run's outcome."
  },
  {
    "key": "schedules.phone-list",
    "title": "Review automatic runs on a phone",
    "expected": "At 390px wide, each schedule is one card showing its name, status, schedule, last run and next run, with Run history and the … menu, all without scrolling sideways."
  }
]
```
