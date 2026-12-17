---
function: Tasks
---

```json
[
  {
    "key": "tasks.createManual",
    "title": "A member creates a task by hand",
    "expected": "A member with the tasks capability uses New task and the task appears in Tasks of the current project. A view-only member sees the task list but no New task, and creating a task is refused.",
    "permission": true
  },
  {
    "key": "tasks.ownerSteps",
    "title": "Only the task owner or an administrator moves an owned task forward",
    "expected": "On a task with an owner, another member of the project can open it and leave a comment, but sees that only the owner or an admin can act on it and step actions are refused with the task unchanged; the owner and a NocoReach administrator can move it forward.",
    "permission": true
  },
  {
    "key": "tasks.viewOnly",
    "title": "A view-only member reads a task without changing it",
    "expected": "A view-only member opens a task and its results but sees no step, owner, comment or hand-off actions, and any attempt to change the task is refused with the task unchanged.",
    "permission": true
  }
]
```
