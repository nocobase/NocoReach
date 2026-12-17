---
function: Projects
---

```json
[
  {
    "key": "projects.memberIsolation",
    "title": "A member sees only the projects they belong to",
    "expected": "A member of only one project sees just that project in the project switcher. Opening another project's task, knowledge item or result by its address shows no access or not found and none of that project's names or content; a NocoReach administrator sees both projects.",
    "permission": true
  },
  {
    "key": "projects.create",
    "title": "An administrator creates a new project",
    "expected": "The NocoReach administrator creates a project and it appears in their project switcher. A member without the project creation capability sees no entry to create a project and an attempt is refused, so no new project appears.",
    "permission": true
  },
  {
    "key": "projects.edit",
    "title": "Rename a project",
    "expected": "The project switcher shows the new name after reload."
  },
  {
    "key": "projects.switch",
    "title": "Switch the active project",
    "expected": "The Tasks list changes to the selected project's work."
  }
]
```
