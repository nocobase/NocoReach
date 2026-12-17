---
function: Insights
---

```json
[
  {
    "key": "insights.runAnalysis",
    "title": "Running the daily analysis requires the analyze capability",
    "expected": "A member with the analyze capability runs the analysis again and sees new results; a view-only member reads Insights but sees no option to run analysis, and the request is refused.",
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
