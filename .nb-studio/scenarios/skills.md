---
function: Skills
---

```json
[
  {
    "key": "skills.manage",
    "title": "Create a Skill",
    "expected": "A Skill administrator sees the new Skill in the library. A regular member can read Skills but cannot create one.",
    "permission": true
  },
  {
    "key": "skills.import",
    "title": "Import a local Skill",
    "expected": "The library shows the imported instructions."
  },
  {
    "key": "skills.link",
    "title": "Import a Skill from a repository",
    "expected": "The selected repository Skill appears in the library.",
    "requires": ["gitHost"]
  },
  {
    "key": "skills.edit",
    "title": "Update Skill instructions",
    "expected": "The revised instructions appear after reopening the Skill."
  },
  {
    "key": "skills.attach",
    "title": "Add a reference file",
    "expected": "The Skill lists the new file at the supplied path."
  },
  {
    "key": "skills.detach",
    "title": "Remove a reference file",
    "expected": "The other files remain listed without the removed path."
  },
  {
    "key": "skills.remove",
    "title": "Delete a custom Skill",
    "expected": "The Skill disappears from the library."
  },
  {
    "key": "skills.enable",
    "title": "Change project Skill availability",
    "expected": "A knowledge editor sees the new availability for this project while a regular member cannot change it.",
    "permission": true
  }
]
```
