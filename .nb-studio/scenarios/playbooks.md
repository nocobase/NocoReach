---
function: Playbooks
---

```json
[
  {
    "key": "playbooks.edit",
    "title": "Only holders of the knowledge capability change a playbook",
    "expected": "A holder of the knowledge capability saves a changed playbook and the change shows in Playbooks; a regular member reads the playbooks but cannot save, copy, remove or restore one, and the playbook stays unchanged.",
    "permission": true
  },
  {
    "key": "playbooks.copy",
    "title": "Customize a copy of a playbook",
    "expected": "A separate editable playbook retains the original steps."
  },
  {
    "key": "playbooks.restore",
    "title": "Restore built-in steps",
    "expected": "The playbook shows the original step definitions."
  },
  {
    "key": "playbooks.remove",
    "title": "Remove a custom playbook",
    "expected": "It disappears from playbook choices."
  },
  {
    "key": "playbooks.draft",
    "title": "Draft a playbook with AI",
    "expected": "The draft shows proposed steps for review."
  }
]
```
