---
function: Analysis rules
---

```json
[
  {
    "key": "analysisRules.edit",
    "title": "Edit an analysis rule",
    "expected": "A knowledge editor sees the saved thresholds on reopening the rule. A regular member can only read them.",
    "permission": true
  },
  {
    "key": "analysisRules.create",
    "title": "Create a rule set",
    "expected": "The new set appears among available rule sets."
  },
  {
    "key": "analysisRules.createReload",
    "title": "Reload the page while creating a rule set",
    "expected": "The New scheme dialog is open again over the same rules page."
  },
  {
    "key": "analysisRules.createDiscard",
    "title": "Back out of a new rule set after typing a name",
    "expected": "Before closing, the page asks to discard the name; Cancel returns to the dialog with the name as typed."
  },
  {
    "key": "analysisRules.rename",
    "title": "Rename a rule set",
    "expected": "The set selector displays the updated name."
  },
  {
    "key": "analysisRules.activate",
    "title": "Activate a different set",
    "expected": "The chosen set is identified as active."
  },
  {
    "key": "analysisRules.draft",
    "title": "Draft a rule with AI",
    "expected": "The proposed rule appears for review."
  },
  {
    "key": "analysisRules.add",
    "title": "Add a custom rule",
    "expected": "The new rule appears in the chosen set."
  },
  {
    "key": "analysisRules.skill",
    "title": "Include a Skill in daily analysis",
    "expected": "The selected Skill appears in the analysis configuration."
  },
  {
    "key": "analysisRules.tune",
    "title": "Request tuning suggestions",
    "expected": "The review lists proposed changes with reasons."
  },
  {
    "key": "analysisRules.apply",
    "title": "Accept tuning suggestions",
    "expected": "The chosen adjustments appear on the affected rules."
  }
]
```
