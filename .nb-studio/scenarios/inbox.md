---
function: Inbox
---

```json
[
  {
    "key": "inbox.task",
    "title": "Find a task from a personal notification",
    "expected": "The recipient opens the referenced task from their inbox and another member cannot read the notification.",
    "permission": true
  },
  {
    "key": "inbox.read",
    "title": "Mark a notification as read",
    "expected": "The notification loses its unread indicator."
  },
  {
    "key": "inbox.all",
    "title": "Clear unread notifications",
    "expected": "The inbox badge shows no unread messages."
  }
]
```
