---
function: Insights
---

```json
[
  {
    "key": "insights.runAnalysis",
    "title": "Running the daily analysis requires the analyze capability",
    "expected": "After today's analysis failed, everyone who can read Insights sees the failure message, but only a member allowed to run the analysis in this project sees Run analysis again and gets new results; a view-only member, or a person who may run it only in projects they joined, sees no retry in any other project.",
    "permission": true
  },
  {
    "key": "insights.summary",
    "title": "Review the day's changes",
    "expected": "Insights shows findings for the selected project and day."
  },
  {
    "key": "insights.explore",
    "title": "Investigate a change",
    "expected": "The selected finding shows the supporting evidence."
  },
  {
    "key": "insights.judge",
    "title": "Complete missing AI verdicts",
    "expected": "Previously unjudged changes show a verdict."
  },
  {
    "key": "insights.reassess",
    "title": "Reassess a finding",
    "expected": "The finding displays the updated assessment."
  }
]
```
