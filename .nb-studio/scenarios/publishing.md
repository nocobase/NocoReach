---
function: Publishing destinations
---

```json
[
  {
    "key": "publishing.repo",
    "title": "Connect a repository",
    "expected": "The checked repository appears in the project settings.",
    "requires": ["gitHost"]
  },
  {
    "key": "publishing.unlink",
    "title": "Remove a repository",
    "expected": "The repository leaves the project's destination list."
  },
  {
    "key": "publishing.save",
    "title": "Configure a public HTTPS CMS destination",
    "expected": "The saved destination appears in publishing choices."
  },
  {
    "key": "publishing.restricted",
    "title": "Save a CMS destination with a restricted address",
    "expected": "An error appears and the saved destinations remain unchanged."
  },
  {
    "key": "publishing.test",
    "title": "Test a publishing destination",
    "expected": "The destination shows its connection result."
  },
  {
    "key": "publishing.remove",
    "title": "Remove a publishing destination",
    "expected": "The deleted destination disappears from publishing choices."
  },
  {
    "key": "publishing.default",
    "title": "Choose a default destination",
    "expected": "The selected destination is labeled as the default."
  },
  {
    "key": "publishing.playbook",
    "title": "Assign destinations to a playbook",
    "expected": "Reopening the playbook shows its chosen destinations."
  }
]
```
