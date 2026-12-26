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
  },
  {
    "key": "tasks.draft",
    "title": "Organize a rough brief with AI",
    "expected": "The task form contains an editable draft based on the brief."
  },
  {
    "key": "tasks.find",
    "title": "Find a task by number",
    "expected": "The matching task opens with its recorded activity."
  },
  {
    "key": "tasks.take",
    "title": "Take ownership of an unassigned task",
    "expected": "The current member appears as owner."
  },
  {
    "key": "tasks.assign",
    "title": "Transfer ownership",
    "expected": "The new owner appears on the task after reload."
  },
  {
    "key": "tasks.agent",
    "title": "Choose an agent for a task",
    "expected": "The task shows the selected agent."
  },
  {
    "key": "tasks.team",
    "title": "Add collaborators",
    "expected": "The selected members appear as collaborators."
  },
  {
    "key": "tasks.pages",
    "title": "Link multiple related pages",
    "expected": "All selected page addresses appear on the same task."
  },
  {
    "key": "tasks.content",
    "title": "Associate a content item",
    "expected": "The task shows the linked content."
  },
  {
    "key": "tasks.move",
    "title": "Move work between board columns",
    "expected": "The task appears in the destination column."
  },
  {
    "key": "tasks.comment",
    "title": "Leave a task comment",
    "expected": "The message appears once under its author's name."
  },
  {
    "key": "tasks.media",
    "title": "Attach an image to a task",
    "expected": "The posted message displays the attached image."
  },
  {
    "key": "tasks.importImage",
    "title": "Import a remote image into a draft",
    "expected": "The draft displays a local copy of the image."
  },
  {
    "key": "tasks.removeImage",
    "title": "Remove an unused upload",
    "expected": "The removed image disappears from the draft."
  },
  {
    "key": "tasks.snooze",
    "title": "Defer a task",
    "expected": "The task appears under Snoozed until its wake date."
  },
  {
    "key": "tasks.wake",
    "title": "Bring a snoozed task back early",
    "expected": "The task returns to its active list."
  },
  {
    "key": "tasks.cancel",
    "title": "Cancel unfinished work",
    "expected": "The task is closed to further execution."
  },
  {
    "key": "tasks.archive",
    "title": "Archive a task",
    "expected": "Archived work leaves the active list."
  },
  {
    "key": "tasks.unarchive",
    "title": "Restore archived work",
    "expected": "The task is listed outside the archive again."
  },
  {
    "key": "tasks.reopen",
    "title": "Reopen a task for review",
    "expected": "The task returns to review with its previous work available."
  },
  {
    "key": "tasks.listPages",
    "title": "Page through a long task list",
    "expected": "Tasks shows 50 tasks at a time with \"Rows 51–100 of N\" and page buttons below the list; each scope's count covers every task, a search, filter or column sort applies across all pages, and every matching task appears on exactly one page."
  }
]
```
