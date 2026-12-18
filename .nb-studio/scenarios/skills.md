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
    "key": "skills.createReload",
    "title": "Reload the page while creating a Skill",
    "expected": "The New skill dialog is open again over the same Skills list."
  },
  {
    "key": "skills.createDiscard",
    "title": "Back out of a new Skill after typing in it",
    "expected": "Before closing, the page asks to discard the changes; Cancel returns to the form with the text as typed."
  },
  {
    "key": "skills.phoneList",
    "title": "Browse Skills on a phone",
    "expected": "Each Skill shows as a card with its name, when to use it and its project switch, without scrolling sideways."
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
