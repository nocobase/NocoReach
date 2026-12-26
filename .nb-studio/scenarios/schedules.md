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
    "key": "schedules.discard-edit",
    "title": "Leave a changed run time without saving",
    "expected": "Leaving the form with a changed time asks whether to discard it; keeping on editing leaves the new time in the form, and discarding returns to the list with the old time unchanged."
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
